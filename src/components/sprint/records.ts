// Personal bests kept in this browser, with enough detail to post to the leaderboard.
import type { GameMode } from './engine';
import { loadBest, saveBest } from './settings';
import { BLITZ_RULESET } from './blitz';

export type BestRecord = {
  value: number;
  elapsed: number;
  pieces: number;
  lines: number;
  inputs: number;
  score: number;
  at: number;
  full: boolean; // false for older bests saved as a bare number
};

const key = (mode: GameMode) => `tj-consulting:tetr-record:${mode}${mode === 'blitz' ? `:v${BLITZ_RULESET}` : ''}`;

export function loadRecord(mode: GameMode): BestRecord | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key(mode)) || 'null');
    const fields = ['value', 'elapsed', 'pieces', 'lines', 'inputs', 'score', 'at'];
    if (raw && fields.every((field) => Number.isFinite(raw[field])) && raw.value > 0) {
      return { ...raw, full: true };
    }
  } catch { /* fall back to the older format */ }
  const legacy = loadBest(mode);
  return legacy ? { value: legacy, elapsed: 0, pieces: 0, lines: 0, inputs: 0, score: 0, at: 0, full: false } : null;
}

export function saveRecord(mode: GameMode, record: Omit<BestRecord, 'full'>) {
  try { localStorage.setItem(key(mode), JSON.stringify(record)); }
  catch { /* Bests are a convenience only. */ }
  saveBest(mode, record.value);
}
