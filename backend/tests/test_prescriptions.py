import asyncio
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import select, update
from test_api import medicine, profile
from test_appointments import BASE, DOC, publish, reserve
from test_visit_plans import PLAN, RX, completed

from app.core.config import IST, utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import DoctorCredential, Medication, ScheduleAuditLog

HISTORY = BASE + "/prescriptions"


def request_body():
    today = utcnow().astimezone(IST).date()
    return dict(
        line=0,
        approve=True,
        starts_on=str(today),
        through_date=str(today + timedelta(days=3)),
        days_of_week=list(range(7)),
        reminder_times=["12:00"],
        food_instruction="ANYTIME",
        reviewed={},
    )


async def test_private_history_and_consent(client):
    elder, _, carer, viewer, _, slot = await completed(client)
    other, _ = await profile(client, 4)
    url = f"{BASE}/{slot}/prescription-reminder"
    body = request_body()
    for auth, code in [(viewer, 401), (carer, 403), (other, 404)]:
        assert (await client.post(url, headers=auth, json=body)).status_code == code
    assert (await client.get(HISTORY, headers=other)).json()["items"] == []
    assert (await client.get(HISTORY, headers=carer)).status_code == 403
    history = await client.get(HISTORY, headers=elder)
    assert history.headers["cache-control"] == "no-store"
    [item] = history.json()["items"]
    assert item["prescription"] == [RX] and not item["imported"] and "discussion" not in item
    for change in [
        dict(approve=False),
        dict(approve=1),
        dict(dosage="override"),
        dict(line=-1),
        dict(starts_on="2000-01-01"),
        dict(through_date="2099-10-10"),
        dict(through_date="2000-01-01"),
        dict(reminder_times=["07:30", "07:30"]),
        dict(days_of_week=[2, 2]),
        dict(days_of_week=[], reminder_times=[]),
        dict(through_date=body["starts_on"], reminder_times=["00:00"]),
    ]:
        assert (await client.post(url, headers=elder, json=body | change)).status_code == 422
    assert (await client.post(url, headers=elder, json=body | dict(line=1))).status_code == 404
    assert (await client.delete(f"{BASE}/{slot}/summary", headers=elder)).is_success
    assert (await client.post(url, headers=elder, json=body)).status_code == 404
    assert (await client.get(HISTORY, headers=elder)).json()["items"] == []
    async with Session() as db:
        assert not await db.scalar(select(Medication.id))


async def test_one_course_stops_and_history_survives_erasure(client):
    elder, user, carer, viewer, _, slot = await completed(client)
    url = f"{BASE}/{slot}/prescription-reminder"
    body = request_body()
    res = await client.post(url, headers=elder, json=body)
    assert res.is_success, res.text
    med = res.json()
    assert med["dosage"] == "Sample strength A · Sample dose A · Sample route"
    assert med["through_date"] == body["through_date"] and med["name"] == RX["name"]
    assert (await client.post(url, headers=elder, json=body)).status_code == 409
    assert (await client.get(HISTORY, headers=elder)).json()["items"][0]["imported"] == [0]
    assert "imported" not in (await client.get(DOC + "/summaries", headers=viewer)).text
    for auth in (elder, carer):
        for enabled in (False, True):
            sync = await client.post("sync/batch", headers=auth, json=dict(include_courses=enabled))
            rows = sync.json()["server_updates"]["medications"]
            assert len(rows) == int(enabled)
            assert RX["instructions"] not in sync.text and slot not in sync.text
    scope = f"elders/{user['id']}"
    for offset, count in [(3, 1), (4, 0)]:
        day = utcnow().astimezone(IST).date() + timedelta(days=offset)
        assert (
            len((await client.get(f"{scope}/today?date={day}", headers=elder)).json()["doses"]) == count
        )
    assert (await client.get(scope + "/stock", headers=elder)).json()["items"] == []
    assert (await client.delete(f"{BASE}/{slot}/summary", headers=elder)).is_success
    assert (await client.get(HISTORY, headers=elder)).json()["items"] == []
    async with Session() as db:
        assert (await db.get(Medication, UUID(med["id"]))).is_active
        assert len((await db.scalars(select(ScheduleAuditLog))).all()) == 1
    med["client_updated_at"] = (utcnow() + timedelta(seconds=1)).isoformat()
    for change in [dict(through_date=None), dict(name="changed"), dict(dosage="changed")]:
        res = await client.post("sync/batch", headers=elder, json=dict(medications=[med | change]))
        assert res.status_code == 409
    med["is_active"] = False
    assert (await client.post("sync/batch", headers=elder, json=dict(medications=[med]))).is_success


async def test_stale_review_and_duplicate_rejection(client):
    elder, user, _, _, _, slot = await completed(client)
    url = f"{BASE}/{slot}/prescription-reminder"
    med = medicine(user, utcnow())
    med["name"] = "  SAMPLE   medicine A "
    assert (await client.post("sync/batch", headers=elder, json=dict(medications=[med]))).is_success
    body = request_body()
    assert (await client.post(url, headers=elder, json=body)).status_code == 409
    body["reviewed"] = {med["id"]: med["client_updated_at"]}
    assert (await client.post(url, headers=elder, json=body)).status_code == 409


async def test_credential_revocation_leaves_history_but_stops_import_and_prompts(client):
    elder, _, _, _, _, slot = await completed(client)
    async with Session() as db:
        await db.execute(update(DoctorCredential).values(status="REVOKED"))
        await db.commit()
    history = (await client.get(HISTORY, headers=elder)).json()["items"]
    assert not history[0]["can_import"]
    assert not (await client.get(BASE + "/reminders", headers=elder)).json()["reviews"]
    res = await client.post(f"{BASE}/{slot}/prescription-reminder", headers=elder, json=request_body())
    assert res.status_code == 404


async def test_never_truncate_prescription(client):
    elder, _, _, _, _, slot = await completed(
        client, PLAN | dict(prescription=[RX | dict(strength="x" * 60)])
    )
    res = await client.post(f"{BASE}/{slot}/prescription-reminder", headers=elder, json=request_body())
    assert res.status_code == 422


async def test_unbooked_follow_up_reminders(client):
    elder, _, _, viewer, start, slot = await completed(client)

    async def read():
        return (await client.get(BASE + "/reminders", headers=elder)).json()["reviews"]

    [review] = await read()
    day = start.astimezone(IST).date() + timedelta(days=5)
    assert set(review) == {"id", "suggested", "remind_at", "ends_at"}
    assert review["suggested"] == str(day)
    assert review["remind_at"] == f"{day}T09:00:00+05:30"
    assert "reviews" not in (await client.get(DOC + "/reminders", headers=viewer)).json()
    nxt = await publish(client, viewer, start + timedelta(days=2))
    assert (await reserve(client, elder, nxt, follow_up_of=slot)).is_success
    assert not await read()
    assert (await client.delete(f"{BASE}/{nxt}", headers=elder)).is_success
    assert await read() == [review]
    assert (await client.delete(f"{BASE}/{slot}/summary", headers=elder)).is_success
    assert not await read()


@pytest.mark.skipif(is_sqlite, reason="Requires row locks")
async def test_two_devices_import_once(client):
    elder, _, _, _, _, slot = await completed(client)
    url = f"{BASE}/{slot}/prescription-reminder"
    responses = await asyncio.gather(
        *(client.post(url, headers=elder, json=request_body()) for _ in range(2))
    )
    assert sorted(r.status_code for r in responses) == [200, 409]
