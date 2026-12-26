import asyncio
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select, update

from app.core import firebase
from app.core.config import IST, settings, utcnow
from app.core.db import Session, is_sqlite
from app.core.notifications import drain
from app.models.tables import CareLink, DoseLog, ScheduleAuditLog
from app.workers.escalation_check import check


async def profile(client, index=0, role="ELDER"):
    phone = f"+9199990000{index:02}"
    response = await client.post("auth/verify-otp", json={"phone_number": phone, "otp": "123456"})
    assert response.status_code == 200, response.text
    headers = {"Authorization": "Bearer " + response.json()["access_token"]}
    response = await client.post(
        "profiles/setup",
        headers=headers,
        json={
            "role": role,
            "full_name": f"Test {index}",
            "age": 60,
            "preferred_language": "te-IN",
            "health_conditions": [],
        },
    )
    assert response.status_code == 200, response.text
    return headers, response.json()["user"]


async def family(client):
    elder, user = await profile(client)
    carer, care_user = await profile(client, 1, "CARETAKER")
    result = await client.post(
        "care-links/join",
        headers=carer,
        json={"invite_code": user["invite_code"], "relationship": "Son"},
    )
    assert result.status_code == 200, result.text
    return elder, user, carer, care_user, result.json()


def medicine(user, when):
    return dict(
        id=str(uuid4()),
        elder_id=user["id"],
        name="Sample med",
        dosage="1 tablet",
        food_instruction="WITH_FOOD",
        reminder_times=[when.strftime("%H:%M")],
        client_updated_at=(when - timedelta(minutes=1)).isoformat(),
    )


def taken(med, when):
    return dict(
        id=str(uuid4()),
        elder_id=med["elder_id"],
        medication_id=med["id"],
        scheduled_date=when.date().isoformat(),
        scheduled_time=when.strftime("%H:%M"),
        client_updated_at=when.isoformat(),
        status="TAKEN",
        taken_at=when.isoformat(),
    )


def earlier():
    return (utcnow().astimezone(IST) - timedelta(minutes=60)).replace(second=0, microsecond=0)


async def test_login_profile_otp_and_roles(client, monkeypatch):
    assert (await client.get("profiles/me")).status_code == 401
    credentials = dict(phone_number="+919999000000", otp="111111")
    assert (await client.post("auth/verify-otp", json=credentials)).status_code == 401
    elder, user = await profile(client)
    assert len(user["invite_code"]) == 6 and user["health_conditions"] == []
    assert (
        await client.post("profiles/setup", headers=elder, json={"full_name": "A", "role": "CARETAKER"})
    ).status_code == 409
    credentials["otp"] = "123456"
    existing = (await client.post("auth/verify-otp", json=credentials)).json()
    assert existing["is_new_user"] is False and existing["user"] == user
    monkeypatch.setattr(settings, "dev_otp", None)
    assert (await client.post("auth/verify-otp", json=credentials)).status_code == 503


async def test_invite_rotation_scope_and_preferences(client):
    elder, user, carer, _, link = await family(client)
    assert (
        "invite_code" not in link["elder_profile"] and "health_conditions" not in link["elder_profile"]
    )
    invite = {"invite_code": user["invite_code"], "relationship": "Son"}
    assert (await client.post("care-links/join", headers=carer, json=invite)).json() == link
    new = (await client.post("profiles/rotate-invite", headers=elder)).json()["user"]
    assert new["invite_code"] != user["invite_code"]
    other, _ = await profile(client, 2, "CARETAKER")
    assert (await client.post("care-links/join", headers=other, json=invite)).status_code == 404
    assert (await client.get(f"elders/{user['id']}/today", headers=other)).status_code == 403
    prefs = dict(quiet_hours_start="21:00", quiet_hours_end="06:00", notify_missed_dose=False)
    route = f"care-links/{link['link_id']}"
    assert (await client.patch(route, headers=other, json=prefs)).status_code == 404
    assert (await client.patch(route, headers=carer, json=prefs)).json() == {**link, **prefs}
    assert (await client.get("care-links", headers=carer)).json()["links"] == [{**link, **prefs}]


