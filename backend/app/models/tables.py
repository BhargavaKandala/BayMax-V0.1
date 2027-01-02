from datetime import UTC, date, datetime, time
from uuid import UUID, uuid4

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator

from app.core.config import utcnow


class Base(DeclarativeBase):
    pass


class UTCDateTime(TypeDecorator[datetime]):
    """Retain timezone information with both PostgreSQL and local SQLite."""

    impl = sa.DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return value.astimezone(UTC) if value is not None else None

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


json_column = sa.JSON().with_variant(JSONB(), "postgresql")


def uid():
    return mapped_column(sa.Uuid, primary_key=True, default=uuid4)


def user_ref():
    return mapped_column(sa.ForeignKey("users.id", ondelete="CASCADE"), index=True)


def created():
    return mapped_column(UTCDateTime, default=utcnow, server_default=sa.func.now())


class User(Base):
    __tablename__ = "users"
    __table_args__ = (sa.CheckConstraint("role IN ('ELDER', 'CARETAKER')"),)
    id: Mapped[UUID] = uid()
    phone_number: Mapped[str] = mapped_column(sa.String(15), unique=True)
    full_name: Mapped[str] = mapped_column(sa.String(120))
    role: Mapped[str] = mapped_column(sa.String(20))
    preferred_language: Mapped[str] = mapped_column(sa.String(10), server_default="en-IN")
    age: Mapped[int | None]
    gender: Mapped[str | None] = mapped_column(sa.String(20))
    health_conditions: Mapped[list[str]] = mapped_column(json_column, server_default="[]")
    invite_code: Mapped[str | None] = mapped_column(sa.String(10), unique=True)
    emergency_contact: Mapped[str | None] = mapped_column(sa.String(15))
    fcm_token: Mapped[str | None] = mapped_column(sa.Text, unique=True)
    created_at: Mapped[datetime] = created()
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, default=utcnow, onupdate=utcnow, server_default=sa.func.now()
    )


class Vital(Base):
    __tablename__ = "vitals"
    __table_args__ = (sa.UniqueConstraint("elder_id", "kind", "measured_at"),)
    id: Mapped[UUID] = uid()
    elder_id: Mapped[UUID] = user_ref()
    kind: Mapped[str] = mapped_column(sa.String(10))
    value: Mapped[int]
    diastolic: Mapped[int | None]
    measured_at: Mapped[datetime] = mapped_column(UTCDateTime)


class DocTraceAttempt(Base):
    """Shared pilot budget. No credential, key, or practitioner identifiers."""

    __tablename__ = "doctrace_attempts"
    id: Mapped[UUID] = uid()
    started_at: Mapped[datetime] = created()
    http_status: Mapped[int | None]
    remaining: Mapped[int | None]


class DoctorCredential(Base):
    __tablename__ = "doctor_credentials"
    id: Mapped[UUID] = uid()
    phone: Mapped[str] = mapped_column(sa.String(15), index=True)
    full_name: Mapped[str] = mapped_column(sa.String(120))
    council: Mapped[str] = mapped_column(sa.String(100))
    registration: Mapped[str] = mapped_column(sa.String(40))
    status: Mapped[str] = mapped_column(sa.String(12), default="PENDING")
    submitted_at: Mapped[datetime] = created()
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    reviewer: Mapped[str | None] = mapped_column(sa.String(80))
    source: Mapped[str | None] = mapped_column(sa.String(200))
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    revoked_by: Mapped[str | None] = mapped_column(sa.String(80))
    registry: Mapped[str | None] = mapped_column(sa.String(16))
    registry_result: Mapped[str | None] = mapped_column(sa.String(16))
    registry_checked: Mapped[datetime | None] = mapped_column(UTCDateTime)
    registry_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    correction_field: Mapped[str | None] = mapped_column(sa.String(16))


for index, keys, condition in (
    ("uq_doctor_open", ["phone"], "status IN ('PENDING','VERIFIED')"),
    ("uq_doctor_registration", ["council", "registration"], "status = 'VERIFIED'"),
):
    sa.Index(
        index,
        *(DoctorCredential.__table__.c[k] for k in keys),
        unique=True,
        sqlite_where=sa.text(condition),
        postgresql_where=sa.text(condition),
    )


