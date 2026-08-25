"""Full anonymous duel lifecycle against the running FastAPI service."""
from __future__ import annotations

import hashlib
import hmac
import os
import uuid
from datetime import datetime, timezone

import httpx
from pymongo import MongoClient

from .conftest import api_url

DECKS = [
    "AAECAfHhBAyV5ATDgweRqwfSrgeosQfQvwfqyQf2yQeb1Ae/3wey4wf85wcJodQEh/YEgf0GloIHl4IHvJQHupUHmsUH0MUHAAA=",
    "AAECAaoICsmeBsODB9C/B/nDB4LUB5vUB8/bB9DbB4jdB9/lBwqe1ATt5gbgnQexsAePvge1wAfJwAfJ2wfI5Qfm/QcAAA==",
    "AAECAZ8FBvD+Bu6oB++oB/CoB+XBB53dBwzJoATLqQfErge+sgfiwQfowQfqwQeDwgerxgfc1QeZ3QfX4gcAAQGa3Qed3QcAAA==",
]
ANNOTATED_DECK = """### Clipboard Test Deck
# Class: Death Knight
# Format: Standard
#
AAECAfHhBAyV5ATDgweRqwfSrgeosQfQvwfqyQf2yQeb1Ae/3wey4wf85wcJodQEh/YEgf0GloIHl4IHvJQHupUHmsUH0MUHAAA=
# To use this deck, copy it to your clipboard and create a new deck in Hearthstone
"""
TEST_IP = "203.0.113.42"


