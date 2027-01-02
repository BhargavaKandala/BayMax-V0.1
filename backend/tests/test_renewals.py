import asyncio
from datetime import datetime, time, timedelta
from uuid import UUID

import pytest
from sqlalchemy import select, update
from test_api import profile, taken
from test_appointments import BASE
from test_prescriptions import request_body
from test_visit_plans import PLAN, RX, completed
from test_vitals import doctor

from app.api.v1 import renewals
from app.core.config import IST, utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import CourseOrigin, DoctorCredential, Renewal, ScheduleAuditLog


async def setup_course(client):
    elder, _, carer, viewer, _, slot = await completed(client)
    res = await client.post(f"{BASE}/{slot}/prescription-reminder", headers=elder, json=request_body())
    assert res.is_success, res.text
    return elder, carer, viewer, slot, res.json()


async def ask(client, auth, med, **changes):
    return await client.post(
        f"courses/{med['id']}/renewals",
        headers=auth,
        json=dict(version=med["client_updated_at"], days=6, approve=True) | changes,
    )


async def decide(client, auth, rid, **changes):
    start = max(
        utcnow().astimezone(IST).date() + timedelta(days=4), renewals.utcnow().astimezone(IST).date()
    )
    return await client.post(
        f"doctor/renewals/{rid}/decision",
        headers=auth,
        json=dict(
            decision="APPROVE",
            confirm=True,
            days=4,
            starts_on=None if changes.get("decision") == "DECLINE" else str(start),
        )
        | changes,
    )


async def accept(client, auth, result, med=None, **changes):
    return await client.post(
        f"renewals/{result['id']}/apply",
        headers=auth,
        json=dict(
            approve=True,
            through_date=result["through_date"],
            reviewed={med["id"]: med["client_updated_at"]} if med else {},
        )
        | changes,
    )


async def courses(client, auth):
    response = await client.get("courses", headers=auth)
    assert response.headers["cache-control"] == "no-store"
    return response.json()["items"]


async def test_renewal_is_private_and_requires_all_three_confirmations(client):
    elder, carer, viewer, slot, med = await setup_course(client)
    other, _ = await profile(client, 4)
    another = await doctor(client, "+919000000008")
    assert (await client.get("courses", headers=carer)).status_code == 403
    assert (await client.get("courses", headers=viewer)).status_code == 401
    assert (await ask(client, carer, med)).status_code == 403
    assert (await ask(client, other, med)).status_code == 404
    assert not await courses(client, other)
    for inputs in (
        dict(approve=False),
        dict(days=True),
        dict(days=91),
        dict(days=0),
        dict(dose="change"),
    ):
        assert (await ask(client, elder, med, **inputs)).status_code == 422
    initial = (await courses(client, elder))[0]
    assert initial["status"] == "ACTIVE" and initial["total"] >= 3 and initial["taken"] == 0
    request = (await ask(client, elder, med)).json()
    rid = request["id"]
    assert (await ask(client, elder, med)).status_code == 409
    assert not (await client.get("doctor/renewals", headers=another)).json()["items"]
    assert (await decide(client, another, rid)).status_code == 404
    assert (await decide(client, elder, rid)).status_code == 401
    [record] = (await client.get("doctor/renewals", headers=viewer)).json()["items"]
    assert record["line"] == RX and PLAN["discussion"] not in str(record)
    assert set(record) == {"patient", "line", "id", "requested_at", "expires_at", "days", "prior_end"}
    for inputs in (
        dict(confirm=False),
        dict(days=7),
        dict(days=None),
        dict(decision="DECLINE"),
        dict(days=True),
    ):
        assert (await decide(client, viewer, rid, **inputs)).status_code == 422
    assert (await decide(client, viewer, rid, starts_on="2000-01-01")).status_code == 409
    approved = (await decide(client, viewer, rid)).json()
    assert approved["approved_days"] == 4
    assert approved["status"] == "APPROVED"
    assert (await decide(client, viewer, rid)).status_code == 409
    assert not (await client.get("doctor/renewals", headers=viewer)).json()["items"]
    before = (await courses(client, elder))[0]
    assert before["medicine"]["through_date"] == med["through_date"]
    assert (await accept(client, carer, approved, med)).status_code == 403
    assert (await accept(client, other, approved, med)).status_code == 404
    assert (await accept(client, elder, approved, med, approve=False)).status_code == 422
    assert (await accept(client, elder, approved, med, through_date="2099-01-02")).status_code == 409
    assert (await accept(client, elder, approved)).status_code == 409
    res = await accept(client, elder, approved, med)
    assert res.is_success, res.text
    assert res.json()["id"] == med["id"] and res.json()["through_date"] == approved["through_date"]
    assert (await accept(client, elder, approved, med)).status_code == 409
    [after] = await courses(client, elder)
    assert after["total"] == initial["total"] + 4 and after["renewals"][0]["status"] == "APPLIED"
    assert after["medicine"]["dosage"] == med["dosage"]
    assert (await client.delete(f"{BASE}/{slot}/summary", headers=elder)).is_success
    [after] = await courses(client, elder)
    assert (
        not after["doctor"]
        and not after["renewals"]
        and after["medicine"]["through_date"] == approved["through_date"]
    )
    async with Session() as db:
        assert not await db.scalar(select(CourseOrigin))
        assert not await db.scalar(select(Renewal))
        assert len((await db.scalars(select(ScheduleAuditLog))).all()) == 2


