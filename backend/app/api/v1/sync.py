from datetime import time, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError

from app.core.auth import Current
from app.core.config import IST, utcnow
from app.core.db import DB, is_sqlite, lock_writes
from app.core.notifications import deliver, enqueue
from app.core.schedule import updated_starts
from app.core.stock import changed, supply
from app.models.tables import CareLink, DoseLog, Medication, MedicineStock, ScheduleAuditLog, User
from app.schemas.dto import Batch, DoseDTO, MedicationDTO, SyncResponse, Updates

router = APIRouter(tags=["Offline sync"])


async def apply_medication(
    db: DB, actor: User, data: MedicationDTO, tasks: BackgroundTasks, *, extension=False
):
    med = await db.get(Medication, data.id, with_for_update=True)
    stock = None
    if med:
        if med.elder_id != data.elder_id:
            raise HTTPException(409, "Medicine identifier conflict")
        if med.client_updated_at >= data.client_updated_at:
            return
        if (med.through_date != data.through_date and not extension) or (
            med.through_date and (med.name, med.dosage) != (data.name, data.dosage)
        ):
            raise HTTPException(409, "Course details changed")
        action = "UPDATE" if data.is_active else "ARCHIVE"
        med.slot_starts = updated_starts(med, data)
        stock = await db.get(MedicineStock, med.id)
        if stock:
            previous = supply(med, stock)[0]
            if not data.is_active or (med.name, med.dosage) != (data.name, data.dosage):
                stock.needs_count = True
                # Never carry a pharmacy order or repeat shortcut to another prescription.
                stock.plans = []
                stock.quotes = []
    else:
        med = Medication(
            id=data.id,
            elder_id=data.elder_id,
            created_by=actor.id,
            slot_starts=updated_starts(None, data),
            created_at=data.created_at or data.client_updated_at,
        )
        db.add(med)
        action = "CREATE" if data.is_active else "ARCHIVE"
    for key, value in data.model_dump(
        exclude={"id", "elder_id", "created_by", "created_at", "slot_starts"}
    ).items():
        setattr(med, key, value)
    if stock:
        await changed(db, med, stock, previous, tasks)
    await db.flush()
    db.add(
        ScheduleAuditLog(
            medication_id=med.id,
            actor_id=actor.id,
            action=action,
            snapshot=MedicationDTO.model_validate(med).model_dump(mode="json"),
        )
    )
    tasks.add_task(deliver, enqueue(db, med.elder_id, "SCHEDULE_CHANGED", med))


async def apply_dose(db: DB, data: DoseDTO, tasks: BackgroundTasks):
    med = await db.get(Medication, data.medication_id, with_for_update=True)
    if not med or med.elder_id != data.elder_id:
        raise HTTPException(409, "Unknown medication")
    # Preserve historical confirmations if another device edited or archived
    # the schedule while the elder was offline. Never create a new medication here.
    values = data.model_dump(exclude={"escalated_at", "snoozed_until"})
    values["scheduled_time"] = time.fromisoformat(data.scheduled_time)
    # Idempotent across different local UUIDs for the same natural dose slot.
    stmt = (sqlite_insert if is_sqlite else pg_insert)(DoseLog).values(**values)
    incoming = stmt.excluded
    # A worker may have flagged a dose while the elder was offline. An actual
    # confirmation must supersede that derived state even if it arrived late.
    newer = (incoming.client_updated_at > DoseLog.client_updated_at) & (
        (incoming.status != "SNOOZED") | (incoming.snooze_count > DoseLog.snooze_count)
    )
    # A snooze that was offline during escalation still suppresses an unsent
    # notification for the remainder of its original ten-minute window.
    offline_snooze = (
        (DoseLog.status == "MISSED")
        & (incoming.status == "SNOOZED")
        & (incoming.snooze_count > DoseLog.snooze_count)
        & (incoming.client_updated_at > utcnow() - timedelta(minutes=10))
    )
    accepted = await db.scalar(
        stmt.on_conflict_do_update(
            index_elements=[DoseLog.medication_id, DoseLog.scheduled_date, DoseLog.scheduled_time],
            set_={
                "status": incoming.status,
                "snooze_count": incoming.snooze_count,
                "taken_at": incoming.taken_at,
                "client_updated_at": incoming.client_updated_at,
            },
            where=(DoseLog.status != "TAKEN") & (newer | (incoming.status == "TAKEN") | offline_snooze),
        ).returning(DoseLog.id)
    )
    # Only a newly accepted TAKEN slot consumes supply. A physical count already
    # accounts for earlier doses arriving late from an offline phone.
    if accepted and data.status == "TAKEN":
        stock = await db.get(MedicineStock, med.id)
        if stock and not stock.needs_count and data.taken_at > stock.counted_at:
            previous = supply(med, stock)[0]
            stock.remaining = max(0, stock.remaining - stock.per_dose)
            await changed(db, med, stock, previous, tasks)


