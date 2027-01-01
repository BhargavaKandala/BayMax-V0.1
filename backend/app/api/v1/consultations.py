"""A pairing code authorizes one written exchange, independently of vital sharing."""

from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field, StrictBool
from sqlalchemy import delete, select

from app.api.v1.credentials import Credential, verified
from app.api.v1.vitals import Pair, elder, pairing
from app.core.auth import Current, DoctorPhone, limiter
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.models.tables import Consultation, User
from app.schemas.dto import Payload

router = APIRouter(tags=["Written consultations"])


class Medicine(Payload):
    name: str = Field(min_length=1, max_length=150)
    dosage: str = Field(min_length=1, max_length=60)
    proposed: StrictBool = False


class Ask(Pair):
    credential_id: UUID
    approve: StrictBool
    question: str = Field(min_length=1, max_length=800)
    medicines: list[Medicine] = Field(default_factory=list, max_length=50)


class Reply(Payload):
    reply: str = Field(min_length=1, max_length=1600)


def entry(item, name):
    return dict(
        id=item.id,
        name=name,
        question=item.question,
        medicines=item.medicines,
        created_at=item.created_at,
        expires_at=item.expires_at,
        reply=item.reply,
        answered_at=item.answered_at,
    )


@router.post("/consultations")
async def ask(body: Ask, actor: Current, db: DB):
    elder(actor)
    if not body.approve:
        raise HTTPException(422, "Review and approve this question first")
    invite, doctor = await pairing(body, actor, db)
    if doctor.id != body.credential_id:
        raise HTTPException(404, "Registration changed")
    now = utcnow()
    item = Consultation(
        elder_id=actor.id,
        credential_id=doctor.id,
        question=body.question,
        medicines=[m.model_dump() for m in body.medicines],
        created_at=now,
        expires_at=min(doctor.expires_at, now + timedelta(days=7)),
    )
    # Consume the locked invitation. No grant, schedule lookup or ongoing sync.
    await db.delete(invite)
    db.add(item)
    await db.commit()
    return entry(item, doctor.full_name)


@router.get("/consultations")
async def mine(actor: Current, db: DB):
    elder(actor)
    rows = await db.execute(
        select(Consultation, Credential.full_name)
        .join(Credential)
        .where(Consultation.elder_id == actor.id)
        .order_by(Consultation.created_at.desc(), Consultation.id)
    )
    return {"items": [entry(item, name) for item, name in rows]}


@router.delete("/consultations/{item_id}")
async def remove(item_id: UUID, actor: Current, db: DB):
    elder(actor)
    await db.execute(delete(Consultation).filter_by(id=item_id, elder_id=actor.id))
    await db.commit()
    return {"removed": True}


def available(phone):
    return (
        Credential.phone == phone,
        *verified(),
        Consultation.expires_at > utcnow(),
    )


@router.get("/doctor/consultations")
async def incoming(phone: DoctorPhone, db: DB):
    rows = await db.execute(
        select(Consultation, User.full_name)
        .join(Credential, Consultation.credential_id == Credential.id)
        .join(User, Consultation.elder_id == User.id)
        .where(*available(phone))
        .order_by(Consultation.answered_at.is_not(None), Consultation.created_at.desc())
    )
    return {"items": [entry(item, name) for item, name in rows]}


@router.post("/doctor/consultations/{item_id}/reply")
async def respond(item_id: UUID, body: Reply, phone: DoctorPhone, db: DB):
    limiter.check("consult-reply:" + phone, 20)
    await lock_writes(db)
    item = await db.scalar(
        select(Consultation)
        .join(Credential)
        .where(Consultation.id == item_id, *available(phone))
        .with_for_update()
    )
    if not item or item.expires_at <= utcnow():
        raise HTTPException(404, "Consultation unavailable")
    if item.answered_at:
        if item.reply == body.reply:
            return {"answered": True}
        raise HTTPException(409, "A reply has already been sent")
    item.reply = body.reply
    item.answered_at = utcnow()
    await db.commit()
    return {"answered": True}
