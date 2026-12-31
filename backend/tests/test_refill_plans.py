import asyncio
from uuid import uuid4

import pytest
from sqlalchemy import text
from test_stock import current, edit, notices, start

from app.api.v1.stock import pharmacies
from app.core.config import utcnow
from app.core.db import create_local_tables, engine, is_sqlite


async def counted(client):
    elder, carer, link, med, path = await start(client)
    url = path + "/" + med["id"]
    row = await current(client, elder, path)
    saved = await client.post(url, headers=elder, json=edit(row, remaining=3, per_dose=1))
    assert saved.json()["stock"]["plans"] == []
    return elder, carer, link, med, path, url, saved.json()


def plan(row):
    return edit(row, "PLAN", pharmacy_id=min(pharmacies()), quantity=15)


def step(row, action, **extra):
    return edit(row, action, plan_id=row["stock"]["plans"][0]["id"], **extra)


async def test_family_receipt_is_explicit_and_atomic(client):
    elder, carer, _, _, path, url, row = await counted(client)
    original = await notices(client, elder)
    planned = (await client.post(url, headers=elder, json=plan(row))).json()
    assert await current(client, carer, path) == planned
    assert planned["stock"]["remaining"] == 3
    for invalid in [
        plan(planned),
        edit(planned, "REFILL", added=1),
        edit(planned, remaining=9, per_dose=1),
        edit(planned, "STOP"),
        step(planned, "READY"),
        step(planned, "RECEIVE", added=15),
        step(planned, "PLACED") | dict(plan_id=str(uuid4())),
    ]:
        assert (await client.post(url, headers=elder, json=invalid)).status_code == 409
    placed = (await client.post(url, headers=carer, json=step(planned, "PLACED"))).json()
    ready = (await client.post(url, headers=elder, json=step(placed, "READY"))).json()
    assert ready["stock"]["remaining"] == 3 and not ready["stock"]["refills"]
    assert await notices(client, elder) == original
    assert (await client.post(url, headers=carer, json=step(placed, "CANCEL"))).status_code == 409
    for bad in [0, 1.5, 9999, True]:
        result = await client.post(url, headers=elder, json=step(ready, "RECEIVE", added=bad))
        assert result.status_code == 422
    receipt = step(ready, "RECEIVE", added=10)
    done = (await client.post(url, headers=carer, json=receipt)).json()
    assert done["stock"]["remaining"] == 13 and not await notices(client, elder)
    [record] = done["stock"]["plans"]
    assert record["quantity"] == 15 and record["received"] == 10
    assert [(e["status"], e["role"]) for e in record["events"]] == [
        ("PLANNED", "ELDER"),
        ("PLACED", "CARETAKER"),
        ("READY", "ELDER"),
        ("RECEIVED", "CARETAKER"),
    ]
    for body in [receipt, step(done, "RECEIVE", added=10), step(done, "CANCEL")]:
        assert (await client.post(url, headers=elder, json=body)).status_code == 409
    assert await current(client, elder, path) == done
    assert len(done["stock"]["refills"]) == 1


async def test_directory_validation_and_access(client):
    elder, carer, link, _, path, url, row = await counted(client)
    for invalid in [
        dict(quantity=0),
        dict(quantity=1.5),
        dict(quantity=True),
        dict(quantity=10000),
        dict(pharmacy_id="n999999999999999"),
        dict(pharmacy_id="tel:123"),
        dict(latitude=10),
        dict(phone="sample"),
        dict(status="READY"),
    ]:
        assert (await client.post(url, headers=elder, json=plan(row) | invalid)).status_code == 422
    await client.patch(link + "/permissions", headers=elder, json={"can_edit_schedule": False})
    assert (await client.post(url, headers=carer, json=plan(row))).status_code == 403
    saved = (await client.post(url, headers=elder, json=plan(row))).json()
    assert await current(client, carer, path) == saved
    action = step(saved, "PLACED")
    assert (await client.post(url, headers=carer, json=action)).status_code == 403
    await client.delete(link, headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 403
    assert (await client.post(url, headers=carer, json=action)).status_code == 403


async def test_cancel_repeat_limit_and_prescription_change(client):
    elder, carer, _, med, path, url, row = await counted(client)
    for _ in range(11):
        row = (await client.post(url, headers=carer, json=plan(row))).json()
        row = (await client.post(url, headers=elder, json=step(row, "CANCEL"))).json()
    assert len({p["id"] for p in row["stock"]["plans"] if p["status"] == "CANCELLED"}) == 10
    assert row["stock"]["remaining"] == 3 and not row["stock"]["refills"]
    active = (await client.post(url, headers=elder, json=plan(row))).json()
    med.update(dosage="New strength", client_updated_at=utcnow().isoformat())
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    assert (await client.post(url, headers=carer, json=step(active, "PLACED"))).status_code == 409
    changed = await current(client, carer, path)
    assert not changed["stock"]["plans"] and changed["stock"]["level"] == "RECOUNT"
    assert (await client.post(url, headers=elder, json=plan(changed))).status_code == 409


@pytest.mark.skipif(is_sqlite, reason="Requires independent PostgreSQL transactions")
async def test_concurrent_receipt(client):
    elder, carer, _, _, path, url, row = await counted(client)
    saved = (await client.post(url, headers=elder, json=plan(row))).json()
    placed = (await client.post(url, headers=carer, json=step(saved, "PLACED"))).json()
    receipt = step(placed, "RECEIVE", added=12)
    results = await asyncio.gather(*(client.post(url, headers=a, json=receipt) for a in (elder, carer)))
    assert sorted(r.status_code for r in results) == [200, 409]
    stock = (await current(client, elder, path))["stock"]
    assert stock["remaining"] == 15 and len(stock["refills"]) == 1


@pytest.mark.skipif(not is_sqlite, reason="Preview database upgrades on startup")
async def test_preview_upgrade_preserves_existing_supply(client):
    elder, _, _, _, path, url, row = await counted(client)
    saved = (await client.post(url, headers=elder, json=edit(row, "REFILL", added=7))).json()
    assert engine.url.database == ":memory:"
    async with engine.begin() as conn:
        await conn.execute(text("ALTER TABLE medicine_stock DROP COLUMN plans"))
    await create_local_tables()
    await create_local_tables()
    assert await current(client, elder, path) == saved
    assert (await client.post(url, headers=elder, json=plan(saved))).is_success
