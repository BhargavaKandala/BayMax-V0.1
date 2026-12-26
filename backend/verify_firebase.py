"""Exercise the real Firebase Auth SDK and API with the local Firebase Auth emulator only."""

import asyncio
import os
from pathlib import Path

HOST = "127.0.0.1:9099"
PROJECT = "demo-medsociete"
if os.environ.get("FIREBASE_AUTH_EMULATOR_HOST") != HOST:
    raise SystemExit("Run under firebase emulators:exec --only auth --project demo-medsociete")
if os.environ.get("GCLOUD_PROJECT") != PROJECT:
    raise SystemExit("Refusing any project other than demo-medsociete")

os.chdir(Path(__file__).resolve().parent)
os.environ.update(
    DATABASE_URL="sqlite+aiosqlite:///:memory:",
    FIREBASE_ENABLED="false",
    WORKER_ENABLED="false",
    JWT_SECRET="only-for-local-emulator-tests-" + "x" * 32,
)
os.environ.pop("DEV_OTP", None)


async def check():
    import firebase_admin
    from firebase_admin import auth
    from httpx import ASGITransport, AsyncClient

    from app.core.config import settings
    from app.core.db import create_local_tables, engine
    from app.main import app

    await create_local_tables()
    # Keep the live startup guard in effect. This process has no live credentials.
    fb = firebase_admin.initialize_app(options={"projectId": PROJECT})
    settings.dev_otp = None
    settings.firebase_enabled = True
    phone = "+919000000009"
    try:
        async with AsyncClient(base_url="http://" + HOST, trust_env=False) as emulator:
            route = "/identitytoolkit.googleapis.com/v1/accounts:"
            start = await emulator.post(
                route + "sendVerificationCode?key=demo", json={"phoneNumber": phone}
            )
            start.raise_for_status()
            codes = await emulator.get(f"/emulator/v1/projects/{PROJECT}/verificationCodes")
            codes.raise_for_status()
            record = next(
                r
                for r in codes.json()["verificationCodes"]
                if r["sessionInfo"] == start.json()["sessionInfo"]
            )
            proof = await emulator.post(
                route + "signInWithPhoneNumber?key=demo",
                json={"sessionInfo": record["sessionInfo"], "code": record["code"]},
            )
            proof.raise_for_status()
            result = proof.json()
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1/") as api:
            login = {"phone_number": phone, "firebase_id_token": result["idToken"]}
            verified = await api.post("auth/verify-otp", json=login)
            assert verified.status_code == 200, verified.status_code
            headers = {"Authorization": "Bearer " + verified.json()["access_token"]}
            profile = await api.post(
                "profiles/setup",
                headers=headers,
                json={"role": "ELDER", "full_name": "Local Demo", "preferred_language": "en-IN"},
            )
            assert profile.status_code == 200
            assert (
                await api.post("auth/verify-otp", json={**login, "phone_number": "+919000000008"})
            ).status_code == 401
            assert (
                await api.post("auth/verify-otp", json={"phone_number": phone, "otp": "123456"})
            ).status_code == 401
            assert (
                await api.post("auth/verify-otp", json={**login, "otp": "123456"})
            ).status_code == 401
            await asyncio.to_thread(auth.update_user, result["localId"], disabled=True)
            assert (await api.post("auth/verify-otp", json=login)).status_code == 401
            print(
                "Firebase emulator passed phone exchange, profile setup, wrong number, demo code, mixed proof and disabled user checks."
            )
    finally:
        await engine.dispose()
        firebase_admin.delete_app(fb)


if __name__ == "__main__":
    asyncio.run(check())
