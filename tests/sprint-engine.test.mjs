import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const engineSource = await readFile(new URL('../src/components/sprint/engine.ts', import.meta.url), 'utf8');
const engineJs = ts.transpileModule(engineSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
}).outputText;
const { BLITZ_DURATION_MS, COUNTDOWN_MS, SprintGame } = await import(
  `data:text/javascript;base64,${Buffer.from(engineJs).toString('base64')}`
);

const settings = { das: 167, arr: 33, sdf: 6 };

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
