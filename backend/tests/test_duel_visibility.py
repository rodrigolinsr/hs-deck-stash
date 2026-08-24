"""Duel views never reveal hidden lineups or secret bans early."""
from datetime import datetime, timezone

from routers.duels import _view


def _doc(phase: str) -> dict:
    now = datetime.now(timezone.utc)
    player = lambda name: {
        "name": name, "claimed": True, "token_hash": "hash", "ready": True,
        "decks": [{"id": f"{name}-deck", "code": "code", "hero_class": "MAGE",
                   "hero_class_name": "Mage", "format": "Standard", "card_count": 30, "cards": []}],
        "ban_submitted": True, "banned_deck_ids": ["other-deck"],
    }
    return {"id": "duel", "phase": phase, "format": "STANDARD", "best_of": 3,
            "bans_per_player": 1, "version": 2, "challenger": player("challenger"),
            "challenged": player("challenged"), "games": [], "created_at": now,
            "updated_at": now, "completed_at": None}


def test_lineups_are_private_until_both_players_are_ready():
    doc = _doc("lineup_submission")
    spectator = _view(doc, None)
    challenger = _view(doc, "challenger")
    assert spectator.challenger.decks is None
    assert spectator.challenged.decks is None
    assert challenger.challenger.decks is not None
    assert challenger.challenged.decks is None


def test_bans_are_secret_until_both_players_submit():
    doc = _doc("banning")
    spectator = _view(doc, None)
    challenger = _view(doc, "challenger")
    assert spectator.challenger.decks is not None
    assert spectator.challenger.banned_deck_ids is None
    assert challenger.challenger.banned_deck_ids == ["other-deck"]
    assert challenger.challenged.banned_deck_ids is None


def test_bans_are_public_once_the_match_starts():
    view = _view(_doc("active"), None)
    assert view.challenger.banned_deck_ids == ["other-deck"]
    assert view.challenged.banned_deck_ids == ["other-deck"]
