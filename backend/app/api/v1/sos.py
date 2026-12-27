"""Ten-minute requests for the current care circle. No automatic calls or dispatch."""

from datetime import timedelta
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.core.auth import Current, limiter
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.notifications import deliver, eligible, track
from app.models.tables import AlertHistory, CareLink, PushJob, User

router = APIRouter(prefix="/sos", tags=["Care circle help"])


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")
    location: Point | None = None


async def active(db: DB, actor: User, *, lock=False):
    query = select(PushJob).where(
        PushJob.payload["type"].as_string() == "SOS", PushJob.expires_at > utcnow()
    )
    if actor.role == "ELDER":
        query = query.where(PushJob.payload["elder_id"].as_string() == str(actor.id))
    else:
        query = query.filter_by(recipient_id=actor.id)
    query = query.order_by(PushJob.expires_at.desc(), PushJob.id)
    if lock:
        query = query.with_for_update()
    return [job for job in await db.scalars(query) if await eligible(db, job)]


def view(jobs: list[PushJob], actor: User):
    requests = {}
    for job in jobs:
        data = job.payload
        key = data["request_id"]
        item = requests.setdefault(
            key,
            {
                "id": key,
                "expires_at": job.expires_at,
                "seen": False,
                "shared": "location" in data,
                "recipients": 0,
            },
        )
        item["recipients"] += 1
        item["seen"] |= bool(data.get("_seen"))
        if actor.role == "CARETAKER":
            item.update(
                elder_name=data["elder_name"],
                phone_number=data["phone_number"],
                location=data.get("location"),
            )
    return {"requests": list(requests.values())}


@router.get("")
async def current(actor: Current, db: DB):
    return view(await active(db, actor), actor)


@router.post("")
async def start(body: Request, actor: Current, db: DB, tasks: BackgroundTasks):
    if actor.role != "ELDER":
        raise HTTPException(403, "Only an elder can request help")
    await lock_writes(db)
    await db.scalar(select(User.id).filter_by(id=actor.id).with_for_update())
    # Duplicate presses and retries return the original request. They cannot add location.
    pending = await active(db, actor)
    if pending:
        return view(pending, actor)
    links = list(await db.scalars(select(CareLink).filter_by(elder_id=actor.id).with_for_update()))
    if not links:
        raise HTTPException(409, "No linked contacts")
    limiter.check(f"sos:{actor.id}", 6)
    request_id = str(uuid4())
    expires = utcnow() + timedelta(minutes=10)
    jobs = []
    for link in links:
        event_id = uuid4()
        payload = {
            "type": "SOS",
            "request_id": request_id,
            "event_id": str(event_id),
            "_link": str(link.id),
            "recipient_id": str(link.caretaker_id),
            "elder_id": str(actor.id),
            "elder_name": actor.full_name,
            "phone_number": actor.phone_number,
        }
        if body.location:
            payload["location"] = {k: round(v, 4) for k, v in body.location.model_dump().items()}
        job = PushJob(id=event_id, recipient_id=link.caretaker_id, payload=payload, expires_at=expires)
        db.add(job)
        await track(db, event_id, link)
        jobs.append(job)
    await db.commit()
    for job in jobs:
        tasks.add_task(deliver, job.id)
    return view(jobs, actor)


@router.post("/{request_id}/seen")
async def acknowledge(request_id: UUID, actor: Current, db: DB):
    if actor.role != "CARETAKER":
        raise HTTPException(403, "Only a recipient can acknowledge")
    await lock_writes(db)
    for job in await active(db, actor, lock=True):
        if job.payload["request_id"] == str(request_id):
            job.payload = {**job.payload, "_seen": True, "_displayed": True}
            receipt = await db.get(AlertHistory, job.id)
            if receipt and not receipt.seen_at:
                receipt.seen_at = utcnow()
            await db.commit()
            return {"status": "SEEN"}
    raise HTTPException(404, "Request unavailable")


@router.delete("/{request_id}")
async def close(request_id: UUID, actor: Current, db: DB):
    if actor.role != "ELDER":
        raise HTTPException(403, "Only the sender can close a request")
    await lock_writes(db)
    for job in await active(db, actor, lock=True):
        if job.payload["request_id"] == str(request_id):
            receipt = await db.get(AlertHistory, job.id)
            if receipt:
                receipt.closed_at = utcnow()
            await db.delete(job)
    await db.commit()
    return {"status": "CLOSED"}
