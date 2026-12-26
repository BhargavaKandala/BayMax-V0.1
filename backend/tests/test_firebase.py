"""Exercise the optional provider adapters without credentials or external traffic."""

from datetime import timedelta

import pytest

from app.core import firebase
from app.core.config import settings, utcnow


async def test_firebase_login_requires_recent_matching_phone(client, monkeypatch):
    auth = pytest.importorskip("firebase_admin.auth")
    monkeypatch.setattr(settings, "dev_otp", None)
    monkeypatch.setattr(settings, "firebase_enabled", True)
    request = {"phone_number": "+919999000000", "firebase_id_token": "sample-id-token"}
    claims = {
        "phone_number": request["phone_number"],
        "firebase": {"sign_in_provider": "phone"},
        "auth_time": int(utcnow().timestamp()),
    }

    def verify(token, *, check_revoked):
        assert check_revoked is True and token == request["firebase_id_token"]
        return claims

    monkeypatch.setattr(auth, "verify_id_token", verify)
    assert (await client.post("auth/verify-otp", json=request)).status_code == 200
    claims["firebase"]["sign_in_provider"] = "password"
    assert (await client.post("auth/verify-otp", json=request)).status_code == 401
    claims["firebase"]["sign_in_provider"] = "phone"
    claims["phone_number"] = "+919999000001"
    assert (await client.post("auth/verify-otp", json=request)).status_code == 401
    claims["phone_number"] = request["phone_number"]
    claims["auth_time"] = int((utcnow() - timedelta(minutes=12)).timestamp())
    assert (await client.post("auth/verify-otp", json=request)).status_code == 401

    def invalid(*args, **kwargs):
        raise auth.InvalidIdTokenError("Simulated invalid ID token")

    monkeypatch.setattr(auth, "verify_id_token", invalid)
    assert (await client.post("auth/verify-otp", json=request)).status_code == 401


async def test_fcm_data_only(monkeypatch):
    messaging = pytest.importorskip("firebase_admin.messaging")
    monkeypatch.setattr(settings, "firebase_enabled", True)
    sent = []
    monkeypatch.setattr(messaging, "send", sent.append)
    data = {
        "event_id": "opaque-id",
        "type": "NUDGE",
        "recipient_id": "user-id",
        "phone_number": "+919999000000",
        "med_name": "Private sample",
    }
    assert not await firebase.push(None, data)
    assert await firebase.push("fake-android-token", data)
    assert len(sent) == 1
    msg = sent[0]
    assert (
        msg.data == {"event_id": "opaque-id"}
        and msg.notification is None
        and msg.token == "fake-android-token"
    )
    assert msg.android.priority == "high" and msg.android.ttl == timedelta(minutes=10)


def test_live_configuration_fails_closed(monkeypatch):
    from pydantic import ValidationError

    from app.core.config import Settings

    args = dict(firebase_enabled=True, dev_otp=None, jwt_secret="a" * 40)
    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    for bad in (None, "demo-test"):
        with pytest.raises(ValidationError):
            Settings(**args, firebase_project_id=bad)
    args["firebase_project_id"] = "example-project"
    Settings(**args)
    with pytest.raises(ValidationError):
        Settings(**{**args, "dev_otp": "123456"})
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    with pytest.raises(ValidationError):
        Settings(**args)


async def test_usb_admin_validates_phone_and_sends_only_event_id(client, monkeypatch):
    monkeypatch.setattr(settings, "dev_otp", None)
    monkeypatch.setattr(settings, "firebase_enabled", True)
    phone = "+919999000000"
    proof = {"phone_number": phone, "firebase_id_token": "synthetic-proof"}
    result = {
        "status": "ok",
        "claims": {
            "phone_number": phone,
            "auth_time": int(utcnow().timestamp()),
            "firebase": {"sign_in_provider": "phone"},
        },
    }

    def local(action, **kwargs):
        if action == "verify":
            assert kwargs == {"proof": "synthetic-proof"}
        else:
            assert action == "send"
            assert kwargs == {"registration": "synthetic-device", "event_id": "test-reference"}
        return result

    monkeypatch.setattr(firebase, "local_admin", local)
    assert (await client.post("auth/verify-otp", json=proof)).status_code == 200
    changed = {**proof, "phone_number": "+919999000001"}
    assert (await client.post("auth/verify-otp", json=changed)).status_code == 401
    assert await firebase.push(
        "synthetic-device", {"event_id": "test-reference", "med_name": "private"}
    )
    result["status"] = "invalid"
    assert (await client.post("auth/verify-otp", json=proof)).status_code == 401
    result["status"] = "unavailable"
    assert (await client.post("auth/verify-otp", json=proof)).status_code == 503
    result["status"] = "expired"
    with pytest.raises(firebase.ExpiredDevice):
        await firebase.push("synthetic-device", {"event_id": "test-reference"})
