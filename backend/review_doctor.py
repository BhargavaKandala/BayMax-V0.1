"""Operator-only registration review. Run on the API host, outside the app."""

import argparse
import asyncio
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select

from app.api.v1.credentials import Credential, decide, verified
from app.core.db import Session, engine


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["pending", "active", "approve", "reject", "revoke"])
    parser.add_argument("id", type=UUID, nargs="?")
    parser.add_argument("--reviewer")
    parser.add_argument("--source", help="Register or issuing council reference, no ID documents")
    parser.add_argument(
        "--until", type=datetime.fromisoformat, help="Expiry in ISO 8601 with UTC offset"
    )
    parser.add_argument(
        "--identity-checked", action="store_true", help="Matched the applicant and phone independently"
    )
    parser.add_argument(
        "--register-checked",
        action="store_true",
        help="Matched active registration with the issuing authority",
    )
    args = parser.parse_args()
    if args.action not in ("pending", "active") and not (args.id and args.reviewer):
        parser.error("Supply application ID and --reviewer")
    if args.action == "approve":
        if not (args.identity_checked and args.register_checked and args.until and args.until.tzinfo):
            parser.error(
                "Check identity, phone and register first. Supply both confirmations and --until."
            )
        args.until = args.until.astimezone(UTC)
    try:
        async with Session() as db:
            if args.action in ("pending", "active"):
                where = verified() if args.action == "active" else (Credential.status == "PENDING",)
                for c in await db.scalars(select(Credential).where(*where)):
                    print(c.id, c.full_name, c.phone, c.council, c.registration, sep=" | ")
                return
            await decide(db, args.id, args.action, args.reviewer, args.source, args.until)
            print("Decision recorded for", args.id)
    except ValueError as exc:
        parser.error(str(exc))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
