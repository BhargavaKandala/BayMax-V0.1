"""Reminders contain timing only. Notes require a confirmed two-party call."""

from datetime import datetime, time, timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field, StrictBool, model_validator
from sqlalchemy import delete, select

from app.api.v1 import video
from app.api.v1.appointments import DURATION, EARLY, doctor_info
from app.api.v1.credentials import Credential, verified
from app.api.v1.vitals import elder
from app.core.auth import Current, DoctorPhone
from app.core.config import IST, utcnow
from app.core.db import DB, lock_writes
from app.models.tables import Appointment, User, VisitPlan, VisitRecord
from app.schemas.dto import Payload

router = APIRouter(tags=["Visit reminders and summaries"])
WINDOW = timedelta(days=7)
NOTICE = timedelta(minutes=10)


class PrescriptionItem(Payload):
    name: str = Field(min_length=1, max_length=120)
    strength: str = Field(min_length=1, max_length=60)
    dose: str = Field(min_length=1, max_length=60)
    route: str = Field(min_length=1, max_length=60)
    frequency: str = Field(min_length=1, max_length=100)
    duration: str = Field(min_length=1, max_length=80)
    instructions: str = Field(default="", max_length=240)


class Note(Payload):
    discussion: str = Field(min_length=1, max_length=1600)
    follow_up: str = Field(default="", max_length=800)
    approve: StrictBool
    prescription: list[PrescriptionItem] = Field(default_factory=list, max_length=8)
    approve_prescription: StrictBool = False
    review_days: int | None = Field(default=None, strict=True, ge=1, le=90)

    @model_validator(mode="after")
    def review(self):
        if bool(self.prescription) != self.approve_prescription:
            raise ValueError("Review the pilot prescription separately")
        names = {" ".join(m.name.casefold().split()) for m in self.prescription}
        if len(names) != len(self.prescription):
            raise ValueError("Review duplicate entries")
        return self


async def reminders(db, owner):
    now = utcnow()
    appointments = await db.scalars(
        select(Appointment)
        .join(Credential)
        .outerjoin(VisitRecord)
        .where(
            owner,
            *verified(),
            Appointment.elder_id.is_not(None),
            Appointment.cancelled_at.is_(None),
            Appointment.starts_at > now - DURATION,
            VisitRecord.shared_at.is_(None),
        )
        .order_by(Appointment.starts_at)
    )
    return dict(
        now=now,
        items=[
            dict(
                id=a.id,
                starts_at=a.starts_at,
                remind_at=a.starts_at - NOTICE,
                join_at=a.starts_at - EARLY,
                ends_at=a.starts_at + DURATION,
            )
            for a in appointments
        ],
    )


@router.get("/appointments/reminders")
async def mine(actor: Current, db: DB):
    elder(actor)
    result = await reminders(db, Appointment.elder_id == actor.id)
    # Keep clinical text and doctor identity out of both Android and the home screen.
    rows = await db.execute(
        select(Appointment.id, Appointment.starts_at, VisitPlan.review_days)
        .join(Credential, Credential.id == Appointment.credential_id)
        .join(VisitPlan, VisitPlan.appointment_id == Appointment.id)
        .join(VisitRecord, VisitRecord.appointment_id == Appointment.id)
        .where(
            Appointment.elder_id == actor.id,
            Appointment.cancelled_at.is_(None),
            VisitRecord.removed_at.is_(None),
            VisitRecord.shared_at.is_not(None),
            VisitPlan.review_days.is_not(None),
            VisitPlan.next_id.is_(None),
            *verified(),
        )
    )
    reviews = []
    for slot, start, days in rows:
        day = start.astimezone(IST).date() + timedelta(days=days)
        end = datetime.combine(day + timedelta(days=1), time.min, IST)
        if result["now"] < end:
            reviews.append(
                dict(
                    id=slot,
                    suggested=day,
                    remind_at=datetime.combine(day, time(9), IST),
                    ends_at=end,
                )
            )
    result["reviews"] = sorted(reviews, key=lambda review: review["suggested"])
    return result


@router.get("/doctor/appointments/reminders")
async def schedule(phone: DoctorPhone, db: DB):
    return await reminders(db, Credential.phone == phone)


def note(record, plan=None, next_time=None):
    return dict(
        discussion=record.discussion,
        follow_up=record.follow_up,
        shared_at=record.shared_at,
        prescription=plan.medicines if plan else [],
        review_days=plan.review_days if plan else None,
        allow_pdf=bool(plan and plan.allow_pdf),
        next_time=next_time,
    )


async def plans(db, rows):
    ids = [r.appointment_id for r, _, _ in rows if r.shared_at]
    if not ids:
        return {}
    details = await db.execute(
        select(VisitPlan, Appointment.starts_at)
        .outerjoin(Appointment, Appointment.id == VisitPlan.next_id)
        .where(VisitPlan.appointment_id.in_(ids))
    )
    return {p.appointment_id: (p, t) for p, t in details}


