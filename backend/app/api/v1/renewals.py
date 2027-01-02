"""Renewals share one pilot line with its prescriber, never a dose log or the whole chart."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import AwareDatetime, Field, StrictBool
from sqlalchemy import or_, select

from app.api.v1.appointments import doctor_info
from app.api.v1.credentials import Credential, verified
from app.api.v1.prescriptions import normalized
from app.api.v1.sync import apply_medication
from app.api.v1.vitals import elder
from app.api.v1.weekly import version_slots
from app.core.auth import Current, DoctorPhone, limiter
from app.core.config import IST, utcnow
from app.core.db import DB, lock_writes
from app.core.schedule import times_for
from app.models.tables import (
    Appointment,
    CourseOrigin,
    DoseLog,
    Medication,
    Renewal,
    ScheduleAuditLog,
    User,
    VisitPlan,
    VisitRecord,
)
from app.schemas.dto import MedicationDTO, Payload

router = APIRouter(tags=["Courses and renewals"])
WINDOW = timedelta(days=7)


class Ask(Payload):
    version: AwareDatetime
    days: int = Field(strict=True, ge=1, le=90)
    approve: StrictBool


class Review(Payload):
    decision: Literal["APPROVE", "DECLINE"]
    days: int | None = Field(default=None, strict=True, ge=1, le=90)
    starts_on: date | None = None
    confirm: StrictBool


class Accept(Payload):
    through_date: date
    reviewed: dict[UUID, AwareDatetime]
    approve: StrictBool


def sources():
    return (
        select(Medication, CourseOrigin, VisitPlan, Credential)
        .join(CourseOrigin, CourseOrigin.medication_id == Medication.id)
        .join(VisitPlan, VisitPlan.appointment_id == CourseOrigin.appointment_id)
        .join(VisitRecord, VisitRecord.appointment_id == VisitPlan.appointment_id)
        .join(Appointment, Appointment.id == VisitPlan.appointment_id)
        .join(Credential, Credential.id == Appointment.credential_id)
        .where(
            Appointment.elder_id == Medication.elder_id,
            Appointment.cancelled_at.is_(None),
            VisitRecord.removed_at.is_(None),
            VisitRecord.shared_at.is_not(None),
            Medication.is_active.is_(True),
            Medication.through_date.is_not(None),
            *verified(),
        )
    )


def state(r, med, now):
    if r.status in ("PENDING", "APPROVED"):
        if r.version != med.client_updated_at or not med.is_active:
            return "CHANGED"
        if now >= r.expires_at:
            return "EXPIRED"
    return r.status


def event(r, med, now):
    return dict(
        id=r.id,
        status=state(r, med, now),
        days=r.days,
        prior_end=r.prior_end,
        requested_at=r.requested_at,
        decided_at=r.decided_at,
        expires_at=r.expires_at,
        approved_days=(r.through_date - r.starts_on).days + 1 if r.through_date else None,
        starts_on=r.starts_on,
        through_date=r.through_date,
        applied_at=r.applied_at,
    )


@router.get("/courses")
async def courses(actor: Current, db: DB):
    elder(actor)
    now = utcnow()
    today = now.astimezone(IST).date()
    meds = (
        await db.scalars(
            select(Medication)
            .where(Medication.elder_id == actor.id, Medication.through_date.is_not(None))
            .order_by(Medication.created_at.desc())
        )
    ).all()
    if not meds:
        return {"items": []}
    ids = [m.id for m in meds]
    doctors = {
        m.id: doctor_info(c)
        for m, _, _, c in await db.execute(sources().where(Medication.elder_id == actor.id))
    }
    renewals = defaultdict(list)
    for r in await db.scalars(
        select(Renewal)
        .where(Renewal.medication_id.in_(ids))
        .order_by(Renewal.requested_at.desc(), Renewal.id)
    ):
        renewals[r.medication_id].append(r)
    edits = defaultdict(list)
    for raw in await db.scalars(
        select(ScheduleAuditLog.snapshot).where(ScheduleAuditLog.medication_id.in_(ids))
    ):
        version = MedicationDTO.model_validate(raw)
        edits[version.id].append(version)
    confirmed = set(
        (
            await db.execute(
                select(DoseLog.medication_id, DoseLog.scheduled_date, DoseLog.scheduled_time).where(
                    DoseLog.elder_id == actor.id,
                    DoseLog.medication_id.in_(ids),
                    DoseLog.status == "TAKEN",
                )
            )
        ).all()
    )
    result = []
    for med in meds:
        stop = datetime.combine(med.through_date + timedelta(days=1), time.min, IST)
        total = due = taken = 0
        for when, _ in version_slots(med, edits[med.id], med.created_at, stop):
            if when >= stop:
                continue
            total += 1
            if when <= now:
                due += 1
                taken += int((med.id, when.date(), when.time()) in confirmed)
        past = renewals[med.id]
        status = "ARCHIVED" if not med.is_active else "ENDED" if today > med.through_date else "ACTIVE"
        result.append(
            dict(
                medicine=MedicationDTO.model_validate(med),
                status=status,
                due=due,
                taken=taken,
                total=total,
                doctor=None if any(r.successor_id for r in past) else doctors.get(med.id),
                renewals=[event(r, med, now) for r in past],
            )
        )
    return {"items": result}


async def lock_owner(db, actor):
    elder(actor)
    await lock_writes(db)
    await db.scalar(select(User.id).where(User.id == actor.id).with_for_update(key_share=True))


@router.post("/courses/{medication_id}/renewals")
async def ask(medication_id: UUID, body: Ask, actor: Current, db: DB):
    await lock_owner(db, actor)
    if not body.approve:
        raise HTTPException(422, "Confirm the renewal request")
    limiter.check("renewal:" + str(actor.id), 20)
    med = await db.scalar(
        sources()
        .where(Medication.elder_id == actor.id, Medication.id == medication_id)
        .with_for_update()
    )
    if not med:
        raise HTTPException(404, "Course unavailable")
    now = utcnow()
    prior = await db.scalars(select(Renewal).where(Renewal.medication_id == med.id))
    if med.client_updated_at != body.version or any(
        r.successor_id or state(r, med, now) in ("PENDING", "APPROVED") for r in prior
    ):
        raise HTTPException(409, "Review the latest course")
    row = Renewal(
        medication_id=med.id,
        version=med.client_updated_at,
        days=body.days,
        prior_end=med.through_date,
        requested_at=now,
        expires_at=now + WINDOW,
        status="PENDING",
    )
    db.add(row)
    await db.commit()
    return event(row, med, now)


def requests():
    return sources().join(Renewal, Renewal.medication_id == Medication.id).add_columns(Renewal)


@router.get("/doctor/renewals")
async def pending(phone: DoctorPhone, db: DB):
    now = utcnow()
    rows = await db.execute(
        requests()
        .where(
            Credential.phone == phone,
            Renewal.status == "PENDING",
            Renewal.expires_at > now,
            Renewal.version == Medication.client_updated_at,
        )
        .order_by(Renewal.requested_at)
    )
    return {
        "items": [
            dict(
                id=r.id,
                patient=plan.patient,
                line=plan.medicines[origin.line],
                days=r.days,
                prior_end=r.prior_end,
                requested_at=r.requested_at,
                expires_at=r.expires_at,
            )
            for _, origin, plan, _, r in rows
        ]
    }


@router.post("/doctor/renewals/{request_id}/decision")
async def decide(request_id: UUID, body: Review, phone: DoctorPhone, db: DB):
    approve = body.decision == "APPROVE"
    if (
        not body.confirm
        or approve != (body.days is not None)
        or approve != (body.starts_on is not None)
    ):
        raise HTTPException(422, "Review the decision")
    await lock_writes(db)
    row = (
        await db.execute(
            requests().where(Credential.phone == phone, Renewal.id == request_id).with_for_update()
        )
    ).first()
    if not row:
        raise HTTPException(404, "Request unavailable")
    med, _, _, _, r = row
    now = utcnow()
    if state(r, med, now) != "PENDING":
        raise HTTPException(409, "Request changed")
    if approve:
        if body.days > r.days:
            raise HTTPException(422, "Cannot exceed the requested days")
        r.starts_on = max(r.prior_end + timedelta(days=1), now.astimezone(IST).date())
        if body.starts_on != r.starts_on:
            raise HTTPException(409, "Review the current dates")
        r.through_date = r.starts_on + timedelta(days=body.days - 1)
        # Never apply a lapsed approval retroactively.
        r.expires_at = min(
            now + WINDOW, datetime.combine(r.starts_on + timedelta(days=1), time.min, IST)
        )
    r.status = "APPROVED" if approve else "DECLINED"
    r.decided_at = now
    await db.commit()
    return event(r, med, now)


@router.delete("/renewals/{request_id}")
async def withdraw(request_id: UUID, actor: Current, db: DB):
    await lock_owner(db, actor)
    r = await db.scalar(
        select(Renewal)
        .join(Medication, Medication.id == Renewal.medication_id)
        .where(Medication.elder_id == actor.id, Renewal.id == request_id)
        .with_for_update()
    )
    if not r:
        raise HTTPException(404, "Request unavailable")
    if r.status not in ("PENDING", "APPROVED"):
        raise HTTPException(409, "Request closed")
    r.status = "WITHDRAWN"
    await db.commit()
    return {"withdrawn": True}


@router.post("/renewals/{request_id}/apply")
async def accept(
    request_id: UUID, body: Accept, actor: Current, db: DB, tasks: BackgroundTasks
) -> MedicationDTO:
    await lock_owner(db, actor)
    if not body.approve:
        raise HTTPException(422, "Confirm the new dates")
    row = (
        await db.execute(
            requests()
            .where(Medication.elder_id == actor.id, Renewal.id == request_id)
            .with_for_update()
        )
    ).first()
    if not row:
        raise HTTPException(404, "Request unavailable")
    med, origin, _, _, r = row
    now = utcnow()
    today = now.astimezone(IST).date()
    if (
        state(r, med, now) != "APPROVED"
        or r.through_date != body.through_date
        or r.prior_end != med.through_date
        or med.client_updated_at >= now
    ):
        raise HTTPException(409, "Review the latest approval")
    active = (
        await db.scalars(
            select(Medication).where(
                Medication.elder_id == actor.id,
                Medication.is_active.is_(True),
                or_(Medication.through_date.is_(None), Medication.through_date >= today),
            )
        )
    ).all()
    if {m.id: m.client_updated_at for m in active} != body.reviewed or any(
        m.id != med.id and normalized(m.name) == normalized(med.name) for m in active
    ):
        raise HTTPException(409, "Schedule changed or duplicate")
    # A course resumed after its end gets a fresh ID. Never create doses in the gap.
    restart = today > med.through_date
    data = MedicationDTO.model_validate(med)
    data.through_date = r.through_date
    data.client_updated_at = now
    if restart:
        data.id = uuid4()
        data.created_by = actor.id
        data.created_at = now
        data.slot_starts = {}
    if not any(at > now for i in range(7) for at in times_for(data, r.starts_on + timedelta(days=i))):
        raise HTTPException(422, "No future reminder in the approved period")
    await apply_medication(db, actor, data, tasks, extension=not restart)
    if restart:
        db.add(
            CourseOrigin(medication_id=data.id, appointment_id=origin.appointment_id, line=origin.line)
        )
        r.successor_id = data.id
    r.status = "APPLIED"
    r.applied_at = now
    await db.commit()
    return data
