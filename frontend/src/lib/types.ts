// Hand-written mirrors of the Pydantic models in backend/models/schemas.py.
export interface User {
  id: string;
  email: string;
  display_name: string;
  email_verified: boolean;
}

export interface DeckCard {
  dbf_id: number;
  card_id: string;
  name: string;
  cost: number;
  count: number;
  rarity: string;
  card_class: string;
  type: string;
  text: string;
  attack: number;
  health: number;
  tile_url: string;
  render_url: string;
}

export interface DeckSummary {
  id: string;
  name: string;
  code: string;
  notes: string;
  tags: string[];
  folder_id: string | null;
  hero_class: string;
  hero_class_name: string;
  hero_name: string;
  format: string;
  card_count: number;
  dust_cost: number;
  is_public: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Folder {
  id: string;
  name: string;
  created_at: string;
}

export interface FolderDeleteResult {
  deleted: boolean;
  unfoldered_decks: number;
}

export interface DeckDetail extends DeckSummary {
  cards: DeckCard[];
}

export interface PublicDeckDetail extends DeckDetail {
  author_name: string;
  author_username: string;
}

export interface PublicDeckSummary extends DeckSummary {
  author_name: string;
  author_username: string;
  community_copies: number;
}

export interface PublicTag {
  name: string;
  deck_count: number;
}

export interface PublicProfile {
  username: string;
  display_name: string;
  decks: PublicDeckSummary[];
}

export interface PublicPlayerSummary {
  username: string;
  display_name: string;
  deck_count: number;
  latest_published_at: string | null;
}

export interface HsReplayDeckStat {
  deck_id: string;
  hsreplay_deck_id: string;
  win_rate: number;
  total_games: number;
  game_type: string;
}

export interface HsReplayStatsResponse {
  available: boolean;
  stats: HsReplayDeckStat[];
  as_of: string | null;
}

export interface DeckPreview {
  format: string;
  hero_class: string;
  hero_class_name: string;
  hero_name: string;
  card_count: number;
  dust_cost: number;
  cards: DeckCard[];
  duplicate_of_id: string | null;
  duplicate_of_name: string | null;
}

export interface DeleteResult {
  deleted: boolean;
}

export type DuelRole = "challenger" | "challenged";
export type DuelViewerRole = DuelRole | "spectator";
export type DuelPhase = "lineup_submission" | "banning" | "active" | "completed";

export interface DuelDeck {
  id: string;
  code: string;
  hero_class: string;
  hero_class_name: string;
  format: string;
  card_count: number;
  cards: DeckCard[];
}

export interface PublicDuelDeck extends DuelDeck {
  duel_id: string;
  player_name: string;
  player_role: DuelRole;
  opponent_name: string;
  best_of: 3 | 5;
  bans_per_player: number;
}

export interface DuelPlayer {
  role: DuelRole;
  name: string;
  claimed: boolean;
  ready: boolean;
  deck_count: number;
  decks: DuelDeck[] | null;
  ban_submitted: boolean;
  banned_deck_ids: string[] | null;
}

export interface DuelGame {
  id: string;
  winner_role: DuelRole;
  challenger_deck_id: string;
  challenged_deck_id: string;
  recorded_by: DuelRole;
  created_at: string;
}

export interface DuelView {
  id: string;
  phase: DuelPhase;
  viewer_role: DuelViewerRole;
  format: "STANDARD" | "WILD";
  best_of: 3 | 5;
  bans_per_player: number;
  required_decks: number;
  wins_required: number;
  version: number;
  challenger: DuelPlayer;
  challenged: DuelPlayer;
  games: DuelGame[];
  score: Record<DuelRole, number>;
  winning_deck_ids: Record<DuelRole, string[]>;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface DuelWidgetView {
  id: string;
  phase: DuelPhase;
  format: "STANDARD" | "WILD";
  best_of: 3 | 5;
  wins_required: number;
  version: number;
  challenger_name: string;
  challenged_name: string;
  score: Record<DuelRole, number>;
  updated_at: string;
}

export interface DuelCreated {
  duel: DuelView;
  challenger_token: string;
  invite_token: string;
}

export interface DuelClaimed { duel: DuelView; token: string; }
export interface DuelInvite { invite_token: string; }

export interface DuelDirectoryItem {
  id: string;
  phase: DuelPhase;
  format: string;
  best_of: number;
  bans_per_player: number;
  challenger_name: string;
  challenged_name: string;
  score: Record<DuelRole, number>;
  game_count: number;
  updated_at: string;
}

export interface DuelDirectoryPage { items: DuelDirectoryItem[]; }
