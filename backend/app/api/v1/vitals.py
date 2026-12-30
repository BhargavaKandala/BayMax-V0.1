"""Elder-owned readings and read-only, time-limited access for a paired phone."""

import secrets
from datetime import timedelta
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import AwareDatetime, Field, StrictBool, model_validator
from sqlalchemy import delete, select, tuple_, update
from sqlalchemy.exc import IntegrityError

from app.api.v1.credentials import Credential, identity, verified
from app.core.auth import Current, DoctorPhone, limiter
from app.core.config import IST, utcnow
from app.core.db import DB, lock_writes
from app.core.doctor_pdf import render_report
from app.models.tables import DoctorActivity, DoctorShare, DoseLog, Medication, User, Vital
from app.schemas.dto import Payload, Phone

router = APIRouter(tags=["Vitals and doctor consent"])
WINDOW = timedelta(days=30)
Number = Annotated[int, Field(strict=True, gt=0, le=9999)]


class Reading(Payload):
    kind: Literal["BP", "GLUCOSE", "PULSE"]
    value: Number
    diastolic: Number | None = None
    measured_at: AwareDatetime = Field(default_factory=utcnow)

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.kind == "BP":
            if self.diastolic is None or self.diastolic >= self.value:
                raise ValueError("Enter both pressure values in order")
        elif self.diastolic is not None:
            raise ValueError("Only pressure has a second value")
        now = utcnow()
        if not now - WINDOW <= self.measured_at <= now + timedelta(minutes=1):
            raise ValueError("Use a time in the past 30 days")
        return self


class Pair(Payload):
    phone: Phone
    code: str = Field(pattern=r"^[0-9]{8}$")


class Consent(Pair):
    credential_id: UUID
    approve: StrictBool
    include_doses: StrictBool = False
    allow_pdf: StrictBool = False


def elder(actor):
    if actor.role != "ELDER":
        raise HTTPException(403, "Only the elder can manage readings or consent")


async def readings(db, owner):
    result = await db.scalars(
        select(Vital)
        .filter_by(elder_id=owner)
        .where(Vital.measured_at >= utcnow() - WINDOW)
        .order_by(Vital.measured_at.desc(), Vital.id)
    )
    return [
        dict(id=v.id, kind=v.kind, value=v.value, diastolic=v.diastolic, measured_at=v.measured_at)
        for v in result
    ]


def active():
    return (
        DoctorShare.credential_id == Credential.id,
        DoctorShare.phone == Credential.phone,
        *verified(),
        DoctorShare.approved_at.is_not(None),
        DoctorShare.revoked_at.is_(None),
        DoctorShare.expires_at > utcnow(),
    )


@router.get("/vitals")
async def mine(actor: Current, db: DB):
    elder(actor)
    shares = await db.execute(
        select(DoctorShare, Credential)
        .join(Credential)
        .where(
            DoctorShare.elder_id == actor.id,
            DoctorShare.phone == Credential.phone,
            DoctorShare.approved_at.is_not(None),
            DoctorShare.revoked_at.is_(None),
            DoctorShare.expires_at > utcnow(),
            Credential.status == "VERIFIED",
            Credential.expires_at > utcnow(),
        )
    )
    return {
        "readings": await readings(db, actor.id),
        "shares": [
            dict(
                id=s.id,
                phone=s.phone,
                include_doses=s.include_doses,
                allow_pdf=s.allow_pdf,
                expires_at=s.expires_at,
                doctor=identity(c),
            )
            for s, c in shares
        ],
    }


@router.post("/vitals")
async def record(
    batch: Annotated[list[Reading], Field(min_length=1, max_length=100)], actor: Current, db: DB
):
    elder(actor)
    limiter.check("vitals:" + str(actor.id), 30)
    db.add_all(Vital(elder_id=actor.id, **r.model_dump()) for r in batch)
    try:
        await db.commit()
    except IntegrityError as exc:
        raise HTTPException(409, "Duplicate reading time. Nothing saved.") from exc
    return {"saved": len(batch)}


@router.delete("/vitals/{reading_id}")
async def remove(reading_id: UUID, actor: Current, db: DB):
    elder(actor)
    await db.execute(delete(Vital).filter_by(id=reading_id, elder_id=actor.id))
    await db.commit()
    return {"removed": True}


