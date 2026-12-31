"""Build the separately licensed offline directory from two public OSM extracts."""

import argparse
import json
import math
import re
import unicodedata
from pathlib import Path
from zipfile import ZipFile


def clean(value, limit=80):
    if not isinstance(value, str):
        return ""
    value = "".join(
        ch if unicodedata.category(ch) not in {"Cc", "Cf"} and ch != "|" else " "
        for ch in value
    )
    if re.search(r"@|https?://|www\.|\d{9,}", value, re.IGNORECASE):
        return ""
    return " ".join(value.split())[:limit]


def phone(tags):
    # Only use an explicit business contact. Do not construct a local area code.
    for key in ("contact:phone", "phone"):
        for value in tags.get(key, "").split(";"):
            number = re.sub(r"[ ().-]", "", value)
            match = re.fullmatch(r"(?:\+91|0091|0)?([1-9][0-9]{9})", number)
            if (
                match
                and not number.startswith("+")
                and not number.startswith("0")
                and match[1][0] < "6"
            ):
                continue
            if match and len(set(match[1])) > 2:
                return "+91" + match[1]
    return ""


def places(archive):
    with ZipFile(archive) as source:
        rows = json.loads(source.read("health_facilities.geojson"))["features"]
        snapshot = re.search(
            r"Snapshot:\s+(\d{4}-\d{2}-\d{2})", source.read("README.txt").decode()
        )[1]
    return snapshot, {
        p["id"]: p
        for row in rows
        if (p := row["properties"]).get("amenity") == "pharmacy"
    }


def build(osm, archive):
    if osm.get("remark") or not osm.get("elements"):
        raise ValueError("Incomplete Overpass result")
    snapshot, lookup = places(archive)
    rows = {}
    for obj in osm["elements"]:
        tags = obj["tags"]
        if tags.get("amenity") != "pharmacy" or tags.get("access") in ("no", "private"):
            continue
        if tags.get("disused") == "yes" or tags.get("opening_hours") in (
            "off",
            "closed",
        ):
            continue
        point = obj.get("center", obj)
        lat, lng = point["lat"], point["lon"]
        if not (
            math.isfinite(lat) and math.isfinite(lng) and 6 < lat < 38 and 67 < lng < 99
        ):
            raise ValueError("Check India bounding box")
        key = obj["type"] + "/" + str(obj["id"])
        area = lookup.get(key, {})
        name = (
            clean(tags.get("name"))
            or clean(tags.get("name:en"))
            or clean(tags.get("brand"))
        )
        labels = []
        for value in (
            tags.get("addr:street"),
            tags.get("addr:city"),
            area.get("adm3_name"),
            tags.get("addr:district") or area.get("adm2_name"),
            area.get("adm1_name"),
            tags.get("addr:postcode"),
        ):
            label = clean(value, 46)
            if label and label.casefold() not in {v.casefold() for v in labels}:
                labels.append(label)
        hours = tags.get("opening_hours", "").strip()
        all_day = hours in ("24/7", "Mo-Su 00:00-24:00", "00:00-24:00")
        # Strings keep this small in Hermes. Coordinates use 1e-5 degree units.
        fields = [
            key[0] + str(obj["id"]),
            str(round(lat * 100000)),
            str(round(lng * 100000)),
            name,
            ", ".join(labels),
            phone(tags),
            "1" if all_day else "",
        ]
        rows[key] = "|".join(fields)
    return {
        "credit": "© OpenStreetMap contributors, ODbL 1.0. Area labels via HOT/HDX and geoBoundaries.",
        "date": osm["osm3s"]["timestamp_osm_base"][:10],
        "areas": snapshot,
        "rows": [rows[k] for k in sorted(rows)],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm", type=Path)
    parser.add_argument("hdx", type=Path)
    args = parser.parse_args()
    data = build(json.loads(args.osm.read_bytes()), args.hdx)
    output = Path(__file__).resolve().parents[1] / "src/data/pharmacies.json"
    output.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    parts = [s.split("|") for s in data["rows"]]
    print(
        data["date"],
        len(parts),
        "stores,",
        sum(bool(p[5]) for p in parts),
        "phones,",
        sum(bool(p[6]) for p in parts),
        "24/7,",
        sum(bool(p[3]) for p in parts),
        "names",
    )
