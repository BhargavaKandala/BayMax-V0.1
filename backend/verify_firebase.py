"""Verify two phone logins and a family alert locally. Never transmit an FCM message."""

import asyncio
import os
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from uuid import UUID, uuid4

HOST = "127.0.0.1:9099"
PROJECT = "demo-medsociete"
if os.environ.get("FIREBASE_AUTH_EMULATOR_HOST") != HOST:
    raise SystemExit("Run under firebase emulators:exec --only auth --project demo-medsociete")
if os.environ.get("GCLOUD_PROJECT") != PROJECT:
    raise SystemExit("Refusing any project other than demo-medsociete")

os.chdir(Path(__file__).resolve().parent)
os.environ.update(
    DOCTRACE_API_KEY="",
    DOCTOR_REGISTRY_FILE="",
    DATABASE_URL="sqlite+aiosqlite:///:memory:",
    FIREBASE_ENABLED="false",
    WORKER_ENABLED="false",
    JWT_SECRET="only-for-local-emulator-tests-" + "x" * 32,
)
os.environ.pop("DEV_OTP", None)


async def phone_proof(emulator, phone):
    route = "/identitytoolkit.googleapis.com/v1/accounts:"
    start = await emulator.post(route + "sendVerificationCode?key=demo", json={"phoneNumber": phone})
    start.raise_for_status()
    codes = await emulator.get(f"/emulator/v1/projects/{PROJECT}/verificationCodes")
    codes.raise_for_status()
    session = start.json()["sessionInfo"]
    record = next(r for r in codes.json()["verificationCodes"] if r["sessionInfo"] == session)
    code = record["code"]
    wrong = str((int(code[0]) + 1) % 10) + code[1:]
    endpoint = route + "signInWithPhoneNumber?key=demo"
    rejected = await emulator.post(endpoint, json={"sessionInfo": session, "code": wrong})
    assert rejected.status_code == 400
    proof = await emulator.post(endpoint, json={"sessionInfo": session, "code": code})
    proof.raise_for_status()
    return proof.json()


async def profile(api, login, role):
    verified = await api.post("auth/verify-otp", json=login)
    assert verified.status_code == 200, verified.status_code
    headers = {"Authorization": "Bearer " + verified.json()["access_token"]}
    result = await api.post(
        "profiles/setup",
        headers=headers,
        json={"role": role, "full_name": "Local Demo", "preferred_language": "en-IN"},
    )
    assert result.status_code == 200
    return headers, result.json()["user"]


async def family_alert(api, elder, invite, carer, send):
    joined = await api.post(
        "care-links/join", headers=carer, json={"invite_code": invite, "relationship": "Son"}
    )
    assert joined.status_code == 200
    device = await api.post(
        "profiles/device", headers=carer, json={"fcm_token": "local-only-test-device"}
    )
    assert device.status_code == 200
    response = await api.post("sos", headers=elder, json={})
    assert response.status_code == 200
    request = response.json()["requests"][0]
    assert (await api.post("sos", headers=elder, json={})).json() == response.json()
    send.assert_called_once()
    message = send.call_args.args[0]
    assert message.token == "local-only-test-device"
    assert message.android.priority == "high" and message.android.ttl == timedelta(minutes=10)
    assert message.notification is None
    event_id = str(UUID(message.data["event_id"]))
    assert message.data == {"event_id": event_id}
    [accepted] = (await api.get("alert-history", headers=carer)).json()["alerts"]
    assert accepted["id"] == event_id and accepted["delivery"] == "ACCEPTED"
    assert accepted["attempts"] == 1 and not accepted["callback"]
    path = "inbox/" + event_id
    assert (await api.get(path, headers=elder)).status_code == 404
    event = (await api.get(path, headers=carer)).json()
    assert event["type"] == "SOS" and event["event_id"] == event_id
    assert set(event) == {"event_id", "recipient_id", "type", "expires_at"}
    [active] = (await api.get("sos", headers=carer)).json()["requests"]
    assert active["id"] == request["id"]
    displayed = await api.post(path + "/ack", headers=carer)
    assert displayed.is_success
    assert not (await api.get("sos", headers=elder)).json()["requests"][0]["seen"]
    seen = await api.post("sos/" + request["id"] + "/seen", headers=carer)
    assert seen.status_code == 200
    assert (await api.get("sos", headers=elder)).json()["requests"][0]["seen"]
    history = "alert-history/" + event_id
    assert (await api.get(history + "/contact", headers=elder)).status_code == 403
    assert (await api.get(history + "/contact", headers=carer)).is_success
    saved = await api.patch(history + "/callback", headers=carer, json={"outcome": "NO_ANSWER"})
    assert saved.is_success
    result = await api.get("alert-history?view=followup", headers=carer)
    [followup] = result.json()["alerts"]
    assert followup["delivery"] == "SEEN" and followup["displayed_at"]
    assert followup["callback"] == "NO_ANSWER" and "phone_number" not in followup
    summary = await api.get(f"care-links/{joined.json()['link_id']}/weekly", headers=carer)
    report = summary.json()["current"]
    assert report["sos"] == report["unanswered"] == 1 and report["push_issues"] == 0
    assert report["adherence_pct"] is None and "phone_number" not in summary.text
    send.assert_called_once()
    print("Passed caregiver history, permissions, callbacks and weekly report checks.")


