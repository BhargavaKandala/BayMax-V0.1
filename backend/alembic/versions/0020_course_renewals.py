"""Private links from timed reminders to prescription lines and renewal decisions."""

import sqlalchemy as sa

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "course_origins",
        sa.Column(
            "medication_id",
            sa.Uuid(),
            sa.ForeignKey("medications.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "appointment_id",
            sa.Uuid(),
            sa.ForeignKey("visit_plans.appointment_id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("line", sa.Integer(), nullable=False),
    )
    op.create_table(
        "renewals",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "medication_id",
            sa.Uuid(),
            sa.ForeignKey("course_origins.medication_id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("version", sa.DateTime(timezone=True), nullable=False),
        sa.Column("prior_end", sa.Date(), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column(
            "requested_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True)),
        sa.Column("starts_on", sa.Date()),
        sa.Column("through_date", sa.Date()),
        sa.Column("applied_at", sa.DateTime(timezone=True)),
        sa.Column("successor_id", sa.Uuid(), sa.ForeignKey("medications.id")),
    )


def downgrade():
    op.drop_table("renewals")
    op.drop_table("course_origins")
