import asyncio
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import update
from test_api import family, profile
from test_doctor_activity import PHONE
from test_vitals import doctor

from app.api.v1 import video
from app.core.config import utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import Appointment, DoctorCredential

BASE = "appointments"
DOC = "doctor/appointments"


def visit_time(minutes=3):
    return (utcnow() + timedelta(minutes=minutes)).replace(second=0, microsecond=0)


async def publish(client, viewer, start):
    res = await client.post(DOC, headers=viewer, json=dict(starts_at=start.isoformat(), approve=True))
    assert res.is_success, res.text
    return res.json()["id"]


async def reserve(client, elder, slot, **kwargs):
    return await client.post(f"{BASE}/{slot}/book", headers=elder, json=dict(approve=True, **kwargs))


async def setup(client):
    elder, user, carer, _, _ = await family(client)
    viewer = await doctor(client, PHONE, True)
    start = visit_time()
    slot = await publish(client, viewer, start)
    return elder, user, carer, viewer, start, slot


async def ticket(client, headers, slot, role="elder"):
    prefix = DOC if role == "doctor" else BASE
    return await client.post(f"{prefix}/{slot}/ticket", headers=headers)


def bearer(token):
    return {"Authorization": "Bearer " + token}


async def connect(client, headers, slot, role="elder"):
    token = (await ticket(client, headers, slot, role)).json()["ticket"]
    auth = bearer(token)
    result = await client.post("video/connect", headers=auth)
    assert result.is_success and result.json()["role"] == role
    assert (await client.post("video/connect", headers=auth)).status_code == 401
    return bearer(result.json()["session"])


async def signal(client, headers, action="poll", **kwargs):
    return await client.post("video/signal", headers=headers, json=dict(action=action, **kwargs))


async def test_publication_limits_privacy_and_booking(client):
    elder, user, carer, viewer, start, slot = await setup(client)
    other, _ = await profile(client, 3)
    assert (await client.get(BASE, headers=carer)).status_code == 403
    assert (await client.get(DOC, headers=elder)).status_code == 401
    assert (await client.get(BASE, headers=viewer)).status_code == 401
    assert (await client.get(BASE)).status_code == 401
    for delta, approved, expected in [
        (-10, True, 422),
        (14, True, 409),
        (45, False, 422),
        (60 * 24 * 11, True, 422),
        (60 * 24 * 15, True, 422),
    ]:
        data = dict(starts_at=(start + timedelta(minutes=delta)).isoformat(), approve=approved)
        assert (await client.post(DOC, headers=viewer, json=data)).status_code == expected
    result = await client.get(BASE, headers=elder)
    assert result.headers["cache-control"] == "no-store" and PHONE not in result.text
    [offer] = result.json()["openings"]
    assert offer["doctor"]["full_name"] == "Sample Doctor" and not offer["can_join"]
    assert (await ticket(client, viewer, slot, "doctor")).status_code == 404
    assert (
        await client.post(f"{BASE}/{slot}/book", headers=elder, json={"approve": False})
    ).status_code == 422
    assert (await reserve(client, elder, slot)).json()["can_join"]
    assert (await reserve(client, elder, slot)).is_success
    assert (await reserve(client, other, slot)).status_code == 409
    assert (await client.get(BASE, headers=other)).json() == dict(items=[], openings=[])
    cal = await client.get(DOC, headers=viewer)
    assert (
        cal.json()["items"][0]["patient"] == user["full_name"] and user["phone_number"] not in cal.text
    )
    assert (await client.delete(f"{DOC}/{slot}?booked=false", headers=viewer)).status_code == 409
    assert (await client.delete(f"{BASE}/{slot}", headers=other)).status_code == 404
    assert (await client.delete(f"{DOC}/{slot}?booked=true", headers=viewer)).is_success
    assert (await client.get(BASE, headers=elder)).json()["items"][0]["status"] == "CANCELLED"
    assert (await client.get(DOC, headers=viewer)).json()["items"][0]["patient"] is None


async def test_reschedule_atomically_and_guard_overlapping_patients(client):
    elder, _, _, viewer, start, slot = await setup(client)
    assert (await reserve(client, elder, slot)).is_success
    other, _ = await profile(client, 4)
    second = await publish(client, viewer, start + timedelta(minutes=15))
    assert (await reserve(client, other, second)).is_success
    assert (await reserve(client, elder, second, replaces=slot)).status_code == 409
    assert (await ticket(client, elder, slot)).is_success
    third = await publish(client, viewer, start + timedelta(minutes=30))
    assert (await reserve(client, elder, third, replaces=slot)).is_success
    assert (await ticket(client, elder, slot)).status_code == 404
    assert (await ticket(client, elder, third)).status_code == 404
    rows = (await client.get(BASE, headers=elder)).json()["items"]
    assert [s["status"] for s in rows] == ["CANCELLED", "BOOKED"]
    assert (await client.delete(f"{BASE}/{third}", headers=elder)).is_success
    assert (await reserve(client, other, third)).status_code == 409
    assert await publish(client, viewer, start + timedelta(minutes=30))


