// Wire protocol between browsers and the Party Durable Object.
import type { Position } from "./geo";

export type Phase = "lobby" | "question" | "heatmap" | "reveal" | "final" | "quiz";

/**
 * "live": the teacher runs every round for the whole class (pin on the globe, heat map, reveal).
 * "quiz": the teacher opens the room and starts it; each student then works through the countries
 * at their own pace, in their own shuffled order, clicking the country itself (the "quiz" phase).
 */
export type GameFormat = "live" | "quiz";

export interface GameSettings {
  /** missing on games created before quiz mode existed (= "live") */
  format?: GameFormat;
  mode: "random" | "custom";
  /**
   * Quiz format only: students are asked to work full screen, and every time one leaves the quiz
   * (switches tab or app, minimises, exits full screen) it is flagged on the teacher's board.
   */
  lockdown?: boolean;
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
  /** quiz format only: questions answered and how many were right */
  progress?: { done: number; correct: number };
  /** lockdown quizzes: times this student left the quiz, and whether they are away right now */
  away?: { count: number; now: boolean };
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
  format: GameFormat;
  /** quiz lockdown is on (see GameSettings.lockdown) */
  lockdown: boolean;
  phase: Phase;
  locked: boolean;
  roundIndex: number; // 0-based; -1 in lobby
  totalRounds: number;
  timerSeconds: number;
  /** epoch ms when the current question closes (question phase) */
  endsAt: number | null;
  serverNow: number;
  /** only the name is sent before reveal so the answer id is not exposed early */
  country: { name: string } | null;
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
  /** final phase only: this player's own rounds, for the end-of-game recap (km null = no pin) */
  history?: { country: string; km: number | null; score: number }[];
  /** quiz format, once the quiz has started */
  quiz: YouQuiz | null;
  /** lockdown quizzes: times you left the quiz (your teacher sees this too) */
  awayCount: number;
}

export interface QuizAnswer {
  /** the country the student clicked; null when time ran out */
  pickedId: string | null;
  correct: boolean;
  /** how long the student took, server-measured */
  ms: number;
  score: number;
}

export interface YouQuiz {
  /** 0-based question the student is on (= questions finished, once `done`) */
  index: number;
  total: number;
  timerSeconds: number;
  done: boolean;
  correct: number;
  /** the open question; the country id is only sent with `feedback`, after answering */
  question: { name: string; endsAt: number } | null;
  /** result of the question just answered, shown until the student moves on */
  feedback: (QuizAnswer & { name: string; answerId: string }) | null;
  /** every answered question, in the student's order (shown when they finish) */
  history: (QuizAnswer & { name: string })[];
}

export type AwayReason = "tab" | "focus" | "fullscreen";

// ---- client -> server ----
export type ClientMessage =
  | { t: "join"; name: string; avatar?: string }
  | { t: "guess"; lng: number; lat: number }
  | { t: "lock" }
  // quiz format
  | { t: "quizAnswer"; countryId: string | null }
  | { t: "quizNext" }
  /** lockdown quizzes: the student left the quiz (tab hidden, window lost focus, left full screen) / came back */
  | { t: "away"; reason: AwayReason }
  | { t: "back" }
  // host only
  | { t: "start" }
  | { t: "endRound" }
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
