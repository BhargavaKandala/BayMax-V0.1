from datetime import timedelta

from sqlalchemy import delete, select, update
from test_api import earlier, family, medicine, profile, taken

from app.core import firebase
from app.core.config import utcnow
from app.core.db import Session
from app.core.history_upgrade import seed_history
from app.core.notifications import drain
from app.models.tables import AlertHistory, PushJob
from app.workers.escalation_check import check

HISTORY = "alert-history"


async def rows(client, actor, query=""):
    result = await client.get(HISTORY + query, headers=actor)
    assert result.status_code == 200
    return result.json()["alerts"]


async def test_sos_history_after_close_and_callback_permissions(client):
    elder, user, carer, _, link = await family(client)
    other, _ = await profile(client, 2, "CARETAKER")
    body = {"location": {"latitude": 18.0, "longitude": 77.0}}
    request = (await client.post("sos", headers=elder, json=body)).json()["requests"][0]
    await client.post("sos", headers=elder, json={})
    assert (await client.get(HISTORY)).status_code == 401
    assert (await client.get(HISTORY, headers=elder)).status_code == 403
    assert not await rows(client, other)
    [row] = await rows(client, carer)
    assert row["failure"] == "NO_DEVICE" and row["attempts"] == 0
    assert row["kind"] == "SOS" and not row["ended"]
    assert not {"phone_number", "location", "fcm_token", "request_id"}.intersection(row)
    assert user["phone_number"] not in str(row)
    path = f"{HISTORY}/{row['id']}"
    assert (await client.get(path + "/contact", headers=other)).status_code == 404
    outcome = {"outcome": "NO_ANSWER"}
    assert (await client.patch(path + "/callback", headers=other, json=outcome)).status_code == 404
    assert (
        await client.patch(path + "/callback", headers=carer, json={"outcome": "AUTO"})
    ).status_code == 422
    await client.post(f"inbox/{row['id']}/ack", headers=carer)
    [display] = await rows(client, carer)
    assert display["delivery"] == "DISPLAYED" and not display["seen_at"]
    await client.post(f"sos/{request['id']}/seen", headers=carer)
    await client.delete(f"sos/{request['id']}", headers=elder)
    [finished] = await rows(client, carer)
    assert finished["ended"] and finished["delivery"] == "SEEN"
    assert (await client.get(path + "/contact", headers=carer)).json()["phone_number"] == user[
        "phone_number"
    ]
    assert not (await rows(client, carer))[0]["callback"]
    saved = await client.patch(path + "/callback", headers=carer, json=outcome)
    assert saved.status_code == 200
    assert (await client.patch(path + "/callback", headers=carer, json=outcome)).json() == saved.json()
    assert (await rows(client, carer, "?view=followup"))[0]["callback"] == "NO_ANSWER"
    await client.patch(path + "/callback", headers=carer, json={"outcome": "REACHED"})
    assert not await rows(client, carer, "?view=followup")
    assert (await rows(client, carer))[0]["callback"] == "REACHED"
    await client.delete("care-links/" + link["link_id"], headers=elder)
    assert (await client.get(path + "/contact", headers=carer)).status_code == 404
    assert (await client.patch(path + "/callback", headers=carer, json=outcome)).status_code == 404
    assert not await rows(client, carer)


async def test_history_push_failures_recovery_and_late_record(client, monkeypatch):
    elder, user, carer, _, _ = await family(client)
    when = earlier()
    med = medicine(user, when)
    await client.post("profiles/device", headers=carer, json={"fcm_token": "test-token-0001"})
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    await check()
    assert not await rows(client, carer, "?view=failures")
    results = iter([False, None, True])

    async def send(token, payload):
        value = next(results)
        if value is None:
            raise firebase.ExpiredDevice
        return value

    monkeypatch.setattr(firebase, "push", send)
    await drain()
    [failed] = await rows(client, carer, "?view=failures")
    assert failed["failure"] == "SEND_FAILED" and failed["failed_at"]
    assert failed["attempts"] == 1 and not failed["displayed_at"]
    await drain()
    await drain()
    [expired] = await rows(client, carer)
    assert expired["failure"] == "INVALID_DEVICE" and expired["attempts"] == 2
    await client.post("profiles/device", headers=carer, json={"fcm_token": "test-token-0002"})
    await drain()
    await drain()
    [accepted] = await rows(client, carer)
    assert accepted["attempts"] == 3 and accepted["delivery"] == "ACCEPTED"
    assert accepted["accepted_at"] and not accepted["displayed_at"]
    await client.post(f"inbox/{accepted['id']}/ack", headers=carer)
    await client.post("sync/batch", headers=elder, json={"dose_logs": [taken(med, when)]})
    [done] = await rows(client, carer, "?view=failures")
    assert done["delivery"] == "DISPLAYED" and done["recorded"]
    assert done["failure"] == "INVALID_DEVICE" and done["med_name"] == med["name"]


async def test_history_pagination_expiry_and_retention(client):
    elder, user, carer, _, _ = await family(client)
    await client.post("sync/batch", headers=elder, json={"medications": [medicine(user, earlier())]})
    await check()
    await client.post("sos", headers=elder, json={})
    now = utcnow()
    async with Session() as db, db.begin():
        await db.execute(
            update(AlertHistory).values(
                created_at=now - timedelta(hours=1), expires_at=now - timedelta(minutes=1)
            )
        )
        await db.execute(update(PushJob).values(expires_at=now - timedelta(minutes=1)))
    await drain()
    first = (await client.get(HISTORY + "?limit=1", headers=carer)).json()
    [second] = await rows(client, carer, "?limit=1&before=" + first["next"])
    assert first["alerts"][0]["id"] != second["id"]
    assert all(r["delivery"] == "UNCONFIRMED" for r in await rows(client, carer))
    assert (await client.get(HISTORY + "?limit=51", headers=carer)).status_code == 422
    async with Session() as db, db.begin():
        await db.execute(update(AlertHistory).values(created_at=now - timedelta(days=31)))
    assert not await rows(client, carer)
    await drain()
    async with Session() as db:
        assert not await db.scalar(select(AlertHistory))


async def test_seed_and_rejoin_do_not_restore_previous_alerts(client):
    elder, user, carer, _, link = await family(client)
    await client.post("sync/batch", headers=elder, json={"medications": [medicine(user, earlier())]})
    await check()
    [item] = await rows(client, carer)
    async with Session() as db, db.begin():
        await db.execute(delete(AlertHistory))
        await (await db.connection()).run_sync(seed_history)
    assert (await rows(client, carer))[0]["id"] == item["id"]
    updated = await client.delete("care-links/" + link["link_id"], headers=elder)
    invite = updated.json()["user"]["invite_code"]
    assert (
        await client.post(
            "care-links/join", headers=carer, json={"invite_code": invite, "relationship": "Child"}
        )
    ).status_code == 200
    assert not await rows(client, carer)
    assert not (await client.get("alerts", headers=carer)).json()["alerts"]
    assert (await client.get("inbox/" + item["id"], headers=carer)).status_code == 404
