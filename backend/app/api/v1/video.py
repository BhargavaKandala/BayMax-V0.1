"""Two-party WebRTC signaling for the single-worker BayMax pilot.

Only opaque handoffs and session descriptions live here. Media stays off the API.
"""

import asyncio
import base64
import hashlib
import hmac
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.api.v1.appointments import DURATION, EARLY
from app.api.v1.credentials import Credential, verified
from app.api.v1.vitals import elder
from app.core.auth import Bearer, Current, DoctorPhone, limiter
from app.core.config import settings, utcnow
from app.core.db import DB, lock_writes
from app.models.tables import Appointment, VisitRecord

router = APIRouter(tags=["Private video consultations"])
STATIC = Path(__file__).resolve().parents[2] / "video"
HANDOFF = timedelta(seconds=90)
IDLE = timedelta(seconds=30)
Role = Literal["doctor", "elder"]


@dataclass
class Seat:
    visit: UUID
    role: Role
    until: datetime
    touched: datetime
    sdp: str | None = None
    connected: bool = False


tickets: dict[str, Seat] = {}
sessions: dict[str, Seat] = {}


def purge():
    now = utcnow()
    for key, s in list(tickets.items()):
        if now >= s.until or now - s.touched >= HANDOFF:
            tickets.pop(key, None)
    for s in list(sessions.values()):
        if now >= s.until or now - s.touched >= IDLE:
            close_room(s.visit)


def close_room(visit):
    for key, s in list(sessions.items()):
        if s.visit == visit:
            sessions.pop(key, None)


def relay(until):
    if not settings.video_turn_url or not settings.video_turn_secret:
        return []
    # coturn REST credentials expire with this visit. Never give the client the shared key.
    username = f"{int(until.timestamp())}:{secrets.token_hex(8)}"
    key = settings.video_turn_secret.get_secret_value().encode()
    password = base64.b64encode(hmac.new(key, username.encode(), hashlib.sha1).digest()).decode()
    return [
        dict(urls=url, username=username, credential=password)
        for url in (settings.video_turn_url, settings.video_turn_fallback)
        if url
    ]


async def check(db, visit, owner=None, *, lock=False):
    now = utcnow()
    query = (
        select(Appointment)
        .join(Credential)
        .where(
            Appointment.id == visit,
            Appointment.elder_id.is_not(None),
            Appointment.cancelled_at.is_(None),
            ~select(VisitRecord.appointment_id)
            .where(VisitRecord.appointment_id == visit, VisitRecord.shared_at.is_not(None))
            .exists(),
            Appointment.starts_at <= now + EARLY,
            Appointment.starts_at > now - DURATION,
            *verified(),
        )
    )
    if owner is not None:
        query = query.where(owner)
    if lock:
        query = query.with_for_update()
    slot = await db.scalar(query)
    if not slot:
        raise HTTPException(404, "Video visit unavailable")
    return slot.starts_at + DURATION


def issue(visit, role, until):
    purge()
    limiter.check(f"join:{visit}:{role}", 8)
    key = secrets.token_urlsafe(32)
    tickets[key] = Seat(visit, role, until, utcnow())
    asyncio.get_running_loop().call_later(HANDOFF.total_seconds() + 1, purge)
    return {"ticket": key}


@router.post("/appointments/{visit}/ticket")
async def elder_ticket(visit: UUID, actor: Current, db: DB):
    elder(actor)
    return issue(visit, "elder", await check(db, visit, Appointment.elder_id == actor.id))


@router.post("/doctor/appointments/{visit}/ticket")
async def doctor_ticket(visit: UUID, phone: DoctorPhone, db: DB):
    return issue(visit, "doctor", await check(db, visit, Credential.phone == phone))


@router.post("/video/connect")
async def connect(auth: Bearer, db: DB):
    purge()
    seat = tickets.pop(auth.credentials, None)
    if not seat:
        raise HTTPException(401, "Reopen this visit from BayMax")
    await check(db, seat.visit)
    purge()
    if any(s.visit == seat.visit and s.role == seat.role for s in sessions.values()):
        raise HTTPException(409, "This participant has already joined")
    key = secrets.token_urlsafe(32)
    seat.touched = utcnow()
    sessions[key] = seat
    asyncio.get_running_loop().call_later(IDLE.total_seconds() + 1, expire, key)
    return dict(session=key, role=seat.role, until=seat.until, now=utcnow(), ice=relay(seat.until))


def expire(key):
    purge()
    if key in sessions:
        asyncio.get_running_loop().call_later(IDLE.total_seconds() + 1, expire, key)


class Signal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["poll", "offer", "answer", "leave", "connected"]
    sdp: str | None = Field(default=None, min_length=1, max_length=65536)


@router.post("/video/signal")
async def signal(body: Signal, auth: Bearer, db: DB):
    purge()
    key = auth.credentials
    seat = sessions.get(key)
    if not seat:
        raise HTTPException(401, "Session ended")
    if body.action == "leave":
        close_room(seat.visit)
        return {"ended": True}
    try:
        if body.action == "connected":
            await lock_writes(db)
        await check(db, seat.visit, lock=body.action == "connected")
    except HTTPException:
        close_room(seat.visit)
        raise
    if sessions.get(key) is not seat:
        raise HTTPException(401, "Session ended")
    peer = next((s for s in sessions.values() if s.visit == seat.visit and s.role != seat.role), None)
    seat.touched = utcnow()
    if body.action == "connected":
        if not (peer and peer.sdp and seat.sdp) or body.sdp is not None:
            raise HTTPException(409, "Complete negotiation first")
        seat.connected = True
        if peer.connected and not await db.get(VisitRecord, seat.visit):
            db.add(VisitRecord(appointment_id=seat.visit))
            await db.commit()
        return {"confirmed": peer.connected}
    if body.action != "poll":
        expected = "offer" if seat.role == "doctor" else "answer"
        if (
            not peer
            or body.action != expected
            or not body.sdp
            or (expected == "answer" and not peer.sdp)
        ):
            raise HTTPException(409, "Unexpected description")
        if seat.sdp and seat.sdp != body.sdp:
            raise HTTPException(409, "Already negotiated")
        seat.sdp = body.sdp
    return {"peer": peer is not None, "sdp": peer.sdp if peer else None}


@router.get("/video/room", include_in_schema=False)
async def room():
    return FileResponse(
        STATIC / "room.html",
        media_type="text/html",
        headers={
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            "Referrer-Policy": "no-referrer",
            "Permissions-Policy": "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
        },
    )


@router.get("/video/room.js", include_in_schema=False)
async def script():
    return FileResponse(STATIC / "room.js", media_type="text/javascript")


@router.get("/video/room.css", include_in_schema=False)
async def css():
    return FileResponse(STATIC / "room.css", media_type="text/css")


@lru_cache(maxsize=6)
def messages(lang):
    path = Path(__file__).resolve().parents[4] / "mobile/src/i18n" / (lang + ".json")
    return {
        k: v for k, v in json.loads(path.read_text(encoding="utf8")).items() if k.startswith("call")
    }


@router.get("/video/messages", include_in_schema=False)
async def strings(lang: Literal["en-IN", "te-IN", "hi-IN", "ta-IN", "bn-IN", "mr-IN"] = "en-IN"):
    return messages(lang)