async def stock_alert(api, elder, owner, carer, send):
    from app.core.config import utcnow

    med = dict(
        id=str(uuid4()),
        elder_id=owner,
        name="Fictional inventory",
        dosage="Sample",
        reminder_times=["10:00"],
        client_updated_at=utcnow().isoformat(),
    )
    response = await api.post("sync/batch", headers=elder, json={"medications": [med]})
    response.raise_for_status()
    path = f"elders/{owner}/stock"
    [row] = (await api.get(path, headers=carer)).json()["items"]
    url = path + "/" + med["id"]
    send.reset_mock()
    saved = await api.post(
        url,
        headers=elder,
        json=dict(
            action="COUNT", remaining=3, per_dose=1, schedule_at=row["schedule_at"], revision=None
        ),
    )
    assert saved.json()["stock"]["level"] == "REFILL"
    send.assert_called_once()
    message = send.call_args.args[0]
    event = str(UUID(message.data["event_id"]))
    assert message.data == {"event_id": event} and message.notification is None
    notice = "inbox/" + event
    assert (await api.get(notice, headers=elder)).status_code == 404
    assert (await api.get(notice, headers=carer)).json()["type"] == "STOCK"
    result = await api.post(
        url,
        headers=carer,
        json=dict(
            action="REFILL",
            added=10,
            revision=saved.json()["stock"]["revision"],
            schedule_at=row["schedule_at"],
        ),
    )
    assert result.json()["stock"]["remaining"] == 13
    assert (await api.get(notice, headers=carer)).status_code == 404
    from app.api.v1.stock import pharmacies

    stock = result.json()["stock"]
    for i, shop in enumerate(sorted(pharmacies())[:3]):
        response = await api.post(
            url,
            headers=carer,
            json=dict(
                action="QUOTE",
                product="PRESCRIBED",
                quantity=10,
                paise=2000 + i,
                pharmacy_id=shop,
                schedule_at=row["schedule_at"],
                revision=stock["revision"],
            ),
        )
        response.raise_for_status()
        stock = response.json()["stock"]
    [row] = (await api.get(path, headers=elder)).json()["items"]
    best = row["stock"]["quotes"][0]
    assert best["lowest"] and best["paise"] == 2000
    for actor, action, data in [
        (elder, "PLAN", dict(pharmacy_id=best["pharmacy_id"], quantity=10, quote_id=best["id"])),
        (carer, "PLACED", {}),
        (elder, "RECEIVE", dict(added=8)),
    ]:
        if action != "PLAN":
            data["plan_id"] = stock["plans"][0]["id"]
        result = await api.post(
            url,
            headers=actor,
            json=dict(
                action=action, schedule_at=row["schedule_at"], revision=stock["revision"], **data
            ),
        )
        result.raise_for_status()
        stock = result.json()["stock"]
        assert stock["remaining"] == (21 if action == "RECEIVE" else 13)
    assert stock["plans"][0]["status"] == "RECEIVED"
    send.assert_called_once()
    print(
        "Passed private stock alert, shared prices, refill plan, receipt and stale alert suppression."
    )
    history = f"elders/{owner}/schedule-history"
    med.update(dosage="Edited example", client_updated_at=utcnow().isoformat())
    edited = await api.post("sync/batch", headers=carer, json={"medications": [med]})
    edited.raise_for_status()
    event = (await api.get(history, headers=elder)).json()["items"][0]
    assert event["role"] == "CARETAKER" and event["previous"]["dosage"] == "Sample"
    assert event["schedule"]["dosage"] == "Edited example"
    assert (await api.get(history, headers=carer)).json()["items"][0] == event
    print("Passed caregiver schedule edit and shared history with Firebase test accounts.")
    samples = [
        dict(med, id=str(uuid4()), name=name, client_updated_at=utcnow().isoformat())
        for name in ("Warfarin", "Aspirin")
    ]
    added = await api.post("sync/batch", headers=elder, json={"medications": samples})
    added.raise_for_status()
    for actor in (elder, carer):
        report = await api.get(f"elders/{owner}/interactions", headers=actor)
        assert report.json()["pairs"] == [["Warfarin", "Aspirin"]]
    print("Passed shared medication interaction check with Firebase test accounts.")


