import asyncio
from uuid import UUID

import httpx
import pytest
from pydantic import SecretStr
from test_registry import PHONE, ROUTE, due
from test_vitals import application, approve, doctor

from app.core import registry
from app.core.config import settings, utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import DoctorCredential, DocTraceAttempt

LIVE = {**application, "allow_doctrace": True}


def mock_provider(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(settings, "doctrace_api_key", SecretStr("test-only"))
    monkeypatch.setattr(
        registry.httpx,
        "AsyncClient",
        lambda **opts: original(transport=httpx.MockTransport(handler), **opts),
    )


async def test_withdraw_or_correct_only_own_pending_application(client):
    viewer = await doctor(client, PHONE)
    stranger = await doctor(client, "+919000000008")
    key = (await client.post(ROUTE, headers=viewer, json=application)).json()["id"]
    update = {**application, "replaces": key, "registration": "NEW-10"}
    assert (await client.delete(ROUTE + "/" + key, headers=stranger)).status_code == 409
    assert (await client.post(ROUTE, headers=stranger, json=update)).status_code == 409
    bad = await client.post(ROUTE, headers=viewer, json={**update, "registration": ""})
    assert bad.status_code == 422
    assert (await client.get(ROUTE, headers=viewer)).json()["id"] == key
    result = (await client.post(ROUTE, headers=viewer, json=update)).json()
    assert result["registration"] == "NEW-10" and result["id"] != key
    assert result["submitted_at"] and not result["registry_checked"]
    with pytest.raises(ValueError):
        await approve(key)
    await approve(result["id"])
    assert (await client.delete(ROUTE + "/" + result["id"], headers=viewer)).status_code == 409
    assert (
        await client.post(ROUTE, headers=viewer, json={**update, "replaces": result["id"]})
    ).status_code == 409
    assert (await client.get(ROUTE, headers=viewer)).json()["status"] == "VERIFIED"


async def test_manual_pending_needs_explicit_resubmission_for_doctrace(client, monkeypatch):
    viewer = await doctor(client, PHONE)
    key = (await client.post(ROUTE, headers=viewer, json=application)).json()["id"]
    calls = []

    def send(req):
        calls.append(req)
        return httpx.Response(
            200, json={"ok": True, "verified": False}, headers={"X-Quota-Remaining": "98"}
        )

    mock_provider(monkeypatch, send)
    status = (await client.get(ROUTE, headers=viewer)).json()
    assert status["registry"] is None and status["provider"] == "DOCTRACE"
    await registry.recheck_due()
    for choice, expected in ((False, 409), ("true", 422)):
        body = {**application, "replaces": key, "allow_doctrace": choice}
        assert (await client.post(ROUTE, headers=viewer, json=body)).status_code == expected
    assert not calls
    result = (await client.post(ROUTE, headers=viewer, json={**LIVE, "replaces": key})).json()
    assert result["registry"] == "DOCTRACE" and result["registry_checked"]
    assert len(calls) == 1 and set(calls[0].url.params) == {"reg_no", "council"}
    assert (await client.delete(ROUTE + "/" + result["id"], headers=viewer)).is_success
    await due()
    assert len(calls) == 1
    assert (await client.get(ROUTE, headers=viewer)).json()["status"] == "WITHDRAWN"
    async with Session() as db:
        stats = await registry.pilot_usage(db)
        assert stats["attempts"] == 1 and stats["remaining"] == 98
        assert set(DocTraceAttempt.__table__.columns.keys()) == {
            "id",
            "started_at",
            "http_status",
            "remaining",
        }


async def test_late_lookup_cannot_restore_withdrawn_request(client, monkeypatch):
    viewer = await doctor(client, PHONE)

    async def send(req):
        key = (await client.get(ROUTE, headers=viewer)).json()["id"]
        assert (await client.delete(ROUTE + "/" + key, headers=viewer)).is_success
        return httpx.Response(404, headers={"X-Quota-Remaining": "2"})

    mock_provider(monkeypatch, send)
    result = (await client.post(ROUTE, headers=viewer, json=LIVE)).json()
    assert result["status"] == "WITHDRAWN" and result["registry_checked"] is None
    async with Session() as db:
        assert (await registry.pilot_usage(db))["remaining"] == 2
        c = await db.get(DoctorCredential, UUID(result["id"]))
        assert c.registry_result is None
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403


@pytest.mark.parametrize(
    "status,remaining,limit,reason",
    [
        (200, "0", 100, "Provider quota exhausted"),
        (403, None, 100, "Provider quota exhausted"),
        (429, None, 100, "Rate limit cooldown"),
        (503, "invalid", 1, "Local attempt limit reached"),
    ],
)
async def test_blocked_attempts_never_reach_provider(
    client, monkeypatch, status, remaining, limit, reason
):
    viewer = await doctor(client, PHONE)
    monkeypatch.setattr(settings, "doctrace_max_attempts", limit)
    calls = []

    def send(req):
        calls.append(req)
        return httpx.Response(
            status,
            headers={"X-Quota-Remaining": remaining} if remaining else {},
            json={"code": "QUOTA_EXHAUSTED"} if status == 403 else {"ok": True},
        )

    mock_provider(monkeypatch, send)
    result = (await client.post(ROUTE, headers=viewer, json=LIVE)).json()
    assert result["registry_result"] == "UNAVAILABLE"
    await due()
    async with Session() as db:
        stats = await registry.pilot_usage(db)
        assert stats["attempts"] == len(calls) == 1
        assert stats["last_http"] == status and stats["blocked"] == reason
    assert (await client.post("doctor/code", headers=viewer)).status_code == 403


async def test_minute_limit_and_timeout_count(client, monkeypatch):
    viewer = await doctor(client, PHONE)
    async with Session() as db, db.begin():
        db.add_all(DocTraceAttempt(started_at=utcnow()) for _ in range(59))
    calls = []

    def send(req):
        calls.append(req)
        raise httpx.ReadTimeout("simulated timeout")

    mock_provider(monkeypatch, send)
    result = (await client.post(ROUTE, headers=viewer, json=LIVE)).json()
    assert result["registry_result"] == "UNAVAILABLE"
    await due()
    async with Session() as db:
        stats = await registry.pilot_usage(db)
        assert stats["attempts"] == 60 and stats["blocked"] == "Rate limit cooldown"
    assert len(calls) == 1


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_last_slot_cannot_be_spent_twice(client, monkeypatch):
    viewers = [await doctor(client, number) for number in (PHONE, "+919000000008")]
    monkeypatch.setattr(settings, "doctrace_max_attempts", 1)
    calls = []

    def send(req):
        calls.append(req)
        return httpx.Response(404)

    mock_provider(monkeypatch, send)
    results = await asyncio.gather(*(client.post(ROUTE, headers=v, json=LIVE) for v in viewers))
    assert len(calls) == 1
    assert {r.json()["registry_result"] for r in results} == {"UNAVAILABLE", "REVIEW"}
