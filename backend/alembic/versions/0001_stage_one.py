"""stage one

Revision ID: 0001
Revises:
Create Date: 2026-12-25 08:01:14.092022

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""

    uuid_default = sa.text("gen_random_uuid()") if op.get_bind().dialect.name == "postgresql" else None
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), server_default=uuid_default, nullable=False),
        sa.Column("phone_number", sa.String(length=15), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("preferred_language", sa.String(length=10), server_default="en-IN", nullable=False),
        sa.Column("age", sa.Integer(), nullable=True),
        sa.Column("gender", sa.String(length=20), nullable=True),
        sa.Column(
            "health_conditions",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            server_default="[]",
            nullable=False,
        ),
        sa.Column("invite_code", sa.String(length=10), nullable=True),
        sa.Column("emergency_contact", sa.String(length=15), nullable=True),
        sa.Column("fcm_token", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.CheckConstraint("role IN ('ELDER', 'CARETAKER')"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("fcm_token"),
        sa.UniqueConstraint("invite_code"),
        sa.UniqueConstraint("phone_number"),
    )
    op.create_table(
        "care_links",
        sa.Column("id", sa.Uuid(), server_default=uuid_default, nullable=False),
        sa.Column("elder_id", sa.Uuid(), nullable=False),
        sa.Column("caretaker_id", sa.Uuid(), nullable=False),
        sa.Column("relationship", sa.String(length=40), nullable=False),
        sa.Column("can_edit_schedule", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("notify_missed_dose", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("quiet_hours_start", sa.Time(), nullable=True),
        sa.Column("quiet_hours_end", sa.Time(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["caretaker_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["elder_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("elder_id", "caretaker_id"),
    )
    op.create_index(op.f("ix_care_links_caretaker_id"), "care_links", ["caretaker_id"], unique=False)
    op.create_index(op.f("ix_care_links_elder_id"), "care_links", ["elder_id"], unique=False)
    op.create_table(
        "medications",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("elder_id", sa.Uuid(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("dosage", sa.String(length=60), nullable=False),
        sa.Column(
            "food_instruction", sa.String(length=30), server_default="AFTER_FOOD", nullable=False
        ),
        sa.Column("frequency_type", sa.String(length=20), server_default="DAILY", nullable=False),
        sa.Column(
            "days_of_week",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            server_default="[0,1,2,3,4,5,6]",
            nullable=False,
        ),
        sa.Column(
            "reminder_times",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("client_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
        ),
        sa.ForeignKeyConstraint(["elder_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_medications_elder_id"), "medications", ["elder_id"], unique=False)
    op.create_table(
        "dose_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("medication_id", sa.Uuid(), nullable=False),
        sa.Column("elder_id", sa.Uuid(), nullable=False),
        sa.Column("scheduled_date", sa.Date(), nullable=False),
        sa.Column("scheduled_time", sa.Time(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("snooze_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("escalated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("client_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('PENDING','TAKEN','SNOOZED','MISSED')"),
        sa.CheckConstraint("snooze_count BETWEEN 0 AND 3"),
        sa.ForeignKeyConstraint(["elder_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["medication_id"], ["medications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("medication_id", "scheduled_date", "scheduled_time"),
    )
    op.create_index(op.f("ix_dose_logs_elder_id"), "dose_logs", ["elder_id"], unique=False)
    op.create_index(op.f("ix_dose_logs_scheduled_date"), "dose_logs", ["scheduled_date"], unique=False)
    op.create_table(
        "schedule_audit_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("medication_id", sa.Uuid(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=False),
        sa.Column("action", sa.String(length=12), nullable=False),
        sa.Column(
            "snapshot",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["medication_id"], ["medications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_schedule_audit_logs_actor_id"), "schedule_audit_logs", ["actor_id"], unique=False
    )
    op.create_index(
        op.f("ix_schedule_audit_logs_medication_id"),
        "schedule_audit_logs",
        ["medication_id"],
        unique=False,
    )
    op.create_table(
        "alerts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("dose_log_id", sa.Uuid(), nullable=False),
        sa.Column("caretaker_id", sa.Uuid(), nullable=False),
        sa.Column("med_name", sa.String(length=150), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["caretaker_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["dose_log_id"], ["dose_logs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("dose_log_id", "caretaker_id"),
    )
    op.create_index(op.f("ix_alerts_caretaker_id"), "alerts", ["caretaker_id"], unique=False)
    op.create_table(
        "push_jobs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("recipient_id", sa.Uuid(), nullable=False),
        sa.Column(
            "payload",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("alert_id", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(["alert_id"], ["alerts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recipient_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_push_jobs_recipient_id"), "push_jobs", ["recipient_id"], unique=False)


def downgrade() -> None:
    """Downgrade schema."""

    op.drop_index(op.f("ix_push_jobs_recipient_id"), table_name="push_jobs")
    op.drop_table("push_jobs")
    op.drop_index(op.f("ix_alerts_caretaker_id"), table_name="alerts")
    op.drop_table("alerts")
    op.drop_index(op.f("ix_schedule_audit_logs_medication_id"), table_name="schedule_audit_logs")
    op.drop_index(op.f("ix_schedule_audit_logs_actor_id"), table_name="schedule_audit_logs")
    op.drop_table("schedule_audit_logs")
    op.drop_index(op.f("ix_dose_logs_scheduled_date"), table_name="dose_logs")
    op.drop_index(op.f("ix_dose_logs_elder_id"), table_name="dose_logs")
    op.drop_table("dose_logs")
    op.drop_index(op.f("ix_medications_elder_id"), table_name="medications")
    op.drop_table("medications")
    op.drop_index(op.f("ix_care_links_elder_id"), table_name="care_links")
    op.drop_index(op.f("ix_care_links_caretaker_id"), table_name="care_links")
    op.drop_table("care_links")
    op.drop_table("users")
