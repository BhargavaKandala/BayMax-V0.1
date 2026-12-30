import asyncio
from datetime import timedelta
from uuid import UUID

import httpx
import pytest
from test_api import profile
from test_doctrace_pilot import LIVE, mock_provider
from test_registry import PHONE, ROUTE, due
from test_vitals import application, approve, doctor

from app.api.v1.credentials import decide
from app.core.config import utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import DoctorCredential

HISTORY = ROUTE + "/history"


async def correct(key, field):
    async with Session() as db:
        await decide(db, UUID(key), "correct", "internal-reviewer", field=field)


@pytest.mark.parametrize(
    ("field", "same", "changed"),
    [
        ("full_name", "sample   doctor", "Sample Doctor Two"),
        ("registration", "xyz/25", "XYZ/26"),
        ("council", "test   council", "Other Council"),
    ],
)
async def test_correction_requires_changed_field_and_new_approval(client, field, same, changed):
    viewer = await doctor(client, PHONE)
    stranger = await doctor(client, "+919000000008")
    elder, _ = await profile(client)
    key = (await client.post(ROUTE, headers=viewer, json=application)).json()["id"]
    await correct(key, field)
    original = (await client.get(ROUTE, headers=viewer)).json()
    assert original["correction_field"] == field and original["status"] == "PENDING"
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    with pytest.raises(ValueError, match="corrected application"):
        await approve(key)
    body = {**application, "replaces": key, field: changed}
    assert (await client.post(ROUTE, headers=stranger, json=body)).status_code == 409
    assert (await client.post(ROUTE, headers=viewer, json={**body, field: same})).status_code == 409
    assert (await client.get(HISTORY, headers=viewer)).json()["items"][0]["status"] == "CORRECTION"
    result = (await client.post(ROUTE, headers=viewer, json=body)).json()
    assert result["id"] != key and result["correction_field"] is None
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403
    with pytest.raises(ValueError):
        await approve(key)
    await approve(result["id"])
    history = await client.get(HISTORY, headers=viewer)
    assert history.headers["cache-control"] == "no-store"
    current, old = history.json()["items"]
    assert current["status"] == "VERIFIED" and old["status"] == "REPLACED"
    assert old["correction_field"] == field
    assert all(
        s not in history.text for s in (key, "internal-reviewer", "test register", PHONE, 'full_name":')
    )
    assert not (await client.get(HISTORY, headers=stranger)).json()["items"]
    assert (await client.get(HISTORY, headers=elder)).status_code == 401
    assert (await client.get(HISTORY)).status_code == 401


async def test_applicant_cannot_flag_fields_and_can_withdraw(client):
    viewer = await doctor(client, PHONE)
    forged = await client.post(
        ROUTE, headers=viewer, json={**application, "correction_field": "full_name"}
    )
    assert forged.status_code == 422
    key = (await client.post(ROUTE, headers=viewer, json=application)).json()["id"]
    with pytest.raises(ValueError, match="Specify a field"):
        await correct(key, "private note")
    await correct(key, "council")
    assert (await client.delete(ROUTE + "/" + key, headers=viewer)).is_success
    assert (await client.get(HISTORY, headers=viewer)).json()["items"][0]["status"] == "WITHDRAWN"


async def test_correction_during_lookup_ignores_response_and_stops_rechecks(client, monkeypatch):
    viewer = await doctor(client, PHONE)
    calls = []

    async def send(req):
        calls.append(req)
        if len(calls) == 1:
            current = (await client.get(ROUTE, headers=viewer)).json()
            await correct(current["id"], "registration")
        return httpx.Response(404)

    mock_provider(monkeypatch, send)
    result = (await client.post(ROUTE, headers=viewer, json=LIVE)).json()
    assert result["correction_field"] == "registration" and result["registry_result"] is None
    await due()
    assert len(calls) == 1
    replacement = {**application, "registration": "XYZ/27", "replaces": result["id"]}
    assert (await client.post(ROUTE, headers=viewer, json=replacement)).status_code == 409
    assert len(calls) == 1
    res = await client.post(ROUTE, headers=viewer, json={**replacement, "allow_doctrace": True})
    assert res.is_success and len(calls) == 2


async def test_history_latest_ten_and_derived_expiry(client):
    viewer = await doctor(client, PHONE)
    now = utcnow()
    async with Session() as db, db.begin():
        for n in range(12):
            db.add(
                DoctorCredential(
                    phone=PHONE,
                    full_name="Demo",
                    council="Demo",
                    registration=str(n),
                    submitted_at=now - timedelta(days=n + 2),
                    status="REJECTED" if n else "VERIFIED",
                    expires_at=now - timedelta(hours=1),
                )
            )
    items = (await client.get(HISTORY, headers=viewer)).json()["items"]
    assert [i["registration"] for i in items] == [str(n) for n in range(10)]
    assert items[0]["status"] == "EXPIRED"


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_correction_and_approval_cannot_both_succeed(client):
    viewer = await doctor(client, PHONE)
    key = (await client.post(ROUTE, headers=viewer, json=application)).json()["id"]
    results = await asyncio.gather(approve(key), correct(key, "council"), return_exceptions=True)
    assert sum(isinstance(r, ValueError) for r in results) == 1
    assert sum(r is None for r in results) == 1
    result = (await client.get(ROUTE, headers=viewer)).json()
    assert (result["status"], result["correction_field"]) in {
        ("VERIFIED", None),
        ("PENDING", "council"),
    }
