"""Family quotes in whole paise. Never infer equivalent medicines from free text."""

from datetime import datetime
from fractions import Fraction
from uuid import uuid4

from fastapi import HTTPException

from app.core.config import IST, utcnow

LIMIT = 12


def record_quote(stock, body, role):
    # A verification replaces the price for this product at this store.
    # Give it a fresh ID so an old offer can never be selected by mistake.
    def identity(shop, generic):
        return shop, " ".join((generic or "").casefold().split())

    key = identity(body.pharmacy_id, body.generic_name)
    others = [q for q in stock.quotes if identity(q["pharmacy_id"], q["generic_name"]) != key]
    if len(others) >= LIMIT:
        raise HTTPException(422, "Remove an old quote first")
    quote = dict(
        id=str(uuid4()),
        pharmacy_id=body.pharmacy_id,
        quantity=body.quantity,
        paise=body.paise,
        generic_name=body.generic_name,
        checked_at=utcnow().isoformat(),
        role=role,
    )
    stock.quotes = [quote, *others]


def remove_quote(stock, quote_id):
    keep = [q for q in stock.quotes if q["id"] != str(quote_id)]
    if len(keep) == len(stock.quotes):
        raise HTTPException(409, "Price no longer available")
    stock.quotes = keep


def compare(quotes):
    # Recompute at read and selection time. A family member must confirm a new day's price.
    today = utcnow().astimezone(IST).date()
    rows = [
        dict(q, today=datetime.fromisoformat(q["checked_at"]).astimezone(IST).date() == today)
        for q in quotes
    ]

    def unit(q):
        return Fraction(q["paise"], q["quantity"])

    eligible = [q for q in rows if q["today"] and q["generic_name"] is None]
    best = min(map(unit, eligible)) if len(eligible) >= 2 else None
    for row in rows:
        row["lowest"] = row["today"] and row["generic_name"] is None and unit(row) == best
    return sorted(rows, key=lambda q: (bool(q["generic_name"]), not q["today"], unit(q)))


def check_selection(stock, plan):
    if not any(
        q["id"] == str(plan.quote_id)
        and q["today"]
        and q["generic_name"] is None
        and q["pharmacy_id"] == plan.pharmacy_id
        and q["quantity"] == plan.quantity
        for q in compare(stock.quotes)
    ):
        raise HTTPException(409, "Check the current pharmacy quote")
