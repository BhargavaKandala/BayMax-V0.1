"""Doctor-authored pilot prescriptions, PDF sharing and follow-up links."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "visit_plans",
        sa.Column(
            "appointment_id",
            sa.Uuid(),
            sa.ForeignKey("visit_records.appointment_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("patient", sa.String(200), nullable=False),
        sa.Column("medicines", sa.JSON().with_variant(JSONB(), "postgresql"), nullable=False),
        sa.Column("review_days", sa.Integer),
        sa.Column(
            "next_id", sa.Uuid(), sa.ForeignKey("appointments.id", ondelete="SET NULL"), unique=True
        ),
        sa.Column("allow_pdf", sa.Boolean(), nullable=False),
    )


def downgrade():
    op.drop_table("visit_plans")