async def doctor_access(api, elder, phone, token):
    from app.api.v1.credentials import decide
    from app.core.config import utcnow
    from app.core.db import Session

    login = await api.post(
        "auth/verify-otp",
        json={"phone_number": phone, "firebase_id_token": token, "doctor_view": True},
    )
    assert login.json()["user"] is None
    viewer = {"Authorization": "Bearer " + login.json()["access_token"]}
    assert (await api.get("profiles/me", headers=viewer)).status_code == 401
    assert not (await api.get("doctor/shares", headers=viewer)).json()["shares"]
    assert (await api.post("doctor/code", headers=viewer)).status_code == 403
    application = await api.post(
        "doctor/credential",
        headers=viewer,
        json={"full_name": "Demo Doctor", "council": "Test Council", "registration": "TEST-01"},
    )
    original = application.json()["id"]
    async with Session() as db:
        await decide(db, UUID(original), "correct", "demo", field="registration")
    assert (await api.get("doctor/credential", headers=viewer)).json()[
        "correction_field"
    ] == "registration"
    replacement_request = await api.post(
        "doctor/credential",
        headers=viewer,
        json={
            "replaces": original,
            "full_name": "Demo Doctor",
            "council": "Test Council",
            "registration": "TEST-02",
        },
    )
    cid = replacement_request.json()["id"]
    assert cid != original
    history = "doctor/credential/history"
    assert (await api.get(history, headers=elder)).status_code == 401
    items = (await api.get(history, headers=viewer)).json()["items"]
    assert [i["status"] for i in items] == ["PENDING", "REPLACED"]
    assert items[-1]["correction_field"] == "registration"
    assert (await api.delete("doctor/credential/" + original, headers=viewer)).status_code == 409
    assert (await api.delete("doctor/credential/" + cid, headers=elder)).status_code == 401
    assert (await api.post("doctor/code", headers=viewer)).status_code == 403
    print("Passed reviewer correction, application history and account isolation.")
    async with Session() as db:
        await decide(db, UUID(cid), "approve", "demo", "test register", utcnow() + timedelta(days=10))
    code = (await api.post("doctor/code", headers=viewer)).json()["code"]
    await api.post(
        "vitals",
        headers=elder,
        json=[{"kind": "PULSE", "value": 72}, {"kind": "BP", "value": 120, "diastolic": 80}],
    )
    grant = await api.post(
        "doctor/consent",
        headers=elder,
        json={
            "phone": phone,
            "code": code,
            "approve": True,
            "credential_id": cid,
            "access_days": 1,
            "vital_kinds": ["PULSE"],
            "include_doses": True,
        },
    )
    key = grant.json()["id"]
    path = "doctor/shares/" + key
    report = (await api.get(path, headers=viewer)).json()
    assert report["vital_kinds"] == ["PULSE"]
    assert [r["value"] for r in report["readings"]] == [72] and report["doses"] is not None
    await api.delete("doctor/consent/" + key + "/doses", headers=elder)
    assert (await api.get(path, headers=viewer)).json()["doses"] is None
    print("Passed selected measurements and dose withdrawal with Firebase test accounts.")
    assert (await api.get(path + "/report.pdf", headers=viewer)).status_code == 404
    code = (await api.post("doctor/code", headers=viewer)).json()["code"]
    replacement = await api.post(
        "doctor/consent",
        headers=elder,
        json={"phone": phone, "code": code, "approve": True, "credential_id": cid, "allow_pdf": True},
    )
    key = replacement.json()["id"]
    assert (await api.get(path, headers=viewer)).status_code == 404
    path = "doctor/shares/" + key
    pdf = await api.get(path + "/report.pdf?days=30", headers=viewer)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")
    await api.delete("doctor/consent/" + key + "/pdf", headers=elder)
    assert not (await api.get(path, headers=viewer)).json()["allow_pdf"]
    assert (await api.get(path + "/report.pdf", headers=viewer)).status_code == 404
    await api.delete("doctor/consent/" + key, headers=elder)
    assert (await api.get(path, headers=viewer)).status_code == 404
    assert (await api.get(path + "/report.pdf", headers=viewer)).status_code == 404
    assert (await api.get("doctor/activity", headers=viewer)).status_code == 401
    activity = (await api.get("doctor/activity", headers=elder)).json()["items"]
    assert [item["event"] for item in activity[:4]] == ["REVOKED", "VIEW", "PDF_OFF", "PDF"]
    print("Passed doctor sign-in isolation, PDF consent, access history and revocation.")
    code = (await api.post("doctor/code", headers=viewer)).json()["code"]
    asked = await api.post(
        "consultations",
        headers=elder,
        json=dict(phone=phone, code=code, approve=True, credential_id=cid, question="Sample question"),
    )
    asked.raise_for_status()
    consultation = asked.json()["id"]
    inbox = (await api.get("doctor/consultations", headers=viewer)).json()["items"]
    assert inbox[0]["id"] == consultation and not inbox[0]["medicines"]
    assert not (await api.get("doctor/shares", headers=viewer)).json()["shares"]
    reply = await api.post(
        f"doctor/consultations/{consultation}/reply", headers=viewer, json={"reply": "Sample reply"}
    )
    reply.raise_for_status()
    assert (await api.get("consultations", headers=elder)).json()["items"][0]["reply"] == "Sample reply"
    await api.delete(f"consultations/{consultation}", headers=elder)
    assert not (await api.get("doctor/consultations", headers=viewer)).json()["items"]
    print("Passed private consultation, reply and removal without vitals access.")
    start = (utcnow() + timedelta(minutes=4)).replace(second=0, microsecond=0)
    slot = await api.post(
        "doctor/appointments", headers=viewer, json={"approve": True, "starts_at": start.isoformat()}
    )
    slot.raise_for_status()
    visit = "appointments/" + slot.json()["id"]
    booked = await api.post(visit + "/book", headers=elder, json={"approve": True})
    assert booked.json()["can_join"]
    seats = []
    for prefix, actor in [("", elder), ("doctor/", viewer)]:
        reminders = await api.get(prefix + "appointments/reminders", headers=actor)
        assert reminders.json()["items"][0]["id"] == slot.json()["id"]
        assert (await api.get(prefix + "appointments/summaries", headers=actor)).json()["items"] == []
        handoff = await api.post(prefix + visit + "/ticket", headers=actor)
        assert handoff.is_success
        connection = await api.post(
            "video/connect", headers={"Authorization": "Bearer " + handoff.json()["ticket"]}
        )
        seats.append({"Authorization": "Bearer " + connection.json()["session"]})
    for seat, action in [(1, "offer"), (0, "answer"), (1, "connected"), (0, "connected"), (1, "leave")]:
        data = {"action": action}
        if action in ("offer", "answer"):
            data["sdp"] = "synthetic"
        assert (await api.post("video/signal", headers=seats[seat], json=data)).is_success
    plan = {
        "discussion": "Demo",
        "approve": True,
        "review_days": 1,
        "approve_prescription": True,
        "prescription": [
            dict(
                name="Sample A",
                strength="sample",
                dose="sample",
                route="sample",
                frequency="sample",
                duration="sample",
            )
        ],
    }
    assert (await api.post("doctor/" + visit + "/summary", headers=viewer, json=plan)).is_success
    from app.core.config import IST

    day = utcnow().astimezone(IST).date()
    assert (await api.get("appointments/reminders", headers=elder)).json()["reviews"]
    previous = (await api.post("sync/batch", headers=elder, json={"include_courses": True})).json()
    reminder = {
        "line": 0,
        "approve": True,
        "starts_on": str(day),
        "through_date": str(day + timedelta(days=2)),
        "days_of_week": list(range(7)),
        "reminder_times": ["11:45"],
        "food_instruction": "ANYTIME",
        "reviewed": {
            m["id"]: m["client_updated_at"]
            for m in previous["server_updates"]["medications"]
            if m["is_active"]
        },
    }
    added = await api.post(visit + "/prescription-reminder", headers=elder, json=reminder)
    added.raise_for_status()
    assert (await api.get("appointments/prescriptions", headers=elder)).json()["items"][0][
        "imported"
    ] == [0]
    med = added.json()
    renewed = await api.post(
        f"courses/{med['id']}/renewals",
        headers=elder,
        json=dict(approve=True, days=4, version=med["client_updated_at"]),
    )
    renewed.raise_for_status()
    rid = renewed.json()["id"]
    [review] = (await api.get("doctor/renewals", headers=viewer)).json()["items"]
    assert review["id"] == rid and "taken" not in review
    decision = await api.post(
        f"doctor/renewals/{rid}/decision",
        headers=viewer,
        json=dict(decision="APPROVE", days=3, confirm=True, starts_on=str(day + timedelta(days=3))),
    )
    decision.raise_for_status()
    [before] = (await api.get("courses", headers=elder)).json()["items"]
    assert before["medicine"]["through_date"] == med["through_date"]
    applied = await api.post(
        f"renewals/{rid}/apply",
        headers=elder,
        json=dict(
            approve=True,
            through_date=decision.json()["through_date"],
            reviewed=reminder["reviewed"] | {med["id"]: med["client_updated_at"]},
        ),
    )
    applied.raise_for_status()
    assert applied.json()["through_date"] == str(day + timedelta(days=5))
    print("Passed course tracking, scoped doctor approval and elder-confirmed extension.")
    pdf = visit + "/consultation.pdf"
    assert (await api.get(pdf, headers=elder)).content.startswith(b"%PDF")
    assert (await api.get("doctor/" + pdf, headers=viewer)).status_code == 404
    assert (await api.post(visit + "/pdf-access", headers=elder, json={"allow": True})).is_success
    assert (await api.get("doctor/" + pdf, headers=viewer)).is_success
    later = await api.post(
        "doctor/appointments",
        headers=viewer,
        json={"approve": True, "starts_at": (start + timedelta(minutes=45)).isoformat()},
    )
    follow = "appointments/" + later.json()["id"]
    assert (
        await api.post(
            follow + "/book", headers=elder, json={"approve": True, "follow_up_of": slot.json()["id"]}
        )
    ).is_success
    assert not (await api.get("appointments/reminders", headers=elder)).json()["reviews"]
    assert (await api.delete(follow, headers=elder)).is_success
    assert (await api.delete(visit + "/summary", headers=elder)).is_success
    assert (await api.get(pdf, headers=elder)).status_code == 404
    assert (await api.post("doctor/" + visit + "/ticket", headers=viewer)).status_code == 404
    assert (await api.get("appointments/reminders", headers=elder)).json()["items"] == []
    print(
        "Passed booking, private prescription, approved import, PDF consent, follow-up prompts and erasure."
    )


