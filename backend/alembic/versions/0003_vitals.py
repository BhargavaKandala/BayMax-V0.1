"""Vital readings and independently scoped doctor consent."""

import sqlalchemy as sa

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "vitals",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("elder_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("value", sa.Integer(), nullable=False),
        sa.Column("diastolic", sa.Integer()),
        sa.Column("measured_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("elder_id", "kind", "measured_at"),
    )
    op.create_index("ix_vitals_elder_id", "vitals", ["elder_id"])
    op.create_table(
        "doctor_shares",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("phone", sa.String(15), nullable=False),
        sa.Column("code", sa.String(8), unique=True),
        sa.Column("elder_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("include_doses", sa.Boolean(), nullable=False, server_default=sa.false()),
        *(
            sa.Column(name, sa.DateTime(timezone=True), nullable=name != "expires_at")
            for name in ("approved_at", "expires_at", "revoked_at")
        ),
    )
    for name in ("phone", "elder_id"):
        op.create_index("ix_doctor_shares_" + name, "doctor_shares", [name])


def downgrade():
    op.drop_table("doctor_shares")
    op.drop_table("vitals")
