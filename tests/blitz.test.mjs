import test from 'node:test';
import assert from 'node:assert/strict';
import { tsUrl } from './load-ts.mjs';

const { blitzLevel, blitzLevelGoal, blitzGravity, blitzClearScore, BLITZ_RULESET } = await import(await tsUrl(new URL('../src/components/sprint/blitz.ts', import.meta.url)));
const { SprintGame, COUNTDOWN_MS } = await import(await tsUrl(new URL('../src/components/sprint/engine.ts', import.meta.url)));
const { parseSubmission, submitRun, readBoard } = await import(await tsUrl(new URL('../src/lib/server/leaderboard.ts', import.meta.url)));
const { loadRecord, saveRecord } = await import(await tsUrl(new URL('../src/components/sprint/records.ts', import.meta.url)));

function start() {
  const game = new SprintGame({ das: 167, arr: 33, sdf: 6 }, 'blitz');
  game.update(COUNTDOWN_MS);
  game.active = { type: 'T', rot: 0, x: 3, y: 20 };
  return game;
}

// Deterministic quads: all four rows have an I-sized vertical hole; one extra
// block stays above them to avoid an all-clear unless explicitly requested.
function quad(game, allClear = false) {
  game.board = Array.from({ length: 40 }, () => Array(10).fill(null));
  for (let y = 36; y < 40; y++) game.board[y] = Array.from({ length: 10 }, (_, x) => x === 5 ? null : 'J');
  if (!allClear) game.board[35][0] = 'J';
  game.active = { type: 'I', rot: 1, x: 3, y: 36 };
  game.hardDrop();
}

test('Blitz level transitions match every published boundary and continue beyond level 15', () => {
  const boundaries = [3, 8, 15, 24, 35, 48, 63, 80, 99, 120, 144, 170, 198, 228, 260];
  assert.equal(blitzLevel(0), 1);
  boundaries.forEach((lines, index) => {
    assert.equal(blitzLevel(lines - 1), index + 1);
    assert.equal(blitzLevel(lines), index + 2);
  });
  assert.equal(blitzLevelGoal(11), 24);
  assert.equal(blitzLevelGoal(20), 42);
  assert.ok(blitzLevel(1000) > 15);
});

test('Blitz gravity matches documented seconds per row through 20G', () => {
  const seconds = [1, .643, .404, .249, .150, .0880, .0505, .0283, .0155, .00827, .00431, .00219, .00108];
  seconds.forEach((expected, index) => assert.ok(Math.abs(1 / blitzGravity(index + 1) - expected) / expected < .005));
  for (const level of [14, 15, 1000]) assert.equal(blitzGravity(level), 1200);
  const game = start();
  game.lines = 170;
  assert.equal(game.level, 13);
  game.update(10);
  assert.equal(game.active.y, 29);
  game.lines = 198;
  game.update(0);
  assert.equal(game.active.y, game.ghostY());
  assert.equal(game.pieces, 0); // 20G lands without hard-locking
  assert.equal(game.score, 0); // natural gravity earns no drop points
});

test('all normal clears, full T-spins and minis use the Blitz base table', () => {
  for (const [spin, scores] of [[null, [0, 100, 300, 500, 800]], ['full', [400, 800, 1200, 1600, 2600]], ['mini', [100, 200, 400, 800, 1600]]]) {
    scores.forEach((base, lines) => {
      assert.equal(blitzClearScore(lines, spin, 1, 0, false, false), base);
      assert.equal(blitzClearScore(lines, spin, 7, 0, false, false), base * 7);
    });
  }
});

test('B2B affects difficult clear score; combo and all-clear bonuses are additive', () => {
  assert.equal(blitzClearScore(4, null, 3, 2, true, true), (1200 + 100 + 3500) * 3);
  assert.equal(blitzClearScore(2, 'full', 3, 2, true, false), (1800 + 100) * 3);
  assert.equal(blitzClearScore(1, null, 3, 2, true, false), (100 + 100) * 3);
  assert.equal(blitzClearScore(0, 'full', 3, 5, true, false), 400 * 3);
});

test('clears use the old level and consecutive quads get B2B and combo bonuses', () => {
  const game = start();
  game.lines = 2;
  quad(game);
  assert.equal(game.score, 800);
  assert.equal(game.level, 2);
  quad(game);
  assert.equal(game.score, 800 + (1200 + 50) * 2);
  assert.equal(game.level, 3);
});

test('non-clears reset combo while preserving B2B; ordinary clears break B2B', () => {
  const game = start();
  quad(game);
  game.active = { type: 'O', rot: 0, x: 3, y: 38 };
  game.hardDrop();
  assert.equal(game.combo, -1);
  assert.equal(game.b2b, 0);
  const before = game.score;
  quad(game);
  assert.equal(game.score - before, 1200 * 2);
  game.board = Array.from({ length: 40 }, () => Array(10).fill(null));
  game.board[39] = Array.from({ length: 10 }, (_, x) => x >= 3 && x <= 6 ? null : 'J');
  game.board[38][0] = 'J';
  game.active = { type: 'I', rot: 0, x: 3, y: 38 };
  game.hardDrop();
  assert.equal(game.b2b, -1);
});