class DoctorShare(Base):
    __tablename__ = "doctor_shares"
    id: Mapped[UUID] = uid()
    phone: Mapped[str] = mapped_column(sa.String(15), index=True)
    credential_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("doctor_credentials.id"))
    code: Mapped[str | None] = mapped_column(sa.String(8), unique=True)
    elder_id: Mapped[UUID | None] = mapped_column(
        sa.ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    include_doses: Mapped[bool] = mapped_column(server_default=sa.false())
    doses_stopped_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    vital_kinds: Mapped[list[str]] = mapped_column(
        json_column, server_default='["BP","GLUCOSE","PULSE"]'
    )
    allow_pdf: Mapped[bool] = mapped_column(server_default=sa.false())
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Appointment(Base):
    __tablename__ = "appointments"
    id: Mapped[UUID] = uid()
    credential_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("doctor_credentials.id", ondelete="CASCADE"), index=True
    )
    elder_id: Mapped[UUID | None] = user_ref()
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    booked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    cancelled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = created()


class VisitRecord(Base):
    __tablename__ = "visit_records"
    appointment_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("appointments.id", ondelete="CASCADE"), primary_key=True
    )
    connected_at: Mapped[datetime] = created()
    discussion: Mapped[str | None] = mapped_column(sa.String(1600))
    follow_up: Mapped[str | None] = mapped_column(sa.String(800))
    shared_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class VisitPlan(Base):
    __tablename__ = "visit_plans"
    appointment_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("visit_records.appointment_id", ondelete="CASCADE"), primary_key=True
    )
    patient: Mapped[str] = mapped_column(sa.String(200))
    medicines: Mapped[list[dict]] = mapped_column(json_column, default=list)
    imported: Mapped[list[int]] = mapped_column(json_column, default=list, server_default="[]")
    review_days: Mapped[int | None] = mapped_column(sa.Integer)
    next_id: Mapped[UUID | None] = mapped_column(
        sa.ForeignKey("appointments.id", ondelete="SET NULL"), unique=True
    )
    allow_pdf: Mapped[bool] = mapped_column(default=False)


class Consultation(Base):
    __tablename__ = "consultations"
    id: Mapped[UUID] = uid()
    elder_id: Mapped[UUID] = user_ref()
    credential_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("doctor_credentials.id", ondelete="CASCADE"), index=True
    )
    question: Mapped[str] = mapped_column(sa.String(800))
    medicines: Mapped[list[dict]] = mapped_column(json_column)
    created_at: Mapped[datetime] = created()
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    reply: Mapped[str | None] = mapped_column(sa.String(1600))
    answered_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class DoctorActivity(Base):
    __tablename__ = "doctor_activity"
    # The dashboard polls every five seconds. Record only first access per grant and India date.
    __table_args__ = (sa.UniqueConstraint("share_id", "view_day"),)
    id: Mapped[UUID] = uid()
    share_id: Mapped[UUID] = mapped_column(sa.ForeignKey("doctor_shares.id", ondelete="CASCADE"))
    event: Mapped[str] = mapped_column(sa.String(16))
    view_day: Mapped[date | None]
    days: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class CareLink(Base):
    __tablename__ = "care_links"
    __table_args__ = (sa.UniqueConstraint("elder_id", "caretaker_id"),)
    id: Mapped[UUID] = uid()
    elder_id: Mapped[UUID] = user_ref()
    caretaker_id: Mapped[UUID] = user_ref()
    relationship: Mapped[str] = mapped_column(sa.String(40))
    can_edit_schedule: Mapped[bool] = mapped_column(server_default=sa.true())
    notify_missed_dose: Mapped[bool] = mapped_column(server_default=sa.true())
    quiet_hours_start: Mapped[time | None]
    quiet_hours_end: Mapped[time | None]
    created_at: Mapped[datetime] = created()


class Medication(Base):
    __tablename__ = "medications"
    id: Mapped[UUID] = uid()
    elder_id: Mapped[UUID] = user_ref()
    created_by: Mapped[UUID] = mapped_column(sa.ForeignKey("users.id"))
    name: Mapped[str] = mapped_column(sa.String(150))
    dosage: Mapped[str] = mapped_column(sa.String(60))
    food_instruction: Mapped[str] = mapped_column(sa.String(30), server_default="AFTER_FOOD")
    frequency_type: Mapped[str] = mapped_column(sa.String(20), server_default="DAILY")
    days_of_week: Mapped[list[int]] = mapped_column(json_column, server_default="[0,1,2,3,4,5,6]")
    reminder_times: Mapped[list[str]] = mapped_column(json_column)
    through_date: Mapped[date | None] = mapped_column(sa.Date)
    slot_starts: Mapped[dict[str, int]] = mapped_column(json_column, server_default="{}")
    is_active: Mapped[bool] = mapped_column(server_default=sa.true())
    client_updated_at: Mapped[datetime] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = created()