@router.get("/appointments/summaries")
async def received(actor: Current, db: DB):
    elder(actor)
    rows = await db.execute(
        select(VisitRecord, Appointment, Credential)
        .join(Appointment, VisitRecord.appointment_id == Appointment.id)
        .join(Credential, Appointment.credential_id == Credential.id)
        .where(
            Appointment.elder_id == actor.id,
            VisitRecord.shared_at.is_not(None),
            VisitRecord.removed_at.is_(None),
        )
        .order_by(VisitRecord.shared_at.desc())
    )
    rows = rows.all()
    extras = await plans(db, rows)
    active = set(
        await db.scalars(
            select(Credential.id).where(Credential.id.in_({c.id for _, _, c in rows}), *verified())
        )
    )
    cutoff = utcnow() - WINDOW
    return {
        "items": [
            dict(
                id=a.id,
                starts_at=a.starts_at,
                doctor=doctor_info(c),
                can_allow_pdf=c.id in active and r.connected_at > cutoff,
                can_follow_up=c.id in active,
                summary=note(r, *extras.get(a.id, ())),
            )
            for r, a, c in rows
        ]
    }


def writable(phone):
    return (
        Credential.phone == phone,
        *verified(),
        Appointment.cancelled_at.is_(None),
        Appointment.elder_id.is_not(None),
        VisitRecord.connected_at > utcnow() - WINDOW,
        VisitRecord.removed_at.is_(None),
    )


def ongoing(visit):
    return any(s.visit == visit for s in video.sessions.values())


@router.get("/doctor/appointments/summaries")
async def reviewed(phone: DoctorPhone, db: DB):
    video.purge()
    rows = await db.execute(
        select(VisitRecord, Appointment, User.full_name)
        .join(Appointment, VisitRecord.appointment_id == Appointment.id)
        .join(Credential, Appointment.credential_id == Credential.id)
        .join(User, User.id == Appointment.elder_id)
        .where(*writable(phone))
        .order_by(VisitRecord.connected_at.desc())
    )
    rows = rows.all()
    extras = await plans(db, rows)
    return {
        "items": [
            dict(
                id=a.id,
                starts_at=a.starts_at,
                patient=extras[a.id][0].patient if a.id in extras else name,
                summary=note(r, *extras.get(a.id, ())) if r.shared_at else None,
            )
            for r, a, name in rows
            if not ongoing(a.id)
        ]
    }


@router.post("/doctor/appointments/{slot_id}/summary")
async def publish(slot_id: UUID, body: Note, phone: DoctorPhone, db: DB):
    if not body.approve:
        raise HTTPException(422, "Review before sharing")
    await lock_writes(db)
    record = await db.scalar(
        select(VisitRecord)
        .join(Appointment)
        .join(Credential)
        .where(Appointment.id == slot_id, *writable(phone))
        .with_for_update()
    )
    if not record:
        raise HTTPException(404, "Visit unavailable")
    medicines = [m.model_dump() for m in body.prescription]
    if record.shared_at:
        plan = await db.get(VisitPlan, slot_id)
        if (
            record.discussion != body.discussion
            or record.follow_up != body.follow_up
            or (plan.medicines if plan else []) != medicines
            or (plan.review_days if plan else None) != body.review_days
        ):
            raise HTTPException(409, "Already shared")
        return note(record, plan)
    video.purge()
    if ongoing(slot_id):
        raise HTTPException(409, "Leave the call before completing this visit")
    patient = await db.scalar(
        select(User.full_name)
        .join(Appointment, Appointment.elder_id == User.id)
        .where(Appointment.id == slot_id)
    )
    plan = VisitPlan(
        appointment_id=slot_id, patient=patient, medicines=medicines, review_days=body.review_days
    )
    db.add(plan)
    record.discussion = body.discussion
    record.follow_up = body.follow_up
    record.shared_at = utcnow()
    await db.commit()
    video.close_room(slot_id)
    return note(record, plan)


@router.delete("/appointments/{slot_id}/summary")
async def remove(slot_id: UUID, actor: Current, db: DB):
    elder(actor)
    await lock_writes(db)
    record = await db.scalar(
        select(VisitRecord)
        .join(Appointment)
        .where(
            Appointment.elder_id == actor.id,
            Appointment.id == slot_id,
            VisitRecord.shared_at.is_not(None),
        )
        .with_for_update()
    )
    if not record:
        raise HTTPException(404, "Summary unavailable")
    if not record.removed_at:
        record.discussion = record.follow_up = None
        record.removed_at = utcnow()
        await db.execute(delete(VisitPlan).where(VisitPlan.appointment_id == slot_id))
        await db.commit()
    return {"removed": True}