test('all clears add the bonus and drop points are never multiplied by level', () => {
  const game = start();
  quad(game, true);
  assert.equal(game.score, 800 + 3500);
  assert.equal(game.stats.allClears, 1);
  const hard = start();
  hard.lines = 99;
  const distance = hard.ghostY() - hard.active.y;
  hard.hardDrop();
  assert.equal(hard.score, 2 * distance);
  const soft = start();
  soft.press('soft');
  soft.update(500);
  assert.equal(soft.score, 3);
  assert.equal(soft.active.y, 23);
  const instant = start();
  instant.settings.sdf = Infinity;
  const instantDistance = instant.ghostY() - instant.active.y;
  instant.press('soft'); instant.update(0);
  assert.equal(instant.score, instantDistance);
  assert.equal(instant.pieces, 0);
  instant.update(100);
  assert.equal(instant.score, instantDistance); // resting never farms drop points
});

test('a real corner T-spin is detected and scored, and hold resets spin history', () => {
  const game = start();
  game.active = { type: 'T', rot: 0, x: 3, y: 37 };
  // Final rotation 2: front corners are at the floor; one rear corner is filled.
  game.board[37][3] = 'J';
  game.board[39][3] = 'J';
  game.board[39][5] = 'J';
  game.rotate(2);
  assert.equal(game.active.rot, 2);
  game.hardDrop();
  assert.equal(game.stats.tspins, 1);
  assert.equal(game.score, 400);
  const held = start();
  held.rotate(1);
  held.queue[0] = 'T';
  held.holdPiece();
  held.board[18][3] = 'J';
  held.board[18][5] = 'J';
  held.board[20][3] = 'J';
  held.update(500); // grounded above these blocks
  assert.equal(held.stats.tspins, 0);
});

test('real T-spin minis and doubles award their spin scores instead of ordinary clear scores', () => {
  for (const [kind, expected] of [['mini', 200], ['full', 1200]]) {
    const game = start();
    game.active = { type: 'T', rot: 3, x: 3, y: 37 };
    game.board[38] = Array.from({ length: 10 }, (_, x) => x >= 3 && x <= 5 ? null : 'J');
    game.board[39][3] = 'J';
    game.board[39][5] = 'J';
    if (kind === 'full') game.board[37] = Array.from({ length: 10 }, (_, x) => x === 4 ? null : 'J');
    else game.board[37][3] = 'J';
    game.rotate(1);
    assert.equal(game.active.rot, 0);
    game.hardDrop();
    assert.equal(game.score, expected);
    assert.equal(game.lines, kind === 'full' ? 2 : 1);
    assert.equal(game.b2b, 0);
  }
});

test('Blitz submission validation allows bonuses and requires the new ruleset', () => {
  const run = { mode: 'blitz', ruleset: BLITZ_RULESET, value: 200000, score: 200000, lines: 40,
    pieces: 120, inputs: 400, elapsed: 120000 };
  assert.ok(parseSubmission(run));
  assert.ok(parseSubmission({ ...run, lines: 0, pieces: 1, score: 30, value: 30 }));
  for (const patch of [{ ruleset: undefined }, { ruleset: 1 }, { elapsed: 119000 }, { lines: 481 },
    { pieces: 1, lines: 0, value: 100000, score: 100000 }]) {
    assert.equal(parseSubmission({ ...run, ...patch }), null);
  }
});

test('new local Blitz bests do not load or overwrite old records', () => {
  const data = new Map([['tj-consulting:blitz-best', '999999'], ['tj-consulting:tetr-record:blitz', JSON.stringify({ value: 999999 })]]);
  globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  assert.equal(loadRecord('blitz'), null);
  saveRecord('blitz', { value: 123, score: 123, lines: 10, pieces: 30, inputs: 90, elapsed: 120000, at: 123456 });
  assert.equal(loadRecord('blitz').value, 123);
  assert.equal(data.get('tj-consulting:blitz-best'), '999999');
});

test('new Blitz leaderboard writes and reads use versioned keys, preserving the old board', async () => {
  process.env.KV_REST_API_URL = 'https://redis.invalid';
  process.env.KV_REST_API_TOKEN = 'test';
  const commands = [];
  globalThis.fetch = async (url, init) => {
    const batch = JSON.parse(init.body);
    commands.push(...batch);
    return Response.json(batch.map(command => ({ result: command[0] === 'ZCARD' ? 0 : command[0] === 'ZRANGE' ? [] : null })));
  };
  await submitRun({ id: 'test', username: 'test', name: 'Test', expiresAt: Date.now() + 1000 },
    { mode: 'blitz', ruleset: BLITZ_RULESET, value: 1000, score: 1000, lines: 4, pieces: 10, inputs: 30, elapsed: 120000 });
  await readBoard('blitz', null);
  assert.ok(commands.some(command => command[0] === 'ZADD'));
  assert.ok(commands.every(command => command[1] === `tetr:lb:blitz:v${BLITZ_RULESET}` || command[1] === `tetr:run:blitz:v${BLITZ_RULESET}`));
});
