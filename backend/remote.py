"""Single-worker Firebase API behind a same-host HTTPS reverse proxy."""

import os
import re
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.core.config import Settings


def validate(config: Settings, host: str):
    if not re.fullmatch(r"(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}", host):
        raise ValueError("Set BAYMAX_API_HOST to the public DNS name only")
    if config.dev_otp or not config.firebase_enabled or config.firebase_project_id != "baymax-3a087":
        raise ValueError("Remote mode requires BayMax Firebase and no development login")
    if not config.database_url.startswith("postgresql+asyncpg://"):
        raise ValueError("Configure a PostgreSQL deployment database")
    if not config.worker_enabled or config.cors_origins:
        raise ValueError("Enable the worker and clear CORS_ORIGINS for the Android pilot")
    key = config.video_turn_secret
    if (
        not key
        or len(key.get_secret_value()) < 32
        or not config.video_turn_url
        or key.get_secret_value().startswith("REPLACE_")
    ):
        raise ValueError("Provide a TURN URL and a separate server secret of at least 32 characters")
    if config.jwt_secret.get_secret_value() == key.get_secret_value():
        raise ValueError("Use independent session and relay secrets")
    for url in filter(None, (config.video_turn_url, config.video_turn_fallback)):
        name = url.split(":")[1].lower()
        if name in ("localhost", "127.0.0.1", "0.0.0.0") or name.endswith(".localhost"):
            raise ValueError("Use a reachable relay")
    if not config.video_turn_url.startswith("turns:") and not config.video_turn_fallback:
        raise ValueError("Configure a TURN over TLS route")
    for file in ["room.js", "room.html", "room.css"]:
        if not (Path(__file__).parent / "app" / "video" / file).is_file():
            raise ValueError("Missing video room files")
    if len(list((Path(__file__).resolve().parents[1] / "mobile/src/i18n").glob("*-IN.json"))) != 6:
        raise ValueError("Include all six translation dictionaries")


def protect(app: FastAPI, host: str):
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[host], www_redirect=False)

    @app.middleware("http")
    async def https_only(request: Request, call_next):
        if request.url.scheme != "https":
            return JSONResponse({"detail": "HTTPS required"}, status_code=400)
        if request.url.path != "/health" and not request.url.path.startswith("/api/v1/"):
            return JSONResponse({"detail": "Not found"}, status_code=404)
        response = await call_next(request)
        response.headers["Strict-Transport-Security"] = "max-age=86400"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response


if __name__ == "__main__":
    from app.core.config import settings
    from app.main import app

    host = os.environ.get("BAYMAX_API_HOST", "")
    validate(settings, host)
    protect(app, host)
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=8084,
        proxy_headers=True,
        forwarded_allow_ips="127.0.0.1",
        workers=1,
        access_log=False,
    )
