"""Run a local, USB-only API with real Firebase verification. No sample OTPs."""

import os
import secrets
from pathlib import Path

import uvicorn

PROJECT = "baymax-3a087"


def main():
    if os.environ.get("FIREBASE_AUTH_EMULATOR_HOST") or os.environ.get("DEV_OTP"):
        raise SystemExit("Clear DEV_OTP and FIREBASE_AUTH_EMULATOR_HOST first.")
    root = Path(os.environ["LOCALAPPDATA"]) / "MedSociete" / "pilot"
    root.mkdir(parents=True, exist_ok=True)
    os.chdir(root)
    # Separate database and signing secret from the browser demo. Sessions
    # intentionally expire on restart unless a persistent JWT_SECRET is supplied.
    os.environ.update(
        FIREBASE_ENABLED="true",
        FIREBASE_PROJECT_ID=PROJECT,
        GOOGLE_CLOUD_PROJECT=PROJECT,
        DATABASE_URL="sqlite+aiosqlite:///./firebase-pilot.db",
        WORKER_ENABLED="true",
        CORS_ORIGINS="",
    )
    os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(48))
    import firebase_admin
    from firebase_admin import auth, credentials, messaging

    # Check the permissions needed for revocation checks and delivery without
    # looking up a real account or sending a notification.
    probe = None
    stage = "credentials"
    try:
        probe = firebase_admin.initialize_app(
            credentials.ApplicationDefault(),
            {"projectId": PROJECT, "httpTimeout": 10},
            name="pilot-check",
        )
        stage = "Authentication user lookup"
        try:
            auth.get_user("preflight-" + secrets.token_hex(24), app=probe)
        except auth.UserNotFoundError:
            pass
        stage = "FCM dry run"
        messaging.send(
            messaging.Message(topic="medsociete-config-validation", data={"event_id": "validation"}),
            dry_run=True,
            app=probe,
        )
    except Exception as err:
        raise SystemExit(
            f"Firebase {stage} failed ({type(err).__name__}). "
            "Check the project and Application Default Credentials."
        ) from None
    finally:
        if probe:
            firebase_admin.delete_app(probe)

    from app.main import app

    uvicorn.run(app, host="127.0.0.1", port=8083, access_log=False, proxy_headers=False)


if __name__ == "__main__":
    main()
