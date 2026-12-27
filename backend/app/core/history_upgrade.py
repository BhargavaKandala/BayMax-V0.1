"""Seed the new history table once, without restoring events from a previous care link."""

from datetime import timedelta

from sqlalchemy import and_, select

from app.core.config import utcnow
from app.models.tables import Alert, AlertHistory, CareLink, DoseLog, PushJob


def seed_history(connection):
    now = utcnow()
    a, d, link, job, history = (
        cls.__table__ for cls in (Alert, DoseLog, CareLink, PushJob, AlertHistory)
    )
    # Legacy dose rows did not store a link ID. Only import rows newer than the current link.
    query = (
        select(a.c.id, a.c.created_at, a.c.delivered_at, link.c.id, job.c.id, job.c.expires_at)
        .select_from(
            a.join(d, d.c.id == a.c.dose_log_id)
            .join(link, and_(link.c.elder_id == d.c.elder_id, link.c.caretaker_id == a.c.caretaker_id))
            .outerjoin(job, job.c.alert_id == a.c.id)
        )
        .where(a.c.created_at >= link.c.created_at, a.c.created_at >= now - timedelta(days=30))
    )
    for alert_id, created, display, link_id, event_id, expires in connection.execute(query):
        connection.execute(
            history.insert().values(
                id=event_id or alert_id,
                alert_id=alert_id,
                created_at=created,
                link_id=link_id,
                expires_at=expires or created + timedelta(minutes=10),
                displayed_at=display,
            )
        )
    # Older SOS jobs have an exact link ID, but no reliable receipt timestamps.
    links = {
        str(k): (k, owner) for k, owner in connection.execute(select(link.c.id, link.c.caretaker_id))
    }
    pending = select(job.c.id, job.c.recipient_id, job.c.payload, job.c.expires_at).where(
        job.c.expires_at > now, job.c.alert_id.is_(None)
    )
    for event_id, recipient, data, expires in connection.execute(pending):
        match = links.get(data.get("_link"))
        if data.get("type") == "SOS" and match and match[1] == recipient:
            connection.execute(
                history.insert().values(
                    id=event_id,
                    link_id=match[0],
                    created_at=expires - timedelta(minutes=10),
                    expires_at=expires,
                )
            )
