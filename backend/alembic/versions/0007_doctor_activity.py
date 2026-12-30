"""Record doctor access and permission changes without duplicating health data."""

import sqlalchemy as sa

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "doctor_activity",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "share_id", sa.Uuid(), sa.ForeignKey("doctor_shares.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("event", sa.String(16), nullable=False),
        sa.Column("view_day", sa.Date()),
        sa.Column("days", sa.Integer()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.UniqueConstraint("share_id", "view_day"),
    )


def downgrade():
    op.drop_table("doctor_activity")
