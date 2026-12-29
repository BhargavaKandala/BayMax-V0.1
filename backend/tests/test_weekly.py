from datetime import datetime, timedelta

from sqlalchemy import update
from test_api import family, medicine, profile, taken

from app.api.v1 import weekly
from app.core.config import IST
from app.core.db import Session
from app.models.tables import CareLink

MONDAY = datetime(2025, 12, 29, tzinfo=IST)


async def test_weekly_trend_edits_archive_and_late_sync(client, monkeypatch):
    elder, user, carer, _, link = await family(client)
    path = f"care-links/{link['link_id']}/weekly"
    async with Session() as db, db.begin():
        await db.execute(update(CareLink).values(created_at=MONDAY - timedelta(days=20)))
    # Wednesday noon in India. The week crosses New Year.
    now = MONDAY + timedelta(days=2, hours=12)
    monkeypatch.setattr(weekly, "utcnow", lambda: now)
    eight = MONDAY + timedelta(hours=8)
    med = medicine(user, eight - timedelta(days=14))
    later = {
        **med,
        "reminder_times": ["13:00"],
        "client_updated_at": (eight + timedelta(hours=1)).isoformat(),
    }
    archived = {
        **later,
        "is_active": False,
        "client_updated_at": (eight + timedelta(days=2)).isoformat(),
    }
    sunday = {
        **medicine(user, eight - timedelta(days=14)),
        "name": "Sunday only",
        "frequency_type": "SPECIFIC_DAYS",
        "days_of_week": [0],
    }
    for batch in [[med, sunday], [later], [archived]]:
        response = await client.post("sync/batch", headers=elder, json={"medications": batch})
        assert response.status_code == 200
    logs = [
        taken(med, eight),
        taken(med, eight - timedelta(days=7)),
        taken(sunday, eight - timedelta(days=1)),
    ]
    assert (await client.post("sync/batch", headers=elder, json={"dose_logs": logs})).is_success
    result = (await client.get(path, headers=carer)).json()
    current, last = result["current"], result["last"]
    # Original Monday morning and changed Monday/Tuesday afternoons survive the archive.
    assert [d["due"] for d in current["days"]] == [2, 1, 0, 0, 0, 0, 0]
    assert current["medicines"] == [{"name": med["name"], "due": 3, "recorded": 1}]
    assert current["adherence_pct"] == 33 and current["previous_pct"] == 33
    assert (last["due"], last["recorded"], last["adherence_pct"], last["previous_pct"]) == (8, 2, 25, 0)
    late = taken(med, eight + timedelta(days=1, hours=5))
    for _ in range(2):
        assert (await client.post("sync/batch", headers=elder, json={"dose_logs": [late]})).is_success
    assert (await client.get(path, headers=carer)).json()["current"]["adherence_pct"] == 67
    now = MONDAY + timedelta(days=7)
    rolled = (await client.get(path, headers=carer)).json()
    assert rolled["last"]["due"] == 4 and rolled["last"]["adherence_pct"] == 50
    assert rolled["current"]["adherence_pct"] is None and rolled["current"]["due"] == 0


async def test_weekly_link_boundaries_and_private_alerts(client):
    elder, user, carer, _, link = await family(client)
    other, _ = await profile(client, 2, "CARETAKER")
    path = f"care-links/{link['link_id']}/weekly"
    assert (await client.get(path)).status_code == 401
    for outsider in [elder, other]:
        assert (await client.get(path, headers=outsider)).status_code == 404
    req = (
        await client.post("sos", headers=elder, json={"location": {"latitude": 10, "longitude": 20}})
    ).json()["requests"][0]
    [item] = (await client.get("alert-history", headers=carer)).json()["alerts"]
    await client.patch(
        "alert-history/" + item["id"] + "/callback", headers=carer, json={"outcome": "NO_ANSWER"}
    )
    await client.delete("sos/" + req["id"], headers=elder)
    result = await client.get(path, headers=carer)
    assert result.headers["cache-control"] == "no-store"
    assert user["phone_number"] not in result.text and "location" not in result.text
    report = result.json()["current"]
    assert (report["sos"], report["push_issues"], report["unanswered"]) == (1, 1, 1)
    assert report["adherence_pct"] is None and report["previous_pct"] is None
    assert result.json()["last"]["covered_from"] is None
    removed = await client.delete("care-links/" + link["link_id"], headers=elder)
    assert (await client.get(path, headers=carer)).status_code == 404
    joined = await client.post(
        "care-links/join",
        headers=carer,
        json={"invite_code": removed.json()["user"]["invite_code"], "relationship": "Child"},
    )
    fresh = await client.get(f"care-links/{joined.json()['link_id']}/weekly", headers=carer)
    assert fresh.json()["current"]["sos"] == 0


async def test_weekly_only_counts_due_slots_after_link(client, monkeypatch):
    elder, user, carer, _, link = await family(client)
    async with Session() as db, db.begin():
        await db.execute(update(CareLink).values(created_at=MONDAY + timedelta(hours=9)))
    monkeypatch.setattr(weekly, "utcnow", lambda: MONDAY + timedelta(hours=12))
    med = {**medicine(user, MONDAY), "reminder_times": ["08:00", "12:00", "12:01"]}
    await client.post("sync/batch", headers=elder, json={"medications": [med]})
    result = (await client.get(f"care-links/{link['link_id']}/weekly", headers=carer)).json()
    assert result["current"]["due"] == 1 and result["current"]["adherence_pct"] == 0
    assert result["current"]["previous_pct"] is None and result["last"]["due"] == 0