@router.post("/sync/batch")
@router.post("/sync", include_in_schema=False)
@router.post("/sync/dose-logs", include_in_schema=False)
async def batch(body: Batch, actor: Current, db: DB, tasks: BackgroundTasks) -> SyncResponse:
    if body.medications or body.dose_logs:
        await lock_writes(db)
        # Serialize schedule updates with permission changes before checking
        # access. FOR NO KEY UPDATE still permits FK checks by the worker.
        touched = {item.elder_id for item in [*body.medications, *body.dose_logs]}
        scope = (
            User.id == actor.id
            if actor.role == "ELDER"
            else User.id.in_(select(CareLink.elder_id).filter_by(caretaker_id=actor.id))
        )
        await db.execute(
            select(User.id)
            .where(User.id.in_(touched), scope)
            .order_by(User.id)
            .with_for_update(key_share=True)
        )
    if actor.role == "ELDER":
        access = {actor.id: True}
    else:
        links = await db.scalars(select(CareLink).filter_by(caretaker_id=actor.id))
        access = {link.elder_id: link.can_edit_schedule for link in links}
    if body.elder_id:
        if body.elder_id not in access:
            raise HTTPException(403, "Unknown profile")
        access = {body.elder_id: access[body.elder_id]}
    if any(not access.get(m.elder_id) for m in body.medications):
        raise HTTPException(403, "Schedule edits not permitted")
    if body.dose_logs and (
        actor.role != "ELDER" or any(d.elder_id != actor.id for d in body.dose_logs)
    ):
        raise HTTPException(403, "Only the elder can log doses")
    if body.medications or body.dose_logs:
        try:
            for med in body.medications:
                if med.through_date and not await db.get(Medication, med.id):
                    raise HTTPException(422, "Import through the approved visit")
                await apply_medication(db, actor, med, tasks)
            for dose in body.dose_logs:
                await apply_dose(db, dose, tasks)
            await db.commit()
        except IntegrityError as exc:
            raise HTTPException(409, "Conflicting sync identifiers") from exc
    # Clients predating time-limited schedules would repeat these reminders indefinitely.
    query = select(Medication).where(Medication.elder_id.in_(access))
    if not body.include_courses:
        query = query.where(Medication.through_date.is_(None))
    meds = (await db.scalars(query)).all()
    first_date = utcnow().astimezone(IST).date() - timedelta(days=7)
    requested = {dose.scheduled_date for dose in body.dose_logs}
    logs = (
        await db.scalars(
            select(DoseLog).where(
                DoseLog.elder_id.in_(access),
                or_(DoseLog.scheduled_date >= first_date, DoseLog.scheduled_date.in_(requested)),
            )
        )
    ).all()
    return SyncResponse(
        synced_medication_ids=[item.id for item in body.medications],
        synced_dose_log_ids=[item.id for item in body.dose_logs],
        server_updates=Updates(medications=meds, dose_logs=logs),
    )