async def check():
    import firebase_admin
    from firebase_admin import auth, messaging
    from httpx import ASGITransport, AsyncClient

    from app.core.config import settings
    from app.core.db import create_local_tables, engine
    from app.main import app

    await create_local_tables()
    # Keep the live startup guard in effect. This process has no live credentials.
    fb = firebase_admin.initialize_app(options={"projectId": PROJECT})
    settings.dev_otp = None
    settings.firebase_enabled = True
    phone = "+919000000009"
    other = "+919000000008"
    try:
        async with AsyncClient(base_url="http://" + HOST, trust_env=False) as emulator:
            result = await phone_proof(emulator, phone)
            family = await phone_proof(emulator, other)
        # Exercise the actual message builder. Only the SDK network send is replaced.
        with patch.object(messaging, "send", return_value="local-only") as send:
            async with AsyncClient(
                transport=ASGITransport(app=app), base_url="http://test/api/v1/"
            ) as api:
                login = {"phone_number": phone, "firebase_id_token": result["idToken"]}
                elder, user = await profile(api, login, "ELDER")
                carer, _ = await profile(
                    api, {"phone_number": other, "firebase_id_token": family["idToken"]}, "CARETAKER"
                )
                await family_alert(api, elder, user["invite_code"], carer, send)
                await doctor_access(api, elder, other, family["idToken"])
                send.assert_called_once()
                await stock_alert(api, elder, user["id"], carer, send)
                await reject_invalid(api, login, other, result["localId"], auth)
                print("Passed two emulator phone logins, invalid proofs and disabled account checks.")
                print(
                    "Passed simulated FCM, private SOS retrieval and separate display and seen checks."
                )
    finally:
        await engine.dispose()
        firebase_admin.delete_app(fb)


async def reject_invalid(api, login, other, uid, auth):
    for invalid in [
        {**login, "phone_number": other},
        {"phone_number": login["phone_number"], "otp": "123456"},
        {**login, "otp": "123456"},
    ]:
        assert (await api.post("auth/verify-otp", json=invalid)).status_code == 401
    await asyncio.to_thread(auth.update_user, uid, disabled=True)
    assert (await api.post("auth/verify-otp", json=login)).status_code == 401


if __name__ == "__main__":
    asyncio.run(check())
