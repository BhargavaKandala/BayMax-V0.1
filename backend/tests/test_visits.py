import asyncio
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import update
from test_api import profile
from test_appointments import BASE, DOC, connect, publish, reserve, setup, signal, ticket
from test_doctor_activity import PHONE
from test_vitals import doctor

from app.core.config import Settings, utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import DoctorCredential, VisitRecord

NOTES = BASE + "/summaries"
REVIEW = DOC + "/summaries"
BODY = dict(discussion="Sample discussion", follow_up="Review next time", approve=True)


async def connected(client, elder, viewer, slot):
    assert (await reserve(client, elder, slot)).is_success
    e = await connect(client, elder, slot)
    d = await connect(client, viewer, slot, "doctor")
    assert (await signal(client, e, "connected")).status_code == 409
    assert (await signal(client, d, "offer", sdp="sample1")).is_success
    assert (await signal(client, e, "answer", sdp="sample2")).is_success
    assert not (await signal(client, e, "connected")).json()["confirmed"]
    assert (await client.get(REVIEW, headers=viewer)).json()["items"] == []
    assert (await signal(client, d, "connected")).json()["confirmed"]
    assert (await signal(client, e, "connected")).json()["confirmed"]
    return e, d


async def test_minimal_reminders_and_calendar_changes(client):
    elder, _, carer, viewer, start, slot = await setup(client)
    other, _ = await profile(client, 4)
    assert (await client.get(BASE + "/reminders", headers=carer)).status_code == 403
    assert (await client.get(DOC + "/reminders", headers=elder)).status_code == 401
    assert (await client.get(DOC + "/reminders", headers=viewer)).json()["items"] == []
    await reserve(client, elder, slot)
    for path, auth in [(BASE, elder), (DOC, viewer)]:
        response = await client.get(path + "/reminders", headers=auth)
        assert response.headers["cache-control"] == "no-store"
        [notice] = response.json()["items"]
        assert set(notice) == {"id", "starts_at", "remind_at", "join_at", "ends_at"}
        assert notice["id"] == slot
        assert notice["remind_at"].replace("Z", "+00:00") == (start - timedelta(minutes=10)).isoformat()
    assert (await client.get(BASE + "/reminders", headers=other)).json()["items"] == []
    later = await publish(client, viewer, start + timedelta(minutes=30))
    await reserve(client, elder, later, replaces=slot)
    [moved] = (await client.get(DOC + "/reminders", headers=viewer)).json()["items"]
    assert moved["id"] == later
    await client.delete(f"{DOC}/{later}?booked=true", headers=viewer)
    assert (await client.get(BASE + "/reminders", headers=elder)).json()["items"] == []


async def test_summary_needs_two_connected_seats_leave_and_approval(client):
    elder, _, carer, viewer, _, slot = await setup(client)
    url = f"{DOC}/{slot}/summary"
    assert (await client.post(url, headers=viewer, json=BODY)).status_code == 404
    e, _ = await connected(client, elder, viewer, slot)
    assert (await client.post(url, headers=viewer, json=BODY)).status_code == 409
    await signal(client, e, "leave")
    [pending] = (await client.get(REVIEW, headers=viewer)).json()["items"]
    assert pending["id"] == slot and pending["summary"] is None
    assert (await client.get(NOTES, headers=elder)).json()["items"] == []
    for change in (
        dict(approve=False),
        dict(discussion=" "),
        dict(follow_up="a" * 801),
        dict(raw="sdp"),
    ):
        assert (await client.post(url, headers=viewer, json=BODY | change)).status_code == 422
    for actor in (carer, elder):
        assert (await client.post(url, headers=actor, json=BODY)).status_code == 401
    other = await doctor(client, "+919000000008")
    assert (await client.post(url, headers=other, json=BODY)).status_code == 404
    assert (await client.get(NOTES, headers=carer)).status_code == 403
    assert (await client.get(REVIEW, headers=other)).json()["items"] == []
    for _ in range(2):
        assert (await client.post(url, headers=viewer, json=BODY)).is_success
    assert (
        await client.post(url, headers=viewer, json=BODY | dict(discussion="new"))
    ).status_code == 409
    [shared] = (await client.get(NOTES, headers=elder)).json()["items"]
    assert shared["summary"]["discussion"] == BODY["discussion"]
    assert shared["summary"]["follow_up"] == BODY["follow_up"]
    assert (await ticket(client, elder, slot)).status_code == 404
    assert (await client.delete(f"{BASE}/{slot}", headers=elder)).status_code == 409
    for path, actor in [(BASE, elder), (DOC, viewer)]:
        assert (await client.get(path + "/reminders", headers=actor)).json()["items"] == []
        response = await client.get(path, headers=actor)
        [item] = response.json()["items"]
        assert item["status"] == "ENDED" and not item["can_join"]
        assert BODY["discussion"] not in response.text
    other_elder, _ = await profile(client, 4)
    assert (await client.get(NOTES, headers=other_elder)).json()["items"] == []
    delete = f"{BASE}/{slot}/summary"
    assert (await client.delete(delete, headers=other_elder)).status_code == 404
    assert (await client.delete(delete, headers=elder)).is_success
    assert (await client.get(NOTES, headers=elder)).json()["items"] == []
    assert (await client.get(REVIEW, headers=viewer)).json()["items"] == []
    assert (await client.post(url, headers=viewer, json=BODY)).status_code == 404
    async with Session() as db:
        erased = await db.get(VisitRecord, UUID(slot))
        assert erased.removed_at and erased.discussion is None and erased.follow_up is None


