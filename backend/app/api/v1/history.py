"""Caregiver-only timeline. Contact details require a fresh check against the same care link."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import and_, or_, select

from app.core.auth import Current
from app.core.config import utcnow
from app.core.db import DB, lock_writes
from app.core.notifications import HISTORY_WINDOW
from app.models.tables import Alert, AlertHistory, CareLink, DoseLog, User
from app.schemas.dto import Payload, Phone

router = APIRouter(prefix="/alert-history", tags=["Caregiver follow-up"])


class Outcome(Payload):
    outcome: Literal["REACHED", "NO_ANSWER"]


class Contact(Payload):
    phone_number: Phone
    elder_name: str


def accessible(actor):
    if actor.role != "CARETAKER":
        raise HTTPException(403, "Caregiver account required")
    return (
        select(AlertHistory)
        .join(CareLink, CareLink.id == AlertHistory.link_id)
        .where(
            CareLink.caretaker_id == actor.id,
            AlertHistory.created_at >= utcnow() - HISTORY_WINDOW,
        )
    )


async def owned(db, actor, event_id, *, lock=False):
    query = accessible(actor).where(AlertHistory.id == event_id)
    item = await db.scalar(query.with_for_update(of=AlertHistory) if lock else query)
    if not item:
        raise HTTPException(404, "Alert unavailable")
    return item


def describe(item, name, med, dose, now):
    expired = now >= item.expires_at
    recorded = bool(dose and dose.status == "TAKEN")
    if item.seen_at:
        delivery = "SEEN"
    elif item.displayed_at:
        delivery = "DISPLAYED"
    elif item.closed_at or recorded:
        delivery = "STOPPED"
    elif expired:
        delivery = "UNCONFIRMED"
    elif item.accepted_at:
        delivery = "ACCEPTED"
    elif item.failure:
        delivery = "UNSENT"
    else:
        delivery = "QUEUED"
    return {
        "id": item.id,
        "kind": "MISSED_DOSE" if item.alert_id else "SOS",
        "elder_name": name,
        "created_at": item.created_at,
        "med_name": med,
        "scheduled_time": dose.scheduled_time.strftime("%H:%M") if dose else None,
        "scheduled_date": dose.scheduled_date if dose else None,
        "recorded": recorded,
        "ended": bool(item.closed_at or (not item.alert_id and expired)),
        "delivery": delivery,
        "attempts": item.attempts,
        "failure": item.failure,
        "failed_at": item.failed_at,
        "accepted_at": item.accepted_at,
        "displayed_at": item.displayed_at,
        "seen_at": item.seen_at,
        "callback": item.callback,
        "callback_at": item.callback_at,
    }


@router.get("")
async def history(
    actor: Current,
    db: DB,
    view: Literal["all", "failures", "followup"] = "all",
    before: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 15,
):
    query = (
        accessible(actor)
        .add_columns(User.full_name, Alert.med_name, DoseLog)
        .join(User, User.id == CareLink.elder_id)
        .outerjoin(Alert, Alert.id == AlertHistory.alert_id)
        .outerjoin(DoseLog, DoseLog.id == Alert.dose_log_id)
    )
    if view == "failures":
        query = query.where(AlertHistory.failure.is_not(None))
    if view == "followup":
        query = query.where(AlertHistory.callback == "NO_ANSWER")
    if before:
        cursor = await owned(db, actor, before)
        query = query.where(
            or_(
                AlertHistory.created_at < cursor.created_at,
                and_(AlertHistory.created_at == cursor.created_at, AlertHistory.id < cursor.id),
            )
        )
    rows = (
        await db.execute(
            query.order_by(AlertHistory.created_at.desc(), AlertHistory.id.desc()).limit(limit + 1)
        )
    ).all()
    now = utcnow()
    return {
        "alerts": [describe(*row, now) for row in rows[:limit]],
        "next": rows[limit - 1][0].id if len(rows) > limit else None,
    }


@router.get("/{event_id}/contact")
async def contact(event_id: UUID, actor: Current, db: DB) -> Contact:
    person = await db.scalar(
        accessible(actor)
        .join(User, User.id == CareLink.elder_id)
        .with_only_columns(User)
        .select_from(AlertHistory)
        .where(AlertHistory.id == event_id)
    )
    if not person:
        raise HTTPException(404, "Alert unavailable")
    return Contact(phone_number=person.phone_number, elder_name=person.full_name)


@router.patch("/{event_id}/callback")
async def callback(event_id: UUID, body: Outcome, actor: Current, db: DB):
    await lock_writes(db)
    item = await owned(db, actor, event_id, lock=True)
    # Replaying a save never invents a second call or changes its reported time.
    if item.callback != body.outcome:
        item.callback = body.outcome
        item.callback_at = utcnow()
    await db.commit()
    return {"callback": item.callback, "callback_at": item.callback_at}
