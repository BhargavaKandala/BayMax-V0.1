from collections import deque
from datetime import timedelta
from time import monotonic
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings, utcnow
from app.core.db import DB
from app.models.tables import CareLink, User


class Limiter:
    """Single-process sliding window. Production deployments need a shared ingress limit."""

    def __init__(self):
        self.events: dict[str, deque[float]] = {}

    def check(self, key: str, count: int, seconds: int = 60):
        now = monotonic()
        if len(self.events) > 2048:
            self.events = {k: q for k, q in self.events.items() if q and q[-1] >= now - 300}
        q = self.events.setdefault(key, deque())
        while q and q[0] <= now - seconds:
            q.popleft()
        if len(q) >= count:
            raise HTTPException(
                429, "Please wait before retrying", headers={"Retry-After": str(seconds)}
            )
        q.append(now)


limiter = Limiter()
issuer = "med-societe"
audience = "med-societe-api"
secret = settings.jwt_secret.get_secret_value()


def issue_token(phone: str, *, doctor=False):
    now = utcnow()
    return jwt.encode(
        {
            "sub": phone,
            "iss": issuer,
            "aud": "baymax-doctor" if doctor else audience,
            "iat": now,
            "exp": now + timedelta(hours=1 if doctor else settings.token_hours),
        },
        secret,
        algorithm="HS256",
    )


Bearer = Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())]


def verified(auth: HTTPAuthorizationCredentials, expected: str) -> str:
    try:
        claims = jwt.decode(
            auth.credentials,
            secret,
            algorithms=["HS256"],
            audience=expected,
            issuer=issuer,
            options={"require": ["exp", "iat", "sub"]},
        )
        return claims["sub"]
    except jwt.InvalidTokenError as exc:
        raise HTTPException(401, "Sign in again", headers={"WWW-Authenticate": "Bearer"}) from exc


async def authenticated_phone(auth: Bearer) -> str:
    return verified(auth, audience)


async def doctor_phone(auth: Bearer) -> str:
    return verified(auth, "baymax-doctor")


VerifiedPhone = Annotated[str, Depends(authenticated_phone)]
DoctorPhone = Annotated[str, Depends(doctor_phone)]


async def current_user(db: DB, phone: VerifiedPhone) -> User:
    user = await db.scalar(select(User).where(User.phone_number == phone))
    if not user:
        raise HTTPException(403, "Complete profile setup first")
    return user


Current = Annotated[User, Depends(current_user)]


async def check_access(db: AsyncSession, actor: User, elder_id: UUID, *, edit=False):
    if actor.role == "ELDER" and actor.id == elder_id:
        return
    link = await db.scalar(select(CareLink).filter_by(elder_id=elder_id, caretaker_id=actor.id))
    if not link or (edit and not link.can_edit_schedule):
        raise HTTPException(403, "This profile is not available")
