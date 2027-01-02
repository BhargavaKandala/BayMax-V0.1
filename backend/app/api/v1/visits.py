"""Reminders contain timing only. Notes require a confirmed two-party call."""

from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field, StrictBool
from sqlalchemy import select

from app.api.v1 import video
from app.api.v1.appointments import DURATION, EARLY, doctor_info
from app.api.v1.credentials import Credential, verified
from app.api.v1.vitals import elder
from app.core.auth import Current, DoctorPhone
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.models.tables import Appointment, User, VisitRecord
from app.schemas.dto import Payload

router = APIRouter(tags=["Visit reminders and summaries"])
WINDOW = timedelta(days=7)
NOTICE = timedelta(minutes=10)


class Note(Payload):
    discussion: str = Field(min_length=1, max_length=1600)
    follow_up: str = Field(default="", max_length=800)
    approve: StrictBool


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
    return await reminders(db, Appointment.elder_id == actor.id)


@router.get("/doctor/appointments/reminders")
async def schedule(phone: DoctorPhone, db: DB):
    return await reminders(db, Credential.phone == phone)


def note(record):
    return dict(discussion=record.discussion, follow_up=record.follow_up, shared_at=record.shared_at)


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
    return {
        "items": [
            dict(id=a.id, starts_at=a.starts_at, doctor=doctor_info(c), summary=note(r))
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
    return {
        "items": [
            dict(id=a.id, starts_at=a.starts_at, patient=name, summary=note(r) if r.shared_at else None)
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
    if record.shared_at:
        if record.discussion != body.discussion or record.follow_up != body.follow_up:
            raise HTTPException(409, "Already shared")
        return note(record)
    video.purge()
    if ongoing(slot_id):
        raise HTTPException(409, "Leave the call before completing this visit")
    record.discussion = body.discussion
    record.follow_up = body.follow_up
    record.shared_at = utcnow()
    await db.commit()
    video.close_room(slot_id)
    return note(record)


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
        await db.commit()
    return {"removed": True}
