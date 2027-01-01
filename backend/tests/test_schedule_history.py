from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text
from test_api import earlier, family, medicine, profile, taken

from app.core.config import IST, utcnow
from app.core.db import create_local_tables, engine, is_sqlite
from app.workers.escalation_check import check


async def sync(client, actor, med, logs=None):
    result = await client.post(
        "sync/batch", headers=actor, json={"medications": [med], "dose_logs": logs or []}
    )
    assert result.is_success, result.text
    return next(m for m in result.json()["server_updates"]["medications"] if m["id"] == med["id"])


async def test_schedule_history_paging_and_permissions(client):
    elder, user, carer, _, link = await family(client)
    outsider, _ = await profile(client, 3)
    path = f"elders/{user['id']}/schedule-history"
    med = medicine(user, earlier())
    await sync(client, elder, med)
    other = med | dict(id=str(uuid4()), name="Another sample")
    await sync(client, elder, other)
    changed = med | dict(dosage="New dose", client_updated_at=earlier().isoformat())
    await sync(client, carer, changed)
    await sync(client, elder, med)  # stale retry
    await sync(client, elder, changed | dict(is_active=False, client_updated_at=utcnow().isoformat()))
    await client.patch(
        "care-links/" + link["link_id"] + "/permissions",
        headers=elder,
        json={"can_edit_schedule": False},
    )
    first = await client.get(path + "?limit=2", headers=carer)
    assert first.headers["cache-control"] == "no-store"
    archive, update = first.json()["items"]
    assert archive["action"] == "ARCHIVE" and not archive["schedule"]["is_active"]
    assert update["role"] == "CARETAKER" and update["action"] == "UPDATE"
    assert update["previous"]["dosage"] == "1 tablet" and update["schedule"]["dosage"] == "New dose"
    assert update["previous"]["name"] == med["name"]
    assert (
        user["id"] not in first.text
        and "actor_id" not in first.text
        and "slot_starts" not in first.text
    )
    second = (await client.get(path + "?before=" + first.json()["next"], headers=carer)).json()
    assert [e["schedule"]["name"] for e in second["items"]] == [other["name"], med["name"]]
    assert second["next"] is None and all(e["previous"] is None for e in second["items"])
    assert (await client.get(path + "?before=" + str(uuid4()), headers=elder)).status_code == 404
    assert (await client.get(path + "?limit=31", headers=elder)).status_code == 422
    assert (await client.get(path, headers=outsider)).status_code == 403
    await client.delete("care-links/" + link["link_id"], headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 403
    assert len((await client.get(path, headers=elder)).json()["items"]) == 4


async def test_caregiver_cannot_read_a_pre_link_version(client):
    elder, user = await profile(client)
    carer, _ = await profile(client, 1, "CARETAKER")
    med = medicine(user, earlier())
    await sync(client, elder, med)
    path = f"elders/{user['id']}/schedule-history"
    old = (await client.get(path, headers=elder)).json()["items"][0]["id"]
    result = await client.post(
        "care-links/join",
        headers=carer,
        json={"invite_code": user["invite_code"], "relationship": "Child"},
    )
    assert result.is_success
    await sync(client, elder, med | dict(name="Current", client_updated_at=utcnow().isoformat()))
    [event] = (await client.get(path, headers=carer)).json()["items"]
    assert event["previous"] is None and event["schedule"]["name"] == "Current"
    assert (await client.get(path + "?before=" + old, headers=carer)).status_code == 404


async def test_edit_never_backfills_a_new_time_or_reopens_taken_dose(client):
    elder, user, carer, _, _ = await family(client)
    day = utcnow().astimezone(IST).date() - timedelta(days=2)
    when = datetime.combine(day, datetime.min.time(), IST).replace(hour=8)
    med = medicine(user, when)
    await sync(client, elder, med, [taken(med, when)])
    updated = med | dict(
        reminder_times=["08:00", "09:00", "16:00"],
        client_updated_at=when.replace(hour=13).isoformat(),
        slot_starts={"0/09:00": 0},
    )
    saved = await sync(client, carer, updated)
    assert len(saved["slot_starts"]) == 14
    await sync(
        client,
        elder,
        updated | dict(dosage="Updated", client_updated_at=when.replace(hour=15).isoformat()),
    )
    path = f"elders/{user['id']}/today?date="
    slots = (await client.get(path + day.isoformat(), headers=elder)).json()["doses"]
    assert [(s["time"], s["status"]) for s in slots] == [("08:00", "TAKEN"), ("16:00", "MISSED")]
    assert await check(when.replace(hour=15)) == 0
    next_day = (await client.get(path + (day + timedelta(days=1)).isoformat(), headers=elder)).json()
    assert [s["time"] for s in next_day["doses"]] == ["08:00", "09:00", "16:00"]


async def test_first_upload_after_offline_edits(client):
    elder, user = await profile(client)
    now = earlier().replace(hour=12) - timedelta(days=1)
    key = f"{now.isoweekday() % 7}/09:00"
    minute = int(now.timestamp() // 60)
    med = medicine(user, now) | dict(
        created_at=(now - timedelta(hours=6)).isoformat(),
        client_updated_at=now.isoformat(),
        reminder_times=["08:00", "09:00", "17:00"],
        slot_starts={key: minute, "0/08:00": minute + 1, "bad": minute, "1/17:00": 0},
    )
    assert (await sync(client, elder, med))["slot_starts"] == {key: minute}
    path = f"elders/{user['id']}/today?date={now.date()}"
    slots = (await client.get(path, headers=elder)).json()["doses"]
    assert [s["time"] for s in slots] == ["08:00", "17:00"]


@pytest.mark.skipif(not is_sqlite, reason="Only SQLite preview runs the local upgrade")
async def test_history_survives_preview_upgrade(client):
    elder, user = await profile(client)
    med = medicine(user, earlier())
    await sync(client, elder, med)
    assert engine.url.database == ":memory:"
    async with engine.begin() as conn:
        await conn.execute(text("ALTER TABLE medications DROP COLUMN slot_starts"))
    await create_local_tables()
    await create_local_tables()
    assert (await sync(client, elder, med))["slot_starts"] == {}
    row = (await client.get(f"elders/{user['id']}/schedule-history", headers=elder)).json()["items"][0]
    assert row["action"] == "CREATE" and row["schedule"]["name"] == med["name"]
