"""Audit the curated database against NLM Structured Product Labels. No patient input."""

import argparse
import hashlib
import json
import re
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import urlopen

CATALOG = Path(__file__).resolve().parents[1] / "src/data/interactions.json"
API = "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/"


def require(condition, description):
    if not condition:
        raise ValueError(description)


def text(node):
    return " ".join(" ".join(node.itertext()).split())


def audit(drug, record, cache):
    label_id = str(uuid.UUID(record["id"]))
    if cache:
        raw = (cache / (label_id + ".xml")).read_bytes()
    else:
        with urlopen(API + label_id + ".xml", timeout=30) as response:
            raw = response.read()
    root = ET.fromstring(raw)
    for element in root.iter():
        element.tag = element.tag.rsplit("}", 1)[-1]
    require(root.find("setId").get("root") == label_id, "Wrong label")
    require(
        root.find("effectiveTime").get("value") == record["date"]
        and int(root.find("versionNumber").get("value")) == record["version"],
        f"{drug} label changed. Review before updating rules.",
    )
    approval = record["approval"]
    require(
        re.fullmatch(r"A?NDA[0-9]+", approval)
        and any(
            el.get("extension") == approval for el in root.findall(".//approval/id")
        ),
        f"{drug} application mismatch",
    )
    moiety = "lithium cation" if drug == "Lithium" else drug.lower()
    require(
        any(text(el).lower() == moiety for el in root.findall(".//activeMoiety/name"))
        and root.find(".//routeCode").get("code") == "C38288",
        f"{drug} ingredient or oral route mismatch",
    )
    section = root.find(".//section/code[@code='34073-7']/..")
    require(section is not None, f"{drug} missing drug interactions section")
    sections = {}
    for number, digest in record["sections"].items():
        block = next(
            s
            for s in section.iter("section")
            if text(s.find("title")).split()[0] == number
        )
        body = text(block)
        require(
            hashlib.sha256(body.encode()).hexdigest() == digest,
            f"{drug} section {number} changed",
        )
        sections[number] = body
    return sections


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cache", type=Path, help="Read previously downloaded <setId>.xml files"
    )
    args = parser.parse_args()
    data = json.loads(CATALOG.read_text(encoding="utf8"))
    sections = {
        name: audit(name, record, args.cache)
        for name, record in data["sources"].items()
    }
    seen = set()
    for rule in data["rules"]:
        drug = rule["drug"]
        body = sections[drug][rule["section"]]
        for partner in rule["partners"]:
            pair = frozenset((drug, partner))
            require(
                len(pair) == 2 and pair not in seen, f"Duplicate or self pair {pair}"
            )
            require(
                re.search(r"\b" + re.escape(partner) + r"\b", body, re.IGNORECASE),
                f"Missing {pair}",
            )
            seen.add(pair)
    print(
        f"{len(sections)} labels and {len(seen)} named pairs checked. Clinical review still required."
    )


if __name__ == "__main__":
    main()
