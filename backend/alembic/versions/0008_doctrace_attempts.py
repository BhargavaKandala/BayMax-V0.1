"""Reserve DocTrace pilot calls across API, worker and reviewer processes."""

import sqlalchemy as sa

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "doctrace_attempts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("http_status", sa.Integer()),
        sa.Column("remaining", sa.Integer()),
    )


def downgrade():
    op.drop_table("doctrace_attempts")
