from datetime import date, datetime, time, timedelta
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.core.config import utcnow

Phone = Annotated[str, StringConstraints(pattern=r"^\+91[6-9][0-9]{9}$")]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
Language = Literal["en-IN", "hi-IN", "te-IN", "ta-IN", "bn-IN", "mr-IN"]
Role = Literal["ELDER", "CARETAKER"]
Food = Literal["BEFORE_FOOD", "AFTER_FOOD", "WITH_FOOD", "ANYTIME"]
Status = Literal["TAKEN", "SNOOZED", "PENDING", "MISSED"]
DeviceToken = Annotated[str, Field(min_length=10, max_length=4096)]


class Payload(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", from_attributes=True)


class AuthRequest(Payload):
    phone_number: Phone
    doctor_view: bool = False
    otp: str | None = Field(default=None, pattern=r"^[0-9]{6}$")
    firebase_id_token: str | None = Field(default=None, min_length=1, max_length=8192)


class Device(Payload):
    fcm_token: DeviceToken | None


class Profile(Payload):
    full_name: str = Field(min_length=1, max_length=120)
    role: Role
    preferred_language: Language = "en-IN"
    age: int | None = Field(default=None, ge=1, le=125)
    gender: str | None = Field(default=None, max_length=20)
    health_conditions: list[Annotated[str, Field(min_length=1, max_length=80)]] = Field(
        default_factory=list, max_length=30
    )
    emergency_contact: Phone | None = None


class Setup(Profile):
    fcm_token: DeviceToken | None = None


class UserView(Profile):
    id: UUID
    phone_number: Phone
    invite_code: str | None


class Me(Payload):
    user: UserView


class AuthResponse(Payload):
    access_token: str
    is_new_user: bool
    user: UserView | None


class ElderProfile(Payload):
    id: UUID
    full_name: str
    phone_number: Phone
    preferred_language: Language
    age: int | None
    gender: str | None


class Join(Payload):
    invite_code: str = Field(pattern=r"^[0-9]{6}$")
    relationship: str = Field(min_length=1, max_length=40)


class Preferences(Payload):
    notify_missed_dose: bool
    quiet_hours_start: Clock | None = None
    quiet_hours_end: Clock | None = None

    @model_validator(mode="after")
    def both_or_neither(self) -> Self:
        if (self.quiet_hours_start is None) != (self.quiet_hours_end is None):
            raise ValueError("Supply both quiet hours or leave both unset")
        return self


class LinkView(Preferences):
    link_id: UUID
    elder_profile: ElderProfile
    relationship: str
    can_edit_schedule: bool


class Links(Payload):
    links: list[LinkView]


class Permissions(Payload):
    can_edit_schedule: bool


class CaretakerView(Permissions):
    link_id: UUID
    full_name: str
    relationship: str


class Caretakers(Payload):
    caretakers: list[CaretakerView]


class AlertView(Payload):
    id: UUID
    elder_id: UUID
    elder_name: str
    phone_number: Phone
    med_name: str
    scheduled_date: date
    scheduled_time: Clock
    created_at: datetime


class Alerts(Payload):
    alerts: list[AlertView]


class Nudge(Payload):
    medication_id: UUID
    scheduled_time: Clock


class MedicationDTO(Payload):
    id: UUID
    elder_id: UUID
    created_by: UUID | None = None
    name: str = Field(min_length=1, max_length=150)
    dosage: str = Field(min_length=1, max_length=60)
    food_instruction: Food = "AFTER_FOOD"
    frequency_type: Literal["DAILY", "SPECIFIC_DAYS"] = "DAILY"
    days_of_week: list[Annotated[int, Field(ge=0, le=6)]] = Field(
        default_factory=lambda: list(range(7)), max_length=7
    )
    reminder_times: list[Clock] = Field(min_length=1, max_length=4)
    through_date: date | None = None
    # First sync may include starts from offline edits. The server validates them.
    slot_starts: dict[str, int] = Field(default_factory=dict, max_length=28)
    is_active: bool = True
    client_updated_at: AwareDatetime
    created_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_schedule(self) -> Self:
        if self.frequency_type == "SPECIFIC_DAYS" and not self.days_of_week:
            raise ValueError("Select a day")
        if len(self.reminder_times) != len(set(self.reminder_times)):
            raise ValueError("Repeated reminder time")
        if self.client_updated_at > utcnow() + timedelta(minutes=5):
            raise ValueError("Check your device clock")
        if self.created_at and self.created_at > self.client_updated_at:
            raise ValueError("The medicine was created after its last update")
        return self


class DoseDTO(Payload):
    id: UUID
    medication_id: UUID
    elder_id: UUID
    scheduled_date: date
    scheduled_time: Clock
    status: Status
    snooze_count: int = Field(default=0, ge=0, le=3)
    taken_at: AwareDatetime | None = None
    escalated_at: AwareDatetime | None = None
    client_updated_at: AwareDatetime
    snoozed_until: AwareDatetime | None = None

    @field_validator("scheduled_time", mode="before")
    @classmethod
    def hhmm(cls, value):
        return value.strftime("%H:%M") if isinstance(value, time) else value

    @model_validator(mode="after")
    def validate_log(self) -> Self:
        if (self.status == "TAKEN") != (self.taken_at is not None):
            raise ValueError("Only TAKEN requires a timestamp")
        if self.status == "SNOOZED" and self.snooze_count == 0:
            raise ValueError("Missing snooze count")
        if self.client_updated_at > utcnow() + timedelta(minutes=5):
            raise ValueError("Check your device clock")
        if self.taken_at and self.taken_at > self.client_updated_at + timedelta(seconds=5):
            raise ValueError("Invalid confirmation time")
        self.snoozed_until = (
            self.client_updated_at + timedelta(minutes=10) if self.status == "SNOOZED" else None
        )
        return self


class Batch(Payload):
    include_courses: bool = False
    elder_id: UUID | None = None
    medications: list[MedicationDTO] = Field(default_factory=list, max_length=250)
    dose_logs: list[DoseDTO] = Field(default_factory=list, max_length=1500)


class Updates(Payload):
    medications: list[MedicationDTO]
    dose_logs: list[DoseDTO]


class SyncResponse(Payload):
    synced_medication_ids: list[UUID]
    synced_dose_log_ids: list[UUID]
    server_updates: Updates


class Slot(Payload):
    medication_id: UUID
    med_name: str
    dosage: str
    food_instruction: Food
    time: Clock
    status: Status
    taken_at: datetime | None = None
    snooze_count: int = 0
    snoozed_until: datetime | None = None


class Today(Payload):
    adherence_pct: int
    doses: list[Slot]