async def test_limit_and_throttle(client):
    carer, _ = await profile(client, 20, "CARETAKER")
    for index in range(6):
        _, user = await profile(client, index)
        invite = {"invite_code": user["invite_code"], "relationship": "Son"}
        result = await client.post("care-links/join", headers=carer, json=invite)
        assert result.status_code == (409 if index == 5 else 200)
    assert len((await client.get("care-links", headers=carer)).json()["links"]) == 5
    for _ in range(5):
        result = await client.post("care-links/join", headers=carer, json=invite)
    assert result.status_code == 429


async def test_sync_retry_last_write_and_terminal_taken(client):
    elder, user, carer, _, _ = await family(client)
    when = earlier()
    med = medicine(user, when)
    dose = taken(med, when)
    batch = {"medications": [med], "dose_logs": [dose]}
    for _ in range(2):
        response = await client.post("sync/batch", headers=elder, json=batch)
        assert response.status_code == 200, response.text
        assert response.json()["synced_dose_log_ids"] == [dose["id"]]
    update_med = {**med, "name": "Edited", "client_updated_at": when.isoformat()}
    await client.post("sync/batch", headers=carer, json={"medications": [update_med]})
    retry = {
        **dose,
        "id": str(uuid4()),
        "status": "SNOOZED",
        "snooze_count": 1,
        "taken_at": None,
        "client_updated_at": (when + timedelta(minutes=1)).isoformat(),
    }
    response = await client.post(
        "sync/batch", headers=elder, json={"medications": [med], "dose_logs": [retry]}
    )
    result = response.json()["server_updates"]
    assert result["medications"][0]["name"] == "Edited"
    assert len(result["dose_logs"]) == 1 and result["dose_logs"][0]["status"] == "TAKEN"
    async with Session() as db:
        assert await db.scalar(select(func.count()).select_from(DoseLog)) == 1
        assert await db.scalar(select(func.count()).select_from(ScheduleAuditLog)) == 2
    today = (await client.get(f"elders/{user['id']}/today?date={when.date()}", headers=carer)).json()
    assert today["adherence_pct"] == 100 and today["doses"][0]["time"] == when.strftime("%H:%M")
    assert (await client.post("sync/batch", headers=carer, json=batch)).status_code == 403


async def test_cannot_cross_profiles_or_edit_readonly(client):
    elder, user, carer, _, _ = await family(client)
    other, outsider = await profile(client, 3)
    med = medicine(user, earlier())
    batch = {"medications": [med]}
    assert (await client.post("sync/batch", headers=carer, json=batch)).status_code == 200
    assert (await client.post("sync/batch", headers=other, json=batch)).status_code == 403
    assert (
        await client.post(
            "sync/batch", headers=other, json={"medications": [{**med, "elder_id": outsider["id"]}]}
        )
    ).status_code == 409
    assert (await client.post("sync/batch", headers=other, json={})).json()["server_updates"][
        "medications"
    ] == []
    async with Session() as db, db.begin():
        await db.execute(update(CareLink).values(can_edit_schedule=False))
    assert (await client.post("sync/batch", headers=carer, json=batch)).status_code == 403


async def test_escalate_once_and_late_offline_taken(client, monkeypatch):
    elder, user, carer, care_user, _ = await family(client)
    when = earlier()
    med = medicine(user, when)
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert await check(when + timedelta(minutes=4, seconds=59)) == 0
    assert await check(when + timedelta(minutes=5)) == 1
    assert await check(when + timedelta(minutes=6)) == 0
    alerts = (await client.get("alerts", headers=carer)).json()["alerts"]
    assert len(alerts) == 1 and alerts[0]["med_name"] == med["name"]
    calls = []

    async def send(token, payload):
        calls.append(payload)
        return True

    monkeypatch.setattr(firebase, "push", send)
    await client.post("profiles/device", headers=carer, json={"fcm_token": "local-only-token"})
    await drain()
    await drain()
    assert len(calls) == 1 and calls[0]["type"] == "MISSED_DOSE"
    assert (
        calls[0]["recipient_id"] == care_user["id"] and calls[0]["phone_number"] == user["phone_number"]
    )
    result = await client.post("sync/batch", headers=elder, json={"dose_logs": [taken(med, when)]})
    logs = result.json()["server_updates"]["dose_logs"]
    assert len(logs) == 1 and logs[0]["status"] == "TAKEN"


