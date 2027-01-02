import asyncio
from datetime import timedelta
from io import BytesIO
from uuid import UUID

import pytest
from pypdf import PdfReader
from sqlalchemy import select, update
from test_api import profile
from test_appointments import BASE, DOC, publish, reserve, setup, signal
from test_doctor_activity import PHONE
from test_visits import BODY, NOTES, REVIEW, connected
from test_vitals import doctor

from app.api.v1 import visit_documents
from app.core.config import utcnow
from app.core.db import Session, is_sqlite
from app.models.tables import DoctorCredential, Medication, VisitPlan, VisitRecord

RX = dict(
    name="Sample medicine A",
    strength="Sample strength A",
    dose="Sample dose A",
    route="Sample route",
    frequency="Sample frequency",
    duration="Sample course",
    instructions="Fictional entry for software testing only.",
)
PLAN = BODY | dict(prescription=[RX], approve_prescription=True, review_days=5)


async def completed(client, body=PLAN):
    elder, user, carer, viewer, start, slot = await setup(client)
    e, _ = await connected(client, elder, viewer, slot)
    await signal(client, e, "leave")
    if body is not None:
        result = await client.post(f"{DOC}/{slot}/summary", headers=viewer, json=body)
        assert result.is_success, result.text
    return elder, user, carer, viewer, start, slot


async def test_requires_review_and_structured_lines(client):
    elder, _, carer, viewer, _, slot = await completed(client, None)
    url = f"{DOC}/{slot}/summary"
    for change in [
        dict(approve_prescription=False),
        dict(prescription=[]),
        dict(prescription=[RX, RX | dict(name=" sample   MEDICINE A ")]),
        dict(prescription=[RX | dict(duration="  ")]),
        dict(prescription=[RX | dict(dose="x" * 61)]),
        dict(prescription=[RX | dict(name=str(i)) for i in range(9)]),
        dict(review_days=0),
        dict(review_days=True),
        dict(review_days=91),
    ]:
        assert (await client.post(url, headers=viewer, json=PLAN | change)).status_code == 422
    for actor in (elder, carer):
        assert (await client.post(url, headers=actor, json=PLAN)).status_code == 401
    for _ in range(2):
        assert (await client.post(url, headers=viewer, json=PLAN)).is_success
    assert (await client.post(url, headers=viewer, json=PLAN | dict(review_days=7))).status_code == 409
    assert (await client.post(url, headers=viewer, json=BODY)).status_code == 409
    for path, actor in [(NOTES, elder), (REVIEW, viewer)]:
        [item] = (await client.get(path, headers=actor)).json()["items"]
        assert item["summary"]["prescription"] == [RX]
        assert item["summary"]["review_days"] == 5 and not item["summary"]["allow_pdf"]
    for path in (BASE, BASE + "/reminders", "inbox"):
        assert RX["name"] not in (await client.get(path, headers=elder)).text
    async with Session() as db:
        assert not await db.scalar(select(Medication.id))


async def test_follow_up_scope_reschedule_cancel_and_erasure(client):
    elder, _, _, viewer, start, slot = await completed(client)
    other, _ = await profile(client, 4)
    one = await publish(client, viewer, start + timedelta(days=2))
    two = await publish(client, viewer, start + timedelta(days=3))
    assert (await reserve(client, other, one, follow_up_of=slot)).status_code == 404
    assert (await reserve(client, elder, one, follow_up_of=slot, replaces=two)).status_code == 422
    for _ in range(2):
        assert (await reserve(client, elder, one, follow_up_of=slot)).is_success
    assert (await reserve(client, elder, two, follow_up_of=slot)).status_code == 409
    assert (await reserve(client, elder, two, replaces=one)).is_success
    [reminder] = (await client.get(BASE + "/reminders", headers=elder)).json()["items"]
    assert reminder["id"] == two
    for path, actor in [(NOTES, elder), (REVIEW, viewer)]:
        [entry] = (await client.get(path, headers=actor)).json()["items"]
        assert entry["summary"]["next_time"] == reminder["starts_at"]
    assert (await client.delete(f"{DOC}/{two}?booked=true", headers=viewer)).is_success
    [item] = (await client.get(NOTES, headers=elder)).json()["items"]
    assert item["summary"]["next_time"] is None
    third = await publish(client, viewer, start + timedelta(days=4))
    assert (await reserve(client, elder, third, follow_up_of=slot)).is_success
    assert (await client.delete(f"{BASE}/{slot}/summary", headers=elder)).is_success
    async with Session() as db:
        assert not await db.get(VisitPlan, UUID(slot))
    assert (await client.get(BASE + "/reminders", headers=elder)).json()["items"][0]["id"] == third
    assert (await reserve(client, elder, two, follow_up_of=slot)).status_code == 409
    new = await publish(client, viewer, start + timedelta(days=5))
    assert (await reserve(client, elder, new, follow_up_of=slot)).status_code == 404


