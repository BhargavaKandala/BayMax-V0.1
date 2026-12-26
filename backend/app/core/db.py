from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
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
            await conn.run_sync(Base.metadata.create_all)


async def session() -> AsyncIterator[AsyncSession]:
    async with Session() as db:
        yield db


async def lock_writes(db: AsyncSession):
    # SQLite ignores FOR UPDATE. Acquire the write reservation before reading.
    if is_sqlite:
        await db.execute(text("BEGIN IMMEDIATE"))


DB = Annotated[AsyncSession, Depends(session)]
