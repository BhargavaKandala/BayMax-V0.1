"""Bounded medication reminders and one import per prescription line."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("medications", sa.Column("through_date", sa.Date()))
    op.add_column(
        "visit_plans",
        sa.Column(
            "imported",
            sa.JSON().with_variant(JSONB(), "postgresql"),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade():
    # Older apps cannot enforce the stop date. Never convert a course into indefinite reminders.
    op.execute("UPDATE medications SET is_active = false WHERE through_date IS NOT NULL")
    op.drop_column("visit_plans", "imported")
    op.drop_column("medications", "through_date")
