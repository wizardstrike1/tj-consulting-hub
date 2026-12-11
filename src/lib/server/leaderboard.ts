// Node-only module. Leaderboard storage in Redis over the Upstash REST API, which
// Vercel's "Upstash for Redis" storage integration provisions and configures.
import type { Identity } from './ion-auth';
import { blitzLevel, BLITZ_RULESET } from '@/components/sprint/blitz';
import {
  isRanked, lowerIsBetter, type LeaderboardEntry, type LeaderboardResponse, type RankedMode,
  type Submission, type SubmitResponse
} from '@/components/sprint/modes';

const TOP = 50;

function credentials() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function leaderboardConfigured() {
  return credentials() !== null;
}

type Command = (string | number)[];

async function pipeline(commands: Command[]): Promise<unknown[]> {
  const c = credentials();
  if (!c) throw new Error('Leaderboard storage is not configured');
  const response = await fetch(`${c.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands.map((command) => command.map(String))),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`Leaderboard storage returned HTTP ${response.status}`);
  const results = await response.json() as { result?: unknown; error?: string }[];
  return results.map((item) => {
    if (item.error) throw new Error('Leaderboard storage command failed');
    return item.result;
  });
}

const boardKey = (mode: RankedMode) => `tetr:lb:${mode}${mode === 'blitz' ? `:v${BLITZ_RULESET}` : ''}`;
const runKey = (mode: RankedMode) => `tetr:run:${mode}${mode === 'blitz' ? `:v${BLITZ_RULESET}` : ''}`;

// Public boards show a first name and last initial, never usernames.
export function displayName(identity: Identity) {
  const parts = identity.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Player';
  const first = parts[0].slice(0, 24);
  return parts.length > 1 ? `${first} ${parts[parts.length - 1][0].toUpperCase()}.` : first;
}

const int = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

// Plausibility checks only: scores come from the browser, so this keeps out
// impossible numbers, not a determined cheater.
export function parseSubmission(body: unknown): Submission | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b.mode !== 'string' || !isRanked(b.mode)) return null;
  if (!int(b.value, 1, 100_000_000) || !int(b.elapsed, 1, 6 * 3600_000) || !int(b.pieces, 1, 100_000) ||
      !int(b.lines, 0, 100_000) || !int(b.inputs, 0, 1_000_000) || !int(b.score, 0, 100_000_000)) return null;
  const s = b as unknown as Submission;
  const pps = s.pieces / (s.elapsed / 1000);
  if (pps > 8) return null;
  // A generous upper bound: each locked piece could score a full spin, PC and
  // combo bonus at the final level, plus at most 2 points per board row dropped.
  const maxScore = s.mode === 'blitz'
    ? (s.pieces * (3900 + 3500) + 25 * s.pieces * (s.pieces - 1)) * blitzLevel(s.lines) + 80 * s.pieces
    : 300 * s.lines * (Math.floor(s.lines / 10) + 1);
  if (s.mode === 'sprint') {
    if (s.lines !== 40 || s.pieces < 100 || s.value !== s.elapsed || s.value < 10_000) return null;
  } else {
    if (s.value !== s.score || s.score > maxScore) return null;
    if (s.mode === 'blitz' && (s.ruleset !== BLITZ_RULESET || s.elapsed !== 120_000 || s.lines > 4 * s.pieces)) return null;
  }
  return s;
}

async function rankOf(mode: RankedMode, id: string) {
  const [rank, total] = await pipeline([
    [lowerIsBetter(mode) ? 'ZRANK' : 'ZREVRANK', boardKey(mode), id],
    ['ZCARD', boardKey(mode)]
  ]);
  return { rank: rank === null ? null : Number(rank) + 1, total: Number(total) || 0 };
}

export async function submitRun(identity: Identity, run: Submission): Promise<SubmitResponse> {
  const [current] = await pipeline([['ZSCORE', boardKey(run.mode), identity.id]]);
  const previous = current === null || current === undefined ? null : Number(current);
  const improved = previous === null || (lowerIsBetter(run.mode) ? run.value < previous : run.value > previous);
  if (improved) {
    const details = {
      name: displayName(identity),
      value: run.value,
      pps: Math.round((run.pieces / (run.elapsed / 1000)) * 100) / 100,
      at: Date.now()
    };
    await pipeline([
      ['ZADD', boardKey(run.mode), run.value, identity.id],
      ['HSET', runKey(run.mode), identity.id, JSON.stringify(details)]
    ]);
  }
  const { rank, total } = await rankOf(run.mode, identity.id);
  return { configured: true, improved, rank, total, best: improved ? run.value : previous };
}

export async function readBoard(mode: RankedMode, identity: Identity | null): Promise<LeaderboardResponse> {
  const range: Command = lowerIsBetter(mode)
    ? ['ZRANGE', boardKey(mode), 0, TOP - 1, 'WITHSCORES']
    : ['ZRANGE', boardKey(mode), 0, TOP - 1, 'REV', 'WITHSCORES'];
  const [flat, total] = await pipeline([range, ['ZCARD', boardKey(mode)]]) as [string[], number];
  const ids: string[] = [];
  const values: number[] = [];
  for (let i = 0; i < (flat?.length ?? 0); i += 2) { ids.push(flat[i]); values.push(Number(flat[i + 1])); }
  const details = ids.length ? await pipeline([['HMGET', runKey(mode), ...ids]]) : [[]];
  const rows = (details[0] as (string | null)[]) || [];
  const entries: LeaderboardEntry[] = ids.map((id, i) => {
    let info: { name?: string; pps?: number; at?: number } = {};
    try { info = JSON.parse(rows[i] || '{}'); } catch { /* keep defaults */ }
    return {
      rank: i + 1,
      name: typeof info.name === 'string' ? info.name : 'Player',
      value: values[i],
      pps: Number(info.pps) || 0,
      at: Number(info.at) || 0,
      me: identity?.id === id
    };
  });
  let me: LeaderboardResponse['me'] = null;
  if (identity) {
    const [score] = await pipeline([['ZSCORE', boardKey(mode), identity.id]]);
    if (score !== null && score !== undefined) {
      const { rank } = await rankOf(mode, identity.id);
      if (rank) me = { rank, value: Number(score) };
    }
  }
  return { configured: true, entries, me, total: Number(total) || 0 };
}
