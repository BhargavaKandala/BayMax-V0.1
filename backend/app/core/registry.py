"""Server-only checks. A public register entry cannot establish phone ownership."""

import asyncio
import logging
from datetime import datetime, timedelta
from pathlib import Path

import httpx
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError

from app.core.config import settings, utcnow
from app.core.db import Session, lock_writes
from app.models.tables import DoctorCredential as Credential
from app.schemas.dto import Phone

DAY = timedelta(days=1)
DOCTRACE = "https://api.doctrace.scangeni.us/api/v1/doctors/verify"


def provider():
    if settings.doctor_registry_file:
        return "EXPORT"
    if settings.doctrace_api_key:
        return "DOCTRACE"
    return None


def normalize(value: str):
    return " ".join(value.upper().split())


class Record(BaseModel):
    full_name: str
    council: str
    registration: str
    active: bool = Field(strict=True)
    clean: bool = Field(strict=True)
    verified_phone: Phone | None = None
    valid_until: AwareDatetime


class Export(BaseModel):
    as_of: AwareDatetime
    records: list[Record]


def from_file(c):
    data = Export.model_validate_json(Path(settings.doctor_registry_file).read_bytes())
    now = utcnow()
    if not now - DAY < data.as_of <= now:
        return "UNAVAILABLE", None
    matches = [
        r
        for r in data.records
        if normalize(r.council) == c.council and normalize(r.registration) == c.registration
    ]
    if len(matches) != 1:
        return "REVIEW", None
    r = matches[0]
    if (
        not r.active
        or not r.clean
        or normalize(r.full_name) != normalize(c.full_name)
        or r.valid_until <= now
        or r.verified_phone not in (None, c.phone)
    ):
        return "REVIEW", None
    return ("BOUND" if r.verified_phone else "MATCH"), min(data.as_of + DAY, r.valid_until)


async def from_doctrace(c):
    async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
        response = await client.get(
            DOCTRACE,
            params={"council": c.council, "reg_no": c.registration},
            headers={"Authorization": "Bearer " + settings.doctrace_api_key.get_secret_value()},
        )
    if response.status_code == 404:
        return "REVIEW", None
    if response.status_code in (401, 403, 429):
        logging.getLogger(__name__).warning(
            "DocTrace HTTP %d. Check pilot key, permissions and quota.", response.status_code
        )
        return "UNAVAILABLE", None
    response.raise_for_status()
    data = response.json()
    if data.get("ok") is not True:
        return "UNAVAILABLE", None
    if data.get("verified") is not True:
        return "REVIEW", None
    p, standing = data["practitioner"], data["disciplinary_standing"]
    provenance = data["statutory_provenance"]
    checked = datetime.fromisoformat(provenance["verified_at"])
    now = utcnow()
    if not provenance["source"] or not now - DAY < checked <= now + timedelta(minutes=1):
        return "UNAVAILABLE", None
    if (
        normalize(p["name"]) != normalize(c.full_name)
        or normalize(p["state_medical_council"]) != c.council
        or normalize(p["registration_number"]) != c.registration
        or p["registration_status"] != "active"
        or standing["status"] != "CLEAN_STANDING"
        or standing["has_disciplinary_record"] is not False
        or standing["orders"] != []
    ):
        return "REVIEW", None
    return "MATCH", min(now, checked) + DAY


async def check_registration(db, c):
    # Release the database connection before reading the export or waiting for HTTPS.
    key, previous, source = c.id, c.registry_checked, c.registry
    if not source or source != provider():
        return c
    await db.commit()
    try:
        if source == "EXPORT":
            outcome, until = await asyncio.to_thread(from_file, c)
        else:
            outcome, until = await asyncio.wait_for(from_doctrace(c), timeout=8)
    except (
        httpx.HTTPError,
        OSError,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        OverflowError,
        RecursionError,
    ):
        outcome, until = "UNAVAILABLE", None
    await lock_writes(db)
    c = await db.get(Credential, key, populate_existing=True, with_for_update=True)
    if c.status not in ("PENDING", "VERIFIED") or c.registry_checked != previous:
        return c
    now = utcnow()
    c.registry_result, c.registry_checked, c.registry_until = outcome, now, until
    if c.status == "VERIFIED" and (
        outcome == "REVIEW" or (outcome == "MATCH" and c.reviewer == "registry:export")
    ):
        c.status, c.revoked_by, c.revoked_at = "REVOKED", "registry", now
    elif c.status == "PENDING" and outcome == "BOUND" and until > now:
        c.status, c.reviewer, c.reviewed_at = "VERIFIED", "registry:export", now
        c.source, c.expires_at = "Verified registry export", now + 30 * DAY
    try:
        await db.commit()
    except IntegrityError:
        # The same registration may already belong to a different verified phone.
        await db.rollback()
        c = await db.get(Credential, key, with_for_update=True)
        if c.status == "PENDING":
            c.registry_result, c.registry_checked, c.registry_until = "REVIEW", now, None
        await db.commit()
    return c


async def recheck_due():
    source = provider()
    if not source:
        return
    now = utcnow()
    delay = timedelta(minutes=5) if source == "EXPORT" else timedelta(hours=12)
    async with Session() as db:
        ids = list(
            await db.scalars(
                select(Credential.id)
                .where(
                    Credential.registry == source,
                    or_(
                        (Credential.status == "VERIFIED") & (Credential.expires_at > now),
                        (Credential.status == "PENDING") & (Credential.submitted_at >= now - 7 * DAY),
                    ),
                    or_(
                        Credential.registry_checked.is_(None),
                        Credential.registry_checked <= now - delay,
                    ),
                )
                .order_by(Credential.registry_checked.asc().nulls_first())
                .limit(10)
            )
        )
    for key in ids:
        async with Session() as db:
            c = await db.get(Credential, key)
            if c and c.status in ("PENDING", "VERIFIED"):
                await check_registration(db, c)
