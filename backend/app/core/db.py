from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import event, inspect, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.history_upgrade import seed_history
from app.models.tables import Base

engine = create_async_engine(settings.database_url, pool_pre_ping=True, hide_parameters=True)
is_sqlite = engine.dialect.name == "sqlite"
Session = async_sessionmaker(engine, expire_on_commit=False)

if is_sqlite:

    @event.listens_for(engine.sync_engine, "connect")
    def configure_sqlite(connection, record):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys = ON")
        cursor.execute("PRAGMA busy_timeout = 10000")
        cursor.close()


async def create_local_tables():
    if is_sqlite:
        async with engine.begin() as conn:
            existing = await conn.run_sync(lambda sync: inspect(sync).get_table_names())
            await conn.run_sync(Base.metadata.create_all)
            if "medications" in existing:
                cols = await conn.run_sync(lambda sync: inspect(sync).get_columns("medications"))
                if not any(c["name"] == "through_date" for c in cols):
                    await conn.execute(text("ALTER TABLE medications ADD COLUMN through_date DATE"))
                if not any(c["name"] == "slot_starts" for c in cols):
                    await conn.execute(
                        text(
                            "ALTER TABLE medications ADD COLUMN slot_starts JSON NOT NULL DEFAULT '{}'"
                        )
                    )
            if "visit_plans" in existing:
                cols = await conn.run_sync(lambda sync: inspect(sync).get_columns("visit_plans"))
                if not any(c["name"] == "imported" for c in cols):
                    await conn.execute(
                        text("ALTER TABLE visit_plans ADD COLUMN imported JSON NOT NULL DEFAULT '[]'")
                    )
            if "medicine_stock" in existing:
                cols = await conn.run_sync(lambda sync: inspect(sync).get_columns("medicine_stock"))
                if not any(c["name"] == "plans" for c in cols):
                    await conn.execute(
                        text("ALTER TABLE medicine_stock ADD COLUMN plans JSON NOT NULL DEFAULT '[]'")
                    )
                if not any(c["name"] == "quotes" for c in cols):
                    await conn.execute(
                        text("ALTER TABLE medicine_stock ADD COLUMN quotes JSON NOT NULL DEFAULT '[]'")
                    )
            if "doctor_credentials" in existing:
                cols = await conn.run_sync(lambda sync: inspect(sync).get_columns("doctor_credentials"))
                known = {c["name"] for c in cols}
                for name, kind in (
                    ("registry", "VARCHAR(16)"),
                    ("registry_result", "VARCHAR(16)"),
                    ("registry_checked", "DATETIME"),
                    ("registry_until", "DATETIME"),
                    ("correction_field", "VARCHAR(16)"),
                ):
                    if name not in known:
                        await conn.execute(
                            text(f"ALTER TABLE doctor_credentials ADD COLUMN {name} {kind}")
                        )
            if "doctor_shares" in existing:
                cols = await conn.run_sync(lambda sync: inspect(sync).get_columns("doctor_shares"))
                if not any(c["name"] == "vital_kinds" for c in cols):
                    await conn.execute(
                        text(
                            """ALTER TABLE doctor_shares ADD COLUMN vital_kinds JSON
                        NOT NULL DEFAULT '["BP","GLUCOSE","PULSE"]'"""
                        )
                    )
                if not any(c["name"] == "doses_stopped_at" for c in cols):
                    await conn.execute(
                        text("ALTER TABLE doctor_shares ADD COLUMN doses_stopped_at DATETIME")
                    )
                if not any(c["name"] == "allow_pdf" for c in cols):
                    await conn.execute(
                        text(
                            "ALTER TABLE doctor_shares ADD COLUMN allow_pdf BOOLEAN NOT NULL DEFAULT 0"
                        )
                    )
                if not any(c["name"] == "credential_id" for c in cols):
                    await conn.execute(
                        text(
                            "ALTER TABLE doctor_shares ADD COLUMN credential_id CHAR(32) "
                            "REFERENCES doctor_credentials(id)"
                        )
                    )
                await conn.execute(
                    text(
                        "UPDATE doctor_shares SET revoked_at=CURRENT_TIMESTAMP, code=NULL "
                        "WHERE credential_id IS NULL AND revoked_at IS NULL"
                    )
                )
            if "alerts" in existing and "alert_history" not in existing:
                await conn.run_sync(seed_history)


async def session() -> AsyncIterator[AsyncSession]:
    async with Session() as db:
        yield db


async def lock_writes(db: AsyncSession):
    # SQLite ignores FOR UPDATE. Acquire the write reservation before reading.
    if is_sqlite:
        await db.execute(text("BEGIN IMMEDIATE"))


DB = Annotated[AsyncSession, Depends(session)]
