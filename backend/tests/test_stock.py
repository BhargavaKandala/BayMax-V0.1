import asyncio
from datetime import timedelta
from uuid import uuid4

import pytest
from test_api import earlier, family, medicine, profile, taken

from app.core.config import IST, utcnow
from app.core.db import is_sqlite


async def start(client, **schedule):
    elder, user, carer, _, link = await family(client)
    med = medicine(user, earlier()) | schedule
    response = await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert response.is_success
    path = "elders/" + user["id"] + "/stock"
    return elder, carer, "care-links/" + link["link_id"], med, path


async def current(client, actor, path):
    response = await client.get(path, headers=actor)
    assert response.headers["cache-control"] == "no-store"
    [item] = response.json()["items"]
    return item


def edit(item, action="COUNT", **body):
    return dict(
        action=action,
        revision=(item["stock"] or {}).get("revision"),
        schedule_at=item["schedule_at"],
        **body,
    )


async def notices(client, actor):
    inbox = (await client.get("inbox", headers=actor)).json()
    return [e for e in inbox["events"] if e["type"] == "STOCK"]


async def test_slots_are_counted_once_and_only_after_physical_count(client):
    elder, carer, _, med, path = await start(client)
    url = path + "/" + med["id"]
    item = await current(client, elder, path)
    assert item["stock"] is None
    initial = edit(item, remaining=16, per_dose=2)
    result = await client.post(url, headers=elder, json=initial)
    stock = result.json()["stock"]
    assert stock["days"] == 8 and stock["level"] == "OK" and stock["alert_days"] == 7
    assert not await notices(client, carer)
    old = taken(med, earlier() - timedelta(days=1))
    logged = taken(med, earlier())
    now = (utcnow() + timedelta(seconds=1)).isoformat()
    logged.update(client_updated_at=now, taken_at=now)
    snooze = logged | dict(status="SNOOZED", taken_at=None, snooze_count=1)

    async def sync(*logs):
        response = await client.post("sync/batch", headers=elder, json={"dose_logs": list(logs)})
        assert response.is_success

    await sync(old, snooze)
    assert (await current(client, carer, path))["stock"]["remaining"] == 16
    await sync(logged)
    await sync(logged | dict(id=str(uuid4())))
    stock = (await current(client, elder, path))["stock"]
    assert (stock["remaining"], stock["days"], stock["level"]) == (14, 7, "LOW")
    for actor in (elder, carer):
        [notice] = await notices(client, actor)
        assert "Sample med" not in str(notice) and "_notice" not in notice
    assert (await client.post(url, headers=elder, json=initial)).status_code == 409


async def test_independent_counts_and_single_alert_per_band(client):
    elder, carer, _, first, path = await start(client)
    second = first | dict(id=str(uuid4()), name="Second sample")
    await client.post("sync/batch", headers=elder, json={"medications": [second]})
    rows = (await client.get(path, headers=elder)).json()["items"]
    for row, count in zip(rows, (7, 16), strict=True):
        saved = await client.post(
            path + "/" + row["id"], headers=elder, json=edit(row, remaining=count, per_dose=1)
        )
        assert saved.is_success
    [notice] = await notices(client, carer)
    assert notice["medication_id"] == first["id"]
    # A second sync while low must not queue the same warning again.
    now = (utcnow() + timedelta(seconds=1)).isoformat()

    def log(index):
        return taken(first, earlier() - timedelta(days=index)) | dict(
            taken_at=now, client_updated_at=now
        )

    await client.post("sync/batch", headers=elder, json={"dose_logs": [log(0)]})
    assert await notices(client, carer) == [notice]
    await client.post("sync/batch", headers=elder, json={"dose_logs": [log(i) for i in (1, 2, 3)]})
    [refill] = await notices(client, carer)
    assert refill["event_id"] != notice["event_id"]
    rows = (await client.get(path, headers=carer)).json()["items"]
    assert [(r["stock"]["level"], r["stock"]["remaining"]) for r in rows] == [("REFILL", 3), ("OK", 16)]
    assert (await client.post("sos", headers=elder, json={})).is_success
    events = (await client.get("inbox", headers=carer)).json()["events"]
    assert [e["type"] for e in events] == ["SOS", "STOCK"]


