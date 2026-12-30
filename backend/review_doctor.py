"""Operator-only registration review. Run on the API host, outside the app."""

import argparse
import asyncio
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select

from app.api.v1.credentials import CORRECTION_FIELDS, Credential, decide, verified
from app.core.db import Session, engine
from app.core.registry import check_registration, pilot_usage, provider


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action",
        choices=[
            "pending",
            "corrections",
            "active",
            "approve",
            "correct",
            "reject",
            "revoke",
            "recheck",
            "usage",
        ],
    )
    parser.add_argument("id", type=UUID, nargs="?")
    parser.add_argument("--reviewer")
    parser.add_argument("--field", choices=CORRECTION_FIELDS)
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
    if args.action == "recheck" and not args.id:
        parser.error("Supply application ID")
    if (args.action == "correct") != bool(args.field):
        parser.error("Use --field with the correct action only")
    if args.action not in ("pending", "corrections", "active", "recheck", "usage") and not (
        args.id and args.reviewer
    ):
        parser.error("Supply application ID and --reviewer")
    if args.action == "approve":
        if not (args.identity_checked and args.until and args.until.tzinfo):
            parser.error("Check identity and phone first. Supply --identity-checked and --until.")
        args.until = args.until.astimezone(UTC)
    try:
        async with Session() as db:
            if args.action == "usage":
                stats = await pilot_usage(db)
                print("Registry source", provider() or "MANUAL")
                print("Local attempts", stats["attempts"], "/", stats["limit"])
                print("Last HTTP status", stats["last_http"] or "unknown")
                print(
                    "Lowest reported quota remaining",
                    stats["remaining"] if stats["remaining"] is not None else "unknown",
                )
                print("Local guard", stats["blocked"] or "open")
                return
            if args.action in ("pending", "corrections", "active"):
                where = (
                    verified()
                    if args.action == "active"
                    else (
                        Credential.status == "PENDING",
                        Credential.correction_field.is_not(None)
                        if args.action == "corrections"
                        else Credential.correction_field.is_(None),
                    )
                )
                for c in await db.scalars(
                    select(Credential).where(*where).order_by(Credential.submitted_at)
                ):
                    print(
                        c.id,
                        c.full_name,
                        c.phone,
                        c.council,
                        c.registration,
                        c.correction_field or c.registry_result or c.registry or "manual",
                        c.registry_until,
                        sep=" | ",
                    )
                return
            if args.action in ("approve", "recheck"):
                c = await db.get(Credential, args.id)
                if not c:
                    parser.error("Unknown application")
                if args.action == "recheck":
                    if (
                        not c.registry
                        or c.correction_field
                        or c.registry != provider()
                        or c.status not in ("PENDING", "VERIFIED")
                    ):
                        parser.error("Application is not eligible for a registry check")
                    print((await check_registration(db, c)).registry_result)
                    return
                if not c.registry and not args.register_checked:
                    parser.error("Manual applications require --register-checked")
                await db.commit()
            await decide(
                db, args.id, args.action, args.reviewer, args.source, args.until, field=args.field
            )
            print("Decision recorded for", args.id)
    except ValueError as exc:
        parser.error(str(exc))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