@router.post("/doctor/code")
async def issue(phone: DoctorPhone, db: DB):
    limiter.check("doctor-code:" + phone, 5)
    await lock_writes(db)
    c = await db.scalar(select(Credential).filter_by(phone=phone).where(*verified()).with_for_update())
    if not c:
        raise HTTPException(403, "Verified registration required")
    await db.execute(
        delete(DoctorShare).where(
            DoctorShare.approved_at.is_(None),
            (DoctorShare.phone == phone) | (DoctorShare.expires_at <= utcnow()),
        )
    )
    invite = DoctorShare(
        phone=phone,
        credential_id=c.id,
        code=str(secrets.randbelow(90000000) + 10000000),
        expires_at=min(c.expires_at, utcnow() + timedelta(minutes=15)),
    )
    db.add(invite)
    try:
        await db.commit()
    except IntegrityError as exc:
        raise HTTPException(409, "Generate another code") from exc
    return {"code": invite.code, "expires_at": invite.expires_at}


async def pairing(body, actor, db):
    elder(actor)
    if body.phone == actor.phone_number:
        raise HTTPException(422, "Confirm a different recipient")
    limiter.check("consent:" + str(actor.id), 8, seconds=300)
    await lock_writes(db)
    result = await db.execute(
        select(DoctorShare, Credential)
        .join(Credential)
        .where(
            DoctorShare.phone == body.phone,
            DoctorShare.code == body.code,
            DoctorShare.elder_id.is_(None),
            DoctorShare.revoked_at.is_(None),
            DoctorShare.expires_at > utcnow(),
            Credential.phone == body.phone,
            *verified(),
        )
        .with_for_update()
    )
    pair = result.first()
    if not pair:
        raise HTTPException(404, "Invalid or expired code")
    return pair


@router.post("/doctor/preview")
async def preview(body: Pair, actor: Current, db: DB):
    _, c = await pairing(body, actor, db)
    return identity(c)


@router.post("/doctor/consent")
async def approve(body: Consent, actor: Current, db: DB):
    if not body.approve:
        raise HTTPException(422, "Explicit approval required")
    invite, c = await pairing(body, actor, db)
    if c.id != body.credential_id:
        raise HTTPException(404, "Registration changed")
    now = utcnow()
    # Renewing with narrower consent must also close any previous broader grant.
    replaced = await db.scalars(
        update(DoctorShare)
        .filter_by(elder_id=actor.id, phone=body.phone)
        .where(
            DoctorShare.revoked_at.is_(None),
            DoctorShare.approved_at.is_not(None),
            DoctorShare.expires_at > now,
        )
        .values(revoked_at=now)
        .returning(DoctorShare.id)
    )
    for old_id in replaced:
        db.add(DoctorActivity(share_id=old_id, event="REPLACED", created_at=now))
    invite.code = None
    invite.elder_id = actor.id
    invite.include_doses = body.include_doses
    invite.allow_pdf = body.allow_pdf
    invite.approved_at = now
    invite.expires_at = min(c.expires_at, now + timedelta(days=7))
    db.add(DoctorActivity(share_id=invite.id, event="APPROVED_PDF" if body.allow_pdf else "APPROVED"))
    await db.commit()
    return {"id": invite.id, "expires_at": invite.expires_at}


@router.delete("/doctor/consent/{share_id}")
async def revoke(share_id: UUID, actor: Current, db: DB):
    elder(actor)
    changed = await db.scalar(
        update(DoctorShare)
        .filter_by(id=share_id, elder_id=actor.id, revoked_at=None)
        .where(DoctorShare.approved_at.is_not(None), DoctorShare.expires_at > utcnow())
        .values(revoked_at=utcnow())
        .returning(DoctorShare.id)
    )
    if changed:
        db.add(DoctorActivity(share_id=share_id, event="REVOKED"))
    await db.commit()
    return {"revoked": True}


@router.delete("/doctor/consent/{share_id}/pdf")
async def stop_pdf(share_id: UUID, actor: Current, db: DB):
    elder(actor)
    changed = await db.scalar(
        update(DoctorShare)
        .filter_by(id=share_id, elder_id=actor.id, revoked_at=None, allow_pdf=True)
        .where(DoctorShare.approved_at.is_not(None), DoctorShare.expires_at > utcnow())
        .values(allow_pdf=False)
        .returning(DoctorShare.id)
    )
    if changed:
        db.add(DoctorActivity(share_id=share_id, event="PDF_OFF"))
    await db.commit()
    return {"allow_pdf": False}


