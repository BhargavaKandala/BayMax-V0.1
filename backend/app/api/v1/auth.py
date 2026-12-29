from fastapi import APIRouter, Request
from sqlalchemy import select

from app.core.auth import issue_token, limiter
from app.core.db import DB
from app.core.firebase import verify_login
from app.models.tables import User
from app.schemas.dto import AuthRequest, AuthResponse

router = APIRouter(prefix="/auth", tags=["Phone authentication"])


@router.post("/verify-otp")
async def verify_otp(body: AuthRequest, request: Request, db: DB) -> AuthResponse:
    limiter.check("ip:" + (request.client.host if request.client else "unknown"), 30)
    limiter.check("login:" + body.phone_number, 6)
    await verify_login(body)
    if body.doctor_view:
        return AuthResponse(
            access_token=issue_token(body.phone_number, doctor=True), is_new_user=False, user=None
        )
    user = await db.scalar(select(User).filter_by(phone_number=body.phone_number))
    return AuthResponse(
        access_token=issue_token(body.phone_number), is_new_user=user is None, user=user
    )
