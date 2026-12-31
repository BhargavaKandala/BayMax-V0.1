"""Opt-in medicine counts and refill history."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "medicine_stock",
        sa.Column(
            "medication_id",
            sa.Uuid(),
            sa.ForeignKey("medications.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("revision", sa.Uuid(), nullable=False),
        sa.Column("counted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("remaining", sa.Integer(), nullable=False),
        sa.Column("per_dose", sa.Integer(), nullable=False),
        sa.Column("alert_days", sa.Integer(), nullable=False),
        sa.Column("needs_count", sa.Boolean(), nullable=False),
        sa.Column("refills", sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=False),
        sa.Column("notice_key", sa.Uuid()),
    )


def downgrade():
    jobs = sa.table("push_jobs", sa.column("payload", sa.JSON()))
    op.execute(jobs.delete().where(jobs.c.payload["type"].as_string() == "STOCK"))
    op.drop_table("medicine_stock")
