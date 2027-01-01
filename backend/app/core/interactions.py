"""Screen a synced schedule against the same offline DailyMed snapshot as mobile."""

import json
import re
from collections.abc import Iterable
from pathlib import Path

_data = json.loads(
    (Path(__file__).resolve().parents[3] / "mobile/src/data/interactions.json").read_text(
        encoding="utf-8"
    )
)
_pairs = [(r["drug"], p) for r in _data["rules"] for p in r["partners"]]
_names = {name.lower(): name for pair in _pairs for name in pair}
_names.update({k.lower(): v for k, v in _data["aliases"].items()})
_suffix = re.compile(r"(?: ?[0-9]+(?:\.[0-9]+)? ?(?:mg|mcg|g))?(?: (?:tablets?|capsules?))?$")


def ingredient(name: str) -> str | None:
    return _names.get(_suffix.sub("", " ".join(name.lower().split())))


def check_interactions(names: Iterable[str]) -> dict:
    normalized = [ingredient(name) for name in names]
    active = set(normalized)
    return {
        "edition": _data["edition"],
        "pairs": [(a, b) for a, b in _pairs if a in active and b in active],
        "unmatched": normalized.count(None),
    }
