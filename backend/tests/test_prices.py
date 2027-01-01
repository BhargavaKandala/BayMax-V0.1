import asyncio
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text
from test_refill_plans import counted
from test_stock import current, edit, notices

from app.api.v1.stock import pharmacies
from app.core import prices
from app.core.config import IST, utcnow
from app.core.db import create_local_tables, engine, is_sqlite

SHOPS = sorted(pharmacies())[:13]


def quote(row, shop=0, units=10, paise=4500, name=None):
    return edit(
        row,
        "QUOTE",
        pharmacy_id=SHOPS[shop],
        quantity=units,
        paise=paise,
        product="GENERIC" if name else "PRESCRIBED",
        generic_name=name,
    )


def pick(row, q):
    return edit(row, "PLAN", pharmacy_id=q["pharmacy_id"], quantity=q["quantity"], quote_id=q["id"])


async def save(client, actor, url, body):
    result = await client.post(url, headers=actor, json=body)
    assert result.status_code == 200, result.text
    return result.json()


async def test_exact_unit_price_ties_and_separate_generic(client):
    elder, carer, _, _, path, url, row = await counted(client)
    alerts = await notices(client, elder)
    row = await save(client, elder, url, quote(row, 0, 3, 1000))
    assert not row["stock"]["quotes"][0]["lowest"]
    # The cheaper pack has a higher unit price. Both unit prices round to the same paise.
    row = await save(client, carer, url, quote(row, 1, 10, 3333))
    row = await save(client, elder, url, quote(row, 2, 20, 6666))
    row = await save(client, carer, url, quote(row, 1, 20, 100, "Sample alternative"))
    assert row == await current(client, elder, path)
    quotes = row["stock"]["quotes"]
    assert [q["lowest"] for q in quotes] == [True, True, False, False]
    assert {q["pharmacy_id"] for q in quotes[:2]} == {SHOPS[1], SHOPS[2]}
    assert quotes[-1]["role"] == "CARETAKER"
    for bad in [
        pick(row, quotes[-1]),
        pick(row, quotes[0]) | dict(quantity=1),
        pick(row, quotes[0]) | dict(pharmacy_id=SHOPS[0]),
    ]:
        assert (await client.post(url, headers=elder, json=bad)).status_code == 409
    selected = await save(client, elder, url, pick(row, quotes[0]))
    assert selected["stock"]["plans"][0]["pharmacy_id"] == quotes[0]["pharmacy_id"]
    assert selected["stock"]["remaining"] == 3 and await notices(client, elder) == alerts


async def test_india_midnight_recheck_and_removal(client, monkeypatch):
    elder, carer, _, _, path, url, row = await counted(client)
    now = datetime(2026, 12, 31, 23, 59, 59, tzinfo=IST)
    monkeypatch.setattr(prices, "utcnow", lambda: now)
    row = await save(client, elder, url, quote(row))
    row = await save(client, elder, url, quote(row, 1, paise=3000))
    best = row["stock"]["quotes"][0]
    assert best["today"] and best["lowest"]
    now += timedelta(seconds=1)
    assert (await client.post(url, headers=carer, json=pick(row, best))).status_code == 409
    row = await current(client, carer, path)
    assert all(not q["lowest"] and not q["today"] for q in row["stock"]["quotes"])
    row = await save(client, carer, url, quote(row, 1, paise=8000))
    updated, stale = row["stock"]["quotes"]
    assert updated["today"] and not updated["lowest"] and updated["id"] != best["id"]
    assert not stale["today"]
    assert (await client.post(url, headers=elder, json=pick(row, best))).status_code == 409
    row = await save(client, elder, url, edit(row, "REMOVE_QUOTE", quote_id=updated["id"]))
    assert row["stock"]["quotes"] == [stale]


async def test_quote_input_and_capacity(client):
    elder, _, _, _, _, url, row = await counted(client)
    for bad in [
        dict(paise=-1),
        dict(paise=1.1),
        dict(paise=True),
        dict(paise=0),
        dict(paise=100000000),
        dict(quantity=0),
        dict(quantity=10000),
        dict(pharmacy_id="n999999999999999"),
        dict(product="GENERIC"),
        dict(product="GENERIC", generic_name="   "),
        dict(generic_name="Other"),
        dict(product="GENERIC", generic_name="Name\nMore"),
        dict(checked_at=utcnow().isoformat()),
        dict(lowest=True),
    ]:
        assert (await client.post(url, headers=elder, json=quote(row) | bad)).status_code == 422
    for shop in range(12):
        row = await save(client, elder, url, quote(row, shop))
    assert (await client.post(url, headers=elder, json=quote(row, 12))).status_code == 422
    row = await save(client, elder, url, quote(row, 0, paise=4300))
    assert len(row["stock"]["quotes"]) == 12
    assert row["stock"]["quotes"][0]["paise"] == 4300


async def test_quote_access_and_prescription_reset(client):
    elder, carer, link, med, path, url, row = await counted(client)
    row = await save(client, carer, url, quote(row, name="Sample Option"))
    row = await save(client, carer, url, quote(row, name="sample   option", paise=4200))
    [q] = row["stock"]["quotes"]
    await client.patch(link + "/permissions", headers=elder, json={"can_edit_schedule": False})
    assert await current(client, carer, path) == row
    for action in [quote(row), edit(row, "REMOVE_QUOTE", quote_id=q["id"])]:
        assert (await client.post(url, headers=carer, json=action)).status_code == 403
    await client.delete(link, headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 403
    unknown = edit(row, "REMOVE_QUOTE", quote_id=str(uuid4()))
    assert (await client.post(url, headers=elder, json=unknown)).status_code == 409
    med.update(name="Replacement", client_updated_at=utcnow().isoformat())
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    row = await current(client, elder, path)
    assert row["stock"]["quotes"] == []
    assert (await client.post(url, headers=elder, json=quote(row))).status_code == 409


@pytest.mark.skipif(not is_sqlite, reason="Only the SQLite preview migrates on startup")
async def test_upgrade_preserves_open_plan(client):
    elder, _, _, _, path, url, row = await counted(client)
    row = await save(client, elder, url, edit(row, "PLAN", pharmacy_id=SHOPS[0], quantity=10))
    assert engine.url.database == ":memory:"
    async with engine.begin() as conn:
        await conn.execute(text("ALTER TABLE medicine_stock DROP COLUMN quotes"))
    await create_local_tables()
    await create_local_tables()
    assert await current(client, elder, path) == row
    saved = await save(client, elder, url, quote(row))
    assert saved["stock"]["plans"] == row["stock"]["plans"]


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_conflicting_prices_require_refresh(client):
    elder, carer, _, _, path, url, row = await counted(client)
    results = await asyncio.gather(
        client.post(url, headers=carer, json=quote(row, paise=4500)),
        client.post(url, headers=elder, json=quote(row, paise=5000)),
    )
    assert sorted(r.status_code for r in results) == [200, 409]
    assert len((await current(client, elder, path))["stock"]["quotes"]) == 1
