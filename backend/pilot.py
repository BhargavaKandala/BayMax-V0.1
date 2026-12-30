"""Run a local, USB-only API with real Firebase verification. No sample OTPs."""

import asyncio
import os
import secrets
import sys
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
    from app.core.config import settings

    os.environ.pop("DOCTRACE_API_KEY", None)  # Keep it out of Firebase CLI subprocesses.
    if settings.doctrace_api_key:
        print("DocTrace configured. Authentication will be checked on the first application.")
    if sys.argv[1:2] == ["--review"]:
        if not Path("firebase-pilot.db").is_file():
            raise SystemExit("Start the pilot once before reviewing applications.")
        import review_doctor

        del sys.argv[1]
        asyncio.run(review_doctor.main())
        return
    if sys.argv[1:] == ["--firebase-cli"]:
        from app.core import firebase, pilot_cli

        status = pilot_cli.run("preflight")
        if status.get("status") != "ok":
            if status.get("messaging") == "validated":
                raise SystemExit(
                    "FCM validation passed. Initialize Authentication and check user lookup access."
                )
            raise SystemExit("Check the Firebase CLI account and FCM access for BayMax.")
        firebase.local_admin = pilot_cli.run
    else:
        check_adc()

    from app.main import app

    uvicorn.run(app, host="127.0.0.1", port=8083, access_log=False, proxy_headers=False)


def check_adc():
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


if __name__ == "__main__":
    main()
