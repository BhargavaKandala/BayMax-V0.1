from datetime import date as CalendarDate
from datetime import time
from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.core.auth import Current, check_access, limiter
from app.core.config import IST, utcnow
from app.core.db import DB
from app.core.notifications import deliver, enqueue
from app.core.schedule import make_slot, times_for
from app.models.tables import DoseLog, Medication
from app.schemas.dto import Nudge, Today

router = APIRouter(prefix="/elders/{elder_id}", tags=["Medicine schedule"])


@router.get("/today")
async def today(elder_id: UUID, actor: Current, db: DB, date: CalendarDate | None = None) -> Today:
    await check_access(db, actor, elder_id)
    now = utcnow()
    day = date or now.astimezone(IST).date()
    meds = await db.scalars(select(Medication).filter_by(elder_id=elder_id, is_active=True))
    logs = await db.scalars(select(DoseLog).filter_by(elder_id=elder_id, scheduled_date=day))
    lookup = {(log.medication_id, log.scheduled_time): log for log in logs}
    slots = [
        make_slot(med, when, lookup.get((med.id, when.time())), now)
        for med in meds
        for when in times_for(med, day)
    ]
    slots.sort(key=lambda dose: (dose.time, dose.med_name))
    count = sum(dose.status == "TAKEN" for dose in slots)
    return Today(adherence_pct=round(100 * count / len(slots)) if slots else 0, doses=slots)


@router.post("/nudge")
async def nudge(elder_id: UUID, body: Nudge, actor: Current, db: DB):
    if actor.role != "CARETAKER":
        raise HTTPException(403, "Only a caretaker can send reminders")
    await check_access(db, actor, elder_id)
    limiter.check(f"nudge:{actor.id}:{elder_id}", 3)
    med = await db.get(Medication, body.medication_id)
    now = utcnow().astimezone(IST)
    day = now.date()
    scheduled = time.fromisoformat(body.scheduled_time)
    if not med or med.elder_id != elder_id:
        raise HTTPException(404, "No matching dose today")
    slot = next((t for t in times_for(med, day) if t.time() == scheduled), None)
    if not slot:
        raise HTTPException(404, "No matching dose today")
    log = await db.scalar(
        select(DoseLog).filter_by(medication_id=med.id, scheduled_date=day, scheduled_time=scheduled)
    )
    if make_slot(med, slot, log, now).status in {"TAKEN", "SNOOZED"}:
        raise HTTPException(409, "Dose already recorded or snoozed")
    job_id = enqueue(
        db,
        elder_id,
        "NUDGE",
        med,
        caretaker_id=str(actor.id),
        med_name=med.name,
        scheduled_date=day.isoformat(),
        scheduled_time=body.scheduled_time,
    )
    await db.commit()
    return {"status": "NUDGE_SENT" if await deliver(job_id) else "NUDGE_QUEUED"}
