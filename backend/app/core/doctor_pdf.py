"""A point-in-time copy of one consented doctor dashboard, held only in memory."""

import os
from datetime import timedelta
from io import BytesIO
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from app.core.config import IST

NAVY, TEAL, GREY = "#142D47", "#007467", "#486277"
PALE, MINT = "#F2F6F9", "#DAF5ED"
WIDTH, HEIGHT = A4
LEFT, RIGHT = 38, WIDTH - 38
KINDS = {"BP": ("Blood pressure", "mmHg"), "GLUCOSE": ("Glucose", "mg/dL"), "PULSE": ("Pulse", "bpm")}
# The pilot uses Windows' installed Indic font. Other servers can supply a Unicode TTF.
font = Path(os.getenv("REPORT_FONT", "C:/Windows/Fonts/Nirmala.ttc"))
if font.is_file():
    pdfmetrics.registerFont(TTFont("Local", str(font)))


def value(row):
    return str(row["value"]) + (f"/{row['diastolic']}" if row["kind"] == "BP" else "")


def average(rows):
    def mean(k):
        # Match the dashboard's half-up rounding to one decimal for positive readings.
        n = len(rows)
        return f"{((sum(r[k] for r in rows) * 20 + n) // (2 * n)) / 10:g}"

    return mean("value") + ("/" + mean("diastolic") if rows[0]["kind"] == "BP" else "")


def render_report(data, days, patient, doctor):
    end = data["as_of"].astimezone(IST)
    start = end.date() - timedelta(days=days - 1)

    def within(t):
        return start <= t.astimezone(IST).date() and t <= end

    shared = [k for k in KINDS if k in data.get("vital_kinds", KINDS)]
    rows = [r for r in data["readings"] if r["kind"] in shared and within(r["measured_at"])]
    out = BytesIO()
    c = Canvas(out, pagesize=A4, pageCompression=1)
    c.setTitle("BayMax | Shared health records")
    c.setAuthor("BayMax")

    def box(x, y, w, h, color):
        c.setFillColor(color)
        c.rect(x, HEIGHT - y - h, w, h, fill=1, stroke=0)

    def label(x, y, s, size=10, color=NAVY, bold=False, right=False):
        c.setFillColor(color)
        c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        draw = c.drawRightString if right else c.drawString
        draw(x, HEIGHT - y, str(s))

    def personal(x, y, s):
        s = " ".join(s.split())
        face = "Helvetica"
        if not s.isascii():
            if "Local" in pdfmetrics.getRegisteredFontNames() and all(
                ord(ch) in pdfmetrics.getFont("Local").face.charToGlyph for ch in s
            ):
                face = "Local"
            elif any(ord(ch) > 255 for ch in s):
                s = "[Unsupported script - check original record]"
        width = pdfmetrics.stringWidth(s, face, 11)
        c.saveState()
        c.translate(x, HEIGHT - y)
        c.scale(min(1, (RIGHT - x - 10) / max(width, 1)), 1)
        c.setFillColor(NAVY)
        c.setFont(face, 11)
        c.drawString(0, 0, s, shaping=face == "Local")
        c.restoreState()

    def header():
        box(0, 0, WIDTH, 80, NAVY)
        box(0, 80, WIDTH, 4, "#19BAA2")
        label(LEFT, 32, "BayMax", 19, MINT, True)
        label(LEFT, 59, "Shared health records", 17, "white", True)
        label(RIGHT, 32, f"{days} DAYS   /   {start:%d %b %Y} - {end:%d %b %Y}", 10, MINT, True, True)
        label(RIGHT, 58, f"Generated {end:%d %b %Y, %H:%M} IST", 10, "white", right=True)
        label(LEFT, 109, "PATIENT", 9, GREY, True)
        personal(132, 109, patient)
        label(LEFT, 129, "PREPARED FOR", 9, GREY, True)
        personal(132, 129, doctor)
        box(LEFT, HEIGHT - 56, RIGHT - LEFT, 1, "#C5D4DD")
        label(
            LEFT,
            HEIGHT - 38,
            "CONFIDENTIAL    /    Patient-shared entries. Confirm details with the patient.",
            9,
            GREY,
            True,
        )
        label(
            LEFT,
            HEIGHT - 23,
            "All times in India Standard Time (UTC+05:30). This copy does not update.",
            9,
            GREY,
        )
        label(RIGHT, HEIGHT - 30, f"Page {c.getPageNumber()}", 10, TEAL, True, True)

    def columns(y, items):
        box(LEFT, y, RIGHT - LEFT, 23, MINT)
        for x, title in items:
            label(x, y + 15, title, 9, TEAL, True)

    header()
    label(LEFT, 165, "Vitals at a glance", 15, NAVY, True)
    columns(
        177, [(48, "MEASUREMENT"), (211, "LATEST"), (301, "MEAN"), (410, "READINGS"), (492, "DAYS")]
    )
    for i, kind in enumerate(shared):
        name, unit = KINDS[kind]
        group = [r for r in rows if r["kind"] == kind]
        y = 200 + i * 32
        if i % 2 == 0:
            box(LEFT, y, RIGHT - LEFT, 32, PALE)
        label(48, y + 20, name, 10, NAVY, True)
        label(145, y + 20, unit, 9, GREY)
        label(211, y + 20, value(group[0]) if group else "-", 11, TEAL, True)
        label(301, y + 20, average(group) if group else "-", 11)
        label(410, y + 20, len(group))
        count = len({r["measured_at"].astimezone(IST).date() for r in group})
        label(492, y + 20, f"{count}/{days}")
    label(
        LEFT,
        216 + 32 * len(shared),
        "Means use all readings in this window. Days count distinct dates with a reading.",
        9,
        GREY,
    )

    y = 234 + 32 * len(shared)

    def table(title, headings, entries, draw):
        nonlocal y
        for i, entry in enumerate(entries or [None]):
            first = i == 0
            if y + (80 if first else 23) > HEIGHT - 67:
                c.showPage()
                header()
                y = 150
                first = True
            if first:
                label(LEFT, y + 16, title + ("  /  continued" if i else ""), 14, NAVY, True)
                columns(y + 26, headings)
                y += 49
            if i % 2 == 0:
                box(LEFT, y, RIGHT - LEFT, 23, PALE)
            if entry:
                draw(entry, y + 15)
            else:
                label(48, y + 15, "No entries in this window.", 10, GREY)
            y += 23
        y += 18

    def reading(r, top):
        name, unit = KINDS[r["kind"]]
        label(48, top, r["measured_at"].astimezone(IST).strftime("%d %b %Y, %H:%M"))
        label(211, top, name)
        label(410, top, value(r) + " " + unit, 10, NAVY, True)

    def dose(d, top):
        label(48, top, d["taken_at"].astimezone(IST).strftime("%d %b %Y, %H:%M"))
        personal(211, top, d["name"])

    table("Readings", [(48, "DATE AND TIME"), (211, "MEASUREMENT"), (410, "VALUE")], rows, reading)
    if data["doses"] is not None:
        doses = [d for d in data["doses"] if within(d["taken_at"])]
        table("Doses recorded as taken", [(48, "DATE AND TIME"), (211, "MEDICINE")], doses, dose)
    c.save()
    return out.getvalue()