async def test_withdraw_decline_and_expiry_never_extend(client):
    elder, _, viewer, _, med = await setup_course(client)
    rid = (await ask(client, elder, med)).json()["id"]
    assert (await client.delete(f"renewals/{rid}", headers=elder)).is_success
    assert (await decide(client, viewer, rid)).status_code == 409
    rid = (await ask(client, elder, med)).json()["id"]
    assert (await decide(client, viewer, rid, decision="DECLINE", days=None)).json()[
        "status"
    ] == "DECLINED"
    rid = (await ask(client, elder, med)).json()["id"]
    approved = (await decide(client, viewer, rid)).json()
    async with Session() as db:
        await db.execute(
            update(Renewal)
            .where(Renewal.id == UUID(rid))
            .values(expires_at=utcnow() - timedelta(seconds=1))
        )
        await db.commit()
    assert (await accept(client, elder, approved, med)).status_code == 409
    [course] = await courses(client, elder)
    assert [e["status"] for e in course["renewals"]] == ["EXPIRED", "DECLINED", "WITHDRAWN"]
    assert course["medicine"]["through_date"] == med["through_date"]


@pytest.mark.parametrize("event", ["archive", "edit", "revoke", "erase"])
async def test_change_invalidates_approval(client, event):
    elder, _, viewer, slot, med = await setup_course(client)
    approved = (await decide(client, viewer, (await ask(client, elder, med)).json()["id"])).json()
    if event == "erase":
        assert (await client.delete(f"{BASE}/{slot}/summary", headers=elder)).is_success
    elif event == "revoke":
        async with Session() as db:
            await db.execute(update(DoctorCredential).values(status="REVOKED"))
            await db.commit()
    else:
        change = med | dict(
            is_active=event != "archive",
            reminder_times=["07:00"],
            client_updated_at=utcnow().isoformat(),
        )
        assert (
            await client.post("sync/batch", headers=elder, json={"medications": [change]})
        ).is_success
    assert (await accept(client, elder, approved, med)).status_code in (404, 409)
    [course] = await courses(client, elder)
    assert course["medicine"]["through_date"] == med["through_date"]
    if event == "archive":
        assert course["status"] == "ARCHIVED"
    if event == "edit":
        assert course["renewals"][0]["status"] == "CHANGED"


async def test_completed_course_and_restart_do_not_fill_gap(client, monkeypatch):
    elder, _, viewer, _, med = await setup_course(client)
    day = utcnow().astimezone(IST).date()
    when = datetime.combine(day + timedelta(days=1), time(12), IST)
    # Seed one recorded slot for a future simulated clock without bypassing API access checks.
    from app.models.tables import DoseLog

    log = taken(med, when)
    async with Session() as db:
        db.add(
            DoseLog(
                id=UUID(log["id"]),
                medication_id=UUID(med["id"]),
                elder_id=UUID(med["elder_id"]),
                scheduled_date=when.date(),
                scheduled_time=when.time(),
                taken_at=when,
                client_updated_at=when,
                status="TAKEN",
            )
        )
        await db.commit()
    future = when + timedelta(days=5)
    monkeypatch.setattr(renewals, "utcnow", lambda: future)
    from app.schemas import dto

    monkeypatch.setattr(dto, "utcnow", lambda: future)
    [old] = await courses(client, elder)
    assert old["status"] == "ENDED" and old["taken"] == 1 and old["due"] == old["total"]
    rid = (await ask(client, elder, med)).json()["id"]
    approved = (await decide(client, viewer, rid)).json()
    assert approved["starts_on"] == str(future.date())
    res = await accept(client, elder, approved)
    assert res.is_success, res.text
    assert res.json()["id"] != med["id"]
    new, old = await courses(client, elder)
    assert not old["doctor"] and old["taken"] == 1
    assert new["due"] == new["taken"] == 0 and new["total"] == 3
    assert (await ask(client, elder, med)).status_code == 409


@pytest.mark.skipif(is_sqlite, reason="Requires row locks")
async def test_concurrent_requests_and_acceptance_are_single_use(client):
    elder, _, viewer, _, med = await setup_course(client)
    both = await asyncio.gather(*(ask(client, elder, med) for _ in range(2)))
    assert sorted(r.status_code for r in both) == [200, 409]
    rid = next(r.json()["id"] for r in both if r.is_success)
    both = await asyncio.gather(*(decide(client, viewer, rid) for _ in range(2)))
    assert sorted(r.status_code for r in both) == [200, 409]
    result = next(r.json() for r in both if r.is_success)
    both = await asyncio.gather(*(accept(client, elder, result, med) for _ in range(2)))
    assert sorted(r.status_code for r in both) == [200, 409]
