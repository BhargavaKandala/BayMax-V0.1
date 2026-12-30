"""Run once per minute. Database uniqueness keeps repeated passes idempotent."""

import asyncio
import logging
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import select

from app.core.config import IST, utcnow
from app.core.db import Session, create_local_tables, engine, lock_writes
from app.core.notifications import drain, enqueue, track
from app.core.registry import recheck_due
from app.core.schedule import make_slot, times_for
from app.models.tables import Alert, CareLink, DoseLog, Medication, User

log = logging.getLogger(__name__)


async def check(now: datetime | None = None) -> int:
    now = now or utcnow()
    today = now.astimezone(IST).date()
    yesterday = today - timedelta(days=1)
    created = 0
    async with Session() as db:
        await lock_writes(db)
        meds = (
            await db.scalars(
                select(Medication)
                .filter_by(is_active=True)
                .order_by(Medication.id)
                .with_for_update(skip_locked=True)
            )
        ).all()
        rows = await db.scalars(select(DoseLog).where(DoseLog.scheduled_date.between(yesterday, today)))
        logs = {(row.medication_id, row.scheduled_date, row.scheduled_time): row for row in rows}
        for med in meds:
            for day in (yesterday, today):
                for when in times_for(med, day):
                    # The previous date is necessary for midnight snoozes and 23:59 doses.
                    if when < now - timedelta(days=1) or now < when + timedelta(minutes=5):
                        continue
                    dose = logs.get((med.id, day, when.time()))
                    if make_slot(med, when, dose, now).status != "MISSED":
                        continue
                    if dose and dose.escalated_at:
                        if dose.status != "MISSED":
                            dose.status = "MISSED"
                            dose.client_updated_at = now
                        continue
                    if dose is None:
                        dose = DoseLog(
                            medication_id=med.id,
                            elder_id=med.elder_id,
                            scheduled_date=day,
                            scheduled_time=when.time(),
                            snooze_count=0,
                        )
                        db.add(dose)
                    dose.status = "MISSED"
                    dose.escalated_at = now
                    dose.client_updated_at = now
                    await db.flush()
                    created += 1
                    elder = await db.get(User, med.elder_id)
                    links = await db.scalars(
                        select(CareLink).filter_by(elder_id=med.elder_id, notify_missed_dose=True)
                    )
                    # Missed doses are urgent. Quiet hours apply only to non-urgent notices.
                    for link in links:
                        alert = Alert(
                            id=uuid4(),
                            dose_log_id=dose.id,
                            caretaker_id=link.caretaker_id,
                            med_name=med.name,
                            created_at=now,
                        )
                        db.add(alert)
                        await db.flush()
                        event = enqueue(
                            db,
                            link.caretaker_id,
                            "MISSED_DOSE",
                            med,
                            alert_id=alert.id,
                            elder_name=elder.full_name,
                            phone_number=elder.phone_number,
                            scheduled_date=day.isoformat(),
                            scheduled_time=when.strftime("%H:%M"),
                            med_name=med.name,
                        )
                        await track(db, event, link)
        await db.commit()
    return created


async def registry_loop():
    while True:
        try:
            await recheck_due()
        except Exception as error:
            log.error("Registry refresh failed (%s). Retrying next minute.", type(error).__name__)
        await asyncio.sleep(60)


async def run():
    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(registry_loop())
        await reminders()


async def reminders():
    loop = asyncio.get_running_loop()
    while True:
        start = loop.time()
        try:
            await check()
            await drain()
        except Exception as error:
            log.error("Missed-dose worker failed (%s). Retrying next minute.", type(error).__name__)
        await asyncio.sleep(max(0, 60 - (loop.time() - start)))


async def main():
    from app.core.firebase import initialize

    initialize()
    await create_local_tables()
    try:
        await run()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
