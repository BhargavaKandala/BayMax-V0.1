import asyncio
from datetime import date, time, timedelta
from uuid import UUID, uuid4

from sqlalchemy import delete, select, update

from app.core import firebase
from app.core.config import IST, utcnow
from app.core.db import DB, Session
from app.core.schedule import make_slot, times_for
from app.models.tables import (
    Alert,
    AlertHistory,
    CareLink,
    DoctorActivity,
    DoseLog,
    Medication,
    MedicineStock,
    PushJob,
    User,
)

# SQLite development uses one process. PostgreSQL additionally locks each job.
_in_flight: set[UUID] = set()
HISTORY_WINDOW = timedelta(days=30)


async def track(db: DB, event_id: UUID, link: CareLink):
    """Keep delivery metadata separate from the short-lived notification payload."""
    await db.flush()
    job = await db.get(PushJob, event_id)
    device = await db.scalar(select(User.fcm_token).filter_by(id=link.caretaker_id))
    db.add(
        AlertHistory(
            id=event_id,
            link_id=link.id,
            alert_id=job.alert_id,
            expires_at=job.expires_at,
            failure=None if device else "NO_DEVICE",
            failed_at=None if device else utcnow(),
        )
    )


def enqueue(
    db: DB,
    recipient_id: UUID,
    kind: str,
    med: Medication,
    *,
    alert_id: UUID | None = None,
    **extra: str,
) -> UUID:
    job_id = uuid4()
    payload = {
        "event_id": str(job_id),
        "recipient_id": str(recipient_id),
        "type": kind,
        "elder_id": str(med.elder_id),
        "medication_id": str(med.id),
        **extra,
    }
    ttl = timedelta(hours=1) if kind == "SCHEDULE_CHANGED" else timedelta(minutes=10)
    db.add(
        PushJob(
            id=job_id,
            recipient_id=recipient_id,
            payload=payload,
            alert_id=alert_id,
            expires_at=utcnow() + ttl,
        )
    )
    return job_id


async def eligible(db: DB, job: PushJob) -> bool:
    """Recheck consent and current dose state immediately before either delivery path."""
    if job.expires_at <= utcnow():
        return False
    kind = job.payload["type"]
    if kind == "STOCK":
        med = await db.get(Medication, UUID(job.payload["medication_id"]))
        if not med or not med.is_active or str(med.elder_id) != job.payload["elder_id"]:
            return False
        stock = await db.get(MedicineStock, med.id)
        if not stock or not stock.notice_key or str(stock.notice_key) != job.payload["_notice"]:
            return False
        if job.recipient_id == med.elder_id:
            return True
        link = await db.scalar(
            select(CareLink).filter_by(
                id=UUID(job.payload["_link"]), elder_id=med.elder_id, caretaker_id=job.recipient_id
            )
        )
        if not link:
            return False
        start, end = link.quiet_hours_start, link.quiet_hours_end
        if start is None or end is None:
            return True
        now = utcnow().astimezone(IST).time()
        quiet = start <= now < end if start <= end else now >= start or now < end
        return not quiet
    if kind == "SOS":
        return bool(
            await db.scalar(
                select(CareLink.id).filter_by(
                    id=UUID(job.payload["_link"]),
                    elder_id=UUID(job.payload["elder_id"]),
                    caretaker_id=job.recipient_id,
                )
            )
        )
    if kind == "SCHEDULE_CHANGED":
        return True
    if kind == "MISSED_DOSE":
        alert = await db.get(Alert, job.alert_id) if job.alert_id else None
        dose = await db.get(DoseLog, alert.dose_log_id) if alert else None
        if not dose or dose.status != "MISSED":
            return False
        receipt = await db.get(AlertHistory, job.id)
        if not receipt:
            return False
        allowed = await db.scalar(
            select(CareLink.notify_missed_dose).filter_by(
                id=receipt.link_id, elder_id=dose.elder_id, caretaker_id=job.recipient_id
            )
        )
        if not allowed:
            return False
    elif kind == "NUDGE":
        linked = await db.scalar(
            select(CareLink.id).filter_by(
                elder_id=job.recipient_id, caretaker_id=UUID(job.payload["caretaker_id"])
            )
        )
        if not linked:
            return False
    else:
        return False
    med = await db.get(Medication, UUID(job.payload["medication_id"]))
    day = date.fromisoformat(job.payload["scheduled_date"])
    slot_time = time.fromisoformat(job.payload["scheduled_time"])
    if not med or not med.is_active or med.name != job.payload["med_name"]:
        return False
    now = utcnow().astimezone(IST)
    slot = next((t for t in times_for(med, day) if t.time() == slot_time), None)
    if not slot:
        return False
    if kind == "MISSED_DOSE":
        return True
    if day != now.date():
        return False
    log = await db.scalar(
        select(DoseLog).filter_by(medication_id=med.id, scheduled_date=day, scheduled_time=slot_time)
    )
    return make_slot(med, slot, log, now).status not in {"TAKEN", "SNOOZED"}


async def deliver(job_id: UUID) -> bool:
    if job_id in _in_flight:
        return False
    _in_flight.add(job_id)
    try:
        async with Session() as db, db.begin():
            job = await db.scalar(
                select(PushJob).filter_by(id=job_id).with_for_update(skip_locked=True)
            )
            if not job or job.payload.get("_accepted") or job.payload.get("_displayed"):
                return False
            receipt = await db.get(AlertHistory, job.id)
            if not await eligible(db, job):
                if receipt and job.expires_at > utcnow():
                    receipt.closed_at = utcnow()
                await db.delete(job)
                return False
            user = await db.get(User, job.recipient_id)
            token = user.fcm_token
            if not token:
                if receipt and not receipt.failure:
                    receipt.failure = "NO_DEVICE"
                    receipt.failed_at = utcnow()
                return False
            if receipt:
                receipt.attempts += 1
            try:
                accepted = await firebase.push(token, job.payload)
            except firebase.ExpiredDevice:
                if receipt:
                    receipt.failure = "INVALID_DEVICE"
                    receipt.failed_at = utcnow()
                # A concurrent registration may already have replaced this token.
                await db.execute(
                    update(User).filter_by(id=user.id, fcm_token=token).values(fcm_token=None)
                )
                return False
            if accepted:
                if receipt:
                    receipt.accepted_at = utcnow()
                # Persist the receipt until client acknowledgement or expiry.
                # A provider acceptance alone is not a device acknowledgement.
                job.payload = {**job.payload, "_accepted": "1"}
                return True
            if receipt:
                receipt.failure = "SEND_FAILED"
                receipt.failed_at = utcnow()
            return False
    finally:
        _in_flight.discard(job_id)


async def drain():
    async with Session() as db, db.begin():
        await db.execute(delete(PushJob).where(PushJob.expires_at <= utcnow()))
        await db.execute(
            delete(AlertHistory).where(AlertHistory.created_at < utcnow() - HISTORY_WINDOW)
        )
        await db.execute(
            delete(DoctorActivity).where(DoctorActivity.created_at < utcnow() - HISTORY_WINDOW)
        )
        ids = (
            await db.scalars(
                select(PushJob.id)
                .join(User, PushJob.recipient_id == User.id)
                .where(
                    User.fcm_token.is_not(None),
                    PushJob.payload["_accepted"].as_string().is_(None),
                    PushJob.payload["_displayed"].as_boolean().is_(None),
                )
                .order_by(PushJob.expires_at)
            )
        ).all()
    for offset in range(0, len(ids), 8):
        await asyncio.gather(*(deliver(job) for job in ids[offset : offset + 8]))
