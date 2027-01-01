import asyncio
from datetime import timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import update
from test_api import family, profile
from test_doctor_activity import PHONE
from test_sharing_scope import invitation
from test_vitals import doctor

from app.core.config import utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import Consultation, DoctorCredential

ELDER = "consultations"
DOCTOR = "doctor/consultations"
MED = dict(name="Sample", dosage="Example", proposed=True)


async def start(client):
    elder, user, carer, _, _ = await family(client)
    viewer = await doctor(client, PHONE, True)
    body = await invitation(client, viewer) | dict(question="Sample question?", medicines=[MED])
    return elder, user, carer, viewer, body


async def ask(client, elder, body):
    response = await client.post(ELDER, headers=elder, json=body)
    assert response.is_success, response.text
    return response.json()["id"]


async def test_explicit_consent_single_use_and_no_implicit_grants(client):
    elder, _, carer, viewer, body = await start(client)
    for bad in [
        dict(approve=False),
        dict(approve=1),
        dict(question="   "),
        dict(question="x" * 801),
        dict(medicines=[MED] * 51),
        dict(medicines=[MED | {"elder_id": "hidden"}]),
        dict(include_doses=True),
        dict(allow_pdf=True),
    ]:
        res = await client.post(ELDER, headers=elder, json=body | bad)
        assert res.status_code == 422 and "Sample question" not in res.text
    assert (await client.post(ELDER, headers=carer, json=body)).status_code == 403
    assert (
        await client.post(ELDER, headers=elder, json=body | {"credential_id": str(uuid4())})
    ).status_code == 404
    assert not (await client.get(DOCTOR, headers=viewer)).json()["items"]
    await ask(client, elder, body | dict(medicines=[]))
    assert (await client.post(ELDER, headers=elder, json=body)).status_code == 404
    assert (await client.get("doctor/shares", headers=viewer)).json() == {
        "shares": [],
        "pending_consultations": 1,
    }
    assert not (await client.get("vitals", headers=elder)).json()["shares"]
    [item] = (await client.get(DOCTOR, headers=viewer)).json()["items"]
    assert item["medicines"] == [] and item["reply"] is None


async def test_private_exchange_exact_retry_and_removal(client):
    elder, user, carer, viewer, body = await start(client)
    item_id = await ask(client, elder, body)
    other, _ = await profile(client, 4)
    stranger = await doctor(client, "+919000000008")
    reply_url = f"{DOCTOR}/{item_id}/reply"
    assert (await client.get(ELDER, headers=carer)).status_code == 403
    assert (await client.get(ELDER, headers=viewer)).status_code == 401
    assert (await client.get(DOCTOR, headers=elder)).status_code == 401
    assert (await client.get(DOCTOR, headers=stranger)).json()["items"] == []
    assert not (await client.get(ELDER, headers=other)).json()["items"]
    assert (await client.post(reply_url, headers=stranger, json={"reply": "Other"})).status_code == 404
    assert (await client.delete(f"{ELDER}/{item_id}", headers=other)).is_success
    report = await client.get(DOCTOR, headers=viewer)
    assert report.headers["cache-control"] == "no-store"
    [row] = report.json()["items"]
    assert row["name"] == user["full_name"] and row["medicines"] == [MED]
    assert not any(
        s in report.text for s in (user["phone_number"], "vitals", "doses", body["code"], "elder_id")
    )
    assert (await client.post(reply_url, headers=viewer, json={"reply": "   "})).status_code == 422
    for text, status in [("Reply", 200), ("Reply", 200), ("Changed", 409)]:
        assert (
            await client.post(reply_url, headers=viewer, json={"reply": text})
        ).status_code == status
    [row] = (await client.get(ELDER, headers=elder)).json()["items"]
    assert row["reply"] == "Reply" and row["answered_at"] and row["name"] == "Sample Doctor"
    assert (await client.delete(f"{ELDER}/{item_id}", headers=elder)).is_success
    assert (await client.post(reply_url, headers=viewer, json={"reply": "Reply"})).status_code == 404
    for actor, url in [(viewer, DOCTOR), (elder, ELDER)]:
        assert not (await client.get(url, headers=actor)).json()["items"]


@pytest.mark.parametrize("change", ["expired", "revoked", "paused"])
async def test_doctor_must_still_have_access(client, change):
    elder, _, _, viewer, body = await start(client)
    key = await ask(client, elder, body)
    async with Session() as db:
        item = await db.get(Consultation, UUID(key))
        assert item.expires_at - item.created_at == timedelta(days=7)
        if change == "expired":
            item.expires_at = utcnow() - timedelta(seconds=1)
        else:
            fields = (
                dict(status="REVOKED")
                if change == "revoked"
                else dict(registry="DOCTRACE", registry_result="PAUSED")
            )
            await db.execute(update(DoctorCredential).filter_by(id=item.credential_id).values(**fields))
        await db.commit()
    assert not (await client.get(DOCTOR, headers=viewer)).json()["items"]
    assert (
        await client.post(f"{DOCTOR}/{key}/reply", headers=viewer, json={"reply": "Late"})
    ).status_code == 404
    assert len((await client.get(ELDER, headers=elder)).json()["items"]) == 1


@pytest.mark.skipif(is_sqlite, reason="Requires row locks")
async def test_concurrent_questions_and_replies(client):
    elder, _, _, viewer, body = await start(client)
    sent = await asyncio.gather(*(client.post(ELDER, headers=elder, json=body) for _ in range(2)))
    assert sorted(r.status_code for r in sent) == [200, 404]
    [item] = (await client.get(DOCTOR, headers=viewer)).json()["items"]
    url = f"{DOCTOR}/{item['id']}/reply"
    sent = await asyncio.gather(
        *(client.post(url, headers=viewer, json={"reply": r}) for r in ["A", "B"])
    )
    assert sorted(r.status_code for r in sent) == [200, 409]