async def test_follow_up_cannot_change_doctors(client):
    elder, _, _, _, start, slot = await completed(client)
    from test_vitals import approve

    second = await doctor(client, "+919000000008")
    result = await client.post(
        "doctor/credential",
        headers=second,
        json={"full_name": "Second Doctor", "council": "Test Council", "registration": "ABC/22"},
    )
    await approve(result.json()["id"])
    target = await publish(client, second, start + timedelta(days=1))
    assert (await reserve(client, elder, target, follow_up_of=slot)).status_code == 404


async def test_pdf_access_is_separate_private_and_revocable(client):
    elder, user, carer, viewer, _, slot = await completed(client)
    other, _ = await profile(client, 4)
    doctor2 = await doctor(client, "+919000000008")
    url = f"{BASE}/{slot}/consultation.pdf"
    access = f"{BASE}/{slot}/pdf-access"
    doc = "doctor/" + url
    response = await client.get(url, headers=elder)
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["cache-control"] == "no-store"
    text = " ".join(page.extract_text() for page in PdfReader(BytesIO(response.content)).pages)
    for value in [
        RX["name"],
        RX["dose"],
        PLAN["discussion"],
        user["full_name"],
        "PILOT ONLY",
        "Not valid for dispensing",
    ]:
        assert value in text
    assert PHONE not in text and user["phone_number"] not in text
    for actor in (carer, other):
        assert (await client.get(url, headers=actor)).status_code in (403, 404)
        assert (await client.post(access, headers=actor, json=dict(allow=True))).status_code in (
            403,
            404,
        )
    assert (await client.get(doc, headers=viewer)).status_code == 404
    assert (await client.post(access, headers=viewer, json=dict(allow=True))).status_code == 401
    assert (await client.post(access, headers=elder, json=dict(allow=True))).is_success
    assert (await client.get(doc, headers=doctor2)).status_code == 404
    assert (await client.get(doc, headers=viewer)).content.startswith(b"%PDF")
    assert (await client.post(access, headers=elder, json=dict(allow=False))).is_success
    assert (await client.get(doc, headers=viewer)).status_code == 404
    await client.delete(f"{BASE}/{slot}/summary", headers=elder)
    assert (await client.get(url, headers=elder)).status_code == 404


@pytest.mark.parametrize("event", ["revoked", "expired", "removed", "stopped"])
async def test_pdf_rechecks_access_after_rendering(client, monkeypatch, event):
    elder, _, _, viewer, _, slot = await completed(client, BODY)
    access = f"{BASE}/{slot}/pdf-access"
    await client.post(access, headers=elder, json=dict(allow=True))

    async def interrupt(fn, data):
        if event == "removed":
            await client.delete(f"{BASE}/{slot}/summary", headers=elder)
        elif event == "stopped":
            await client.post(access, headers=elder, json=dict(allow=False))
        else:
            async with Session() as db:
                if event == "expired":
                    await db.execute(
                        update(VisitRecord).values(connected_at=utcnow() - timedelta(days=8))
                    )
                else:
                    await db.execute(
                        update(DoctorCredential).filter_by(phone=PHONE).values(status="REVOKED")
                    )
                await db.commit()
        return b"private copy"

    monkeypatch.setattr(visit_documents, "run_in_threadpool", interrupt)
    res = await client.get(f"{DOC}/{slot}/consultation.pdf", headers=viewer)
    assert res.status_code == 404 and b"private copy" not in res.content


async def test_long_note_and_multipage_prescription(client):
    body = PLAN | dict(
        discussion="sample " * 220 + "end",
        prescription=[
            RX | dict(name="Medicine " + str(i), instructions="sample " * 34) for i in range(8)
        ],
    )
    elder, _, _, _, _, slot = await completed(client, body)
    response = await client.get(f"{BASE}/{slot}/consultation.pdf", headers=elder)
    pages = PdfReader(BytesIO(response.content)).pages
    assert len(pages) > 1 and all("PILOT ONLY" in p.extract_text() for p in pages)
    assert "Medicine 7" in pages[-1].extract_text()


async def test_pdf_unsupported_character_fails_closed(client):
    elder, _, _, _, _, slot = await completed(client, BODY | dict(discussion="test\u0001"))
    response = await client.get(f"{BASE}/{slot}/consultation.pdf", headers=elder)
    assert response.status_code == 422


@pytest.mark.skipif(is_sqlite, reason="Requires row locks")
async def test_two_follow_up_choices_only_one_reserved(client):
    elder, _, _, viewer, start, slot = await completed(client)
    slots = [await publish(client, viewer, start + timedelta(days=n)) for n in (2, 3)]
    results = await asyncio.gather(*(reserve(client, elder, t, follow_up_of=slot) for t in slots))
    assert sorted(r.status_code for r in results) == [200, 409]
    assert len((await client.get(BASE + "/reminders", headers=elder)).json()["items"]) == 1