async def test_midnight_snooze_and_opt_out(client):
    elder, user, carer, _, link = await family(client)
    when = earlier().replace(hour=23, minute=59) - timedelta(days=1)
    med = medicine(user, when)
    log = {**taken(med, when), "status": "SNOOZED", "taken_at": None, "snooze_count": 3}
    result = await client.post(
        "sync/batch", headers=elder, json={"medications": [med], "dose_logs": [log]}
    )
    assert result.status_code == 200
    await client.patch(
        f"care-links/{link['link_id']}", headers=carer, json={"notify_missed_dose": False}
    )
    assert await check(when + timedelta(minutes=9)) == 0
    assert await check(when + timedelta(minutes=10)) == 1
    assert not (await client.get("alerts", headers=carer)).json()["alerts"]
    log["snooze_count"] = 4
    assert (
        await client.post("sync/batch", headers=elder, json={"dose_logs": [log]})
    ).status_code == 422


async def test_nudge_and_archive(client):
    elder, user, carer, _, _ = await family(client)
    when = utcnow().astimezone(IST).replace(second=0, microsecond=0)
    med = medicine(user, when)
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    route = f"elders/{user['id']}/nudge"
    nudge = {"medication_id": med["id"], "scheduled_time": when.strftime("%H:%M")}
    assert (await client.post(route, headers=carer, json=nudge)).json()["status"] == "NUDGE_QUEUED"
    await client.post("sync/batch", headers=elder, json={"dose_logs": [taken(med, when)]})
    assert (await client.post(route, headers=carer, json=nudge)).status_code == 409
    await client.post(
        "sync/batch",
        headers=carer,
        json={"medications": [{**med, "is_active": False, "client_updated_at": utcnow().isoformat()}]},
    )
    assert not (await client.get(f"elders/{user['id']}/today", headers=carer)).json()["doses"]
    assert (await client.post(route, headers=carer, json=nudge)).status_code == 404


async def test_edit_and_revoke_permission(client):
    elder, user, carer, _, link = await family(client)
    route = f"care-links/{link['link_id']}"
    listed = (await client.get("care-links/caretakers", headers=elder)).json()["caretakers"]
    assert len(listed) == 1 and listed[0]["can_edit_schedule"]
    data = {"can_edit_schedule": False}
    assert (await client.patch(route + "/permissions", headers=carer, json=data)).status_code == 404
    assert (await client.patch(route + "/permissions", headers=elder, json=data)).json() == data
    batch = {"medications": [medicine(user, earlier())]}
    assert (await client.post("sync/batch", headers=carer, json=batch)).status_code == 403
    assert (await client.get(f"elders/{user['id']}/today", headers=carer)).status_code == 200
    assert (await client.delete(route, headers=carer)).status_code == 404
    rotated = (await client.delete(route, headers=elder)).json()["user"]
    assert rotated["invite_code"] != user["invite_code"]
    assert (await client.get(f"elders/{user['id']}/today", headers=carer)).status_code == 403
    assert (await client.get("care-links", headers=carer)).json() == {"links": []}


async def test_weekdays_and_no_past_alert_on_creation(client):
    elder, user = await profile(client)
    when = earlier().replace(hour=10, minute=0) - timedelta(days=1)
    med = {
        **medicine(user, when),
        "frequency_type": "SPECIFIC_DAYS",
        "days_of_week": [when.isoweekday() % 7],
        "reminder_times": ["08:00", "10:00"],
    }
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert await check(when + timedelta(minutes=4)) == 0
    route = f"elders/{user['id']}/today?date="
    on_day = (await client.get(route + when.date().isoformat(), headers=elder)).json()["doses"]
    assert [s["time"] for s in on_day] == ["10:00"]
    tomorrow = (when + timedelta(days=1)).date().isoformat()
    assert not (await client.get(route + tomorrow, headers=elder)).json()["doses"]
    next_week = (when + timedelta(days=7)).date().isoformat()
    assert len((await client.get(route + next_week, headers=elder)).json()["doses"]) == 2


