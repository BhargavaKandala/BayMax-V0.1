import asyncio
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import func, select
from test_api import family, profile
from test_vitals import doctor

from app.api.v1 import vitals
from app.core.config import IST, utcnow
from app.core.db import Session, is_sqlite
from app.core.notifications import drain
from app.models.tables import DoctorActivity

PHONE = "+919000000009"
HISTORY = "doctor/activity"


async def grant(client, elder, viewer, pdf=True):
    credential = (await client.get("doctor/credential", headers=viewer)).json()
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    response = await client.post(
        "doctor/consent",
        headers=elder,
        json=dict(approve=True, phone=PHONE, code=code, credential_id=credential["id"], allow_pdf=pdf),
    )
    return response.json()["id"]


async def entries(client, elder):
    response = await client.get(HISTORY, headers=elder)
    assert response.headers["cache-control"] == "no-store"
    return response.json()["items"]


async def test_elder_only_history_pdf_stop_and_revoke(client):
    elder, user, carer, _, _ = await family(client)
    other, _ = await profile(client, 2)
    viewer = await doctor(client, PHONE, True)
    assert not await entries(client, elder)
    share = await grant(client, elder, viewer)
    path = "doctor/shares/" + share
    stop = "doctor/consent/" + share
    assert (await client.get(HISTORY, headers=carer)).status_code == 403
    assert (await client.get(HISTORY, headers=viewer)).status_code == 401
    assert (await client.delete(stop + "/pdf", headers=carer)).status_code == 403
    await client.delete(stop + "/pdf", headers=other)
    assert not await entries(client, other)
    for _ in range(3):
        assert (await client.get(path, headers=viewer)).json()["allow_pdf"]
    for days in (7, 30):
        assert (await client.get(path + f"/report.pdf?days={days}", headers=viewer)).is_success
    for _ in range(2):
        assert (await client.delete(stop + "/pdf", headers=elder)).is_success
    assert not (await client.get(path, headers=viewer)).json()["allow_pdf"]
    assert (await client.get(path + "/report.pdf", headers=viewer)).status_code == 404
    for _ in range(2):
        await client.delete(stop, headers=elder)
    assert (await client.get(path, headers=viewer)).status_code == 404
    history = await entries(client, elder)
    assert [i["event"] for i in history] == ["REVOKED", "PDF_OFF", "PDF", "PDF", "VIEW", "APPROVED_PDF"]
    assert [i["days"] for i in history if i["event"] == "PDF"] == [30, 7]
    assert all(not i["include_doses"] and i["full_name"] == "Sample Doctor" for i in history)
    assert all(
        s not in str(history) for s in [PHONE, user["phone_number"], share, "readings", "taken_at"]
    )
    cursor = history[0]["id"]
    assert (await client.get(HISTORY + "?before=" + cursor, headers=other)).status_code == 404


async def test_replacement_and_pdf_stop_during_generation(client, monkeypatch):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    await grant(client, elder, viewer, pdf=False)
    share = await grant(client, elder, viewer)

    async def interrupt(func, *args):
        rendered = func(*args)
        await client.delete("doctor/consent/" + share + "/pdf", headers=elder)
        return rendered

    monkeypatch.setattr(vitals, "run_in_threadpool", interrupt)
    response = await client.get("doctor/shares/" + share + "/report.pdf", headers=viewer)
    assert response.status_code == 404
    history = await entries(client, elder)
    assert [i["event"] for i in history] == ["PDF_OFF", "APPROVED_PDF", "REPLACED", "APPROVED"]


async def test_cursor_expiry_and_cleanup(client):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    share = UUID(await grant(client, elder, viewer))
    now = utcnow() - timedelta(seconds=10)
    async with Session() as db, db.begin():
        for age in [0] * 22 + [31]:
            db.add(
                DoctorActivity(
                    share_id=share, event="PDF", days=7, created_at=now - timedelta(days=age)
                )
            )
    first = (await client.get(HISTORY, headers=elder)).json()
    assert first["more"] and len(first["items"]) == 20
    cursor = first["items"][-1]["id"]
    second = (await client.get(HISTORY + "?before=" + cursor, headers=elder)).json()
    assert not second["more"] and len(second["items"]) == 3
    assert len({i["id"] for i in first["items"] + second["items"]}) == 23
    await drain()
    async with Session() as db:
        assert await db.scalar(select(func.count()).select_from(DoctorActivity)) == 23


async def test_daily_access_follows_india_midnight(client, monkeypatch):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    path = "doctor/shares/" + await grant(client, elder, viewer)
    midnight = utcnow().astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(
        days=1
    )
    for offset in [-1, 0, 1]:
        at = midnight + timedelta(seconds=offset)
        monkeypatch.setattr(vitals, "utcnow", lambda moment=at: moment)
        assert (await client.get(path, headers=viewer)).is_success
    assert [i["event"] for i in await entries(client, elder)].count("VIEW") == 2


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_simultaneous_first_reads(client):
    elder, _ = await profile(client)
    viewer = await doctor(client, PHONE, True)
    path = "doctor/shares/" + await grant(client, elder, viewer)
    results = await asyncio.gather(*(client.get(path, headers=viewer) for _ in range(3)))
    assert all(r.is_success for r in results)
    assert [i["event"] for i in await entries(client, elder)].count("VIEW") == 1
