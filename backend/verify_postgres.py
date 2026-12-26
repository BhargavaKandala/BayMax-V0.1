"""Run API checks against a fresh password-protected, loopback-only PostgreSQL cluster."""

import asyncio
import os
import secrets
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

from sqlalchemy.ext.asyncio import create_async_engine

ROOT = Path(__file__).resolve().parent
DRIVER = os.environ.get("MS_PG_DRIVER", "asyncpg")
if DRIVER not in {"psycopg", "asyncpg"}:
    raise ValueError("Choose psycopg or asyncpg")


async def init_database(port: int, ident: str):
    db = create_async_engine(
        f"postgresql+{DRIVER}://ms_runner:{ident}@127.0.0.1:{port}/postgres",
        isolation_level="AUTOCOMMIT",
    )
    try:
        async with db.connect() as conn:
            version = (await conn.exec_driver_sql("SHOW server_version")).scalar()
            print("PostgreSQL", version, DRIVER, flush=True)
            await conn.exec_driver_sql(f'CREATE DATABASE "ms_test_{ident}"')
    finally:
        await db.dispose()


def main():
    binaries = Path(sys.argv[1]).resolve()
    suffix = ".exe" if os.name == "nt" else ""
    initdb = binaries / ("initdb" + suffix)
    ctl = binaries / ("pg_ctl" + suffix)
    ident = secrets.token_hex(16)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ)
    env.pop("DEV_OTP", None)
    env.update(
        MS_PG_TEST_ID=ident,
        MS_PG_TEST_PORT=str(port),
        DATABASE_URL=f"postgresql+{DRIVER}://ms_runner:{ident}@127.0.0.1:{port}/ms_test_{ident}",
        JWT_SECRET=secrets.token_hex(32),
        FIREBASE_ENABLED="false",
        WORKER_ENABLED="false",
    )

    def check(*args, **kwargs):
        if os.name == "nt" and DRIVER == "psycopg" and args[0] == sys.executable:
            command = (
                "import asyncio,runpy,sys; "
                "asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy()); "
                "sys.argv.pop(0); runpy.run_module(sys.argv[0],run_name='__main__')"
            )
            args = (sys.executable, "-c", command, *args[2:])
        subprocess.run(args, cwd=ROOT, check=True, env=env, **kwargs)

    with tempfile.TemporaryDirectory(prefix="medsociete-pg-") as directory:
        data = Path(directory) / "data"
        log = Path(directory) / "postgres.log"
        pwfile = Path(directory) / "init-pass"
        pwfile.write_text(ident + "\n", encoding="ascii")
        check(
            initdb,
            "-D",
            data,
            "-U",
            "ms_runner",
            "--auth=scram-sha-256",
            f"--pwfile={pwfile}",
            "-E",
            "UTF8",
            "--locale=C",
            "--no-sync",
        )
        pwfile.unlink()
        check(ctl, "-D", data, "-l", log, "-w", "-o", f"-h 127.0.0.1 -p {port} -F", "start")
        try:
            asyncio.run(init_database(port, ident))
            check(sys.executable, "-m", "alembic", "upgrade", "head")
            check(sys.executable, "-m", "pytest", "-q")
            check(sys.executable, "-m", "alembic", "downgrade", "base")
            check(sys.executable, "-m", "alembic", "upgrade", "head")
        finally:
            check(ctl, "-D", data, "-w", "-m", "fast", "stop")


if __name__ == "__main__":
    if os.name == "nt" and DRIVER == "psycopg":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    main()
