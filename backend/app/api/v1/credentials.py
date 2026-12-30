"""Doctor applications, registry status and operator decisions."""

from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field, StrictBool, field_validator
from sqlalchemy import and_, or_, select, update
from sqlalchemy.exc import IntegrityError

from app.core.auth import DoctorPhone, limiter
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.registry import check_registration, normalize, provider
from app.models.tables import DoctorCredential as Credential
from app.schemas.dto import Payload

router = APIRouter(tags=["Doctor credentials"])
CORRECTION_FIELDS = ("full_name", "council", "registration")


class Application(Payload):
    replaces: UUID | None = None
    allow_doctrace: StrictBool = False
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
        registry_paused=bool(c.registry and not current_match(c)),
        expires_at=c.expires_at,
    )


def verified():
    current = Credential.registry.is_(None)
    if provider():
        current = or_(
            current,
            and_(
                Credential.registry == provider(),
                Credential.registry_result.in_(("BOUND", "MATCH")),
                Credential.registry_until > utcnow(),
            ),
        )
    return (Credential.status == "VERIFIED", Credential.expires_at > utcnow(), current)


def current_match(c):
    return (
        c.registry == provider()
        and c.registry_result in ("BOUND", "MATCH")
        and c.registry_until
        and c.registry_until > utcnow()
    )


def result(c):
    state = c.status
    outcome = c.registry_result
    if c.registry and not c.correction_field and not current_match(c) and outcome != "REVIEW":
        outcome = "UNAVAILABLE"
    if state == "VERIFIED":
        if c.expires_at <= utcnow():
            state = "EXPIRED"
        elif c.registry and not current_match(c):
            state = "ON_HOLD"
    return dict(
        status=state,
        registry_result=outcome,
        provider=provider(),
        registry=c.registry,
        submitted_at=c.submitted_at,
        registry_checked=c.registry_checked,
        registry_until=c.registry_until,
        correction_field=c.correction_field,
        **identity(c),
    )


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
        return {"status": "NEW", "provider": provider()}
    return result(c)


@router.get("/doctor/credential/history")
async def application_history(phone: DoctorPhone, db: DB):
    rows = await db.scalars(
        select(Credential)
        .filter_by(phone=phone)
        .order_by(Credential.submitted_at.desc(), Credential.id.desc())
        .limit(10)
    )
    items = []
    for c in rows:
        state = result(c)["status"]
        if state == "PENDING" and c.correction_field:
            state = "CORRECTION"
        items.append(
            dict(
                status=state,
                submitted_at=c.submitted_at,
                council=c.council,
                registration=c.registration,
                registry=c.registry,
                correction_field=c.correction_field,
            )
        )
    return {"items": items}


@router.post("/doctor/credential")
async def apply(body: Application, phone: DoctorPhone, db: DB):
    limiter.check("registration:" + phone, 5, seconds=300)
    source = provider()
    if body.allow_doctrace != (source == "DOCTRACE"):
        raise HTTPException(409, "Refresh and confirm the current verification method")
    await lock_writes(db)
    await expire(db)
    if body.replaces:
        await close_pending(db, phone, body.replaces, body)
    c = Credential(
        phone=phone, registry=source, **body.model_dump(exclude={"replaces", "allow_doctrace"})
    )
    db.add(c)
    try:
        await db.commit()
    except IntegrityError as exc:
        raise HTTPException(409, "An application is already pending or verified") from exc
    return result(await check_registration(db, c))


async def close_pending(db, phone, key, replacement=None):
    current = await db.scalar(
        select(Credential).filter_by(id=key, phone=phone, status="PENDING").with_for_update()
    )
    if not current:
        raise HTTPException(409, "Application is no longer pending")
    field = current.correction_field
    if replacement and field:
        if field not in CORRECTION_FIELDS or normalize(getattr(current, field)) == normalize(
            getattr(replacement, field)
        ):
            raise HTTPException(409, "Correct the requested field before resubmitting")
    current.status = "REPLACED" if replacement else "WITHDRAWN"
    current.revoked_at, current.revoked_by = utcnow(), "applicant"
    await db.flush()


@router.delete("/doctor/credential/{key}")
async def withdraw(key: UUID, phone: DoctorPhone, db: DB):
    await lock_writes(db)
    await close_pending(db, phone, key)
    await db.commit()
    return {"status": "WITHDRAWN"}


async def decide(db, key: UUID, action, reviewer, source=None, until=None, *, field=None):
    await lock_writes(db)
    await expire(db)
    c = await db.get(Credential, key, with_for_update=True, populate_existing=True)
    if not c or c.status != ("VERIFIED" if action == "revoke" else "PENDING"):
        raise ValueError("Application unavailable or already decided")
    now = utcnow()
    if not reviewer.strip() or len(reviewer) > 80:
        raise ValueError("Supply the reviewer's identifier")
    if c.correction_field and action != "reject":
        raise ValueError("A corrected application is required")
    if action == "revoke":
        c.status, c.revoked_by, c.revoked_at = "REVOKED", reviewer, now
    else:
        if action == "correct":
            if field not in CORRECTION_FIELDS:
                raise ValueError("Specify a field to correct")
            c.correction_field = field
            c.registry_result, c.registry_until = None, None
        elif action == "approve":
            if c.registry and not current_match(c):
                raise ValueError("A current registry match is required")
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
