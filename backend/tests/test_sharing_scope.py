from datetime import datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import update
from test_api import earlier, family, medicine, profile, taken
from test_doctor_activity import PHONE, entries
from test_doctor_pdf import content
from test_vitals import doctor

from app.api.v1 import vitals
from app.api.v1.credentials import Credential
from app.core.config import utcnow
from app.core.db import Session
from app.models.tables import DoctorShare


async def invitation(client, viewer):
    credential = (await client.get("doctor/credential", headers=viewer)).json()
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    return dict(approve=True, phone=PHONE, code=code, credential_id=credential["id"])


async def approve(client, elder, viewer, **options):
    payload = await invitation(client, viewer)
    res = await client.post("doctor/consent", headers=elder, json=payload | options)
    assert res.is_success, res.text
    return res.json()["id"]


async def test_invalid_scope_fails_without_consuming_invitation(client):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    payload = await invitation(client, viewer)
    for bad in [
        {"vital_kinds": kinds} for kinds in ([], ["BP", "BP"], ["ALL"], ["BP", "OTHER"], "PULSE", None)
    ] + [{"access_days": d} for d in (0, 2, 8, "1", True, 1.0, None)]:
        res = await client.post("doctor/consent", headers=elder, json=payload | bad)
        assert res.status_code == 422, bad
    assert not await entries(client, elder)
    assert (await client.post("doctor/consent", headers=elder, json=payload)).is_success
    [share] = (await client.get("vitals", headers=elder)).json()["shares"]
    assert share["vital_kinds"] == ["BP", "GLUCOSE", "PULSE"]
    assert not share["include_doses"] and not share["allow_pdf"]
    assert (
        timedelta(days=6, hours=23)
        < datetime.fromisoformat(share["expires_at"]) - utcnow()
        <= timedelta(days=7)
    )


@pytest.mark.parametrize("days", [1, 3, 7])
async def test_duration_replacement_and_credential_cap(client, days):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    old = await approve(client, elder, viewer, access_days=days)
    async with Session() as db:
        grant = await db.get(DoctorShare, UUID(old))
        assert grant.expires_at - grant.approved_at == timedelta(days=days)
        end = utcnow() + timedelta(hours=2)
        await db.execute(update(Credential).where(Credential.phone == PHONE).values(expires_at=end))
        await db.commit()
    new = await approve(client, elder, viewer, access_days=days, vital_kinds=["GLUCOSE"])
    assert (await client.get("doctor/shares/" + old, headers=viewer)).status_code == 404
    path = "doctor/shares/" + new
    data = (await client.get(path, headers=viewer)).json()
    assert datetime.fromisoformat(data["expires_at"]) == end
    assert data["vital_kinds"] == ["GLUCOSE"] and data["readings"] == []
    async with Session() as db:
        grant = await db.get(DoctorShare, UUID(new))
        grant.expires_at = utcnow() - timedelta(seconds=1)
        await db.commit()
    assert (await client.get(path, headers=viewer)).status_code == 404


async def test_dashboard_pdf_and_history_respect_elder_scope(client):
    elder, user, carer, _, _ = await family(client)
    other, _ = await profile(client, 2)
    viewer = await doctor(client, PHONE, True)
    when = earlier()
    med = medicine(user, when)
    await client.post(
        "sync/batch", headers=elder, json={"medications": [med], "dose_logs": [taken(med, when)]}
    )
    await client.post(
        "vitals",
        headers=elder,
        json=[dict(kind="BP", value=132, diastolic=80), dict(kind="PULSE", value=72)],
    )
    share = await approve(
        client, elder, viewer, vital_kinds=["PULSE"], allow_pdf=True, include_doses=True
    )
    path = "doctor/shares/" + share
    stop = "doctor/consent/" + share + "/doses"
    await client.post(
        "vitals", headers=elder, json=[dict(kind="GLUCOSE", value=103), dict(kind="PULSE", value=78)]
    )
    mine = (await client.get("vitals", headers=elder)).json()
    assert len(mine["readings"]) == 4 and mine["shares"][0]["vital_kinds"] == ["PULSE"]
    assert (await client.delete(stop, headers=viewer)).status_code == 401
    assert (await client.delete(stop, headers=carer)).status_code == 403
    await client.delete(stop, headers=other)
    report = (await client.get(path, headers=viewer)).json()
    assert report["vital_kinds"] == ["PULSE"]
    assert [r["value"] for r in report["readings"]] == [78, 72]
    assert report["doses"][0]["name"] == med["name"]
    for days in (7, 30):
        pdf = content((await client.get(path + f"/report.pdf?days={days}", headers=viewer)).content)
        assert "78 bpm" in pdf and "72 bpm" in pdf
        assert all(s not in pdf for s in ["Blood pressure", "Glucose", "mmHg", "mg/dL"])
        if days == 7:
            assert med["name"] in pdf
            for _ in range(2):
                assert (await client.delete(stop, headers=elder)).is_success
            after = (await client.get(path, headers=viewer)).json()
            assert after["doses"] is None and after["allow_pdf"]
            assert after["readings"] == report["readings"]
        else:
            assert med["name"] not in pdf and "Doses" not in pdf
    history = await entries(client, elder)
    assert all(e["vital_kinds"] == ["PULSE"] for e in history)
    assert [(e["event"], e["include_doses"]) for e in history] == [
        ("PDF", False),
        ("DOSES_OFF", False),
        ("PDF", True),
        ("VIEW", True),
        ("APPROVED_PDF", True),
    ]


async def test_dose_withdrawal_blocks_inflight_pdf(client, monkeypatch):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    share = await approve(client, elder, viewer, allow_pdf=True, include_doses=True)

    async def withdraw(func, *args):
        pdf = func(*args)
        assert (await client.delete("doctor/consent/" + share + "/doses", headers=elder)).is_success
        return pdf

    monkeypatch.setattr(vitals, "run_in_threadpool", withdraw)
    path = "doctor/shares/" + share + "/report.pdf"
    response = await client.get(path, headers=viewer)
    assert response.status_code == 404 and b"%PDF-" not in response.content
    assert [e["event"] for e in await entries(client, elder)] == ["DOSES_OFF", "APPROVED_PDF"]
    assert (await client.get(path, headers=viewer)).is_success
