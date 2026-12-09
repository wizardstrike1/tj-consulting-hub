'use client';

import { useEffect, useRef } from 'react';
import { SprintGame } from './engine';
import type { ModeInfo } from './modes';
import { drawGame, HEIGHT, WIDTH, type Fonts } from './render';
import { actionFor, keyLabel, SDF_INSTANT, type SprintSettings } from './settings';

const FINISH_HOLD_MS = 1100; // let the finish stamp land before the results screen

export default function GameView({ mode, settings, fonts, onFinish, onQuit, onRetry }: {
  mode: ModeInfo;
  settings: SprintSettings;
  fonts: Fonts;
  onFinish: (game: SprintGame) => void;
  onQuit: () => void;
  onRetry: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const callbacks = useRef({ onFinish, onQuit, onRetry });
  callbacks.current = { onFinish, onQuit, onRetry };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(WIDTH * dpr);
    canvas.height = Math.round(HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const game = new SprintGame({
      das: settings.das, arr: settings.arr, sdf: settings.sdf >= SDF_INSTANT ? Infinity : settings.sdf
    }, mode.id);
    let finishedAt: number | null = null;
    let last = performance.now();
    let frame = requestAnimationFrame(function loop(now) {
      game.update(Math.min(now - last, 100));
      last = now;
      drawGame(ctx, game, settings, mode, fonts, now);
      if (game.finished) {
        finishedAt ??= now;
        if (now - finishedAt >= FINISH_HOLD_MS) { callbacks.current.onFinish(game); return; }
      }
      frame = requestAnimationFrame(loop);
    });

    // Capture phase so the page never scrolls or reacts to game keys.
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.preventDefault(); callbacks.current.onQuit(); return; }
      const action = actionFor(settings.bindings, e.code);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      switch (action) {
        case 'reset': callbacks.current.onRetry(); break;
        case 'left': case 'right': case 'soft': game.press(action); break;
        case 'hard': game.hardDrop(); break;
        case 'cw': game.rotate(1); break;
        case 'ccw': game.rotate(3); break;
        case 'flip': game.rotate(2); break;
        case 'hold': game.holdPiece(); break;
      }
    };
    const up = (e: KeyboardEvent) => {
      const action = actionFor(settings.bindings, e.code);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (action === 'left' || action === 'right' || action === 'soft') game.release(action);
    };
    const release = () => game.releaseAll();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', release);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', release);
    };
  }, [mode, settings, fonts]);

  const retryKey = keyLabel(settings.bindings.reset[0] || settings.bindings.reset[1]);

  return (
    <div className="tetr-enter flex w-full flex-col items-center gap-4">
      <div className="flex w-full max-w-[740px] items-end justify-between gap-4">
        <div className="tetr-slant-tag" style={{ background: mode.color, color: mode.ink }}>
          <span className="tetr-display text-3xl leading-none">{mode.name}</span>
        </div>
        <div className="tetr-body flex gap-4 text-xs font-extrabold uppercase tracking-[0.2em] text-white/70">
          <span><kbd className="tetr-kbd">{retryKey}</kbd> retry</span>
          <span><kbd className="tetr-kbd">Esc</kbd> menu</span>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        aria-label={`${mode.name} playfield`}
        className="block"
        style={{
          width: `min(${WIDTH}px, calc(100vw - 32px), calc((100vh - 170px) * ${(WIDTH / HEIGHT).toFixed(4)}))`,
          aspectRatio: `${WIDTH} / ${HEIGHT}`
        }}
      />
    </div>
  );
}
