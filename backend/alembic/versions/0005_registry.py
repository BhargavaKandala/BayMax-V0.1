"""Record registry outcomes separately from operator identity checks."""

import sqlalchemy as sa

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    for key in ("registry", "registry_result"):
        op.add_column("doctor_credentials", sa.Column(key, sa.String(16)))
    for key in ("registry_checked", "registry_until"):
        op.add_column("doctor_credentials", sa.Column(key, sa.DateTime(timezone=True)))


def downgrade():
    op.execute(
        "UPDATE doctor_credentials SET status='REVOKED', revoked_at=CURRENT_TIMESTAMP "
        "WHERE registry IS NOT NULL AND status IN ('VERIFIED','PENDING')"
    )
    for key in ("registry", "registry_result", "registry_checked", "registry_until"):
        op.drop_column("doctor_credentials", key)
