"""Private, in-memory copies of a single completed video consultation."""

from datetime import timedelta
from io import BytesIO
from threading import Lock

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen.canvas import Canvas

from app.core.config import IST
from app.core.doctor_pdf import GREY, HEIGHT, LEFT, MINT, NAVY, RIGHT, TEAL, WIDTH

_render_lock = Lock()


class UnsupportedText(ValueError):
    pass


def lines(value, width, size=11):
    # Render literal text without markup. Never silently omit an unrenderable direction.
    for raw in value.splitlines():
        raw = " ".join(raw.split())
        if not raw:
            continue
        face = "Helvetica"
        if not raw.isascii():
            if "Local" not in pdfmetrics.getRegisteredFontNames() or not all(
                ord(c) in pdfmetrics.getFont("Local").face.charToGlyph for c in raw
            ):
                raise UnsupportedText
            face = "Local"
        if not raw.isprintable():
            raise UnsupportedText
        line = ""
        for word in raw.split(" "):
            combined = (line + " " + word).strip()
            if pdfmetrics.stringWidth(combined, face, size) <= width:
                line = combined
                continue
            if line:
                yield face, line
            line = ""
            for ch in word:
                if pdfmetrics.stringWidth(line + ch, face, size) > width:
                    if face == "Local":
                        raise UnsupportedText
                    yield face, line
                    line = ""
                line += ch
        if line:
            yield face, line


def render_visit(data):
    with _render_lock:
        return _render(data)


def _render(data):
    out = BytesIO()
    c = Canvas(out, pagesize=(WIDTH, HEIGHT), pageCompression=1)
    c.setTitle("BayMax | Consultation summary")
    c.setAuthor("BayMax")
    wide = RIGHT - LEFT
    bottom = HEIGHT - 68
    y = 0

    def box(x, top, w, h, color):
        c.setFillColor(color)
        c.rect(x, HEIGHT - top - h, w, h, stroke=0, fill=1)

    def text(x, top, value, size=11, color=NAVY, face="Helvetica", right=False):
        c.setFont(face, size)
        c.setFillColor(color)
        draw = c.drawRightString if right else c.drawString
        draw(x, HEIGHT - top, value, shaping=face == "Local")

    def page():
        nonlocal y
        if y:
            c.showPage()
        box(0, 0, WIDTH, 81, NAVY)
        text(LEFT, 30, "BayMax", 15, MINT, "Helvetica-Bold")
        text(LEFT, 60, "Consultation summary", 20, "white", "Helvetica-Bold")
        text(RIGHT, 30, "VIDEO VISIT   /   " + data["reference"], 9, MINT, "Helvetica-Bold", True)
        text(
            RIGHT,
            58,
            data["starts_at"].astimezone(IST).strftime("%d %b %Y   %H:%M IST"),
            11,
            "white",
            "Helvetica",
            True,
        )
        box(0, 81, WIDTH, 3, "#1CB5A2")
        box(LEFT, 100, wide, 28, "#FFF1D4")
        text(
            LEFT + 11,
            118,
            "PILOT ONLY    /    Unsigned copy. Not valid for dispensing or treatment.",
            10,
            "#7B440D",
            "Helvetica-Bold",
        )
        box(LEFT, HEIGHT - 55, wide, 1, "#C8D4DF")
        text(
            LEFT,
            HEIGHT - 36,
            "PRIVATE    /    This copy does not update when access changes.",
            9,
            GREY,
            "Helvetica-Bold",
        )
        text(
            LEFT,
            HEIGHT - 22,
            "Shared " + data["shared_at"].astimezone(IST).strftime("%d %b %Y at %H:%M IST"),
            9,
            GREY,
        )
        text(RIGHT, HEIGHT - 29, "Page " + str(c.getPageNumber()), 10, TEAL, "Helvetica-Bold", True)
        y = 151

    def field(title, value):
        nonlocal y
        parts = list(lines(value, wide - 118))
        if y + len(parts) * 17 > bottom:
            page()
        text(LEFT, y, title, 10, GREY, "Helvetica-Bold")
        for face, line in parts:
            text(LEFT + 118, y, line, face=face)
            y += 17
        y += 4

    def section(title, value):
        nonlocal y
        for i, (face, line) in enumerate(lines(value, wide - 4)):
            if i == 0 or y + 17 > bottom:
                if y + 55 > bottom:
                    page()
                y += 12
                text(LEFT, y, title + ("  /  continued" if i else ""), 14, TEAL, "Helvetica-Bold")
                y += 21
            text(LEFT, y, line, face=face)
            y += 17
        y += 6

    page()
    field("Patient", data["patient"])
    field("Doctor", data["doctor"])
    field("Registration", data["council"] + " / " + data["registration"])
    section("What we discussed", data["discussion"])
    if data["follow_up"]:
        section("Next steps", data["follow_up"])
    if data["review_days"]:
        suggested = data["starts_at"].astimezone(IST).date() + timedelta(days=data["review_days"])
        field("Follow-up", f"Suggested for {suggested:%d %b %Y}. Check the calendar for bookings.")
    rows = data["prescription"]
    for i, rx in enumerate(rows, 1):
        content = [
            ("Medicine", rx["name"]),
            ("Strength", rx["strength"]),
            ("Dose", rx["dose"]),
            ("Route", rx["route"]),
            ("Frequency", rx["frequency"]),
            ("Duration", rx["duration"]),
        ]
        if rx["instructions"]:
            content.append(("Instructions", rx["instructions"]))
        height = sum(4 + 17 * len(list(lines(v, wide - 118))) for _, v in content)
        if y + height + 51 > bottom:
            page()
        box(LEFT, y - 4, wide, 27, MINT)
        text(
            LEFT + 10,
            y + 14,
            f"Digital prescription    /    {i} of {len(rows)}",
            11,
            TEAL,
            "Helvetica-Bold",
        )
        y += 43
        for key, value in content:
            field(key, value)
        y += 10
    c.save()
    return out.getvalue()
