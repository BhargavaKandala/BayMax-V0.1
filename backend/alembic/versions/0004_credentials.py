"""Require a specific reviewed registration for every new doctor grant."""

import sqlalchemy as sa

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "doctor_credentials",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("phone", sa.String(15), nullable=False),
        sa.Column("full_name", sa.String(120), nullable=False),
        sa.Column("council", sa.String(100), nullable=False),
        sa.Column("registration", sa.String(40), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column(
            "submitted_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("reviewer", sa.String(80)),
        sa.Column("source", sa.String(200)),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_by", sa.String(80)),
    )
    op.create_index("ix_doctor_credentials_phone", "doctor_credentials", ["phone"])
    for index, keys, condition in (
        ("uq_doctor_open", ["phone"], "status IN ('PENDING','VERIFIED')"),
        ("uq_doctor_registration", ["council", "registration"], "status = 'VERIFIED'"),
    ):
        op.create_index(
            index,
            "doctor_credentials",
            keys,
            unique=True,
            sqlite_where=sa.text(condition),
            postgresql_where=sa.text(condition),
        )
    with op.batch_alter_table("doctor_shares") as batch:
        batch.add_column(sa.Column("credential_id", sa.Uuid()))
        batch.create_foreign_key(
            "fk_doctor_credential", "doctor_credentials", ["credential_id"], ["id"]
        )
    op.execute(
        "UPDATE doctor_shares SET revoked_at=CURRENT_TIMESTAMP, code=NULL WHERE revoked_at IS NULL"
    )


def downgrade():
    # Older servers do not check registrations. Do not revive a grant on rollback.
    op.execute(
        "UPDATE doctor_shares SET revoked_at=CURRENT_TIMESTAMP, code=NULL WHERE revoked_at IS NULL"
    )
    with op.batch_alter_table("doctor_shares") as batch:
        batch.drop_constraint("fk_doctor_credential", type_="foreignkey")
        batch.drop_column("credential_id")
    op.drop_table("doctor_credentials")
