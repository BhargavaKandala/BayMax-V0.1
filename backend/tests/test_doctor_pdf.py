from datetime import datetime, timedelta
from io import BytesIO

from pypdf import PdfReader
from test_api import earlier, medicine, profile, taken
from test_vitals import doctor

from app.api.v1 import vitals
from app.core.config import IST, utcnow
from app.core.doctor_pdf import render_report


def content(data):
    return "\n".join(page.extract_text() for page in PdfReader(BytesIO(data)).pages)


async def test_pdf_permission_and_independent_dose_scope(client):
    elder, user = await profile(client)
    phone = "+919000000009"
    viewer = await doctor(client, phone, True)
    stranger = await doctor(client, "+919000000008")
    key = (await client.get("doctor/credential", headers=viewer)).json()["id"]
    when = earlier()
    med = medicine(user, when)
    await client.post(
        "sync/batch", headers=elder, json={"medications": [med], "dose_logs": [taken(med, when)]}
    )
    await client.post(
        "vitals",
        headers=elder,
        json=[
            dict(kind="PULSE", value=72),
            dict(kind="PULSE", value=80, measured_at=(utcnow() - timedelta(days=10)).isoformat()),
        ],
    )

    async def grant(**options):
        code = (await client.post("doctor/code", headers=viewer)).json()["code"]
        res = await client.post(
            "doctor/consent",
            headers=elder,
            json=dict(approve=True, phone=phone, code=code, credential_id=key, **options),
        )
        return "doctor/shares/" + res.json()["id"] + "/report.pdf"

    restricted = await grant(include_doses=True)
    assert (await client.get(restricted, headers=viewer)).status_code == 404
    url = await grant(allow_pdf=True)
    assert (await client.get(url, headers=stranger)).status_code == 404
    assert (await client.get(url, headers=elder)).status_code == 401
    assert (await client.get(url + "?days=60", headers=viewer)).status_code == 422
    pdf = await client.get(url, headers=viewer)
    assert pdf.headers["cache-control"] == "no-store"
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.headers["content-disposition"] == 'attachment; filename="BayMax-report-7d.pdf"'
    text = content(pdf.content)
    assert "72 bpm" in text and "80 bpm" not in text
    assert "Sample Doctor" in text and user["full_name"] in text
    assert all(s not in text for s in [med["name"], "Doses", user["phone_number"], phone, key])
    assert "80 bpm" in content((await client.get(url + "?days=30", headers=viewer)).content)
    full = await grant(allow_pdf=True, include_doses=True)
    assert (await client.get(url, headers=viewer)).status_code == 404
    assert med["name"] in content((await client.get(full, headers=viewer)).content)
    await client.delete("doctor/consent/" + full.split("/")[2], headers=elder)
    assert (await client.get(full, headers=viewer)).status_code == 404


async def test_revoked_during_render_never_returns_bytes(client, monkeypatch):
    elder, _ = await profile(client)
    phone = "+919000000009"
    viewer = await doctor(client, phone, True)
    key = (await client.get("doctor/credential", headers=viewer)).json()["id"]
    code = (await client.post("doctor/code", headers=viewer)).json()["code"]
    grant = await client.post(
        "doctor/consent",
        headers=elder,
        json=dict(approve=True, phone=phone, code=code, credential_id=key, allow_pdf=True),
    )
    share = grant.json()["id"]

    async def revoke_while_rendering(func, *args):
        rendered = func(*args)
        assert (await client.delete("doctor/consent/" + share, headers=elder)).is_success
        return rendered

    monkeypatch.setattr(vitals, "run_in_threadpool", revoke_while_rendering)
    response = await client.get("doctor/shares/" + share + "/report.pdf", headers=viewer)
    assert response.status_code == 404 and b"%PDF-" not in response.content


def test_calendar_boundary_mean_and_continuations():
    end = datetime(2026, 6, 7, 8, tzinfo=IST)
    start = end.replace(day=1, hour=0)
    rows = [
        dict(kind="BP", value=n, diastolic=75, measured_at=t)
        for n, t in [
            (111, end + timedelta(seconds=1)),
            (122, end),
            (121, start),
            (140, start - timedelta(seconds=1)),
        ]
    ]
    doses = [dict(name="Test item " + str(i), taken_at=end) for i in range(75)]
    data = dict(as_of=end, readings=rows, doses=doses)
    text = content(render_report(data, 7, "Sample Elder", "Sample Doctor"))
    assert "121.5/75" in text and "140/75" not in text and "111/75" not in text
    assert text.count("Test item") == 75 and "Page 3" in text and "continued" in text
    assert text.count("Sample Elder") == text.count("CONFIDENTIAL")