@router.get("/doctor/activity")
async def activity(actor: Current, db: DB, before: UUID | None = None):
    elder(actor)
    a = DoctorActivity
    query = (
        select(
            a,
            Credential.full_name,
            Credential.council,
            Credential.registration,
            DoctorShare.include_doses,
        )
        .join(DoctorShare, DoctorShare.id == a.share_id)
        .join(Credential, Credential.id == DoctorShare.credential_id)
        .where(DoctorShare.elder_id == actor.id, a.created_at >= utcnow() - WINDOW)
    )
    if before:
        cursor = (await db.execute(query.where(a.id == before))).first()
        if not cursor:
            raise HTTPException(404, "Activity unavailable")
        query = query.where(tuple_(a.created_at, a.id) < (cursor[0].created_at, before))
    rows = (await db.execute(query.order_by(a.created_at.desc(), a.id.desc()).limit(21))).all()
    return {
        "items": [
            dict(
                id=item.id,
                event=item.event,
                at=item.created_at,
                days=item.days,
                full_name=name,
                council=council,
                registration=registration,
                include_doses=doses,
            )
            for item, name, council, registration, doses in rows[:20]
        ],
        "more": len(rows) > 20,
    }


@router.get("/doctor/shares")
async def shared(phone: DoctorPhone, db: DB):
    rows = await db.execute(
        select(DoctorShare.id, User.full_name, DoctorShare.expires_at)
        .join(User, User.id == DoctorShare.elder_id)
        .join(Credential, Credential.id == DoctorShare.credential_id)
        .where(DoctorShare.phone == phone, *active())
    )
    return {"shares": [dict(row._mapping) for row in rows]}


@router.get("/doctor/shares/{share_id}")
async def review(share_id: UUID, phone: DoctorPhone, db: DB):
    accessed = utcnow()
    today = accessed.astimezone(IST).date()
    seen = select(DoctorActivity.id).filter_by(share_id=share_id, view_day=today).exists()
    row = (
        await db.execute(
            select(DoctorShare, seen)
            .filter_by(id=share_id, phone=phone)
            .join(Credential)
            .where(*active())
        )
    ).first()
    if not row:
        raise HTTPException(404, "Access unavailable")
    grant, recorded = row
    if not recorded:
        # Serialize simultaneous first reads. Subsequent polls need no write lock.
        await db.commit()
        await lock_writes(db)
        grant = await db.scalar(
            select(DoctorShare)
            .filter_by(id=share_id, phone=phone)
            .join(Credential)
            .where(*active())
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if not grant:
            raise HTTPException(404, "Access unavailable")
        if not await db.scalar(select(seen)):
            db.add(DoctorActivity(share_id=share_id, event="VIEW", view_day=today, created_at=accessed))
    result = await report_data(db, grant)
    if not recorded:
        await db.commit()
    return result


async def report_data(db, grant):
    result = {
        "allow_pdf": grant.allow_pdf,
        "as_of": utcnow(),
        "readings": await readings(db, grant.elder_id),
        "doses": None,
        "expires_at": grant.expires_at,
    }
    if grant.include_doses:
        rows = await db.execute(
            select(Medication.name, DoseLog.taken_at)
            .join(DoseLog, Medication.id == DoseLog.medication_id)
            .where(
                DoseLog.elder_id == grant.elder_id,
                Medication.elder_id == grant.elder_id,
                DoseLog.status == "TAKEN",
                DoseLog.taken_at >= utcnow() - WINDOW,
                DoseLog.taken_at <= utcnow(),
            )
            .order_by(DoseLog.taken_at.desc())
        )
        result["doses"] = [dict(row._mapping) for row in rows]
    return result


@router.get(
    "/doctor/shares/{share_id}/report.pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
)
async def download(share_id: UUID, phone: DoctorPhone, db: DB, days: Literal["7", "30"] = "7"):
    limiter.check("doctor-pdf:" + phone, 10)

    def permitted():
        return (
            select(DoctorShare, User.full_name, Credential.full_name)
            .join(User, User.id == DoctorShare.elder_id)
            .join(Credential, Credential.id == DoctorShare.credential_id)
            .where(
                DoctorShare.id == share_id,
                DoctorShare.phone == phone,
                DoctorShare.allow_pdf.is_(True),
                *active(),
            )
        )

    row = (await db.execute(permitted())).first()
    if not row:
        raise HTTPException(404, "Access unavailable")
    grant, elder_name, doctor_name = row
    data = await report_data(db, grant)
    await db.commit()
    pdf = await run_in_threadpool(render_report, data, int(days), elder_name, doctor_name)
    # An elder or reviewer may have revoked access during rendering.
    await lock_writes(db)
    if not await db.scalar(permitted().with_for_update()):
        raise HTTPException(404, "Access unavailable")
    db.add(DoctorActivity(share_id=share_id, event="PDF", days=int(days)))
    await db.commit()
    return Response(
        pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="BayMax-report-{days}d.pdf"',
            "X-Content-Type-Options": "nosniff",
        },
    )
