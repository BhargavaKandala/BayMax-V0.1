import json
from datetime import timedelta
from uuid import UUID

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import update
from test_api import profile
from test_vitals import application, approve, doctor

from app.core import registry
from app.core.config import settings, utcnow
from app.core.db import Session
from app.models.tables import DoctorCredential as Credential

PHONE = "+919000000009"
ROUTE = "doctor/credential"


@pytest.fixture
def export(tmp_path, monkeypatch):
    path = tmp_path / "register.json"
    monkeypatch.setattr(settings, "doctor_registry_file", str(path))

    def write(*, duplicate=False, age=0, **options):
        row = dict(
            **application,
            active=True,
            clean=True,
            verified_phone=PHONE,
            valid_until=(utcnow() + timedelta(days=28)).isoformat(),
        )
        row.update(options)
        path.write_text(
            json.dumps(
                {
                    "as_of": (utcnow() - timedelta(hours=age)).isoformat(),
                    "records": [row] * (2 if duplicate else 1),
                }
            ),
            encoding="utf8",
        )

    write()
    return write


async def due():
    async with Session() as db, db.begin():
        await db.execute(update(Credential).values(registry_checked=utcnow() - timedelta(hours=13)))
    await registry.recheck_due()


async def test_automatic_verified_phone_still_requires_consent_and_current_registration(client, export):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE)
    result = (await client.post(ROUTE, headers=viewer, json=application)).json()
    assert result["status"] == "VERIFIED" and result["registry_result"] == "BOUND"
    assert (await client.get("doctor/shares", headers=viewer)).json() == {"shares": []}
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    grant = (
        await client.post(
            "doctor/consent",
            headers=elder,
            json=dict(approve=True, phone=PHONE, code=code, credential_id=result["id"], allow_pdf=True),
        )
    ).json()
    path = "doctor/shares/" + grant["id"]
    assert (await client.get(path, headers=viewer)).is_success
    assert (await client.get(path + "/report.pdf", headers=viewer)).is_success
    export(age=25)
    await due()
    assert (await client.get(path + "/report.pdf", headers=viewer)).status_code == 404
    assert (await client.get(path, headers=viewer)).status_code == 404
    assert (await client.get(ROUTE, headers=viewer)).json()["status"] == "ON_HOLD"
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    paused = (await client.get("vitals", headers=elder)).json()["shares"][0]
    assert paused["id"] == grant["id"] and paused["doctor"]["registry_paused"]
    export()
    await due()
    assert (await client.get(path, headers=viewer)).is_success
    export(active=False)
    await due()
    assert (await client.get(path, headers=viewer)).status_code == 404
    assert (await client.get(ROUTE, headers=viewer)).json()["status"] == "REVOKED"
    export()
    await due()
    assert (await client.get(path, headers=viewer)).status_code == 404


@pytest.mark.parametrize(
    "change",
    [
        {"verified_phone": "+919000000008"},
        {"council": "Other"},
        {"registration": "ABC"},
        {"full_name": "Other Doctor"},
        {"clean": False},
        {"duplicate": True},
        {"age": 26},
        {"valid_until": "2001-01-01T00:00:00Z"},
        {"active": "true"},
    ],
)
async def test_no_approval_for_ambiguous_stale_or_different_records(client, export, change):
    export(**change)
    viewer = await doctor(client, PHONE)
    res = (await client.post(ROUTE, headers=viewer, json=application)).json()
    assert res["status"] == "PENDING" and res["registry_result"] in ("UNAVAILABLE", "REVIEW")
    with pytest.raises(ValueError, match="current registry"):
        await approve(res["id"])
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403


async def test_provider_contract_and_independent_identity_check(client, monkeypatch):
    viewer = await doctor(client, PHONE)
    monkeypatch.setattr(settings, "doctrace_api_key", SecretStr("test-only"))
    record = {
        "ok": True,
        "verified": True,
        "practitioner": {
            "registration_number": "XYZ/25",
            "state_medical_council": "Test Council",
            "name": "Sample   Doctor",
            "registration_status": "active",
        },
        "disciplinary_standing": {
            "status": "CLEAN_STANDING",
            "has_disciplinary_record": False,
            "orders": [],
        },
        "statutory_provenance": {"source": "Test", "verified_at": utcnow().isoformat()},
    }
    calls = []

    def send(req):
        calls.append(req)
        assert str(req.url).split("?")[0] == registry.DOCTRACE
        assert dict(req.url.params) == {"council": "TEST COUNCIL", "reg_no": "XYZ/25"}
        assert req.headers["Authorization"] == "Bearer test-only"
        return httpx.Response(200, json=record)

    original = httpx.AsyncClient
    monkeypatch.setattr(
        registry.httpx,
        "AsyncClient",
        lambda **opts: original(transport=httpx.MockTransport(send), **opts),
    )
    res = (
        await client.post(ROUTE, headers=viewer, json={**application, "allow_doctrace": True})
    ).json()
    assert res["status"] == "PENDING" and res["registry_result"] == "MATCH"
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    await approve(res["id"])
    assert (await client.post("doctor/code", headers=viewer)).is_success
    assert len(calls) == 1
    async with Session() as db, db.begin():
        cred = await db.get(Credential, UUID(res["id"]))
        cred.registry_until = utcnow() - timedelta(seconds=1)
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    record["disciplinary_standing"]["status"] = "SANCTIONED"
    await due()
    assert (await client.get(ROUTE, headers=viewer)).json()["status"] == "REVOKED"
    assert len(calls) == 2


@pytest.mark.parametrize("status", [401, 403, 429, 503])
async def test_doctrace_errors_keep_application_pending(client, monkeypatch, status):
    viewer = await doctor(client, PHONE)
    monkeypatch.setattr(settings, "doctrace_api_key", SecretStr("private-test-value"))
    original = httpx.AsyncClient
    transport = httpx.MockTransport(lambda req: httpx.Response(status, text="private-test-value"))
    monkeypatch.setattr(
        registry.httpx, "AsyncClient", lambda **opts: original(transport=transport, **opts)
    )
    response = await client.post(ROUTE, headers=viewer, json={**application, "allow_doctrace": True})
    assert "private-test-value" not in response.text
    assert response.json()["registry_result"] == "UNAVAILABLE"
    assert response.json()["status"] == "PENDING"
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