class CourseOrigin(Base):
    __tablename__ = "course_origins"
    medication_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("medications.id", ondelete="CASCADE"), primary_key=True
    )
    appointment_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("visit_plans.appointment_id", ondelete="CASCADE"), index=True
    )
    line: Mapped[int]


class Renewal(Base):
    __tablename__ = "renewals"
    id: Mapped[UUID] = uid()
    medication_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("course_origins.medication_id", ondelete="CASCADE"), index=True
    )
    version: Mapped[datetime] = mapped_column(UTCDateTime)
    prior_end: Mapped[date]
    days: Mapped[int]
    requested_at: Mapped[datetime] = created()
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    status: Mapped[str] = mapped_column(sa.String(12))
    decided_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    starts_on: Mapped[date | None]
    through_date: Mapped[date | None]
    applied_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    successor_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("medications.id"))


class MedicineStock(Base):
    __tablename__ = "medicine_stock"
    medication_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("medications.id", ondelete="CASCADE"), primary_key=True
    )
    revision: Mapped[UUID]
    counted_at: Mapped[datetime] = mapped_column(UTCDateTime)
    remaining: Mapped[int]
    per_dose: Mapped[int]
    alert_days: Mapped[int]
    needs_count: Mapped[bool]
    refills: Mapped[list[dict]] = mapped_column(json_column)
    plans: Mapped[list[dict]] = mapped_column(json_column, server_default="[]")
    quotes: Mapped[list[dict]] = mapped_column(json_column, server_default="[]")
    notice_key: Mapped[UUID | None]


class DoseLog(Base):
    __tablename__ = "dose_logs"
    __table_args__ = (
        sa.UniqueConstraint("medication_id", "scheduled_date", "scheduled_time"),
        sa.CheckConstraint("status IN ('PENDING','TAKEN','SNOOZED','MISSED')"),
        sa.CheckConstraint("snooze_count BETWEEN 0 AND 3"),
    )
    id: Mapped[UUID] = uid()
    medication_id: Mapped[UUID] = mapped_column(sa.ForeignKey("medications.id", ondelete="CASCADE"))
    elder_id: Mapped[UUID] = user_ref()
    scheduled_date: Mapped[date] = mapped_column(index=True)
    scheduled_time: Mapped[time]
    status: Mapped[str] = mapped_column(sa.String(20))
    snooze_count: Mapped[int] = mapped_column(server_default="0")
    taken_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    escalated_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    client_updated_at: Mapped[datetime] = mapped_column(UTCDateTime)


class ScheduleAuditLog(Base):
    __tablename__ = "schedule_audit_logs"
    id: Mapped[UUID] = uid()
    medication_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("medications.id", ondelete="CASCADE"), index=True
    )
    actor_id: Mapped[UUID] = user_ref()
    action: Mapped[str] = mapped_column(sa.String(12))
    snapshot: Mapped[dict] = mapped_column(json_column)
    created_at: Mapped[datetime] = created()


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (sa.UniqueConstraint("dose_log_id", "caretaker_id"),)
    id: Mapped[UUID] = uid()
    dose_log_id: Mapped[UUID] = mapped_column(sa.ForeignKey("dose_logs.id", ondelete="CASCADE"))
    caretaker_id: Mapped[UUID] = user_ref()
    med_name: Mapped[str] = mapped_column(sa.String(150))
    created_at: Mapped[datetime] = created()
    delivered_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class AlertHistory(Base):
    """One receipt per care link and event. The original queue entry can expire."""

    __tablename__ = "alert_history"
    id: Mapped[UUID] = mapped_column(sa.Uuid, primary_key=True)
    link_id: Mapped[UUID] = mapped_column(
        sa.ForeignKey("care_links.id", ondelete="CASCADE"), index=True
    )
    alert_id: Mapped[UUID | None] = mapped_column(
        sa.ForeignKey("alerts.id", ondelete="CASCADE"), unique=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    attempts: Mapped[int] = mapped_column(server_default="0")
    failure: Mapped[str | None] = mapped_column(sa.String(24))
    failed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    accepted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    displayed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    callback: Mapped[str | None] = mapped_column(sa.String(16))
    callback_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class PushJob(Base):
    __tablename__ = "push_jobs"
    id: Mapped[UUID] = uid()
    recipient_id: Mapped[UUID] = user_ref()
    payload: Mapped[dict] = mapped_column(json_column)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    alert_id: Mapped[UUID | None] = mapped_column(sa.ForeignKey("alerts.id", ondelete="CASCADE"))
