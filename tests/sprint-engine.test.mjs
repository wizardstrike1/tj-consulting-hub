import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const engineSource = await readFile(new URL('../src/components/sprint/engine.ts', import.meta.url), 'utf8');
const engineJs = ts.transpileModule(engineSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText;
const { BLITZ_DURATION_MS, COUNTDOWN_MS, LEVEL_GRAVITY_GROWTH, MAX_GRAVITY_MULTIPLIER, SprintGame } = await import(
  `data:text/javascript;base64,${Buffer.from(engineJs).toString('base64')}`
);

const settings = { das: 167, arr: 33, sdf: 6 };

async function moduleUrl(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;
}

const settingsUrl = await moduleUrl('../src/components/sprint/settings.ts');
const { DEFAULT_SETTINGS } = await import(settingsUrl);
const inputSource = await readFile(new URL('../src/components/sprint/input.ts', import.meta.url), 'utf8');
const inputJs = ts.transpileModule(inputSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText.replace("'./settings'", JSON.stringify(settingsUrl));
const { SprintInput } = await import(`data:text/javascript;base64,${Buffer.from(inputJs).toString('base64')}`);

function start(mode = 'classic') {
  const game = new SprintGame(settings, mode);
  game.update(COUNTDOWN_MS);
  game.active = { type: 'T', rot: 0, x: 3, y: 20 };
  return game;
}

test('movement, soft drop and rotation work while other keys remain held', () => {
  const game = start();
  game.settings = { ...settings, arr: 200 };
  const input = new SprintInput(game);
  const bindings = DEFAULT_SETTINGS.bindings;
  input.keyDown('ArrowLeft', bindings);
  input.keyDown('ArrowDown', bindings);
  input.keyDown('KeyX', bindings);
  assert.equal(game.active.rot, 1);
  game.update(200);
  assert.ok(game.active.x < 2);
  assert.ok(game.active.y > 20);
  input.keyUp('KeyX');
  input.keyUp('ArrowDown');
  const x = game.active.x;
  game.update(200);
  assert.ok(game.active.x < x);
});

test('alternate bindings remain held until their last physical key is released', () => {
  for (const action of ['left', 'soft']) {
    const game = start();
    const input = new SprintInput(game);
    const bindings = { ...DEFAULT_SETTINGS.bindings, [action]: ['KeyQ', 'KeyW'] };
    input.keyDown('KeyQ', bindings);
    input.keyDown('KeyW', bindings);
    input.keyUp('KeyQ');
    game.update(200);
    if (action === 'left') assert.ok(game.active.x < 2);
    else assert.equal(game.active.y, 21);
    input.keyUp('KeyW');
    const x = game.active.x;
    const y = game.active.y;
    game.update(200);
    assert.equal(game.active.x, x);
    assert.equal(game.active.y, y);
  }
});

test('last pressed direction wins, then releasing it resumes the held direction', () => {
  const game = start();
  const input = new SprintInput(game);
  input.keyDown('ArrowLeft', DEFAULT_SETTINGS.bindings);
  input.keyDown('ArrowRight', DEFAULT_SETTINGS.bindings);
  game.update(200);
  assert.ok(game.active.x > 3);
  input.keyUp('ArrowRight');
  const x = game.active.x;
  game.update(200);
  assert.ok(game.active.x < x);
});

test('duplicate keydowns fire once and releasing all keys clears movement', () => {
  const game = start();
  const input = new SprintInput(game);
  const bindings = DEFAULT_SETTINGS.bindings;
  input.keyDown('KeyX', bindings);
  input.keyDown('KeyX', bindings);
  assert.equal(game.active.rot, 1);
  input.keyUp('KeyX');
  input.keyDown('KeyX', bindings);
  assert.equal(game.active.rot, 2);
  input.keyDown('ArrowLeft', bindings);
  input.keyDown('ArrowDown', bindings);
  input.releaseAll();
  const x = game.active.x;
  game.update(200);
  assert.equal(game.active.x, x);
  assert.equal(game.active.y, 20);
  input.keyDown('ArrowLeft', bindings);
  assert.equal(game.active.x, x - 1);
});

test('seven physical bindings can be tracked together and released independently', () => {
  const game = start();
  const input = new SprintInput(game);
  const keys = ['ArrowLeft', 'ArrowDown', 'KeyX', 'KeyZ', 'KeyA', 'KeyC', 'ShiftLeft'];
  for (const key of keys) input.keyDown(key, DEFAULT_SETTINGS.bindings);
  assert.equal(input.debugState().length, 7);
  assert.deepEqual(game.debugState().held, { left: true, right: false, soft: true });
  for (const key of [...keys].reverse()) input.keyUp(key);
  assert.equal(input.debugState().length, 0);
  assert.deepEqual(game.debugState().held, { left: false, right: false, soft: false });
});

test('refocus repeat recovers movement but never repeats one-shot actions', () => {
  const game = start();
  const input = new SprintInput(game);
  input.keyDown('ArrowLeft', DEFAULT_SETTINGS.bindings);
  input.releaseAll();
  input.keyDown('ArrowLeft', DEFAULT_SETTINGS.bindings, true);
  assert.equal(game.debugState().held.left, true);
  const rotation = game.active.rot;
  assert.equal(input.keyDown('KeyX', DEFAULT_SETTINGS.bindings, true), null);
  assert.equal(game.active.rot, rotation);
  const x = game.active.x;
  input.keyDown('ArrowLeft', DEFAULT_SETTINGS.bindings, true);
  assert.equal(game.active.x, x);
  const debug = game.debugState();
  debug.held.left = false;
  debug.active.x = 999;
  assert.equal(game.debugState().held.left, true);
  assert.equal(game.active.x, x);
});

test('Classic and Blitz gravity scale per level up to the speed cap', () => {
  assert.equal(LEVEL_GRAVITY_GROWTH, 1.5);
  assert.equal(MAX_GRAVITY_MULTIPLIER, 60);
  for (const mode of ['classic', 'blitz']) {
    for (const level of [1, 2, 5, 10, 100]) {
      const game = start(mode);
      game.lines = (level - 1) * 10;
      // A short interval measures gravity without reaching the floor.
      game.update(250);
      const rate = 1.2 * Math.min(MAX_GRAVITY_MULTIPLIER, LEVEL_GRAVITY_GROWTH ** (level - 1));
      assert.equal(game.active.y - 20, Math.floor((250 / 1000) * rate));
    }
  }
});

test('a direction held through the countdown charges DAS for the first piece', () => {
  const game = new SprintGame({ das: 167, arr: 0, sdf: 6 }, 'sprint');
  game.press('left');
  game.update(COUNTDOWN_MS);
  game.update(0);
  assert.equal(game.status, 'playing');
  assert.equal(Math.min(...game.cells(game.active).map(([x]) => x)), 0);
  assert.equal(game.inputs, 0);
});

test('Sprint and Zen keep their fixed gravity at higher levels', () => {
  for (const mode of ['sprint', 'zen']) {
    const game = start(mode);
    game.lines = 90;
    game.update(1000);
    assert.equal(game.active.y, 21);
  }
});

test('Blitz ends exactly at two minutes and records the time limit', () => {
  const game = new SprintGame(settings, 'blitz');
  game.update(COUNTDOWN_MS);
  game.update(BLITZ_DURATION_MS + 500);
  assert.equal(game.status, 'timeup');
  assert.equal(game.elapsed, BLITZ_DURATION_MS);
  assert.equal(game.finished, true);
});

test('classic mode scores cleared lines and does not use the 40-line finish', () => {
  const game = new SprintGame(settings, 'classic');
  game.update(COUNTDOWN_MS);
  game.board[39] = Array.from({ length: 10 }, (_, x) => x >= 3 && x <= 6 ? null : 'I');
  game.active = { type: 'I', rot: 0, x: 3, y: 38 };
  game.hardDrop();
  assert.equal(game.lines, 1);
  assert.equal(game.score, 40);
  game.lines = 40;
  assert.equal(game.status, 'playing');
});
