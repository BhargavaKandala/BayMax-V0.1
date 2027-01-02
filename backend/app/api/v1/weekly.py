"""In-app weekly reports for the current caregiver link. All calendar boundaries use IST."""

from collections import defaultdict
from datetime import datetime, time, timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.core.auth import Current
from app.core.config import IST, utcnow
from app.core.db import DB
from app.core.schedule import times_for
from app.models.tables import AlertHistory, CareLink, DoseLog, Medication, ScheduleAuditLog
from app.schemas.dto import MedicationDTO

router = APIRouter(tags=["Care circle"])
WEEK = timedelta(days=7)


async def scheduled(db: DB, elder_id: UUID, start: datetime, end: datetime):
    """Reconstruct each slot from the schedule in effect when it was due."""
    meds = (
        await db.scalars(
            select(Medication).where(
                Medication.elder_id == elder_id,
                Medication.is_active | (Medication.client_updated_at >= start),
            )
        )
    ).all()
    changed = [
        m.id for m in meds if m.client_updated_at >= start and m.client_updated_at > m.created_at
    ]
    edits = defaultdict(list)
    if changed:
        snapshots = await db.scalars(
            select(ScheduleAuditLog.snapshot).where(ScheduleAuditLog.medication_id.in_(changed))
        )
        for raw in snapshots:
            version = MedicationDTO.model_validate(raw)
            edits[version.id].append(version)

    for med in meds:
        for when, name in version_slots(med, edits[med.id], start, end):
            yield when, med.id, name


def version_slots(med, edits, start, end):
    versions = sorted(edits, key=lambda v: v.client_updated_at) or [med]
    for i, version in enumerate(versions):
        since = max(start, version.client_updated_at) if i else start
        until = versions[i + 1].client_updated_at if i + 1 < len(versions) else end
        if since >= until or not version.is_active:
            continue
        day = since.astimezone(IST).date()
        while day <= min(until, end).astimezone(IST).date():
            for when in times_for(version, day):
                if since <= when < until and when < end:
                    yield when, version.name
            day += timedelta(days=1)


@router.get("/care-links/{link_id}/weekly")
async def weekly(link_id: UUID, actor: Current, db: DB):
    link = await db.scalar(select(CareLink).filter_by(id=link_id, caretaker_id=actor.id))
    if not link:
        raise HTTPException(404, "Care link unavailable")
    now = utcnow().astimezone(IST)
    monday = datetime.combine(now.date() - timedelta(days=now.weekday()), time.min, IST)
    # Include the instant of the request, but never a future reminder.
    end = now + timedelta(microseconds=1)
    start = max(monday - 2 * WEEK, link.created_at.astimezone(IST))
    recorded = set(
        (
            await db.execute(
                select(DoseLog.medication_id, DoseLog.scheduled_date, DoseLog.scheduled_time).where(
                    DoseLog.elder_id == link.elder_id,
                    DoseLog.scheduled_date.between(start.date(), now.date()),
                    DoseLog.status == "TAKEN",
                )
            )
        ).all()
    )
    slots = [
        (when, med_id, name, (med_id, when.date(), when.time()) in recorded)
        async for when, med_id, name in scheduled(db, link.elder_id, start, end)
    ]
    events = (
        await db.execute(
            select(
                AlertHistory.created_at,
                AlertHistory.alert_id,
                AlertHistory.failure,
                AlertHistory.callback,
            ).where(
                AlertHistory.link_id == link.id,
                AlertHistory.created_at >= start,
                AlertHistory.created_at < end,
            )
        )
    ).all()

    def report(first, stop):
        days = [{"date": first.date() + timedelta(days=i), "due": 0, "recorded": 0} for i in range(7)]
        medicines = {}
        for when, key, name, taken in slots:
            if first <= when < stop:
                med = medicines.setdefault(key, {"name": name, "due": 0, "recorded": 0})
                med["name"] = name
                for group in (days[when.weekday()], med):
                    group["due"] += 1
                    group["recorded"] += int(taken)
        due = sum(d["due"] for d in days)
        count = sum(d["recorded"] for d in days)
        # ponytail: derive both weeks from the same bounded read so late sync updates the report.
        previous = [taken for when, _, _, taken in slots if first - WEEK <= when < stop - WEEK]
        prior = None
        if previous and start <= first - WEEK:
            prior = round(100 * sum(previous) / len(previous))
        alerts = [e for e in events if first <= e.created_at < stop]
        return {
            "start": first.date(),
            "through": (stop - timedelta(microseconds=1)).astimezone(IST).date(),
            "covered_from": max(start, first) if start < stop else None,
            "due": due,
            "recorded": count,
            "adherence_pct": round(100 * count / due) if due else None,
            "previous_pct": prior,
            "days": days,
            "medicines": sorted(medicines.values(), key=lambda med: med["name"].casefold()),
            "sos": sum(e.alert_id is None for e in alerts),
            "dose_alerts": sum(e.alert_id is not None for e in alerts),
            "push_issues": sum(e.failure is not None for e in alerts),
            "unanswered": sum(e.callback == "NO_ANSWER" for e in alerts),
        }

    return {"current": report(monday, end), "last": report(monday - WEEK, monday)}
