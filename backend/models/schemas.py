"""Pydantic v2 request/response models. Mirrored by frontend/src/lib/types.ts."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, computed_field, model_validator

from lib.card_art import available_url, render_url, tile_url


def _now() -> datetime:
    return datetime.now(timezone.utc)


class SignupRequest(BaseModel):
    # Optional for compatibility with pre-username clients; the registration UI requires it.
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    remember_me: bool = True


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool = True


class User(BaseModel):
    id: str
    email: str
    display_name: str = ""
    email_verified: bool = False


class ProfileUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    email: EmailStr | None = None
    current_password: str | None = None
    new_password: str | None = Field(default=None, min_length=6, max_length=128)

    @model_validator(mode="after")
    def validate_password_change(self) -> "ProfileUpdateRequest":
        if self.new_password is not None and not self.current_password:
            raise ValueError("Current password is required to set a new password")
        if self.display_name is None and self.email is None and self.new_password is None:
            raise ValueError("Choose at least one profile detail to update")
        return self


class TokenRequest(BaseModel):
    token: str = Field(min_length=20, max_length=512)


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirmRequest(TokenRequest):
    new_password: str = Field(min_length=6, max_length=128)


class DeckCard(BaseModel):
    dbf_id: int
    card_id: str
    name: str
    cost: int
    count: int
    rarity: str
    card_class: str
    type: str
    text: str = ""
    attack: int = 0
    health: int = 0

    # Duel snapshots can contain old CDN URLs. Derive both links at response
    # time so existing duels see newly synced art without a data migration.
    @computed_field
    @property
    def tile_url(self) -> str:
        return available_url(tile_url(self.card_id))

    @computed_field
    @property
    def render_url(self) -> str:
        return available_url(render_url(self.card_id))


class DeckDecoded(BaseModel):
    format: str
    hero_class: str
    hero_class_name: str
    hero_name: str
    card_count: int
    dust_cost: int
    cards: list[DeckCard] = []


class DeckSummary(BaseModel):
    id: str
    name: str
    code: str
    notes: str = ""
    tags: list[str] = []
    folder_id: str | None = None
    hero_class: str
    hero_class_name: str
    hero_name: str
    format: str
    card_count: int
    dust_cost: int
    is_public: bool = False
    published_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class DeckDetail(DeckSummary):
    cards: list[DeckCard] = []


class PublicDeckDetail(DeckDetail):
    author_name: str
    author_username: str


class PublicDeckSummary(DeckSummary):
    author_name: str
    author_username: str
    community_copies: int = 1


class PublicTag(BaseModel):
    name: str
    deck_count: int


class PublicProfile(BaseModel):
    username: str
    display_name: str
    decks: list[PublicDeckSummary] = []


class PublicPlayerSummary(BaseModel):
    username: str
    display_name: str
    deck_count: int
    latest_published_at: datetime | None = None


class HsReplayDeckStat(BaseModel):
    deck_id: str
    hsreplay_deck_id: str
    win_rate: float
    total_games: int
    game_type: str


class HsReplayStatsResponse(BaseModel):
    available: bool
    stats: list[HsReplayDeckStat] = []
    as_of: str | None = None


class DeckCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    code: str = Field(min_length=8)
    notes: str = ""
    tags: list[str] = []
    folder_id: str | None = None


class DeckUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    code: str | None = None
    notes: str | None = None
    tags: list[str] | None = None
    folder_id: str | None = None


class Folder(BaseModel):
    id: str
    name: str
    created_at: datetime


class FolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class FolderUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class FolderDeleteResult(BaseModel):
    deleted: bool
    unfoldered_decks: int


class DeckPreviewRequest(BaseModel):
    code: str = Field(min_length=1)


class DeckPreview(DeckDecoded):
    duplicate_of_id: str | None = None
    duplicate_of_name: str | None = None


class DeleteResult(BaseModel):
    deleted: bool


class DuelCreateRequest(BaseModel):
    challenger_name: str = Field(min_length=1, max_length=60)
    challenged_name: str = Field(min_length=1, max_length=60)
    format: Literal["STANDARD", "WILD"] = "STANDARD"
    best_of: Literal[3, 5] = 3
    bans_per_player: int = Field(default=1, ge=0, le=2)
    website: str = Field(default="", max_length=200)


class DuelVersionRequest(BaseModel):
    expected_version: int = Field(ge=1)


class DuelNameRequest(DuelVersionRequest):
    name: str = Field(min_length=1, max_length=60)


class DuelDeckRequest(DuelVersionRequest):
    code: str = Field(min_length=8, max_length=2000)


class DuelBanRequest(DuelVersionRequest):
    deck_ids: list[str]


class DuelGameRequest(DuelVersionRequest):
    winner_role: Literal["challenger", "challenged"]
    challenger_deck_id: str
    challenged_deck_id: str


class DuelDeck(BaseModel):
    id: str
    code: str
    hero_class: str
    hero_class_name: str
    format: str
    card_count: int
    cards: list[DeckCard] = []


class PublicDuelDeck(DuelDeck):
    duel_id: str
    player_name: str
    player_role: Literal["challenger", "challenged"]
    opponent_name: str
    best_of: Literal[3, 5]
    bans_per_player: int


class DuelPlayer(BaseModel):
    role: Literal["challenger", "challenged"]
    name: str
    claimed: bool
    ready: bool
    deck_count: int
    decks: list[DuelDeck] | None = None
    ban_submitted: bool
    banned_deck_ids: list[str] | None = None


class DuelGame(BaseModel):
    id: str
    winner_role: Literal["challenger", "challenged"]
    challenger_deck_id: str
    challenged_deck_id: str
    recorded_by: Literal["challenger", "challenged"]
    created_at: datetime


class DuelView(BaseModel):
    id: str
    phase: Literal["lineup_submission", "banning", "active", "completed"]
    viewer_role: Literal["challenger", "challenged", "spectator"]
    format: Literal["STANDARD", "WILD"]
    best_of: Literal[3, 5]
    bans_per_player: int
    required_decks: int
    wins_required: int
    version: int
    challenger: DuelPlayer
    challenged: DuelPlayer
    games: list[DuelGame] = []
    score: dict[str, int]
    winning_deck_ids: dict[str, list[str]]
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None = None


class DuelWidgetView(BaseModel):
    """Public, stream-safe state used by the lightweight OBS overlay."""
    id: str
    phase: Literal["lineup_submission", "banning", "active", "completed"]
    format: Literal["STANDARD", "WILD"]
    best_of: Literal[3, 5]
    wins_required: int
    version: int
    challenger_name: str
    challenged_name: str
    score: dict[str, int]
    updated_at: datetime


class DuelCreated(BaseModel):
    duel: DuelView
    challenger_token: str
    invite_token: str


class DuelClaimed(BaseModel):
    duel: DuelView
    token: str


class DuelInvite(BaseModel):
    invite_token: str


class DuelDirectoryItem(BaseModel):
    id: str
    phase: str
    format: str
    best_of: int
    bans_per_player: int
    challenger_name: str
    challenged_name: str
    score: dict[str, int]
    game_count: int
    updated_at: datetime


class DuelDirectoryPage(BaseModel):
    items: list[DuelDirectoryItem]


def new_id() -> str:
    return str(uuid.uuid4())
