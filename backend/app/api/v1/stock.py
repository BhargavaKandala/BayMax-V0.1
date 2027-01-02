"""Stock belongs to the medicine, never to a particular phone or caregiver."""

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import AwareDatetime, Field, model_validator
from sqlalchemy import select

from app.core.auth import Current, check_access
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.prices import check_selection, compare, record_quote, remove_quote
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


class Pack(Edit):
    pharmacy_id: str = Field(pattern=r"^[nwr][1-9][0-9]{0,14}$")
    quantity: int = Field(strict=True, ge=1, le=9999)


class Plan(Pack):
    action: Literal["PLAN"]
    quote_id: UUID | None = None


class Quote(Pack):
    action: Literal["QUOTE"]
    product: Literal["PRESCRIBED", "GENERIC"]
    generic_name: str | None = Field(
        default=None, min_length=1, max_length=80, pattern=r"^[^\p{Cc}\p{Cf}]+$"
    )
    paise: int = Field(strict=True, ge=1, le=99999999)

    @model_validator(mode="after")
    def check_name(self):
        if (self.product == "GENERIC") != bool(self.generic_name):
            raise ValueError("Only generic quotes need a separate product name")
        return self


class RemoveQuote(Edit):
    action: Literal["REMOVE_QUOTE"]
    quote_id: UUID


class Progress(Edit):
    action: Literal["PLACED", "READY", "CANCEL"]
    plan_id: UUID


class Receive(Edit):
    action: Literal["RECEIVE"]
    plan_id: UUID
    added: int = Field(strict=True, ge=1, le=9999)


@lru_cache(maxsize=1)
def pharmacies():
    # Use the same public snapshot as the app. Never accept a submitted phone, name or URL.
    path = Path(__file__).resolve().parents[4] / "mobile/src/data/pharmacies.json"
    try:
        rows = json.loads(path.read_text(encoding="utf8"))["rows"]
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Directory unavailable") from exc
    return frozenset(row.partition("|")[0] for row in rows)


transitions = {
    "PLANNED": {"PLACED", "CANCEL"},
    "PLACED": {"READY", "RECEIVE", "CANCEL"},
    "READY": {"RECEIVE", "CANCEL"},
}


def update_plan(stock, body, role):
    latest = stock.plans[0] if stock.plans else None
    active = latest and latest["status"] in transitions
    if isinstance(body, Plan):
        if active:
            raise HTTPException(409, "Refill already in progress")
        if body.quote_id:
            check_selection(stock, body)
        plan = dict(id=str(uuid4()), pharmacy_id=body.pharmacy_id, quantity=body.quantity, events=[])
        status = "PLANNED"
        history = stock.plans[:9]
    elif isinstance(body, (Progress, Receive)):
        if (
            not active
            or latest["id"] != str(body.plan_id)
            or body.action not in transitions[latest["status"]]
        ):
            raise HTTPException(409, "Check the current refill plan")
        plan = latest.copy()
        status = {"RECEIVE": "RECEIVED", "CANCEL": "CANCELLED"}.get(body.action, body.action)
        if isinstance(body, Receive):
            plan["received"] = body.added
        history = stock.plans[1:]
    elif active:
        raise HTTPException(409, "Finish or cancel the refill plan first")
    else:
        return
    event = dict(status=status, at=utcnow().isoformat(), role=role)
    stock.plans = [dict(plan, status=status, events=[*plan["events"], event]), *history]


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
            plans=stock.plans,
            quotes=compare(stock.quotes),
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
        .where(
            Medication.elder_id == elder_id,
            Medication.is_active.is_(True),
            Medication.through_date.is_(None),
        )
        .order_by(Medication.name, Medication.id)
    )
    return {"items": [item(med, stock) for med, stock in rows]}


@router.post("/{medication_id}")
async def update_stock(
    elder_id: UUID,
    medication_id: UUID,
    body: Annotated[
        Count | Refill | Stop | Plan | Progress | Receive | Quote | RemoveQuote,
        Field(discriminator="action"),
    ],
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
        .filter_by(id=medication_id, elder_id=elder_id, is_active=True, through_date=None)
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
    if stock:
        if stock.needs_count and not isinstance(body, (Count, Stop)):
            raise HTTPException(409, "Recount after the schedule change")
        if isinstance(body, Pack) and body.pharmacy_id not in pharmacies():
            raise HTTPException(422, "Unknown pharmacy")
        if isinstance(body, Quote):
            record_quote(stock, body, actor.role)
        elif isinstance(body, RemoveQuote):
            remove_quote(stock, body.quote_id)
        else:
            update_plan(stock, body, actor.role)
    if isinstance(body, Count):
        if not stock:
            stock = MedicineStock(medication_id=med.id, refills=[], plans=[], quotes=[])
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
    elif isinstance(body, (Refill, Receive)):
        if stock.remaining + body.added > 9999:
            raise HTTPException(422, "Count exceeds limit")
        stock.remaining += body.added
        refill = dict(at=utcnow().isoformat(), added=body.added, total=stock.remaining)
        stock.refills = [refill, *stock.refills[:9]]
    await changed(db, med, stock, before, tasks)
    await db.commit()
    return item(med, stock)