async def test_refill_is_atomic_private_and_retires_alerts(client):
    elder, carer, _, med, path = await start(client)
    url = path + "/" + med["id"]
    row = await current(client, elder, path)
    result = await client.post(url, headers=carer, json=edit(row, remaining=3, per_dose=1))
    assert result.json()["stock"]["level"] == "REFILL"
    [notice] = await notices(client, carer)
    event = "inbox/" + notice["event_id"]
    assert (await client.get(event, headers=elder)).status_code == 404
    refill = edit(result.json(), "REFILL", added=20)
    done = await client.post(url, headers=elder, json=refill)
    stock = done.json()["stock"]
    assert stock["remaining"] == 23 and stock["level"] == "OK"
    assert (await client.post(url, headers=carer, json=refill)).status_code == 409
    assert (await client.get(event, headers=carer)).status_code == 404
    assert not await notices(client, elder)
    for i in range(11):
        done = await client.post(url, headers=elder, json=edit(done.json(), "REFILL", added=i + 1))
    assert [r["added"] for r in done.json()["stock"]["refills"]] == list(range(11, 1, -1))
    recount = await client.post(url, headers=elder, json=edit(done.json(), remaining=1, per_dose=2))
    assert recount.json()["stock"]["level"] == "SHORT"
    assert len(recount.json()["stock"]["refills"]) == 10
    stopped = await client.post(url, headers=elder, json=edit(recount.json(), "STOP"))
    assert stopped.json()["stock"] is None
    assert not await notices(client, carer)
    assert (await current(client, carer, path))["stock"] is None


async def test_link_permissions_and_revocation(client):
    elder, carer, link, med, path = await start(client)
    other, _ = await profile(client, 3)
    url = path + "/" + med["id"]
    row = await current(client, elder, path)
    create = edit(row, remaining=0, per_dose=1)
    assert (await client.get(path, headers=other)).status_code == 403
    assert (await client.post(url, headers=other, json=create)).status_code == 403
    await client.patch(link + "/permissions", headers=elder, json={"can_edit_schedule": False})
    assert (await client.post(url, headers=carer, json=create)).status_code == 403
    await client.post(url, headers=elder, json=create)
    view = await current(client, carer, path)
    assert view["stock"]["remaining"] == 0
    for body in [edit(view, "REFILL", added=1), edit(view, "STOP")]:
        assert (await client.post(url, headers=carer, json=body)).status_code == 403
    [notice] = await notices(client, carer)
    await client.delete(link, headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 403
    assert (await client.get("inbox/" + notice["event_id"], headers=carer)).status_code == 404


async def test_weekly_schedule_threshold_and_prescription_change(client):
    elder, carer, _, med, path = await start(
        client, frequency_type="SPECIFIC_DAYS", days_of_week=[2, 4], reminder_times=["08:00", "17:30"]
    )
    url = path + "/" + med["id"]
    row = await current(client, elder, path)
    result = await client.post(
        url, headers=elder, json=edit(row, remaining=12, per_dose=2, alert_days=11)
    )
    stock = result.json()["stock"]
    assert stock["days"] == 11 and stock["level"] == "LOW"
    med.update(dosage="Changed", client_updated_at=utcnow().isoformat())
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert (
        await client.post(url, headers=elder, json=edit(result.json(), "REFILL", added=1))
    ).status_code == 409
    row = await current(client, carer, path)
    assert row["stock"]["level"] == "RECOUNT" and row["stock"]["days"] is None
    assert not await notices(client, carer)
    assert (await client.post(url, headers=elder, json=edit(row, "REFILL", added=1))).status_code == 409
    med.update(is_active=False, client_updated_at=(utcnow() + timedelta(seconds=1)).isoformat())
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert (await client.get(path, headers=carer)).json()["items"] == []
    assert (await client.post(url, headers=elder, json=edit(row, "STOP"))).status_code == 404


async def test_stock_quiet_hours_and_strict_input(client):
    elder, carer, link, med, path = await start(client)
    url = path + "/" + med["id"]
    row = await current(client, elder, path)
    count = edit(row, remaining=6, per_dose=1)
    for bad in [
        dict(per_dose=0),
        dict(per_dose=1.5),
        dict(remaining=-1),
        dict(remaining=True),
        dict(remaining=10000),
        dict(alert_days=2),
        dict(alert_days=31),
        dict(added=1),
    ]:
        assert (await client.post(url, headers=elder, json=count | bad)).status_code == 422
    now = utcnow().astimezone(IST)
    await client.patch(
        link,
        headers=carer,
        json=dict(
            notify_missed_dose=True,
            quiet_hours_start=(now - timedelta(hours=1)).strftime("%H:%M"),
            quiet_hours_end=(now + timedelta(hours=1)).strftime("%H:%M"),
        ),
    )
    result = await client.post(url, headers=elder, json=count)
    assert len(await notices(client, elder)) == 1 and not await notices(client, carer)
    assert (await current(client, carer, path))["stock"]["level"] == "LOW"
    assert (
        await client.post(url, headers=elder, json=edit(result.json(), "REFILL", added=9999))
    ).status_code == 422


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_concurrent_refills_cannot_double_count(client):
    elder, carer, _, med, path = await start(client)
    url = path + "/" + med["id"]
    row = await current(client, elder, path)
    counted = await client.post(url, headers=elder, json=edit(row, remaining=8, per_dose=1))
    refill = edit(counted.json(), "REFILL", added=10)
    results = await asyncio.gather(
        *(client.post(url, headers=actor, json=refill) for actor in (elder, carer))
    )
    assert sorted(r.status_code for r in results) == [200, 409]
    assert (await current(client, elder, path))["stock"]["remaining"] == 18
