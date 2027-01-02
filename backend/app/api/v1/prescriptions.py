"""Only the elder can turn a private, unsigned pilot entry into a bounded reminder."""

from datetime import date, timedelta
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import AwareDatetime, Field, StrictBool
from sqlalchemy import or_, select

from app.api.v1.appointments import doctor_info
from app.api.v1.credentials import Credential, verified
from app.api.v1.sync import apply_medication
from app.api.v1.vitals import elder
from app.core.auth import Current
from app.core.config import IST, utcnow
from app.core.db import DB, lock_writes
from app.core.interactions import ingredient
from app.core.schedule import times_for
from app.models.tables import Appointment, CourseOrigin, Medication, User, VisitPlan, VisitRecord
from app.schemas.dto import Clock, Food, MedicationDTO, Payload

router = APIRouter(prefix="/appointments", tags=["Prescription history"])


class Import(Payload):
    line: int = Field(strict=True, ge=0, le=7)
    approve: StrictBool
    starts_on: date
    through_date: date
    days_of_week: list[Annotated[int, Field(strict=True, ge=0, le=6)]] = Field(
        min_length=1, max_length=7
    )
    reminder_times: list[Clock] = Field(min_length=1, max_length=4)
    food_instruction: Food
    reviewed: dict[UUID, AwareDatetime]


def available(owner):
    return (
        select(VisitPlan, Appointment, Credential, VisitRecord.shared_at)
        .join(VisitRecord, VisitPlan.appointment_id == VisitRecord.appointment_id)
        .join(Appointment, Appointment.id == VisitRecord.appointment_id)
        .join(Credential, Credential.id == Appointment.credential_id)
        .where(
            Appointment.elder_id == owner,
            Appointment.cancelled_at.is_(None),
            VisitRecord.shared_at.is_not(None),
            VisitRecord.removed_at.is_(None),
        )
    )


@router.get("/prescriptions")
async def history(actor: Current, db: DB):
    elder(actor)
    rows = (await db.execute(available(actor.id).order_by(VisitRecord.shared_at.desc()))).all()
    active = set(
        await db.scalars(
            select(Credential.id).where(Credential.id.in_({c.id for _, _, c, _ in rows}), *verified())
        )
    )
    return {
        "items": [
            dict(
                id=slot.id,
                starts_at=slot.starts_at,
                doctor=doctor_info(c),
                shared_at=shared,
                prescription=plan.medicines,
                imported=plan.imported,
                can_import=c.id in active,
            )
            for plan, slot, c, shared in rows
            if plan.medicines
        ]
    }


def normalized(name):
    return ingredient(name) or " ".join(name.casefold().split())


@router.post("/{slot_id}/prescription-reminder")
async def schedule(
    slot_id: UUID, body: Import, actor: Current, db: DB, tasks: BackgroundTasks
) -> MedicationDTO:
    elder(actor)
    if (
        not body.approve
        or len(set(body.reminder_times)) != len(body.reminder_times)
        or len(set(body.days_of_week)) != len(body.days_of_week)
    ):
        raise HTTPException(422, "Review the reminder")
    await lock_writes(db)
    # Match the schedule sync lock order. Two devices cannot import the same item twice.
    await db.scalar(select(User.id).where(User.id == actor.id).with_for_update(key_share=True))
    plan = await db.scalar(
        available(actor.id).where(Appointment.id == slot_id, *verified()).with_for_update()
    )
    if not plan or body.line >= len(plan.medicines):
        raise HTTPException(404, "Prescription unavailable")
    now = utcnow()
    today = now.astimezone(IST).date()
    if body.starts_on != today or not today <= body.through_date < today + timedelta(days=90):
        raise HTTPException(422, "Review the reminder dates")
    item = plan.medicines[body.line]
    dosage = " · ".join(item[key] for key in ("strength", "dose", "route"))
    if len(dosage) > 60:
        raise HTTPException(422, "Directions exceed the reminder format")
    meds = (
        await db.scalars(
            select(Medication).where(
                Medication.elder_id == actor.id,
                Medication.is_active.is_(True),
                or_(Medication.through_date.is_(None), Medication.through_date >= today),
            )
        )
    ).all()
    if (
        body.line in plan.imported
        or any(normalized(m.name) == normalized(item["name"]) for m in meds)
        or {m.id: m.client_updated_at for m in meds} != body.reviewed
    ):
        raise HTTPException(409, "Schedule changed or already imported")
    data = MedicationDTO(
        id=uuid4(),
        elder_id=actor.id,
        created_by=actor.id,
        name=item["name"],
        dosage=dosage,
        frequency_type="DAILY" if len(body.days_of_week) == 7 else "SPECIFIC_DAYS",
        days_of_week=sorted(body.days_of_week),
        reminder_times=sorted(body.reminder_times),
        food_instruction=body.food_instruction,
        through_date=body.through_date,
        created_at=now,
        client_updated_at=now,
    )
    if not any(at > now for i in range(8) for at in times_for(data, today + timedelta(days=i))):
        raise HTTPException(422, "Choose a future reminder inside the course")
    plan.imported = [*plan.imported, body.line]
    await apply_medication(db, actor, data, tasks)
    db.add(CourseOrigin(medication_id=data.id, appointment_id=slot_id, line=body.line))
    await db.commit()
    return data
