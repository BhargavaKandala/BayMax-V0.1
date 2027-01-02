"""Free pilot video visits. All time comparisons use the server clock."""

from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime, StrictBool
from sqlalchemy import select, update

from app.api.v1.credentials import Credential, verified
from app.api.v1.vitals import elder
from app.core.auth import Current, DoctorPhone, limiter
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.models.tables import Appointment, User, VisitPlan, VisitRecord
from app.schemas.dto import Payload

router = APIRouter(tags=["Video appointments"])
DURATION = timedelta(minutes=15)
EARLY = timedelta(minutes=5)
HORIZON = timedelta(days=14)


class Publish(Payload):
    starts_at: AwareDatetime
    approve: StrictBool


class Book(Payload):
    approve: StrictBool
    replaces: UUID | None = None
    follow_up_of: UUID | None = None


def overlap(start):
    return (
        Appointment.starts_at > start - DURATION,
        Appointment.starts_at < start + DURATION,
        Appointment.cancelled_at.is_(None),
    )


def summary(slot, now, valid=True, shared=False):
    end = slot.starts_at + DURATION
    if slot.cancelled_at:
        status = "CANCELLED"
    elif now >= end or shared:
        status = "ENDED"
    elif not valid:
        status = "UNAVAILABLE"
    elif slot.elder_id:
        status = "BOOKED"
    else:
        status = "OPEN"
    return dict(
        id=slot.id,
        starts_at=slot.starts_at,
        ends_at=end,
        status=status,
        can_join=status == "BOOKED" and now >= slot.starts_at - EARLY,
        can_cancel=slot.cancelled_at is None and now < end and not shared,
    )


def doctor_info(c):
    return dict(id=c.id, full_name=c.full_name, council=c.council, registration=c.registration)


@router.post("/doctor/appointments")
async def publish(body: Publish, phone: DoctorPhone, db: DB):
    limiter.check("publish:" + phone, 40)
    await lock_writes(db)
    # All publishers for one registration serialize before the overlap check.
    c = await db.scalar(select(Credential).filter_by(phone=phone).where(*verified()).with_for_update())
    if not c:
        raise HTTPException(403, "Current verification required")
    now = utcnow()
    start = body.starts_at
    if (
        not body.approve
        or start.second
        or start.microsecond
        or not now < start <= now + HORIZON
        or start + DURATION > c.expires_at
    ):
        raise HTTPException(
            422, "Choose a future whole minute within 14 days and your registration period"
        )
    if await db.scalar(
        select(Appointment.id).where(Appointment.credential_id == c.id, *overlap(start))
    ):
        raise HTTPException(409, "Overlapping slot")
    slot = Appointment(credential_id=c.id, starts_at=start)
    db.add(slot)
    await db.commit()
    return summary(slot, now)


@router.get("/doctor/appointments")
async def calendar(phone: DoctorPhone, db: DB):
    now = utcnow()
    rows = await db.execute(
        select(Appointment, User.full_name, VisitRecord.shared_at)
        .join(Credential, Appointment.credential_id == Credential.id)
        .outerjoin(VisitRecord, VisitRecord.appointment_id == Appointment.id)
        .outerjoin(User, Appointment.elder_id == User.id)
        .where(Credential.phone == phone, *verified(), Appointment.starts_at >= now - timedelta(days=7))
        .order_by(Appointment.starts_at)
    )
    return {
        "items": [
            dict(**summary(slot, now, shared=bool(shared)), patient=None if slot.cancelled_at else name)
            for slot, name, shared in rows
        ]
    }


@router.get("/appointments")
async def appointments(actor: Current, db: DB):
    elder(actor)
    now = utcnow()
    mine, openings = [], []
    valid = select(Credential.id).where(*verified())
    rows = await db.execute(
        select(Appointment, Credential, Credential.id.in_(valid), VisitRecord.shared_at)
        .join(Credential)
        .outerjoin(VisitRecord, VisitRecord.appointment_id == Appointment.id)
        .where(
            Appointment.starts_at >= now - timedelta(days=7),
            (Appointment.elder_id == actor.id)
            | (
                Appointment.elder_id.is_(None)
                & Appointment.cancelled_at.is_(None)
                & (Appointment.starts_at > now)
                & (Credential.phone != actor.phone_number)
                & Credential.id.in_(valid)
            ),
        )
        .order_by(Appointment.starts_at, Appointment.id)
    )
    for slot, c, current, shared in rows:
        if slot.elder_id is None and (not current or slot.starts_at + DURATION > c.expires_at):
            continue
        target = mine if slot.elder_id else openings
        target.append(dict(**summary(slot, now, current, bool(shared)), doctor=doctor_info(c)))
    return {"items": mine, "openings": openings}