@pytest.mark.parametrize("event", ["cancel", "expired", "revoked"])
async def test_ineligible_summary(client, event):
    elder, _, _, viewer, _, slot = await setup(client)
    e, _ = await connected(client, elder, viewer, slot)
    await signal(client, e, "leave")
    if event == "cancel":
        assert (await client.delete(f"{BASE}/{slot}", headers=elder)).is_success
    else:
        async with Session() as db:
            if event == "expired":
                await db.execute(update(VisitRecord).values(connected_at=utcnow() - timedelta(days=8)))
            else:
                await db.execute(
                    update(DoctorCredential).filter_by(phone=PHONE).values(status="REVOKED")
                )
            await db.commit()
    assert (await client.get(REVIEW, headers=viewer)).json()["items"] == []
    assert (await client.post(f"{DOC}/{slot}/summary", headers=viewer, json=BODY)).status_code == 404


def test_relay_validation():
    for options in (
        dict(video_turn_fallback="turns:relay.example:443?transport=tcp"),
        dict(video_turn_url="turn:relay.example:90000", video_turn_secret="test"),
        dict(video_turn_url="turns:relay.example:443"),
    ):
        with pytest.raises(ValueError):
            Settings(_env_file=None, **options)


async def test_relay_routes_share_only_ephemeral_auth(client, monkeypatch):
    from pydantic import SecretStr

    from app.api.v1 import video

    elder, _, _, _, _, slot = await setup(client)
    assert (await reserve(client, elder, slot)).is_success
    monkeypatch.setattr(video.settings, "video_turn_url", "turn:relay.example.org:3478?transport=udp")
    monkeypatch.setattr(
        video.settings, "video_turn_fallback", "turns:relay.example.org:5349?transport=tcp"
    )
    monkeypatch.setattr(video.settings, "video_turn_secret", SecretStr("local-only-test-credential"))
    key = (await ticket(client, elder, slot)).json()["ticket"]
    response = await client.post("video/connect", headers={"Authorization": "Bearer " + key})
    one, two = response.json()["ice"]
    assert one["urls"].endswith("udp") and two["urls"].endswith("tcp")
    assert one["credential"] == two["credential"] and "local-only-test-credential" not in response.text
    await signal(client, {"Authorization": "Bearer " + response.json()["session"]}, "leave")


@pytest.mark.skipif(is_sqlite, reason="Requires row locks")
async def test_concurrent_summary(client):
    elder, _, _, viewer, _, slot = await setup(client)
    e, _ = await connected(client, elder, viewer, slot)
    await signal(client, e, "leave")
    responses = await asyncio.gather(
        *(
            client.post(f"{DOC}/{slot}/summary", headers=viewer, json=BODY | dict(discussion=value))
            for value in ("A", "B")
        )
    )
    assert sorted(r.status_code for r in responses) == [200, 409]