async def test_invalid_records_and_atomic_rollback(client):
    elder, user = await profile(client)
    when = earlier()
    med = medicine(user, when)
    for times in ([], ["10:60"], ["08:00", "08:00"], ["01:00", "02:00", "03:00", "04:00", "05:00"]):
        result = await client.post(
            "sync/batch", headers=elder, json={"medications": [{**med, "reminder_times": times}]}
        )
        assert result.status_code == 422
    dose = {**taken(med, when), "medication_id": str(uuid4())}
    result = await client.post(
        "sync/batch", headers=elder, json={"medications": [med], "dose_logs": [dose]}
    )
    assert result.status_code == 409
    assert not (await client.post("sync/batch", headers=elder, json={})).json()["server_updates"][
        "medications"
    ]


async def test_snooze_arriving_after_worker(client):
    elder, user, carer, _, _ = await family(client)
    when = (utcnow().astimezone(IST) - timedelta(minutes=6)).replace(second=0, microsecond=0)
    med = medicine(user, when)
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert await check() == 1
    snooze = {**taken(med, when), "status": "SNOOZED", "snooze_count": 1, "taken_at": None}
    result = await client.post("sync/batch", headers=elder, json={"dose_logs": [snooze]})
    assert result.json()["server_updates"]["dose_logs"][0]["status"] == "SNOOZED"
    assert await check(when + timedelta(minutes=10)) == 0
    assert len((await client.get("alerts", headers=carer)).json()["alerts"]) == 1


async def test_validation_errors_and_expiry(client, monkeypatch):
    from app.core import auth

    credentials = {"phone_number": "+919999000000", "otp": "invalid-value"}
    response = await client.post("auth/verify-otp", json=credentials)
    assert response.status_code == 422 and credentials["otp"] not in response.text
    monkeypatch.setattr(auth, "utcnow", lambda: utcnow() - timedelta(days=10))
    token = auth.issue_token(credentials["phone_number"])
    assert (
        await client.get("profiles/me", headers={"Authorization": "Bearer " + token})
    ).status_code == 401


async def test_device_transfer_and_contact_validation(client):
    elder, user, carer, _, _ = await family(client)
    from app.models.tables import User

    contact = {
        "role": "ELDER",
        "full_name": user["full_name"],
        "emergency_contact": user["phone_number"],
    }
    assert (await client.post("profiles/setup", headers=elder, json=contact)).status_code == 422
    contact["emergency_contact"] = "+919999000099"
    updated = (await client.post("profiles/setup", headers=elder, json=contact)).json()["user"]
    assert updated["emergency_contact"] == contact["emergency_contact"]
    assert updated["preferred_language"] == "te-IN" and updated["invite_code"] == user["invite_code"]
    for account in (elder, carer):
        result = await client.post(
            "profiles/device", headers=account, json={"fcm_token": "device-token-test"}
        )
        assert result.status_code == 200
    async with Session() as db:
        owners = (await db.scalars(select(User.role).filter_by(fcm_token="device-token-test"))).all()
        assert owners == ["CARETAKER"]


async def test_web_preflight_and_health(client):
    expected = "http://127.0.0.1:8081"
    result = await client.options(
        "sync/batch",
        headers={
            "Origin": expected,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization,Content-Type",
        },
    )
    assert result.status_code == 200 and result.headers["access-control-allow-origin"] == expected
    health = await client.get("http://test/health", headers={"Origin": "https://outside.invalid"})
    assert health.json() == {"status": "ok"} and "access-control-allow-origin" not in health.headers
    assert health.headers["Cache-Control"] == "no-store"


