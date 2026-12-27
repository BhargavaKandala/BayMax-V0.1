from datetime import time
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from sqlalchemy import func, select

from app.api.v1.profiles import new_code
from app.core.auth import Current, limiter
from app.core.db import DB, lock_writes
from app.models.tables import Alert, AlertHistory, CareLink, DoseLog, User
from app.schemas.dto import (
    Alerts,
    AlertView,
    Caretakers,
    CaretakerView,
    Join,
    Links,
    LinkView,
    Me,
    Permissions,
    Preferences,
)

router = APIRouter(tags=["Care circle"])


def describe(link: CareLink, elder: User) -> LinkView:
    return LinkView(
        link_id=link.id,
        elder_profile=elder,
        relationship=link.relationship,
        can_edit_schedule=link.can_edit_schedule,
        notify_missed_dose=link.notify_missed_dose,
        quiet_hours_start=link.quiet_hours_start.strftime("%H:%M") if link.quiet_hours_start else None,
        quiet_hours_end=link.quiet_hours_end.strftime("%H:%M") if link.quiet_hours_end else None,
    )


@router.post("/care-links/join")
async def join(body: Join, actor: Current, db: DB, request: Request) -> LinkView:
    if actor.role != "CARETAKER":
        raise HTTPException(403, "Sign in as a caretaker to join")
    limiter.check("join:" + str(actor.id), 10, seconds=300)
    limiter.check("join-ip:" + (request.client.host if request.client else "unknown"), 30, seconds=300)
    await lock_writes(db)
    # Serialize concurrent attempts for this caretaker, including the five-link limit.
    await db.scalar(select(User.id).where(User.id == actor.id).with_for_update())
    elder = await db.scalar(
        select(User).filter_by(role="ELDER", invite_code=body.invite_code).with_for_update()
    )
    if not elder:
        raise HTTPException(404, "Invite code not found")
    link = await db.scalar(select(CareLink).filter_by(elder_id=elder.id, caretaker_id=actor.id))
    if not link:
        total = await db.scalar(
            select(func.count()).select_from(CareLink).filter_by(caretaker_id=actor.id)
        )
        if total >= 5:
            raise HTTPException(409, "A caretaker can link up to five elders")
        link = CareLink(elder_id=elder.id, caretaker_id=actor.id, relationship=body.relationship)
        db.add(link)
        await db.commit()
    return describe(link, elder)


@router.get("/care-links")
async def links(actor: Current, db: DB) -> Links:
    result = await db.execute(
        select(CareLink, User)
        .join(User, User.id == CareLink.elder_id)
        .where(CareLink.caretaker_id == actor.id)
        .order_by(CareLink.created_at)
    )
    return Links(links=[describe(link, elder) for link, elder in result])


@router.get("/care-links/caretakers")
async def caretakers(actor: Current, db: DB) -> Caretakers:
    result = await db.execute(
        select(CareLink, User.full_name)
        .join(User, User.id == CareLink.caretaker_id)
        .where(CareLink.elder_id == actor.id)
        .order_by(CareLink.created_at)
    )
    return Caretakers(
        caretakers=[
            CaretakerView(
                link_id=link.id,
                full_name=name,
                relationship=link.relationship,
                can_edit_schedule=link.can_edit_schedule,
            )
            for link, name in result
        ]
    )


async def owned_link(actor: Current, db: DB, link_id: UUID) -> CareLink:
    await lock_writes(db)
    await db.scalar(select(User.id).where(User.id == actor.id).with_for_update())
    link = await db.scalar(select(CareLink).filter_by(id=link_id, elder_id=actor.id).with_for_update())
    if not link:
        raise HTTPException(404, "Link not found")
    return link


@router.patch("/care-links/{link_id}/permissions")
async def permissions(link_id: UUID, body: Permissions, actor: Current, db: DB) -> Permissions:
    link = await owned_link(actor, db, link_id)
    link.can_edit_schedule = body.can_edit_schedule
    await db.commit()
    return body


@router.delete("/care-links/{link_id}")
async def revoke(link_id: UUID, actor: Current, db: DB) -> Me:
    link = await owned_link(actor, db, link_id)
    await db.delete(link)
    # Prevent immediate rejoining with the previous shared code.
    actor.invite_code = await new_code(db)
    await db.commit()
    return Me(user=actor)


@router.patch("/care-links/{link_id}")
async def preferences(link_id: UUID, body: Preferences, actor: Current, db: DB) -> LinkView:
    link = await db.scalar(select(CareLink).filter_by(id=link_id, caretaker_id=actor.id))
    if not link:
        raise HTTPException(404, "Link not found")
    link.notify_missed_dose = body.notify_missed_dose
    if "quiet_hours_start" in body.model_fields_set or "quiet_hours_end" in body.model_fields_set:
        link.quiet_hours_start = (
            time.fromisoformat(body.quiet_hours_start) if body.quiet_hours_start else None
        )
        link.quiet_hours_end = (
            time.fromisoformat(body.quiet_hours_end) if body.quiet_hours_end else None
        )
    await db.commit()
    return describe(link, await db.get(User, link.elder_id))


@router.get("/alerts")
async def alerts(actor: Current, db: DB) -> Alerts:
    result = await db.execute(
        select(Alert, DoseLog, User)
        .join(DoseLog, DoseLog.id == Alert.dose_log_id)
        .join(User, User.id == DoseLog.elder_id)
        .join(AlertHistory, AlertHistory.alert_id == Alert.id)
        .join(CareLink, CareLink.id == AlertHistory.link_id)
        .where(Alert.caretaker_id == actor.id)
        .order_by(Alert.created_at.desc())
        .limit(100)
    )
    return Alerts(
        alerts=[
            AlertView(
                id=alert.id,
                elder_id=elder.id,
                elder_name=elder.full_name,
                phone_number=elder.phone_number,
                med_name=alert.med_name,
                scheduled_date=dose.scheduled_date,
                scheduled_time=dose.scheduled_time.strftime("%H:%M"),
                created_at=alert.created_at,
            )
            for alert, dose, elder in result
        ]
    )
