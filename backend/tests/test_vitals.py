from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import update
from test_api import earlier, family, medicine, profile, taken

from app.api.v1.credentials import Credential, decide
from app.core.config import utcnow
from app.core.db import Session
from app.models.tables import DoctorShare

application = {"full_name": "Sample Doctor", "council": "Test Council", "registration": "XYZ/25"}


async def doctor(client, phone, verify=False):
    result = await client.post(
        "auth/verify-otp", json={"phone_number": phone, "otp": "123456", "doctor_view": True}
    )
    assert result.json()["user"] is None
    headers = {"Authorization": "Bearer " + result.json()["access_token"]}
    if verify:
        key = (await client.post("doctor/credential", headers=headers, json=application)).json()["id"]
        await approve(key)
    return headers


async def approve(key):
    async with Session() as db:
        await decide(db, UUID(key), "approve", "test", "test register", utcnow() + timedelta(days=10))


async def test_personal_readings_atomic_validation_and_delete(client):
    elder, _, carer, _, _ = await family(client)
    other, _ = await profile(client, 2)
    sample = {"kind": "BP", "value": 120, "diastolic": 80, "measured_at": utcnow().isoformat()}
    for bad in [
        {"diastolic": 150},
        {"kind": "PULSE"},
        {"value": -1},
        {"value": True},
        {"measured_at": (utcnow() + timedelta(days=1)).isoformat()},
    ]:
        assert (
            await client.post("vitals", headers=elder, json=[sample, {**sample, **bad}])
        ).status_code == 422
    assert not (await client.get("vitals", headers=elder)).json()["readings"]
    assert (await client.post("vitals", headers=elder, json=[sample])).is_success
    assert (await client.post("vitals", headers=elder, json=[sample])).status_code == 409
    assert (await client.get("vitals", headers=carer)).status_code == 403
    assert (await client.post("vitals", headers=carer, json=[sample])).status_code == 403
    [row] = (await client.get("vitals", headers=elder)).json()["readings"]
    path = "vitals/" + row["id"]
    await client.delete(path, headers=other)
    assert len((await client.get("vitals", headers=elder)).json()["readings"]) == 1
    await client.delete(path, headers=elder)
    assert not (await client.get("vitals", headers=elder)).json()["readings"]


async def test_explicit_consent_isolated_phone_scope_and_revoke(client):
    elder, user, carer, _, _ = await family(client)
    when = earlier()
    med = medicine(user, when)
    await client.post(
        "sync/batch", headers=elder, json={"medications": [med], "dose_logs": [taken(med, when)]}
    )
    await client.post("vitals", headers=elder, json=[{"kind": "PULSE", "value": 72}])
    phone = "+919000000009"
    viewer = await doctor(client, phone, True)
    stranger = await doctor(client, "+919000000008")
    assert (await client.get("doctor/shares", headers=carer)).status_code == 401
    assert (await client.get("vitals", headers=viewer)).status_code == 401
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    info = (
        await client.post("doctor/preview", headers=elder, json={"phone": phone, "code": code})
    ).json()
    assert info["full_name"] == application["full_name"]
    consent = {
        "phone": phone,
        "code": code,
        "approve": True,
        "include_doses": True,
        "credential_id": info["id"],
    }
    assert (
        await client.post("doctor/consent", headers=elder, json={**consent, "approve": False})
    ).status_code == 422
    assert (await client.post("doctor/consent", headers=carer, json=consent)).status_code == 403
    assert (
        await client.post("doctor/consent", headers=elder, json={**consent, "phone": "+919000000008"})
    ).status_code == 404
    assert not (await client.get("doctor/shares", headers=viewer)).json()["shares"]
    approved = (await client.post("doctor/consent", headers=elder, json=consent)).json()
    path = "doctor/shares/" + approved["id"]
    assert (await client.post("doctor/consent", headers=elder, json=consent)).status_code == 404
    assert (await client.get(path, headers=stranger)).status_code == 404
    result = await client.get(path, headers=viewer)
    assert result.headers["cache-control"] == "no-store"
    assert result.json()["doses"][0]["name"] == med["name"] and user["phone_number"] not in result.text
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    new = (
        await client.post(
            "doctor/consent", headers=elder, json={**consent, "code": code, "include_doses": False}
        )
    ).json()
    assert (await client.get(path, headers=viewer)).status_code == 404
    path = "doctor/shares/" + new["id"]
    data = (await client.get(path, headers=viewer)).json()
    assert data["doses"] is None and data["readings"][0]["value"] == 72
    await client.delete("doctor/consent/" + new["id"], headers=elder)
    assert (await client.get(path, headers=viewer)).status_code == 404
    assert not (await client.get("doctor/shares", headers=viewer)).json()["shares"]


