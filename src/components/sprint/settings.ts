import type { GameMode } from './engine';
import { BLITZ_RULESET } from './blitz';

export type Action =
  | 'left' | 'right' | 'soft' | 'hard'
  | 'cw' | 'ccw' | 'flip' | 'hold' | 'reset';

export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'left', label: 'Move left' },
  { id: 'right', label: 'Move right' },
  { id: 'soft', label: 'Soft drop' },
  { id: 'hard', label: 'Hard drop' },
  { id: 'cw', label: 'Rotate clockwise' },
  { id: 'ccw', label: 'Rotate counterclockwise' },
  { id: 'flip', label: 'Rotate 180°' },
  { id: 'hold', label: 'Hold' },
  { id: 'reset', label: 'Retry' }
];

export type Bindings = Record<Action, [string, string]>;

export type SprintSettings = {
  das: number;
  arr: number;
  sdf: number; // SDF_INSTANT means instant
  ghost: boolean;
  grid: boolean;
  bindings: Bindings;
};

export const SDF_INSTANT = 41;

export const DEFAULT_SETTINGS: SprintSettings = {
  das: 167,
  arr: 33,
  sdf: 6,
  ghost: true,
  grid: true,
  bindings: {
    left: ['ArrowLeft', ''],
    right: ['ArrowRight', ''],
    soft: ['ArrowDown', ''],
    hard: ['Space', ''],
    cw: ['ArrowUp', 'KeyX'],
    ccw: ['KeyZ', 'ControlLeft'],
    flip: ['KeyA', ''],
    hold: ['KeyC', 'ShiftLeft'],
    reset: ['KeyR', '']
  }
};

const SETTINGS_KEY = 'tj-consulting:sprint-settings';
const BEST_KEYS: Record<GameMode, string> = {
  sprint: 'tj-consulting:sprint-best',
  blitz: `tj-consulting:blitz-best:v${BLITZ_RULESET}`,
  zen: 'tj-consulting:zen-best',
  classic: 'tj-consulting:classic-best'
};

function clamp(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

// Strict validation for account settings; reconstruct only known fields so no
// caller-supplied identity or extra properties can reach account storage.
export function validateSettings(value: unknown): SprintSettings | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const integer = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
  if (!integer(raw.das, 0, 500) || !integer(raw.arr, 0, 100) || !integer(raw.sdf, 2, SDF_INSTANT) ||
    typeof raw.ghost !== 'boolean' || typeof raw.grid !== 'boolean' ||
    !raw.bindings || typeof raw.bindings !== 'object' || Array.isArray(raw.bindings)) return null;
  const bindings = {} as Bindings;
  for (const { id } of ACTIONS) {
    const pair = (raw.bindings as Record<string, unknown>)[id];
    if (!Array.isArray(pair) || pair.length !== 2 ||
      !pair.every((code) => typeof code === 'string' && (code === '' || /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(code)))) return null;
    bindings[id] = [pair[0], pair[1]];
  }
  return { das: raw.das as number, arr: raw.arr as number, sdf: raw.sdf as number,
    ghost: raw.ghost, grid: raw.grid, bindings };
}

export function loadSettings(): SprintSettings {
  const d = DEFAULT_SETTINGS;
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return d;
    const bindings = { ...d.bindings };
    for (const { id } of ACTIONS) {
      const pair = raw.bindings?.[id];
      if (Array.isArray(pair) && pair.length === 2 && pair.every((k) => typeof k === 'string')) {
        bindings[id] = [pair[0], pair[1]];
      }
    }
    return {
      das: clamp(raw.das, 0, 500, d.das),
      arr: clamp(raw.arr, 0, 100, d.arr),
      sdf: clamp(raw.sdf, 2, SDF_INSTANT, d.sdf),
      ghost: typeof raw.ghost === 'boolean' ? raw.ghost : d.ghost,
      grid: typeof raw.grid === 'boolean' ? raw.grid : d.grid,
      bindings
    };
  } catch {
    return d;
  }
}

export function saveSettings(settings: SprintSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }
  catch { /* Settings still apply for this visit. */ }
}

export function loadBest(mode: GameMode): number | null {
  try {
    const best = Number(localStorage.getItem(BEST_KEYS[mode]));
    return Number.isFinite(best) && best > 0 ? best : null;
  } catch { return null; }
}

export function saveBest(mode: GameMode, value: number) {
  try { localStorage.setItem(BEST_KEYS[mode], String(Math.round(value))); }
  catch { /* Best time is a convenience only. */ }
}

export function actionFor(bindings: Bindings, code: string): Action | null {
  if (!code) return null;
  for (const { id } of ACTIONS) if (bindings[id].includes(code)) return id;
  return null;
}

const NAMED: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift',
  ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt',
  Enter: 'Enter', Tab: 'Tab', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/'
};

export function keyLabel(code: string) {
  if (!code) return '—';
  if (NAMED[code]) return NAMED[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export function formatTime(ms: number) {
  const total = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}