async def test_nudge_delivery_ack_and_revocation(client):
    elder, user, carer, _, link = await family(client)
    now = utcnow().astimezone(IST).replace(second=0, microsecond=0)
    med = medicine(user, now)
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    route = f"elders/{user['id']}/nudge"
    nudge = {"medication_id": med["id"], "scheduled_time": now.strftime("%H:%M")}

    async def nudges(headers):
        events = (await client.get("inbox", headers=headers)).json()["events"]
        return [e for e in events if e["type"] == "NUDGE"]

    assert (await client.get("inbox")).status_code == 401
    await client.post(route, headers=carer, json=nudge)
    [event] = await nudges(elder)
    assert event["med_name"] == med["name"] and not await nudges(carer)
    ack = f"inbox/{event['event_id']}/ack"
    await client.post(ack, headers=carer)
    assert await nudges(elder) == [event]
    for _ in range(2):
        assert (await client.post(ack, headers=elder)).status_code == 200
    assert not await nudges(elder)
    await client.post(route, headers=carer, json=nudge)
    assert len(await nudges(elder)) == 1
    await client.delete(f"care-links/{link['link_id']}", headers=elder)
    assert not await nudges(elder)


async def test_foreground_alert_clears_on_confirmation(client):
    elder, user, carer, _, _ = await family(client)
    when = earlier()
    med = medicine(user, when)
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert await check(when + timedelta(minutes=4, seconds=59)) == 0
    assert not (await client.get("inbox", headers=carer)).json()["events"]
    assert await check(when + timedelta(minutes=5)) == 1
    [alert] = (await client.get("inbox", headers=carer)).json()["events"]
    assert alert["type"] == "MISSED_DOSE"
    assert alert["phone_number"] == user["phone_number"]
    await client.post("sync/batch", headers=elder, json={"dose_logs": [taken(med, when)]})
    assert not (await client.get("inbox", headers=carer)).json()["events"]
    assert len((await client.get("alerts", headers=carer)).json()["alerts"]) == 1


