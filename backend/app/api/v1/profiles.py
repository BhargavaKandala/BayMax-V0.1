import secrets

from fastapi import APIRouter, HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.core.auth import Current, VerifiedPhone, limiter
from app.core.db import DB, lock_writes
from app.models.tables import User
from app.schemas.dto import Device, Me, Setup

router = APIRouter(prefix="/profiles", tags=["Profiles"])


async def new_code(db: DB) -> str:
    for _ in range(20):
        candidate = str(secrets.randbelow(900000) + 100000)
        if not await db.scalar(select(User.id).filter_by(invite_code=candidate)):
            return candidate
    raise HTTPException(503, "No invite available. Try again shortly.")


async def assign_token(db: DB, user: User, token: str | None):
    if token:
        # A phone can change owners/accounts. Do not notify a previous account.
        await db.execute(
            update(User).where(User.fcm_token == token, User.id != user.id).values(fcm_token=None)
        )
    user.fcm_token = token


async def save(db: DB, user: User) -> Me:
    try:
        await db.commit()
    except IntegrityError as exc:
        raise HTTPException(409, "Concurrent profile update. Retry.") from exc
    return Me(user=user)


@router.post("/setup")
async def setup(body: Setup, phone: VerifiedPhone, db: DB) -> Me:
    if body.emergency_contact == phone:
        raise HTTPException(422, "Choose another number for the emergency contact")
    await lock_writes(db)
    user = await db.scalar(select(User).filter_by(phone_number=phone).with_for_update())
    if user and user.role != body.role:
        raise HTTPException(409, "This phone is already registered with another role")
    if not user:
        code = await new_code(db) if body.role == "ELDER" else None
        user = User(phone_number=phone, invite_code=code)
        db.add(user)
    for name, value in body.model_dump(exclude_unset=True, exclude={"fcm_token"}).items():
        setattr(user, name, value)
    if "fcm_token" in body.model_fields_set:
        await assign_token(db, user, body.fcm_token)
    return await save(db, user)


@router.get("/me")
async def me(user: Current) -> Me:
    return Me(user=user)


@router.post("/rotate-invite")
async def rotate(user: Current, db: DB) -> Me:
    if user.role != "ELDER":
        raise HTTPException(403, "Only elders have invite codes")
    limiter.check("rotate:" + str(user.id), 5)
    user.invite_code = await new_code(db)
    return await save(db, user)


@router.post("/device")
async def device(body: Device, user: Current, db: DB):
    await assign_token(db, user, body.fcm_token)
    await db.commit()
    return {"status": "OK"}
