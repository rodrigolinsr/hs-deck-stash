from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Query, Request, Response
from pymongo import ReturnDocument

from lib.db import db
from lib.deckstrings import extract_deckstring
from models.schemas import (
    DuelBanRequest,
    DuelClaimed,
    DuelCreateRequest,
    DuelCreated,
    DuelDeckRequest,
    DuelDirectoryItem,
    DuelDirectoryPage,
    DuelGameRequest,
    DuelInvite,
    DuelNameRequest,
    PublicDuelDeck,
    DuelVersionRequest,
    DuelView,
    DuelWidgetView,
)
from routers.decoding import build_decoded

router = APIRouter(prefix="/duels")
Role = Literal["challenger", "challenged"]
PHASES = ("lineup_submission", "banning", "active", "completed")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _token() -> str:
    return secrets.token_urlsafe(32)


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _clean_name(value: str) -> str:
    cleaned = " ".join(value.split())
    if not cleaned:
        raise HTTPException(400, "Player names cannot be blank")
    return cleaned


def _required(best_of: int, bans: int) -> tuple[int, int]:
    wins = best_of // 2 + 1
    return wins + bans, wins


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",", 1)[0].strip() or (request.client.host if request.client else "unknown")


async def _check_create_rate(request: Request) -> None:
    now = _now()
    bucket = now.replace(minute=0, second=0, microsecond=0)
    secret = os.environ.get("SESSION_SECRET", "local-duel-rate-limit")
    key = hmac.new(secret.encode(), f"{_client_ip(request)}|{bucket.isoformat()}".encode(), hashlib.sha256).hexdigest()
    entry = await db.duel_rate_limits.find_one_and_update(
        {"_id": key},
        {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now + timedelta(hours=2)}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    if entry and entry["count"] > 5:
        raise HTTPException(429, "Too many duels created. Try again later.")


def _role(doc: dict, token: str | None) -> Role | None:
    if not token:
        return None
    digest = _hash(token)
    if hmac.compare_digest(digest, doc["challenger"]["token_hash"]):
        return "challenger"
    challenged_hash = doc["challenged"].get("token_hash")
    if challenged_hash and hmac.compare_digest(digest, challenged_hash):
        return "challenged"
    raise HTTPException(403, "This duel access link is invalid")


def _score(doc: dict) -> dict[str, int]:
    return {
        role: sum(game["winner_role"] == role for game in doc.get("games", []))
        for role in ("challenger", "challenged")
    }


def _winning_decks(doc: dict) -> dict[str, list[str]]:
    result = {"challenger": [], "challenged": []}
    for game in doc.get("games", []):
        role = game["winner_role"]
        deck_id = game[f"{role}_deck_id"]
        if deck_id not in result[role]:
            result[role].append(deck_id)
    return result


def _view(doc: dict, viewer: Role | None) -> DuelView:
    reveal_lineups = doc["phase"] != "lineup_submission"
    players = {}
    for role in ("challenger", "challenged"):
        player = doc[role]
        show_decks = reveal_lineups or viewer == role
        show_bans = doc["phase"] in ("active", "completed") or (viewer == role and player["ban_submitted"])
        players[role] = {
            "role": role,
            "name": player["name"],
            "claimed": player.get("claimed", role == "challenger"),
            "ready": player["ready"],
            "deck_count": len(player["decks"]),
            "decks": player["decks"] if show_decks else None,
            "ban_submitted": player["ban_submitted"],
            "banned_deck_ids": player["banned_deck_ids"] if show_bans else None,
        }
    required, wins = _required(doc["best_of"], doc["bans_per_player"])
    return DuelView(
        id=doc["id"], phase=doc["phase"], viewer_role=viewer or "spectator",
        format=doc["format"], best_of=doc["best_of"], bans_per_player=doc["bans_per_player"],
        required_decks=required, wins_required=wins, version=doc["version"],
        challenger=players["challenger"], challenged=players["challenged"],
        games=doc.get("games", []) if doc["phase"] in ("active", "completed") else [],
        score=_score(doc), winning_deck_ids=_winning_decks(doc),
        created_at=doc["created_at"], updated_at=doc["updated_at"], completed_at=doc.get("completed_at"),
    )


def _widget_view(doc: dict) -> DuelWidgetView:
    """Return only the state a public broadcast scoreboard needs."""
    _, wins_required = _required(doc["best_of"], doc["bans_per_player"])
    return DuelWidgetView(
        id=doc["id"], phase=doc["phase"], format=doc["format"], best_of=doc["best_of"],
        wins_required=wins_required, version=doc["version"],
        challenger_name=doc["challenger"]["name"], challenged_name=doc["challenged"]["name"],
        score=_score(doc), updated_at=doc["updated_at"],
    )


async def _load(duel_id: str) -> dict:
    doc = await db.duels.find_one({"id": duel_id})
    if not doc:
        raise HTTPException(404, "Duel not found")
    return doc


async def _participant(duel_id: str, token: str | None) -> tuple[dict, Role]:
    doc = await _load(duel_id)
    role = _role(doc, token)
    if role is None:
        raise HTTPException(403, "A player access link is required")
    return doc, role


async def _cas(doc: dict, update: dict) -> dict:
    update.setdefault("$set", {})["updated_at"] = _now()
    update.setdefault("$inc", {})["version"] = 1
    saved = await db.duels.find_one_and_update(
        {"id": doc["id"], "version": doc["version"]}, update,
        return_document=ReturnDocument.AFTER,
    )
    if not saved:
        raise HTTPException(409, "The duel changed in another window. Please try again.")
    return saved


def _expect_version(doc: dict, expected: int) -> None:
    if doc["version"] != expected:
        raise HTTPException(409, "The duel changed in another window. Please try again.")


@router.post("", response_model=DuelCreated, status_code=201)
async def create_duel(payload: DuelCreateRequest, request: Request, response: Response) -> DuelCreated:
    response.headers["Cache-Control"] = "no-store"
    if payload.website:
        raise HTTPException(400, "Unable to create duel")
    await _check_create_rate(request)
    required, _ = _required(payload.best_of, payload.bans_per_player)
    if required > 5:
        raise HTTPException(400, "This setup requires too many decks")
    challenger_token, invite_token = _token(), _token()
    now = _now()
    doc = {
        "id": secrets.token_urlsafe(12), "phase": "lineup_submission",
        "format": payload.format, "best_of": payload.best_of, "bans_per_player": payload.bans_per_player,
        "version": 1,
        "challenger": {"name": _clean_name(payload.challenger_name), "token_hash": _hash(challenger_token),
                       "claimed": True, "decks": [], "ready": False, "ban_submitted": False, "banned_deck_ids": []},
        "challenged": {"name": _clean_name(payload.challenged_name), "token_hash": None,
                       "claimed": False, "decks": [], "ready": False, "ban_submitted": False, "banned_deck_ids": []},
        "invite_hash": _hash(invite_token), "games": [], "created_at": now, "updated_at": now, "completed_at": None,
    }
    await db.duels.insert_one(doc)
    return DuelCreated(duel=_view(doc, "challenger"), challenger_token=challenger_token, invite_token=invite_token)


@router.get("", response_model=DuelDirectoryPage)
async def list_duels(status: str | None = Query(None), search: str | None = Query(None, max_length=80)) -> DuelDirectoryPage:
    query: dict = {}
    if status and status in PHASES:
        query["phase"] = status
    if search:
        safe_search = re.escape(search.strip())
        query["$or"] = [
            {"challenger.name": {"$regex": safe_search, "$options": "i"}},
            {"challenged.name": {"$regex": safe_search, "$options": "i"}},
        ]
    docs = await db.duels.find(query).sort("updated_at", -1).limit(50).to_list(50)
    return DuelDirectoryPage(items=[DuelDirectoryItem(
        id=d["id"], phase=d["phase"], format=d["format"], best_of=d["best_of"],
        bans_per_player=d["bans_per_player"], challenger_name=d["challenger"]["name"],
        challenged_name=d["challenged"]["name"], score=_score(d), game_count=len(d.get("games", [])),
        updated_at=d["updated_at"],
    ) for d in docs])


@router.get("/{duel_id}/widget", response_model=DuelWidgetView | None, responses={204: {"description": "No state change"}})
async def get_duel_widget(duel_id: str, response: Response, after_version: int | None = None):
    """Public, versioned data for browser-source score overlays."""
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    doc = await _load(duel_id)
    if after_version is not None and after_version == doc["version"]:
        response.status_code = 204
        return None
    return _widget_view(doc)


@router.get("/{duel_id}", response_model=DuelView | None, responses={204: {"description": "No state change"}})
async def get_duel(duel_id: str, response: Response, x_duel_token: str | None = Header(None), after_version: int | None = None):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    doc = await _load(duel_id)
    viewer = _role(doc, x_duel_token)
    if after_version is not None and after_version == doc["version"]:
        response.status_code = 204
        return None
    return _view(doc, viewer)


@router.post("/{duel_id}/claim", response_model=DuelClaimed)
async def claim_duel(duel_id: str, response: Response, x_duel_invite: str | None = Header(None)) -> DuelClaimed:
    response.headers["Cache-Control"] = "no-store"
    if not x_duel_invite:
        raise HTTPException(403, "An opponent invite link is required")
    token = _token()
    now = _now()
    doc = await db.duels.find_one_and_update(
        {"id": duel_id, "challenged.claimed": False, "invite_hash": _hash(x_duel_invite)},
        {"$set": {"challenged.claimed": True, "challenged.token_hash": _hash(token), "invite_hash": None, "updated_at": now}, "$inc": {"version": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        raise HTTPException(409, "This invite has already been claimed or is invalid")
    return DuelClaimed(duel=_view(doc, "challenged"), token=token)


@router.post("/{duel_id}/invite/rotate", response_model=DuelInvite)
async def rotate_invite(duel_id: str, payload: DuelVersionRequest, x_duel_token: str | None = Header(None)) -> DuelInvite:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if role != "challenger" or doc["challenged"]["claimed"] or doc["phase"] != "lineup_submission":
        raise HTTPException(409, "The opponent invite can no longer be replaced")
    invite = _token()
    await _cas(doc, {"$set": {"invite_hash": _hash(invite)}})
    return DuelInvite(invite_token=invite)


@router.patch("/{duel_id}/name", response_model=DuelView)
async def rename_player(duel_id: str, payload: DuelNameRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if doc["phase"] != "lineup_submission":
        raise HTTPException(409, "Names are locked after lineups are revealed")
    saved = await _cas(doc, {"$set": {f"{role}.name": _clean_name(payload.name)}})
    return _view(saved, role)


@router.get("/{duel_id}/decks/{deck_id}/public", response_model=PublicDuelDeck)
async def get_public_duel_deck(duel_id: str, deck_id: str) -> PublicDuelDeck:
    """Expose a submitted lineup deck once both players have revealed their lineups."""
    doc = await _load(duel_id)
    if doc["phase"] == "lineup_submission":
        raise HTTPException(404, "This lineup is not public yet")
    for role in ("challenger", "challenged"):
        deck = next((item for item in doc[role]["decks"] if item["id"] == deck_id), None)
        if deck:
            other: Role = "challenged" if role == "challenger" else "challenger"
            return PublicDuelDeck(
                **deck,
                duel_id=doc["id"],
                player_name=doc[role]["name"],
                player_role=role,
                opponent_name=doc[other]["name"],
                best_of=doc["best_of"],
                bans_per_player=doc["bans_per_player"],
            )
    raise HTTPException(404, "Duel deck not found")


@router.post("/{duel_id}/decks", response_model=DuelView)
async def add_deck(duel_id: str, payload: DuelDeckRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    player = doc[role]
    required, _ = _required(doc["best_of"], doc["bans_per_player"])
    if doc["phase"] != "lineup_submission" or player["ready"]:
        raise HTTPException(409, "Choose Change decks before editing this lineup")
    if len(player["decks"]) >= required:
        raise HTTPException(400, f"This duel uses exactly {required} decks")
    code = extract_deckstring(payload.code)
    if any(deck["code"] == code for deck in player["decks"]):
        raise HTTPException(400, "That deck is already in your lineup")
    decoded = await build_decoded(code)
    if decoded["format"].upper() != doc["format"]:
        raise HTTPException(400, f"This duel only accepts {doc['format'].title()} decks")
    if any(deck["hero_class"] == decoded["hero_class"] for deck in player["decks"]):
        raise HTTPException(400, "Each deck in a Conquest lineup must use a different class")
    deck = {"id": secrets.token_urlsafe(8), "code": code, "format": decoded["format"],
            "hero_class": decoded["hero_class"], "hero_class_name": decoded["hero_class_name"],
            "card_count": decoded["card_count"], "cards": decoded["cards"]}
    saved = await _cas(doc, {"$push": {f"{role}.decks": deck}})
    return _view(saved, role)


@router.delete("/{duel_id}/decks/{deck_id}", response_model=DuelView)
async def remove_deck(duel_id: str, deck_id: str, expected_version: int, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, expected_version)
    if doc["phase"] != "lineup_submission" or doc[role]["ready"]:
        raise HTTPException(409, "Choose Change decks before editing this lineup")
    if not any(deck["id"] == deck_id for deck in doc[role]["decks"]):
        raise HTTPException(404, "Deck not found")
    saved = await _cas(doc, {"$pull": {f"{role}.decks": {"id": deck_id}}})
    return _view(saved, role)


@router.post("/{duel_id}/ready", response_model=DuelView)
async def ready(duel_id: str, payload: DuelVersionRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    required, _ = _required(doc["best_of"], doc["bans_per_player"])
    if doc["phase"] != "lineup_submission" or doc[role]["ready"]:
        raise HTTPException(409, "This lineup cannot be marked ready")
    if len(doc[role]["decks"]) != required:
        raise HTTPException(400, f"Add exactly {required} decks before marking ready")
    other: Role = "challenged" if role == "challenger" else "challenger"
    changes: dict = {f"{role}.ready": True}
    if doc[other]["ready"]:
        if doc["bans_per_player"] == 0:
            changes.update({"phase": "active", "challenger.ban_submitted": True, "challenged.ban_submitted": True})
        else:
            changes["phase"] = "banning"
    saved = await _cas(doc, {"$set": changes})
    return _view(saved, role)


@router.post("/{duel_id}/lineup/reopen", response_model=DuelView)
async def reopen_lineup(duel_id: str, payload: DuelVersionRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if doc["phase"] != "lineup_submission" or not doc[role]["ready"]:
        raise HTTPException(409, "Lineups are already locked")
    saved = await _cas(doc, {"$set": {f"{role}.ready": False}})
    return _view(saved, role)


@router.post("/{duel_id}/bans", response_model=DuelView)
async def submit_bans(duel_id: str, payload: DuelBanRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if doc["phase"] != "banning" or doc[role]["ban_submitted"]:
        raise HTTPException(409, "Choose Change bans before replacing your selection")
    other: Role = "challenged" if role == "challenger" else "challenger"
    chosen = list(dict.fromkeys(payload.deck_ids))
    valid = {deck["id"] for deck in doc[other]["decks"]}
    if len(chosen) != doc["bans_per_player"] or not set(chosen) <= valid:
        raise HTTPException(400, f"Select exactly {doc['bans_per_player']} opponent decks")
    changes: dict = {f"{role}.banned_deck_ids": chosen, f"{role}.ban_submitted": True}
    if doc[other]["ban_submitted"]:
        changes["phase"] = "active"
    saved = await _cas(doc, {"$set": changes})
    return _view(saved, role)


@router.post("/{duel_id}/bans/reopen", response_model=DuelView)
async def reopen_bans(duel_id: str, payload: DuelVersionRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if doc["phase"] != "banning" or not doc[role]["ban_submitted"]:
        raise HTTPException(409, "Bans are already locked")
    saved = await _cas(doc, {"$set": {f"{role}.ban_submitted": False, f"{role}.banned_deck_ids": []}})
    return _view(saved, role)


@router.post("/{duel_id}/games", response_model=DuelView)
async def record_game(duel_id: str, payload: DuelGameRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if doc["phase"] != "active":
        raise HTTPException(409, "Games can only be recorded while the duel is active")
    chosen = {"challenger": payload.challenger_deck_id, "challenged": payload.challenged_deck_id}
    winning = _winning_decks(doc)
    for player_role in ("challenger", "challenged"):
        valid = {deck["id"] for deck in doc[player_role]["decks"]}
        banned = set(doc["challenged" if player_role == "challenger" else "challenger"]["banned_deck_ids"])
        if chosen[player_role] not in valid or chosen[player_role] in banned or chosen[player_role] in winning[player_role]:
            raise HTTPException(400, "One of the selected decks is unavailable")
    game = {"id": secrets.token_urlsafe(8), "winner_role": payload.winner_role,
            "challenger_deck_id": payload.challenger_deck_id, "challenged_deck_id": payload.challenged_deck_id,
            "recorded_by": role, "created_at": _now()}
    next_score = _score(doc)
    next_score[payload.winner_role] += 1
    _, wins = _required(doc["best_of"], doc["bans_per_player"])
    changes: dict = {}
    if next_score[payload.winner_role] >= wins:
        changes = {"phase": "completed", "completed_at": _now()}
    saved = await _cas(doc, {"$push": {"games": game}, "$set": changes})
    return _view(saved, role)


@router.post("/{duel_id}/games/undo", response_model=DuelView)
async def undo_game(duel_id: str, payload: DuelVersionRequest, x_duel_token: str | None = Header(None)) -> DuelView:
    doc, role = await _participant(duel_id, x_duel_token)
    _expect_version(doc, payload.expected_version)
    if doc["phase"] not in ("active", "completed") or not doc.get("games"):
        raise HTTPException(409, "There is no result to undo")
    saved = await _cas(doc, {"$pop": {"games": 1}, "$set": {"phase": "active", "completed_at": None}})
    return _view(saved, role)
