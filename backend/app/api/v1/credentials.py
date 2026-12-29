"""A doctor may apply and see their own review. Only the operator CLI can decide."""

from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.core.auth import DoctorPhone, limiter
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.models.tables import DoctorCredential as Credential
from app.schemas.dto import Payload

router = APIRouter(tags=["Doctor credentials"])


class Application(Payload):
    full_name: str = Field(min_length=2, max_length=120)
    council: str = Field(min_length=2, max_length=100)
    registration: str = Field(min_length=2, max_length=40, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9./-]+$")

    @field_validator("full_name", "council", "registration")
    @classmethod
    def clean(cls, value, info):
        if not value.isprintable():
            raise ValueError("Use printable text")
        return value if info.field_name == "full_name" else " ".join(value.upper().split())


def identity(c):
    return dict(
        id=c.id,
        full_name=c.full_name,
        council=c.council,
        registration=c.registration,
        expires_at=c.expires_at,
    )


def verified():
    return (Credential.status == "VERIFIED", Credential.expires_at > utcnow())


async def expire(db):
    await db.execute(
        update(Credential)
        .where(Credential.status == "VERIFIED", Credential.expires_at <= utcnow())
        .values(status="EXPIRED")
    )


@router.get("/doctor/credential")
async def status(phone: DoctorPhone, db: DB):
    c = await db.scalar(
        select(Credential).filter_by(phone=phone).order_by(Credential.submitted_at.desc()).limit(1)
    )
    if not c:
        return {"status": "NEW"}
    state = c.status
    if state == "VERIFIED" and c.expires_at <= utcnow():
        state = "EXPIRED"
    return dict(status=state, **identity(c))


@router.post("/doctor/credential")
async def apply(body: Application, phone: DoctorPhone, db: DB):
    limiter.check("registration:" + phone, 5, seconds=300)
    await lock_writes(db)
    await expire(db)
    c = Credential(phone=phone, **body.model_dump())
    db.add(c)
    try:
        await db.commit()
    except IntegrityError as exc:
        raise HTTPException(409, "An application is already pending or verified") from exc
    return dict(status=c.status, **identity(c))


async def decide(db, key: UUID, action, reviewer, source=None, until=None):
    await lock_writes(db)
    await expire(db)
    c = await db.get(Credential, key, with_for_update=True)
    if not c or c.status != ("VERIFIED" if action == "revoke" else "PENDING"):
        raise ValueError("Application unavailable or already decided")
    now = utcnow()
    if not reviewer.strip() or len(reviewer) > 80:
        raise ValueError("Supply the reviewer's identifier")
    if action == "revoke":
        c.status, c.revoked_by, c.revoked_at = "REVOKED", reviewer, now
    else:
        if action == "approve":
            if (
                not source
                or not source.strip()
                or len(source) > 200
                or not until
                or not now < until <= now + timedelta(days=365)
            ):
                raise ValueError("Specify the register reference and a review deadline within 365 days")
            c.source, c.expires_at, c.status = source, until, "VERIFIED"
        elif action == "reject":
            c.status = "REJECTED"
        else:
            raise ValueError("Invalid decision")
        c.reviewed_at, c.reviewer = now, reviewer
    try:
        await db.commit()
    except IntegrityError as exc:
        raise ValueError("Registration already verified for another account") from exc
