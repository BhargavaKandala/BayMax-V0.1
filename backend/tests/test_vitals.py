from datetime import timedelta

from sqlalchemy import update
from test_api import earlier, family, medicine, profile, taken

from app.core.config import utcnow
from app.core.db import Session
from app.models.tables import DoctorShare


async def doctor(client, phone):
    result = await client.post(
        "auth/verify-otp", json={"phone_number": phone, "otp": "123456", "doctor_view": True}
    )
    assert result.json()["user"] is None
    return {"Authorization": "Bearer " + result.json()["access_token"]}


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
    viewer = await doctor(client, phone)
    stranger = await doctor(client, "+919000000008")
    assert (await client.get("doctor/shares", headers=carer)).status_code == 401
    assert (await client.get("vitals", headers=viewer)).status_code == 401
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    consent = {"phone": phone, "code": code, "approve": True, "include_doses": True}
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
    viewer = await doctor(client, phone)

    async def expire():
        async with Session() as db, db.begin():
            await db.execute(update(DoctorShare).values(expires_at=utcnow() - timedelta(seconds=1)))

    async def grant():
        return await client.post(
            "doctor/consent", headers=elder, json={"phone": phone, "code": code, "approve": True}
        )

    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    await expire()
    assert (await grant()).status_code == 404
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    path = "doctor/shares/" + (await grant()).json()["id"]
    await expire()
    assert (await client.get(path, headers=viewer)).status_code == 404
