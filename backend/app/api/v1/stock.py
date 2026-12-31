"""Stock belongs to the medicine, never to a particular phone or caregiver."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import AwareDatetime, Field
from sqlalchemy import select

from app.core.auth import Current, check_access
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.stock import changed, supply
from app.models.tables import CareLink, Medication, MedicineStock, User
from app.schemas.dto import Payload

router = APIRouter(prefix="/elders/{elder_id}/stock", tags=["Medicine supply"])


class Edit(Payload):
    revision: UUID | None
    schedule_at: AwareDatetime


class Count(Edit):
    action: Literal["COUNT"]
    remaining: int = Field(strict=True, ge=0, le=9999)
    per_dose: int = Field(strict=True, ge=1, le=99)
    alert_days: int = Field(default=7, strict=True, ge=3, le=30)


class Refill(Edit):
    action: Literal["REFILL"]
    added: int = Field(strict=True, ge=1, le=9999)


class Stop(Edit):
    action: Literal["STOP"]


def item(med, stock):
    row = dict(
        id=med.id, name=med.name, dosage=med.dosage, schedule_at=med.client_updated_at, stock=None
    )
    if stock:
        level, days = supply(med, stock)
        row["stock"] = dict(
            revision=stock.revision,
            remaining=stock.remaining,
            per_dose=stock.per_dose,
            alert_days=stock.alert_days,
            counted_at=stock.counted_at,
            refills=stock.refills,
            level=level,
            days=days,
        )
    return row


@router.get("")
async def inventory(elder_id: UUID, actor: Current, db: DB):
    await check_access(db, actor, elder_id)
    rows = await db.execute(
        select(Medication, MedicineStock)
        .outerjoin(MedicineStock)
        .where(Medication.elder_id == elder_id, Medication.is_active.is_(True))
        .order_by(Medication.name, Medication.id)
    )
    return {"items": [item(med, stock) for med, stock in rows]}


@router.post("/{medication_id}")
async def update_stock(
    elder_id: UUID,
    medication_id: UUID,
    body: Annotated[Count | Refill | Stop, Field(discriminator="action")],
    actor: Current,
    db: DB,
    tasks: BackgroundTasks,
):
    await lock_writes(db)
    # Same lock order as schedule sync and link removal. Avoid stale edits from another device.
    scope = (
        User.id == actor.id
        if actor.role == "ELDER"
        else User.id.in_(select(CareLink.elder_id).filter_by(caretaker_id=actor.id))
    )
    await db.scalar(select(User.id).where(User.id == elder_id, scope).with_for_update(key_share=True))
    await check_access(db, actor, elder_id, edit=True)
    med = await db.scalar(
        select(Medication)
        .filter_by(id=medication_id, elder_id=elder_id, is_active=True)
        .with_for_update()
    )
    if not med:
        raise HTTPException(404, "Medicine unavailable")
    stock = await db.get(MedicineStock, med.id)
    if (
        med.client_updated_at != body.schedule_at
        or (stock.revision if stock else None) != body.revision
    ):
        raise HTTPException(409, "Refresh the count first")
    before = supply(med, stock)[0] if stock else None
    if isinstance(body, Count):
        if not stock:
            stock = MedicineStock(medication_id=med.id, refills=[])
            db.add(stock)
        stock.remaining = body.remaining
        stock.per_dose = body.per_dose
        stock.alert_days = body.alert_days
        stock.counted_at = utcnow()
        stock.needs_count = False
    elif not stock:
        raise HTTPException(409, "Count the pills first")
    elif isinstance(body, Stop):
        await db.delete(stock)
        await db.commit()
        return item(med, None)
    else:
        if stock.needs_count:
            raise HTTPException(409, "Recount after the schedule change")
        if stock.remaining + body.added > 9999:
            raise HTTPException(422, "Count exceeds limit")
        stock.remaining += body.added
        refill = dict(at=utcnow().isoformat(), added=body.added, total=stock.remaining)
        stock.refills = [refill, *stock.refills[:9]]
    await changed(db, med, stock, before, tasks)
    await db.commit()
    return item(med, stock)