@router.post("/appointments/{slot_id}/book")
async def book(slot_id: UUID, body: Book, actor: Current, db: DB):
    elder(actor)
    if (
        not body.approve
        or slot_id in (body.replaces, body.follow_up_of)
        or (body.follow_up_of and body.replaces)
    ):
        raise HTTPException(422, "Review the appointment before booking")
    limiter.check("book:" + str(actor.id), 20)
    await lock_writes(db)
    # Lock this elder before checking other bookings, including different doctors.
    await db.scalar(select(User.id).filter_by(id=actor.id).with_for_update())
    row = (
        await db.execute(
            select(Appointment, Credential)
            .join(Credential)
            .where(Appointment.id == slot_id, Credential.phone != actor.phone_number, *verified())
            .with_for_update()
        )
    ).first()
    if not row:
        raise HTTPException(404, "Slot unavailable")
    target, c = row
    now = utcnow()
    if target.cancelled_at or target.starts_at <= now or target.starts_at + DURATION > c.expires_at:
        raise HTTPException(409, "Slot no longer open")
    if target.elder_id and target.elder_id != actor.id:
        raise HTTPException(409, "Slot no longer open")
    old = None
    plan = None
    source = body.follow_up_of
    if body.replaces:
        source = await db.scalar(
            select(VisitPlan.appointment_id).where(VisitPlan.next_id == body.replaces)
        )
    if source:
        parent = await db.scalar(
            select(Appointment)
            .join(VisitRecord)
            .where(
                Appointment.id == source,
                Appointment.elder_id == actor.id,
                Appointment.credential_id == c.id,
                Appointment.cancelled_at.is_(None),
                VisitRecord.shared_at.is_not(None),
                VisitRecord.removed_at.is_(None),
            )
            .with_for_update()
        )
        if not parent:
            raise HTTPException(404, "Visit unavailable")
        if target.starts_at < parent.starts_at + DURATION:
            raise HTTPException(409, "Choose a time after this visit")
        plan = await db.get(VisitPlan, source, with_for_update=True)
        if plan and plan.next_id == target.id and target.elder_id == actor.id:
            return summary(target, now)
        if target.elder_id or (plan and plan.next_id != body.replaces):
            raise HTTPException(409, "Follow-up already booked")
        if not plan:
            plan = VisitPlan(appointment_id=source, patient=actor.full_name)
            db.add(plan)
    if target.elder_id == actor.id:
        return summary(target, now)
    if body.replaces:
        old = await db.scalar(
            select(Appointment)
            .where(
                Appointment.id == body.replaces,
                Appointment.elder_id == actor.id,
                Appointment.credential_id == c.id,
                Appointment.cancelled_at.is_(None),
                Appointment.starts_at > now,
            )
            .with_for_update()
        )
        if not old or await db.get(VisitRecord, old.id):
            raise HTTPException(409, "Original booking changed")
    conflicts = select(Appointment.id).where(
        Appointment.elder_id == actor.id, *overlap(target.starts_at)
    )
    if old:
        conflicts = conflicts.where(Appointment.id != old.id)
    if await db.scalar(conflicts):
        raise HTTPException(409, "Overlapping appointment")
    if old:
        old.cancelled_at = now
    if plan:
        plan.next_id = target.id
    target.elder_id = actor.id
    target.booked_at = now
    await db.commit()
    return summary(target, now)


async def cancel(db, query, booked):
    await lock_writes(db)
    slot = await db.scalar(query.with_for_update())
    if not slot:
        raise HTTPException(404, "Appointment unavailable")
    if not slot.cancelled_at:
        record = await db.get(VisitRecord, slot.id)
        if record and record.shared_at:
            raise HTTPException(409, "Visit completed")
        if slot.starts_at + DURATION <= utcnow() or bool(slot.elder_id) != booked:
            raise HTTPException(409, "Appointment changed")
        slot.cancelled_at = utcnow()
        await db.execute(update(VisitPlan).where(VisitPlan.next_id == slot.id).values(next_id=None))
        await db.commit()
    return {"cancelled": True}


@router.delete("/appointments/{slot_id}")
async def cancel_mine(slot_id: UUID, actor: Current, db: DB):
    elder(actor)
    return await cancel(db, select(Appointment).filter_by(id=slot_id, elder_id=actor.id), True)


@router.delete("/doctor/appointments/{slot_id}")
async def cancel_slot(slot_id: UUID, booked: bool, phone: DoctorPhone, db: DB):
    query = (
        select(Appointment)
        .join(Credential)
        .where(Appointment.id == slot_id, Credential.phone == phone, *verified())
    )
    return await cancel(db, query, booked)