def test_complete_anonymous_duel_flow():
    marker = uuid.uuid4().hex[:8]
    duel_id = None
    mongo = MongoClient(os.environ["MONGO_URL"])
    database = mongo[os.environ["DB_NAME"]]
    with httpx.Client(timeout=45.0, headers={"X-Forwarded-For": TEST_IP}) as client:
        try:
            created = client.post(api_url("/duels"), json={
                "challenger_name": f"QA Challenger {marker}", "challenged_name": f"QA Opponent {marker}",
                "format": "STANDARD", "best_of": 3, "bans_per_player": 1, "website": "",
            })
            assert created.status_code == 201, created.text
            payload = created.json()
            duel_id = payload["duel"]["id"]
            challenger_token = payload["challenger_token"]
            invite_token = payload["invite_token"]
            challenger_headers = {"X-Duel-Token": challenger_token}

            spectator = client.get(api_url(f"/duels/{duel_id}"))
            assert spectator.status_code == 200
            assert spectator.json()["viewer_role"] == "spectator"
            assert spectator.json()["challenger"]["decks"] is None
            widget = client.get(api_url(f"/duels/{duel_id}/widget"))
            assert widget.status_code == 200
            assert widget.headers["cache-control"] == "no-store"
            assert widget.json() == {
                "id": duel_id, "phase": "lineup_submission", "format": "STANDARD", "best_of": 3,
                "wins_required": 2, "version": 1, "challenger_name": f"QA Challenger {marker}",
                "challenged_name": f"QA Opponent {marker}", "score": {"challenger": 0, "challenged": 0},
                "updated_at": widget.json()["updated_at"],
            }
            assert client.get(api_url(f"/duels/{duel_id}/widget?after_version=1")).status_code == 204
            assert client.get(api_url(f"/duels/{duel_id}/decks/not-yet/public")).status_code == 404
            assert client.get(api_url(f"/duels/{duel_id}"), headers={"X-Duel-Token": "invalid"}).status_code == 403

            claimed = client.post(api_url(f"/duels/{duel_id}/claim"), headers={"X-Duel-Invite": invite_token}, json=None)
            assert claimed.status_code == 200, claimed.text
            challenged_token = claimed.json()["token"]
            challenged_headers = {"X-Duel-Token": challenged_token}
            assert client.post(api_url(f"/duels/{duel_id}/claim"), headers={"X-Duel-Invite": invite_token}, json=None).status_code == 409

            state = payload["duel"]
            state = claimed.json()["duel"]
            for index, code in enumerate(DECKS):
                added = client.post(api_url(f"/duels/{duel_id}/decks"), headers=challenger_headers,
                                    json={"code": ANNOTATED_DECK if index == 0 else code, "expected_version": state["version"]})
                assert added.status_code == 200, added.text
                state = added.json()
            assert state["challenger"]["decks"][0]["code"] == DECKS[0]
            duplicate = client.post(api_url(f"/duels/{duel_id}/decks"), headers=challenger_headers,
                                    json={"code": DECKS[0], "expected_version": state["version"]})
            assert duplicate.status_code == 400

            for code in DECKS:
                added = client.post(api_url(f"/duels/{duel_id}/decks"), headers=challenged_headers,
                                    json={"code": code, "expected_version": state["version"]})
                assert added.status_code == 200, added.text
                state = added.json()

            ready = client.post(api_url(f"/duels/{duel_id}/ready"), headers=challenger_headers,
                                json={"expected_version": state["version"]})
            assert ready.status_code == 200
            state = ready.json()
            assert client.get(api_url(f"/duels/{duel_id}")).json()["challenger"]["decks"] is None
            ready = client.post(api_url(f"/duels/{duel_id}/ready"), headers=challenged_headers,
                                json={"expected_version": state["version"]})
            assert ready.status_code == 200
            state = ready.json()
            assert state["phase"] == "banning"
            public_banning = client.get(api_url(f"/duels/{duel_id}")).json()
            assert public_banning["challenger"]["decks"] is not None
            assert public_banning["challenger"]["banned_deck_ids"] is None
            challenger_decks = state["challenger"]["decks"]
            challenged_decks = state["challenged"]["decks"]
            public_deck = client.get(api_url(f"/duels/{duel_id}/decks/{challenger_decks[0]['id']}/public"))
            assert public_deck.status_code == 200, public_deck.text
            assert public_deck.json()["code"] == DECKS[0]
            assert public_deck.json()["player_name"] == f"QA Challenger {marker}"

            submitted = client.post(api_url(f"/duels/{duel_id}/bans"), headers=challenger_headers,
                                    json={"expected_version": state["version"], "deck_ids": [challenged_decks[0]["id"]]})
            assert submitted.status_code == 200
            state = submitted.json()
            assert client.get(api_url(f"/duels/{duel_id}")).json()["challenger"]["banned_deck_ids"] is None
            submitted = client.post(api_url(f"/duels/{duel_id}/bans"), headers=challenged_headers,
                                    json={"expected_version": state["version"], "deck_ids": [challenger_decks[0]["id"]]})
            assert submitted.status_code == 200
            state = submitted.json()
            assert state["phase"] == "active"
            assert client.get(api_url(f"/duels/{duel_id}")).json()["challenger"]["banned_deck_ids"] == [challenged_decks[0]["id"]]

            games = [
                ("challenger", challenger_decks[1]["id"], challenged_decks[1]["id"]),
                ("challenged", challenger_decks[2]["id"], challenged_decks[1]["id"]),
                ("challenger", challenger_decks[2]["id"], challenged_decks[2]["id"]),
            ]
            for winner, challenger_deck, challenged_deck in games:
                result = client.post(api_url(f"/duels/{duel_id}/games"), headers=challenger_headers, json={
                    "expected_version": state["version"], "winner_role": winner,
                    "challenger_deck_id": challenger_deck, "challenged_deck_id": challenged_deck,
                })
                assert result.status_code == 200, result.text
                state = result.json()
            assert state["phase"] == "completed"
            assert state["score"] == {"challenger": 2, "challenged": 1}

            stale = client.post(api_url(f"/duels/{duel_id}/games/undo"), headers=challenger_headers,
                                json={"expected_version": state["version"] - 1})
            assert stale.status_code == 409
            unchanged = client.get(api_url(f"/duels/{duel_id}?after_version={state['version']}"), headers=challenger_headers)
            assert unchanged.status_code == 204
            undone = client.post(api_url(f"/duels/{duel_id}/games/undo"), headers=challenged_headers,
                                 json={"expected_version": state["version"]})
            assert undone.status_code == 200
            assert undone.json()["phase"] == "active"
            assert undone.json()["score"] == {"challenger": 1, "challenged": 1}

            directory = client.get(api_url(f"/duels?search={marker}")).json()["items"]
            assert len(directory) == 1
            assert "decks" not in directory[0]
        finally:
            if duel_id:
                database.duels.delete_one({"id": duel_id})
            now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
            secret = os.environ["SESSION_SECRET"]
            rate_key = hmac.new(secret.encode(), f"{TEST_IP}|{now.isoformat()}".encode(), hashlib.sha256).hexdigest()
            database.duel_rate_limits.delete_one({"_id": rate_key})
            mongo.close()
