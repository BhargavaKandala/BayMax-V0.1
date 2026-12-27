"""Per-link notification receipts and caregiver follow-up."""

import sqlalchemy as sa

from alembic import op
from app.core.history_upgrade import seed_history

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "alert_history",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "link_id", sa.Uuid(), sa.ForeignKey("care_links.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("alert_id", sa.Uuid(), sa.ForeignKey("alerts.id", ondelete="CASCADE"), unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("failure", sa.String(24)),
        sa.Column("callback", sa.String(16)),
        *(
            sa.Column(name, sa.DateTime(timezone=True))
            for name in (
                "failed_at",
                "accepted_at",
                "displayed_at",
                "seen_at",
                "closed_at",
                "callback_at",
            )
        ),
    )
    op.create_index("ix_alert_history_link_id", "alert_history", ["link_id"])
    op.create_index("ix_alert_history_created_at", "alert_history", ["created_at"])
    seed_history(op.get_bind())


def downgrade():
    op.drop_table("alert_history")
