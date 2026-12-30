"""Require fresh consent for downloadable copies."""

import sqlalchemy as sa

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "doctor_shares", sa.Column("allow_pdf", sa.Boolean(), nullable=False, server_default=sa.false())
    )


def downgrade():
    op.drop_column("doctor_shares", "allow_pdf")
