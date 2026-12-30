// Wire protocol between browsers and the Party Durable Object.
import type { Position } from "./geo";
import type { RoundReport } from "./report";

export type Phase = "lobby" | "question" | "heatmap" | "reveal" | "final";

export interface GameSettings {
  mode: "random" | "custom";
  /** ISO-ish country ids (Natural Earth ADM0_A3), one per round, in order */
  countryIds: string[];
  timerSeconds: number;
}

export const LIMITS = {
  minRounds: 1,
  maxRounds: 30,
  minTimer: 10,
  maxTimer: 180,
  maxPlayers: 60,
  maxNameLength: 20,
  /** what one press of the teacher's "add time" button gives */
  addSeconds: 15,
  /** a round can't be stretched beyond this in total */
  maxRoundSeconds: 600,
} as const;

/** Icons a student can pick when joining; shown on their pin, the leaderboard and the podium. */
export const AVATARS = [
  "🦊", "🐼", "🐸", "🦁", "🐯", "🐨", "🐵", "🐧",
  "🦉", "🐙", "🦄", "🐢", "🐳", "🦖", "🐝", "🦋",
  "🐰", "🐶", "🐱", "🦒", "🐘", "🦩", "🐬", "🦔",
] as const;
export const DEFAULT_AVATAR = "🌍";

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: string;
  score: number;
  connected: boolean;
  /** true once the player has a guess for the current round (question phase only) */
  answered: boolean;
  locked: boolean;
}

export interface RoundResult {
  playerId: string;
  name: string;
  avatar: string;
  guess: Position;
  km: number;
  score: number;
}

export interface PublicState {
  code: string;
  phase: Phase;
  locked: boolean;
  roundIndex: number; // 0-based; -1 in lobby
  totalRounds: number;
  timerSeconds: number;
  /** this round's full length: timerSeconds plus any time the teacher added */
  roundSeconds: number;
  /** epoch ms when the current question closes (question phase, null while paused) */
  endsAt: number | null;
  /** ms left on the stopped clock while the teacher has paused the question, otherwise null */
  pausedMs: number | null;
  /** 0-based indexes of rounds the teacher skipped; nobody scores on those */
  skippedRounds: number[];
  serverNow: number;
  /** only the name is sent before reveal so the answer id is not exposed early */
  country: { name: string } | null;
  /** the region every round is in, so the globe can open there; null when they differ */
  region: string | null;
  players: PublicPlayer[];
  /** anonymous guess points, sent from heatmap phase on */
  heat: Position[] | null;
  /**
   * Sent on reveal. The client already has every country's shape (countries.json), so only the id
   * is sent. Per-player results are only sent to the host (students just see their own result).
   */
  reveal: {
    countryId: string;
    results: RoundResult[];
  } | null;
  /** class results per place, final screen only and only sent to the host */
  report: RoundReport[] | null;
}

/** One line of a student's own recap on the final screen. */
export interface RecapRound {
  round: number; // 1-based
  country: string;
  skipped: boolean;
  /** null when they didn't guess */
  km: number | null;
  score: number;
}

export interface YouState {
  id: string;
  name: string;
  avatar: string;
  score: number;
  guess: Position | null;
  locked: boolean;
  last: { km: number; score: number; nearest: Position } | null;
  rank: number;
  /** this student's rounds, sent once the game is over */
  recap: RecapRound[] | null;
}

// ---- client -> server ----
export type ClientMessage =
  | { t: "join"; name: string; avatar?: string }
  | { t: "guess"; lng: number; lat: number }
  | { t: "lock" }
  // host only
  | { t: "start" }
  | { t: "endRound" }
  | { t: "pause" }
  | { t: "resume" }
  | { t: "addTime" }
  /** names the round so a late or repeated press can't skip the next one */
  | { t: "skip"; roundIndex: number }
  | { t: "reveal" }
  | { t: "next" }
  | { t: "kick"; playerId: string }
  | { t: "setLocked"; locked: boolean }
  | { t: "finish" };

// ---- server -> client ----
export type ServerMessage =
  | { t: "state"; state: PublicState; you: YouState | null; role: "host" | "player" }
  | { t: "needName" }
  | { t: "error"; message: string }
  /** connection refused for good (room locked, game over); the client should stop reconnecting */
  | { t: "rejected"; message: string }
  | { t: "kicked" };
