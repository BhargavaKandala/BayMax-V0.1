"""Limit each share to selected measurements and track dose permission changes."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade():
    kinds = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
    op.add_column(
        "doctor_shares",
        sa.Column("vital_kinds", kinds, nullable=False, server_default='["BP","GLUCOSE","PULSE"]'),
    )
    op.add_column("doctor_shares", sa.Column("doses_stopped_at", sa.DateTime(timezone=True)))


def downgrade():
    # Old servers would return all measurements for a restricted grant.
    length = "jsonb_array_length" if op.get_bind().dialect.name == "postgresql" else "json_array_length"
    op.execute(
        "UPDATE doctor_shares SET revoked_at=CURRENT_TIMESTAMP "
        f"WHERE revoked_at IS NULL AND approved_at IS NOT NULL AND {length}(vital_kinds) < 3"
    )
    op.drop_column("doctor_shares", "doses_stopped_at")
    op.drop_column("doctor_shares", "vital_kinds")
