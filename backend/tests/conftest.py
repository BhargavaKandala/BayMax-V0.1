import os
import re

# Isolate tests from any real database or push credentials.
os.environ.update(
    DOCTRACE_API_KEY="", DOCTOR_REGISTRY_FILE="",
    DATABASE_URL="sqlite+aiosqlite:///:memory:",
    DEV_OTP="123456",
    WORKER_ENABLED="false",
    FIREBASE_ENABLED="false",
    JWT_SECRET="test-only-" + "x" * 40,
)
cluster = os.environ.get("MS_PG_TEST_ID")
if cluster:
    # Only the disposable localhost cluster created by verify_postgres.py.
    if not re.fullmatch(r"[a-f0-9]{32}", cluster):
        raise ValueError("Bad test cluster ID")
    port = int(os.environ["MS_PG_TEST_PORT"])
    driver = "psycopg" if os.environ.get("MS_PG_DRIVER") == "psycopg" else "asyncpg"
    os.environ["DATABASE_URL"] = (
        f"postgresql+{driver}://ms_runner:{cluster}@127.0.0.1:{port}/ms_test_{cluster}"
    )
    os.environ.pop("DEV_OTP")

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.auth import limiter  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.tables import Base  # noqa: E402


@pytest.fixture
async def client(monkeypatch):
    limiter.events.clear()
    async with engine.begin() as conn:
        if cluster:
            # Exercise the real Alembic migration. Production validation stays intact.
            assert await conn.scalar(text("select current_database()")) == "ms_test_" + cluster
            await conn.execute(text("TRUNCATE TABLE users, doctor_credentials, doctrace_attempts CASCADE"))
            monkeypatch.setattr(settings, "dev_otp", "123456")
        else:
            await conn.run_sync(Base.metadata.create_all)
    async with AsyncClient(transport=ASGITransport(app), base_url="http://test/api/v1/") as c:
        yield c
    await engine.dispose()
