// Mode catalogue shared by the game page and the leaderboard API.
import type { GameMode } from './engine';
import { formatTime } from './settings';

export type RankedMode = 'sprint' | 'blitz' | 'classic';

export type ModeInfo = {
  id: GameMode;
  name: string;
  tagline: string;
  color: string; // the mode's signature colour
  ink: string; // readable text colour on top of it
  ranked: boolean;
};

export const MODES: ModeInfo[] = [
  { id: 'sprint', name: '40 LINES', tagline: 'Clear forty lines. Fastest time wins.', color: '#ff2d55', ink: '#0b0b0b', ranked: true },
  { id: 'blitz', name: 'BLITZ', tagline: 'Two minutes on the clock. Score big.', color: '#ffe02e', ink: '#0b0b0b', ranked: true },
  { id: 'classic', name: 'CLASSIC', tagline: 'Gravity climbs every ten lines. Survive.', color: '#ff3df5', ink: '#0b0b0b', ranked: true },
  { id: 'zen', name: 'ZEN', tagline: 'No clock, no pressure. Just stack.', color: '#2ee6ff', ink: '#0b0b0b', ranked: false }
];

export const RANKED_MODES: RankedMode[] = ['sprint', 'blitz', 'classic'];

export function modeInfo(id: GameMode) {
  return MODES.find((mode) => mode.id === id)!;
}

export function isRanked(mode: string): mode is RankedMode {
  return (RANKED_MODES as string[]).includes(mode);
}

// 40 Lines ranks by lowest time; everything else by highest score.
export function lowerIsBetter(mode: GameMode) {
  return mode === 'sprint';
}

export function isBetter(mode: GameMode, value: number, best: number | null) {
  if (best === null) return value > 0;
  return lowerIsBetter(mode) ? value < best : value > best;
}

export function formatValue(mode: GameMode, value: number) {
  return mode === 'sprint' ? formatTime(value) : Math.round(value).toLocaleString('en-US');
}

// What a finished run sends to the leaderboard.
export type Submission = {
  mode: RankedMode;
  value: number;
  elapsed: number;
  pieces: number;
  lines: number;
  inputs: number;
  score: number;
};

export type LeaderboardEntry = {
  rank: number;
  name: string;
  value: number;
  pps: number;
  at: number;
  me: boolean;
};

export type LeaderboardResponse = {
  configured: boolean;
  entries: LeaderboardEntry[];
  me: { rank: number; value: number } | null;
  total: number;
};

export type SubmitResponse = {
  configured: boolean;
  improved: boolean;
  rank: number | null;
  total: number;
  best: number | null;
};
