from collections.abc import Iterator
from datetime import date, datetime, time, timedelta

from app.core.config import IST
from app.models.tables import DoseLog, Medication
from app.schemas.dto import MedicationDTO, Slot


def weekly_slots(med):
    if not med.is_active:
        return set()
    days = range(7) if med.frequency_type == "DAILY" else med.days_of_week
    return {f"{d}/{clock}" for d in days for clock in med.reminder_times}


def updated_starts(previous: Medication | None, edited: MedicationDTO) -> dict[str, int]:
    minute = int(edited.client_updated_at.timestamp() // 60)
    if previous is None:
        # A newly created medicine may be edited offline before its first upload.
        # Keep only actual slots and start minutes inside that offline interval.
        created = int((edited.created_at or edited.client_updated_at).timestamp() // 60)
        slots = weekly_slots(edited)
        return {
            key: value
            for key, value in edited.slot_starts.items()
            if key in slots and created <= value <= minute
        }
    # Never create missed reminders for hours before an edit. Retain existing slots,
    # including their earlier start dates, across unrelated dosage or name edits.
    old = weekly_slots(previous)
    starts = previous.slot_starts or {}
    return {
        key: starts[key] if key in old else minute
        for key in weekly_slots(edited)
        if key not in old or key in starts
    }


def times_for(med: Medication | MedicationDTO, day: date) -> Iterator[datetime]:
    if med.through_date and day > med.through_date:
        return
    # The mobile calendar and the database use Sunday = 0.
    if not med.is_active or (
        med.frequency_type == "SPECIFIC_DAYS" and day.isoweekday() % 7 not in med.days_of_week
    ):
        return
    for hhmm in med.reminder_times:
        scheduled = datetime.combine(day, time.fromisoformat(hhmm), IST)
        if med.through_date and scheduled <= (med.created_at or med.client_updated_at):
            continue
        start = (med.slot_starts or {}).get(f"{day.isoweekday() % 7}/{hhmm}")
        if start is not None and scheduled.timestamp() // 60 < start:
            continue
        if scheduled >= (med.created_at or med.client_updated_at).replace(second=0, microsecond=0):
            yield scheduled


def make_slot(med: Medication, scheduled: datetime, log: DoseLog | None, now: datetime) -> Slot:
    status = "PENDING"
    until = None
    if log and log.status == "TAKEN":
        status = "TAKEN"
    elif log and log.status == "SNOOZED" and log.client_updated_at + timedelta(minutes=10) > now:
        status = "SNOOZED"
        until = log.client_updated_at + timedelta(minutes=10)
    elif now >= scheduled + timedelta(minutes=5):
        status = "MISSED"
    return Slot(
        medication_id=med.id,
        med_name=med.name,
        dosage=med.dosage,
        food_instruction=med.food_instruction,
        time=scheduled.strftime("%H:%M"),
        status=status,
        taken_at=log.taken_at if log else None,
        snooze_count=log.snooze_count if log else 0,
        snoozed_until=until,
    )
