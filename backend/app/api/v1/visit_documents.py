"""Visit-specific PDF permissions, independent of vitals and other visits."""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from pydantic import StrictBool
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.api.v1.credentials import Credential, verified
from app.api.v1.visits import WINDOW, writable
from app.api.v1.vitals import elder
from app.core.auth import Current, DoctorPhone, limiter
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.visit_pdf import UnsupportedText, render_visit
from app.models.tables import Appointment, User, VisitPlan, VisitRecord
from app.schemas.dto import Payload

router = APIRouter(tags=["Consultation PDF"])


class Access(Payload):
    allow: StrictBool


def available(slot_id):
    return (
        Appointment.id == slot_id,
        Appointment.cancelled_at.is_(None),
        VisitRecord.shared_at.is_not(None),
        VisitRecord.removed_at.is_(None),
    )


@router.post("/appointments/{slot_id}/pdf-access")
async def permission(slot_id: UUID, body: Access, actor: Current, db: DB):
    elder(actor)
    await lock_writes(db)
    query = (
        select(VisitRecord)
        .join(Appointment)
        .join(Credential)
        .where(*available(slot_id), Appointment.elder_id == actor.id)
    )
    if body.allow:
        query = query.where(*verified(), VisitRecord.connected_at > utcnow() - WINDOW)
    if not await db.scalar(query.with_for_update()):
        raise HTTPException(404, "Visit unavailable")
    plan = await db.get(VisitPlan, slot_id, with_for_update=True)
    if not plan and body.allow:
        plan = VisitPlan(appointment_id=slot_id, patient=actor.full_name)
        db.add(plan)
    if plan:
        plan.allow_pdf = body.allow
    await db.commit()
    return {"allow_pdf": body.allow}


async def generate(db, slot_id, *, patient=None, phone=None):
    def permitted():
        query = (
            select(VisitRecord, Appointment, Credential, User.full_name)
            .join(Appointment, Appointment.id == VisitRecord.appointment_id)
            .join(Credential, Credential.id == Appointment.credential_id)
            .join(User, User.id == Appointment.elder_id)
            .where(*available(slot_id))
        )
        if phone:
            return query.join(VisitPlan, VisitPlan.appointment_id == VisitRecord.appointment_id).where(
                *writable(phone), VisitPlan.allow_pdf.is_(True)
            )
        return query.where(Appointment.elder_id == patient)

    limiter.check("visit-pdf:" + str(phone or patient), 10)
    row = (await db.execute(permitted())).first()
    if not row:
        raise HTTPException(404, "Visit unavailable")
    record, slot, doctor, name = row
    plan = await db.get(VisitPlan, slot_id)
    data = dict(
        reference=slot_id.hex[:10].upper(),
        starts_at=slot.starts_at,
        patient=plan.patient if plan else name,
        doctor=doctor.full_name,
        council=doctor.council,
        registration=doctor.registration,
        shared_at=record.shared_at,
        discussion=record.discussion,
        follow_up=record.follow_up,
        review_days=plan.review_days if plan else None,
        prescription=plan.medicines if plan else [],
    )
    await db.commit()
    try:
        pdf = await run_in_threadpool(render_visit, data)
    except UnsupportedText as exc:
        raise HTTPException(
            422, "This text cannot be printed reliably. Read the in-app summary."
        ) from exc
    # Do not release a stale copy after revocation or deletion during rendering.
    await lock_writes(db)
    if not await db.scalar(permitted().with_for_update()):
        raise HTTPException(404, "Visit unavailable")
    await db.commit()
    return Response(
        pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="BayMax-consultation.pdf"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get(
    "/appointments/{slot_id}/consultation.pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
)
async def download(slot_id: UUID, actor: Current, db: DB):
    elder(actor)
    return await generate(db, slot_id, patient=actor.id)


@router.get(
    "/doctor/appointments/{slot_id}/consultation.pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
)
async def doctor_copy(slot_id: UUID, phone: DoctorPhone, db: DB):
    return await generate(db, slot_id, phone=phone)
