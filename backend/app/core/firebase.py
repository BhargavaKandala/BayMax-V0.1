"""Firebase is optional for isolated local development. Never log tokens or payloads."""

import asyncio
import logging

from fastapi import HTTPException

from app.core.config import settings, utcnow
from app.schemas.dto import AuthRequest

log = logging.getLogger(__name__)
# Only the explicit USB launcher can install this local Admin SDK adapter.
local_admin = None


def initialize():
    if settings.firebase_enabled and local_admin is None:
        import firebase_admin

        firebase_admin.initialize_app(
            options={"projectId": settings.firebase_project_id, "httpTimeout": 8}
        )


class ExpiredDevice(Exception):
    """The provider no longer recognizes this particular device registration."""


async def verify_login(body: AuthRequest):
    if settings.dev_otp:
        from secrets import compare_digest

        valid = body.otp and compare_digest(body.otp, settings.dev_otp)
    elif settings.firebase_enabled:
        from firebase_admin import auth
        from firebase_admin.exceptions import FirebaseError

        if not body.firebase_id_token or body.otp is not None:
            raise HTTPException(401, "Firebase ID token required")
        try:
            if local_admin is None:
                claims = await asyncio.to_thread(
                    auth.verify_id_token, body.firebase_id_token, check_revoked=True
                )
            else:
                result = await asyncio.to_thread(local_admin, "verify", proof=body.firebase_id_token)
                if result["status"] == "invalid":
                    raise HTTPException(401, "Verification failed")
                if result["status"] != "ok":
                    raise HTTPException(503, "Verification temporarily unavailable")
                claims = result["claims"]
        except (
            auth.InvalidIdTokenError,
            auth.RevokedIdTokenError,
            auth.UserDisabledError,
            ValueError,
        ) as exc:
            raise HTTPException(401, "Verification failed") from exc
        except FirebaseError as exc:
            raise HTTPException(503, "Verification temporarily unavailable") from exc
        signed_in = claims.get("auth_time")
        valid = (
            claims.get("phone_number") == body.phone_number
            and claims.get("firebase", {}).get("sign_in_provider") == "phone"
            and isinstance(signed_in, int)
            and -30 <= utcnow().timestamp() - signed_in <= 600
        )
    else:
        raise HTTPException(503, "Configure Firebase phone authentication or isolated local DEV_OTP")
    if not valid:
        raise HTTPException(401, "Verification failed")


async def push(token: str | None, data: dict[str, str]) -> bool:
    if not settings.firebase_enabled or not token:
        return False
    if local_admin is not None:
        result = await asyncio.to_thread(
            local_admin, "send", registration=token, event_id=data["event_id"]
        )
        if result["status"] == "expired":
            raise ExpiredDevice
        return result["status"] == "ok"
    from datetime import timedelta

    from firebase_admin import messaging

    # FCM carries an opaque identifier only. Health details stay behind the API.
    msg = messaging.Message(
        token=token,
        data={"event_id": data["event_id"]},
        android=messaging.AndroidConfig(priority="high", ttl=timedelta(minutes=10)),
    )
    try:
        await asyncio.to_thread(messaging.send, msg)
        return True
    except messaging.UnregisteredError as exc:
        raise ExpiredDevice from exc
    except Exception as exc:
        log.warning("FCM request failed (%s)", type(exc).__name__)
        return False
