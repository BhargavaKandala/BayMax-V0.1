"""Whole-pill inventory. Never infer quantities from free-text instructions."""

from uuid import uuid4

from sqlalchemy import select

from app.core.notifications import deliver, enqueue
from app.models.tables import CareLink


def supply(med, stock):
    if not med.is_active or stock.needs_count:
        return "RECOUNT", None
    days = 7 if med.frequency_type == "DAILY" else len(set(med.days_of_week))
    weekly = len(med.reminder_times) * days
    doses = stock.remaining // stock.per_dose
    if not doses:
        return "SHORT", 0
    # Round up the estimated days so a seven-day alert never fires at 7.9 days.
    coverage = (7 * doses + weekly - 1) // weekly
    if coverage <= 3:
        return "REFILL", coverage
    if coverage <= stock.alert_days:
        return "LOW", coverage
    return "OK", coverage


async def changed(db, med, stock, previous, tasks):
    stock.revision = uuid4()
    level, _ = supply(med, stock)
    if level == previous:
        return
    stock.notice_key = None
    levels = {"OK": 0, "LOW": 1, "REFILL": 2, "SHORT": 3}
    if level not in levels or levels[level] <= levels.get(previous, 0):
        return
    # Invalidate queued notices after a recount, refill or further escalation.
    stock.notice_key = uuid4()
    links = await db.scalars(select(CareLink).filter_by(elder_id=med.elder_id))
    recipients = [(med.elder_id, "")] + [(link.caretaker_id, str(link.id)) for link in links]
    for recipient, link in recipients:
        job = enqueue(db, recipient, "STOCK", med, _link=link, _notice=str(stock.notice_key))
        tasks.add_task(deliver, job)
