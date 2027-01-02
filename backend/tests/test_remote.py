import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from remote import protect, validate

HOST = "api.example.org"


def configured(**changes):
    values = dict(
        database_url="postgresql+asyncpg://localhost/sample",
        dev_otp=None,
        firebase_enabled=True,
        firebase_project_id="baymax-3a087",
        jwt_secret="j" * 40,
        worker_enabled=True,
        cors_origins="",
        video_turn_url="turn:relay.example.org:3478?transport=udp",
        video_turn_fallback="turns:relay.example.org:5349?transport=tcp",
        video_turn_secret="t" * 40,
    )
    return Settings(_env_file=None, **(values | changes))


def test_remote_requires_protected_api_and_relay():
    validate(configured(), HOST)
    for changes in [
        dict(firebase_enabled=False),
        dict(video_turn_fallback=""),
        dict(video_turn_secret="j" * 40),
        dict(video_turn_url="turn:127.0.0.1:3478"),
        dict(video_turn_secret="short"),
        dict(video_turn_secret="REPLACE_WITH_PRIVATE_RANDOM_SECRET"),
        dict(cors_origins="*"),
        dict(worker_enabled=False),
        dict(database_url="sqlite+aiosqlite:///./local.db"),
    ]:
        with pytest.raises(ValueError):
            validate(configured(**changes), HOST)
    with pytest.raises(ValueError):
        validate(configured(), "*")


async def test_remote_denies_cleartext_and_host_confusion():
    app = FastAPI()

    @app.get("/health")
    def health():
        return {"status": "ok"}

    protect(app, HOST)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://" + HOST) as client:
        response = await client.get("/health")
        assert response.is_success and "strict-transport-security" in response.headers
        assert (await client.get("http://" + HOST + "/health")).status_code == 400
        assert (await client.get("https://other.example.org/health")).status_code == 400
        assert (await client.get("/docs")).status_code == 404
