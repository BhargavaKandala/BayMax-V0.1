"""Pause review while a doctor corrects a submitted field."""

import sqlalchemy as sa

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("doctor_credentials", sa.Column("correction_field", sa.String(16)))


def downgrade():
    # Old workers cannot recognize the hold. Keep affected requests closed.
    op.execute(
        "UPDATE doctor_credentials SET status='REJECTED' "
        "WHERE status='PENDING' AND correction_field IS NOT NULL"
    )
    op.drop_column("doctor_credentials", "correction_field")
