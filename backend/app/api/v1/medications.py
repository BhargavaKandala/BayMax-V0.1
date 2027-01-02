from datetime import date as CalendarDate
from datetime import time
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import and_, func, or_, select, type_coerce

from app.core.auth import Current, check_access, limiter
from app.core.config import IST, utcnow
from app.core.db import DB
from app.core.interactions import check_interactions
from app.core.notifications import deliver, enqueue
from app.core.schedule import make_slot, times_for
from app.models.tables import CareLink, DoseLog, Medication, ScheduleAuditLog, User, json_column
from app.schemas.dto import Nudge, Today

router = APIRouter(prefix="/elders/{elder_id}", tags=["Medicine schedule"])


@router.get("/interactions")
async def interactions(elder_id: UUID, actor: Current, db: DB, response: Response):
    await check_access(db, actor, elder_id)
    response.headers["Cache-Control"] = "private, no-store"
    names = await db.scalars(
        select(Medication.name)
        .filter_by(elder_id=elder_id, is_active=True)
        .where(
            or_(
                Medication.through_date.is_(None),
                Medication.through_date >= utcnow().astimezone(IST).date(),
            )
        )
    )
    return check_interactions(names)


def public_schedule(snapshot):
    if not snapshot:
        return None
    fields = (
        "name",
        "dosage",
        "food_instruction",
        "frequency_type",
        "days_of_week",
        "reminder_times",
        "is_active",
    )
    result = {field: snapshot[field] for field in fields}
    if snapshot.get("through_date"):
        result["through_date"] = snapshot["through_date"]
    return result


@router.get("/schedule-history")
async def schedule_history(
    elder_id: UUID,
    actor: Current,
    db: DB,
    before: UUID | None = None,
    limit: int = Query(default=10, ge=1, le=30),
):
    await check_access(db, actor, elder_id)
    audit = ScheduleAuditLog
    # Apply link boundaries before computing the prior version. An old link's history
    # must not leak through the first "before" panel after someone rejoins.
    scope = [Medication.elder_id == elder_id]
    if actor.role == "CARETAKER":
        joined = select(CareLink.created_at).filter_by(elder_id=elder_id, caretaker_id=actor.id)
        scope.append(audit.created_at >= joined.scalar_subquery())
    order = (audit.created_at, audit.id)
    prior = func.lag(audit.snapshot).over(partition_by=audit.medication_id, order_by=order)
    history = (
        select(
            audit.id,
            audit.action,
            audit.created_at,
            audit.snapshot,
            User.role,
            type_coerce(prior, json_column).label("prior"),
        )
        .join(Medication, Medication.id == audit.medication_id)
        .join(User, User.id == audit.actor_id)
        .where(*scope)
        .subquery()
    )
    h = history.c
    statement = select(history)
    if before:
        stamp = await db.scalar(
            select(audit.created_at)
            .join(Medication, Medication.id == audit.medication_id)
            .where(*scope, audit.id == before)
        )
        if stamp is None:
            raise HTTPException(404, "Schedule history unavailable")
        statement = statement.where(
            or_(h.created_at < stamp, and_(h.created_at == stamp, h.id < before))
        )
    rows = (
        await db.execute(statement.order_by(h.created_at.desc(), h.id.desc()).limit(limit + 1))
    ).all()
    entries = [
        dict(
            id=r.id,
            action=r.action,
            at=r.created_at,
            role=r.role,
            previous=public_schedule(r.prior),
            schedule=public_schedule(r.snapshot),
        )
        for r in rows[:limit]
    ]
    return {"items": entries, "next": entries[-1]["id"] if len(rows) > limit else None}


@router.get("/today")
async def today(elder_id: UUID, actor: Current, db: DB, date: CalendarDate | None = None) -> Today:
    await check_access(db, actor, elder_id)
    now = utcnow()
    day = date or now.astimezone(IST).date()
    meds = await db.scalars(select(Medication).filter_by(elder_id=elder_id, is_active=True))
    logs = await db.scalars(select(DoseLog).filter_by(elder_id=elder_id, scheduled_date=day))
    lookup = {(log.medication_id, log.scheduled_time): log for log in logs}
    slots = [
        make_slot(med, when, lookup.get((med.id, when.time())), now)
        for med in meds
        for when in times_for(med, day)
    ]
    slots.sort(key=lambda dose: (dose.time, dose.med_name))
    count = sum(dose.status == "TAKEN" for dose in slots)
    return Today(adherence_pct=round(100 * count / len(slots)) if slots else 0, doses=slots)


@router.post("/nudge")
async def nudge(elder_id: UUID, body: Nudge, actor: Current, db: DB):
    if actor.role != "CARETAKER":
        raise HTTPException(403, "Only a caretaker can send reminders")
    await check_access(db, actor, elder_id)
    limiter.check(f"nudge:{actor.id}:{elder_id}", 3)
    med = await db.get(Medication, body.medication_id)
    now = utcnow().astimezone(IST)
    day = now.date()
    scheduled = time.fromisoformat(body.scheduled_time)
    if not med or med.elder_id != elder_id:
        raise HTTPException(404, "No matching dose today")
    slot = next((t for t in times_for(med, day) if t.time() == scheduled), None)
    if not slot:
        raise HTTPException(404, "No matching dose today")
    log = await db.scalar(
        select(DoseLog).filter_by(medication_id=med.id, scheduled_date=day, scheduled_time=scheduled)
    )
    if make_slot(med, slot, log, now).status in {"TAKEN", "SNOOZED"}:
        raise HTTPException(409, "Dose already recorded or snoozed")
    job_id = enqueue(
        db,
        elder_id,
        "NUDGE",
        med,
        caretaker_id=str(actor.id),
        med_name=med.name,
        scheduled_date=day.isoformat(),
        scheduled_time=body.scheduled_time,
    )
    await db.commit()
    return {"status": "NUDGE_SENT" if await deliver(job_id) else "NUDGE_QUEUED"}