async def test_fcm_event_access_and_client_ack(client, monkeypatch):
    elder, user, carer, _, link = await family(client)
    when = earlier()
    med = medicine(user, when)
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    await client.post("profiles/device", headers=carer, json={"fcm_token": "care-device-token"})
    sent = []

    async def send(token, payload):
        assert token == "care-device-token"
        sent.append(payload["event_id"])
        return True

    monkeypatch.setattr(firebase, "push", send)
    assert await check() == 1
    await drain()
    await drain()
    assert len(sent) == 1
    path = "inbox/" + sent[0]
    assert (await client.get(path, headers=elder)).status_code == 404
    event = (await client.get(path, headers=carer)).json()
    assert event["med_name"] == med["name"] and "_accepted" not in event
    await client.post(path + "/ack", headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 200
    await client.delete("care-links/" + link["link_id"], headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 404
    await client.post(path + "/ack", headers=carer)
    assert (await client.get(path, headers=carer)).status_code == 404


async def test_expired_push_token_does_not_lose_pending_notice(client, monkeypatch):
    elder, user, carer, _, _ = await family(client)
    await client.post("profiles/device", headers=carer, json={"fcm_token": "expired-token"})
    await client.post("sync/batch", headers=elder, json={"medications": [medicine(user, earlier())]})
    await check()
    calls = []

    async def send(token, payload):
        calls.append(token)
        if token == "expired-token":
            raise firebase.ExpiredDevice
        return True

    monkeypatch.setattr(firebase, "push", send)
    await drain()
    await drain()
    assert calls == ["expired-token"]
    await client.post("profiles/device", headers=carer, json={"fcm_token": "new-device-token"})
    await drain()
    assert calls == ["expired-token", "new-device-token"]
    [event] = (await client.get("inbox", headers=carer)).json()["events"]
    path = "inbox/" + event["event_id"]
    assert (await client.post(path + "/ack", headers=carer)).status_code == 200
    assert (await client.get(path, headers=carer)).status_code == 404


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_competing_care_links_respect_capacity(client):
    carer, _ = await profile(client, 14, "CARETAKER")
    elders = [(await profile(client, i))[1] for i in range(6)]

    async def join(user):
        result = await client.post(
            "care-links/join",
            headers=carer,
            json={"invite_code": user["invite_code"], "relationship": "Child"},
        )
        return result.status_code

    assert sorted(await asyncio.gather(*(join(user) for user in elders))) == [200] * 5 + [409]
    links = (await client.get("care-links", headers=carer)).json()["links"]
    assert len({link["link_id"] for link in links}) == 5


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_simultaneous_replays_and_workers(client):
    elder, user, carer, _, _ = await family(client)
    when = earlier()
    med = medicine(user, when)

    async def sync(batch):
        result = await client.post("sync/batch", headers=elder, json=batch)
        assert result.status_code == 200, result.text

    await asyncio.gather(*(sync({"medications": [med]}) for _ in range(3)))
    assert sum(await asyncio.gather(*(check() for _ in range(3)))) == 1
    assert len((await client.get("alerts", headers=carer)).json()["alerts"]) == 1
    await asyncio.gather(*(sync({"dose_logs": [taken(med, when)]}) for _ in range(3)), check())
    async with Session() as db:
        assert await db.scalar(select(func.count()).select_from(ScheduleAuditLog)) == 1
        assert list(await db.scalars(select(DoseLog.status))) == ["TAKEN"]
    assert not (await client.get("inbox", headers=carer)).json()["events"]


async def test_sos_is_scoped_idempotent_and_separates_display_from_human_ack(client):
    elder, _, carer, _, link = await family(client)
    stranger, _ = await profile(client, 2, "CARETAKER")
    assert (await client.post("sos", headers=carer, json={})).status_code == 403
    assert (
        await client.post("sos", headers=elder, json={"location": {"latitude": 92, "longitude": 0}})
    ).status_code == 422
    body = {"location": {"latitude": 18.123456, "longitude": 78.012345}}
    response = await client.post("sos", headers=elder, json=body)
    request = response.json()["requests"][0]
    assert request["shared"] and not request["seen"] and request["recipients"] == 1
    assert (await client.post("sos", headers=elder, json={})).json() == response.json()
    assert (await client.get("sos", headers=stranger)).json()["requests"] == []
    path = "sos/" + request["id"]
    assert (await client.post(path + "/seen", headers=stranger)).status_code == 404
    assert (await client.delete(path, headers=carer)).status_code == 403
    events = (await client.get("inbox", headers=carer)).json()["events"]
    assert len(events) == 1 and events[0]["type"] == "SOS"
    assert "location" not in events[0] and "phone_number" not in events[0]
    event = "inbox/" + events[0]["event_id"]
    await client.post(event + "/ack", headers=carer)
    assert (await client.get(event, headers=carer)).status_code == 404
    assert not (await client.get("sos", headers=elder)).json()["requests"][0]["seen"]
    family_view = (await client.get("sos", headers=carer)).json()["requests"][0]
    assert family_view["location"] == {"latitude": 18.1235, "longitude": 78.0123}
    assert (await client.post(path + "/seen", headers=carer)).status_code == 200
    assert (await client.get("sos", headers=elder)).json()["requests"][0]["seen"]
    await client.delete(path, headers=elder)
    assert not (await client.get("sos", headers=carer)).json()["requests"]


async def test_sos_without_location_revocation_and_expiry(client):
    from app.models.tables import PushJob

    elder, _, carer, _, link = await family(client)
    request = (await client.post("sos", headers=elder, json={})).json()["requests"][0]
    assert request["shared"] is False
    assert (await client.get("sos", headers=carer)).json()["requests"][0]["location"] is None
    async with Session() as db, db.begin():
        await db.execute(update(PushJob).values(expires_at=utcnow() - timedelta(minutes=1)))
    assert not (await client.get("sos", headers=carer)).json()["requests"]
    await client.post("sos", headers=elder, json={})
    event = (await client.get("inbox", headers=carer)).json()["events"][0]
    await client.delete("care-links/" + link["link_id"], headers=elder)
    assert (await client.get("inbox/" + event["event_id"], headers=carer)).status_code == 404
    assert not (await client.get("sos", headers=carer)).json()["requests"]
    assert (await client.post("sos", headers=elder, json={})).status_code == 409
