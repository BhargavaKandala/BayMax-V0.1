import json
from datetime import timedelta
from pathlib import Path

from test_api import earlier, family, medicine, profile

from app.core.interactions import check_interactions, ingredient


def test_all_named_pairs_and_unknown_names():
    data = json.loads(
        (Path(__file__).resolve().parents[2] / "mobile/src/data/interactions.json").read_text()
    )
    count = 0
    for rule in data["rules"]:
        drug = rule["drug"]
        for partner in rule["partners"]:
            for names in [[drug, partner], [partner.upper(), drug + " 5mg tablet", drug]]:
                assert check_interactions(names) == {
                    "edition": data["edition"],
                    "pairs": [(drug, partner)],
                    "unmatched": 0,
                }
            assert check_interactions([drug, partner + " + Other"])["pairs"] == []
            count += 1
    assert count == 125
    for alias, expected in data["aliases"].items():
        assert ingredient(alias) == expected
    assert check_interactions(["Warfarin sodium", "Aspirin", "Aspirin cream", "X"]) == {
        "edition": data["edition"],
        "pairs": [("Warfarin", "Aspirin")],
        "unmatched": 2,
    }


async def test_interaction_check_scoped_read_only_and_revocation(client):
    elder, user, carer, _, link = await family(client)
    stranger, other = await profile(client, 4)
    url = "elders/" + user["id"] + "/interactions"
    assert (await client.get(url)).status_code == 401
    assert (await client.get(url, headers=stranger)).status_code == 403
    when = earlier()
    meds = [
        medicine(user, when) | {"name": name}
        for name in ["Clarithromycin", "Simvastatin", "Unrecognized private note"]
    ]
    assert (await client.post("sync/batch", headers=elder, json={"medications": meds})).is_success
    for actor in (elder, carer):
        res = await client.get(url, headers=actor)
        assert res.is_success and "no-store" in res.headers["cache-control"]
        assert res.json()["pairs"] == [["Simvastatin", "Clarithromycin"]]
        assert res.json()["unmatched"] == 1
        assert "private note" not in res.text and "dosage" not in res.text
    other_url = "elders/" + other["id"] + "/interactions"
    assert (await client.get(other_url, headers=stranger)).json()["pairs"] == []
    assert (await client.delete("care-links/" + link["link_id"], headers=elder)).is_success
    assert (await client.get(url, headers=carer)).status_code == 403
    archived = meds[0] | {
        "client_updated_at": (when + timedelta(minutes=5)).isoformat(),
        "is_active": False,
    }
    assert (await client.post("sync/batch", headers=elder, json={"medications": [archived]})).is_success
    assert (await client.get(url, headers=elder)).json()["pairs"] == []
