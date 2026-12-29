from collections.abc import Iterator
from datetime import date, datetime, time, timedelta

from app.core.config import IST
from app.models.tables import DoseLog, Medication
from app.schemas.dto import MedicationDTO, Slot


def times_for(med: Medication | MedicationDTO, day: date) -> Iterator[datetime]:
    # The mobile calendar and the database use Sunday = 0.
    if not med.is_active or (
        med.frequency_type == "SPECIFIC_DAYS" and day.isoweekday() % 7 not in med.days_of_week
    ):
        return
    for hhmm in med.reminder_times:
        scheduled = datetime.combine(day, time.fromisoformat(hhmm), IST)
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