async def test_expiry_blocks_invites_and_reports(client):
    elder, _ = await profile(client)
    phone = "+919000000009"
    viewer = await doctor(client, phone, True)
    key = (await client.get("doctor/credential", headers=viewer)).json()["id"]

    async def expire():
        async with Session() as db, db.begin():
            await db.execute(update(DoctorShare).values(expires_at=utcnow() - timedelta(seconds=1)))

    async def grant():
        return await client.post(
            "doctor/consent",
            headers=elder,
            json={
                "phone": phone,
                "code": code,
                "approve": True,
                "credential_id": key,
                "allow_pdf": True,
            },
        )

    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    await expire()
    assert (await grant()).status_code == 404
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    path = "doctor/shares/" + (await grant()).json()["id"]
    await expire()
    assert (await client.get(path + "/report.pdf", headers=viewer)).status_code == 404
    assert (await client.get(path, headers=viewer)).status_code == 404


async def test_operator_review_and_registration_uniqueness(client):
    phone = "+919000000009"
    viewer = await doctor(client, phone)
    other = await doctor(client, "+919000000008")
    route = "doctor/credential"
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    assert (
        await client.post(route, headers=viewer, json={**application, "status": "VERIFIED"})
    ).status_code == 422
    pending = (await client.post(route, headers=viewer, json=application)).json()
    assert pending["status"] == "PENDING"
    assert (await client.post(route, headers=viewer, json=application)).status_code == 409
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    async with Session() as db:
        await decide(db, UUID(pending["id"]), "reject", "test")
    assert (await client.get(route, headers=viewer)).json()["status"] == "REJECTED"
    first = (await client.post(route, headers=viewer, json=application)).json()
    await approve(first["id"])
    second = (
        await client.post(route, headers=other, json={**application, "registration": "xyz/25"})
    ).json()
    with pytest.raises(ValueError, match="already verified"):
        await approve(second["id"])
    assert (await client.post("doctor/code", headers=other)).status_code == 403


async def test_legacy_grants_stay_closed_and_consent_cannot_outlast_review(client):
    elder, user = await profile(client)
    phone = "+919000000009"
    viewer = await doctor(client, phone, True)
    key = (await client.get("doctor/credential", headers=viewer)).json()["id"]
    deadline = utcnow() + timedelta(hours=1)
    async with Session() as db, db.begin():
        await db.execute(update(Credential).values(expires_at=deadline))
        old = DoctorShare(
            phone=phone, elder_id=UUID(user["id"]), approved_at=utcnow(), expires_at=deadline
        )
        db.add(old)
    assert (await client.get("doctor/shares/" + str(old.id), headers=viewer)).status_code == 404
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    grant = await client.post(
        "doctor/consent",
        headers=elder,
        json=dict(phone=phone, code=code, approve=True, credential_id=key),
    )
    async with Session() as db:
        record = await db.get(DoctorShare, UUID(grant.json()["id"]))
        assert record.expires_at == deadline


@pytest.mark.parametrize("loss", ["revoked", "expired"])
async def test_registration_loss_blocks_codes_and_active_grants(client, loss):
    elder, _ = await profile(client)
    phone = "+919000000009"
    viewer = await doctor(client, phone, True)
    key = (await client.get("doctor/credential", headers=viewer)).json()["id"]
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    body = dict(phone=phone, code=code, approve=True, credential_id=key)
    wrong = {**body, "credential_id": str(UUID(int=0))}
    assert (await client.post("doctor/consent", headers=elder, json=wrong)).status_code == 404
    grant = (await client.post("doctor/consent", headers=elder, json=body)).json()
    path = "doctor/shares/" + grant["id"]
    assert (await client.get(path, headers=viewer)).is_success
    body["code"] = (await client.post("doctor/code", headers=viewer)).json()["code"]
    async with Session() as db:
        if loss == "revoked":
            await decide(db, UUID(key), "revoke", "operator")
        else:
            await db.execute(update(Credential).values(expires_at=utcnow() - timedelta(days=1)))
            await db.commit()
    assert (await client.post("doctor/consent", headers=elder, json=body)).status_code == 404
    assert (await client.get(path, headers=viewer)).status_code == 404
    assert not (await client.get("doctor/shares", headers=viewer)).json()["shares"]
    assert not (await client.get("vitals", headers=elder)).json()["shares"]
    await doctor(client, phone, True)
    assert (await client.get(path, headers=viewer)).status_code == 404
    assert (await client.post("doctor/consent", headers=elder, json=body)).status_code == 404