async def test_video_admission_role_replay_and_departure(client):
    elder, _, carer, viewer, _, slot = await setup(client)
    stranger, _ = await profile(client, 2)
    other = await doctor(client, "+919000000008")
    assert (await reserve(client, elder, slot)).is_success
    assert (await ticket(client, stranger, slot)).status_code == 404
    assert (await ticket(client, carer, slot)).status_code == 403
    assert (await ticket(client, other, slot, "doctor")).status_code == 404
    assert (await client.post("video/connect", headers=viewer)).status_code == 401
    a = await connect(client, elder, slot)
    assert not (await signal(client, a)).json()["peer"]
    extra = (await ticket(client, elder, slot)).json()["ticket"]
    assert (await client.post("video/connect", headers=bearer(extra))).status_code == 409
    b = await connect(client, viewer, slot, "doctor")
    assert (await signal(client, a, "offer", sdp="wrong")).status_code == 409
    assert (await signal(client, a, "answer", sdp="early")).status_code == 409
    assert (await signal(client, b, "offer", sdp="first")).is_success
    assert (await signal(client, a)).json() == dict(peer=True, sdp="first")
    assert (await signal(client, a, "answer", sdp="second")).is_success
    assert (await signal(client, b)).json()["sdp"] == "second"
    assert (await signal(client, b, "leave")).is_success
    assert (await signal(client, a)).status_code == 401
    page = await client.get("video/room")
    assert page.headers["cache-control"] == "no-store"
    assert page.headers["referrer-policy"] == "no-referrer"
    assert "frame-ancestors 'none'" in page.headers["content-security-policy"]


@pytest.mark.parametrize("event", ["expired", "cancelled", "revoked", "paused"])
async def test_end_access_during_video(client, event):
    elder, _, _, viewer, _, slot = await setup(client)
    await reserve(client, elder, slot)
    a = await connect(client, elder, slot)
    b = await connect(client, viewer, slot, "doctor")
    async with Session() as db:
        if event == "expired":
            await db.execute(
                update(Appointment).filter_by(id=UUID(slot)).values(starts_at=visit_time(-16))
            )
        elif event == "cancelled":
            await client.delete(f"{BASE}/{slot}", headers=elder)
        else:
            fields = (
                dict(status="REVOKED")
                if event == "revoked"
                else dict(registry="DOCTRACE", registry_result="PAUSED")
            )
            await db.execute(update(DoctorCredential).filter_by(phone=PHONE).values(**fields))
        await db.commit()
    assert (await signal(client, a)).status_code == 404
    assert (await signal(client, b)).status_code == 401
    assert (await ticket(client, elder, slot)).status_code == 404


async def test_ticket_timeout_and_idle_cleanup(client, monkeypatch):
    elder, _, _, viewer, _, slot = await setup(client)
    await reserve(client, elder, slot)
    key = (await ticket(client, elder, slot)).json()["ticket"]
    video.tickets[key].touched -= timedelta(minutes=2)
    assert (await client.post("video/connect", headers=bearer(key))).status_code == 401
    a = await connect(client, elder, slot)
    monkeypatch.setattr(video, "IDLE", timedelta(seconds=0))
    assert (await signal(client, a)).status_code == 401


async def test_second_doctor_cannot_receive_other_room_or_double_book_elder(client):
    elder, _, _, viewer, start, slot = await setup(client)
    other, _ = await profile(client, 5)
    new_phone = "+919000000008"
    doctor2 = await doctor(client, new_phone)
    from test_vitals import approve

    application = await client.post(
        "doctor/credential",
        headers=doctor2,
        json={"full_name": "Second Doctor", "council": "Test Council", "registration": "XYZ/26"},
    )
    await approve(application.json()["id"])
    slot2 = await publish(client, doctor2, start + timedelta(minutes=1))
    assert (await reserve(client, elder, slot)).is_success
    assert (await reserve(client, elder, slot2)).status_code == 409
    assert (await reserve(client, elder, slot2, replaces=slot)).status_code == 409
    assert (await reserve(client, other, slot2)).is_success
    a = await connect(client, elder, slot)
    b = await connect(client, doctor2, slot2, "doctor")
    assert not (await signal(client, a)).json()["peer"]
    assert not (await signal(client, b)).json()["peer"]
    assert (await ticket(client, viewer, slot2, "doctor")).status_code == 404
    await signal(client, a, "leave")
    await signal(client, b, "leave")


def test_turn_uses_short_lived_credentials_only(monkeypatch):
    from pydantic import SecretStr

    monkeypatch.setattr(video.settings, "video_turn_url", "turns:relay.example:5349")
    monkeypatch.setattr(video.settings, "video_turn_secret", SecretStr("test-only-secret"))
    end = visit_time(12)
    [record] = video.relay(end)
    assert record["username"].startswith(str(int(end.timestamp())) + ":")
    assert "test-only-secret" not in str(record)


@pytest.mark.skipif(is_sqlite, reason="Requires row locks")
async def test_concurrent_booking_and_overlapping_publish(client):
    elder, _, _, viewer, start, slot = await setup(client)
    other, _ = await profile(client, 5)
    results = await asyncio.gather(*(reserve(client, who, slot) for who in (elder, other)))
    assert sorted(r.status_code for r in results) == [200, 409]
    results = await asyncio.gather(
        *(
            client.post(
                DOC,
                headers=viewer,
                json=dict(starts_at=(start + timedelta(minutes=n)).isoformat(), approve=True),
            )
            for n in (30, 35)
        )
    )
    assert sorted(r.status_code for r in results) == [200, 409]
