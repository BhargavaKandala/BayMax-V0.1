"""Recipient-scoped retrieval for push signals and foreground recovery."""

from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.core.auth import Current
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.notifications import eligible
from app.models.tables import Alert, AlertHistory, PushJob

router = APIRouter(prefix="/inbox", tags=["In-app delivery"])


def event(job: PushJob) -> dict:
    if job.payload["type"] == "SOS":
        return {
            **{k: job.payload[k] for k in ("event_id", "type", "recipient_id")},
            "expires_at": job.expires_at.isoformat(),
        }
    fields = {key: value for key, value in job.payload.items() if not key.startswith("_")}
    return {**fields, "expires_at": job.expires_at.isoformat()}


@router.get("/{event_id}")
async def resolve(event_id: UUID, actor: Current, db: DB):
    job = await db.scalar(select(PushJob).filter_by(id=event_id, recipient_id=actor.id))
    if not job or job.payload.get("_displayed") or not await eligible(db, job):
        raise HTTPException(404, "Notice unavailable")
    return event(job)


@router.get("")
async def pending(actor: Current, db: DB):
    jobs = await db.scalars(
        select(PushJob)
        .where(PushJob.recipient_id == actor.id, PushJob.expires_at > utcnow())
        # Supply also has a persistent banner. Keep the first 25 slots available
        # to urgent alerts and schedule changes before returning refill notices.
        .order_by(PushJob.payload["type"].as_string() == "STOCK", PushJob.expires_at)
    )
    events = []
    for job in jobs:
        if not job.payload.get("_displayed") and await eligible(db, job):
            events.append(event(job))
        if len(events) >= 25:
            break
    return {"events": events}


@router.post("/{event_id}/ack")
async def acknowledge(event_id: UUID, actor: Current, db: DB):
    await lock_writes(db)
    job = await db.scalar(
        select(PushJob).filter_by(id=event_id, recipient_id=actor.id).with_for_update()
    )
    # Replaying an acknowledgement and acknowledging an unknown ID look identical.
    if job and await eligible(db, job):
        receipt = await db.get(AlertHistory, job.id)
        if receipt and not receipt.displayed_at:
            receipt.displayed_at = utcnow()
        if job.alert_id and (alert := await db.get(Alert, job.alert_id)):
            alert.delivered_at = utcnow()
        if job.payload["type"] == "SOS":
            # Display is a device receipt. Human acknowledgement is explicit.
            job.payload = {**job.payload, "_displayed": True}
        else:
            await db.delete(job)
        await db.commit()
    return {"status": "OK"}
