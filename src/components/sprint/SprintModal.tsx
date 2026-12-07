'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BLITZ_DURATION_MS, COLS, FIELD_TOP, GameMode, LINE_GOAL, PieceType, ROWS, SHAPES, SprintGame, VISIBLE_ROWS, COUNTDOWN_MS
} from './engine';
import {
  Action, ACTIONS, actionFor, DEFAULT_SETTINGS, formatTime, keyLabel, loadBest,
  loadSettings, saveBest, saveSettings, SDF_INSTANT, SprintSettings
} from './settings';

const CELL = 28;
const OVERHANG = 2; // rows drawn above the field so spawning pieces are visible
const SIDE = 5 * CELL;
const GAP = 18;
const BOARD_X = SIDE + GAP;
const BOARD_Y = OVERHANG * CELL;
const BOARD_W = COLS * CELL;
const BOARD_H = VISIBLE_ROWS * CELL;
const WIDTH = SIDE * 2 + GAP * 2 + BOARD_W;
const HEIGHT = BOARD_Y + BOARD_H + 4;
const MODAL_CHROME_HEIGHT = 200;
const BOARD_WIDTH_RATIO = WIDTH / HEIGHT;
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

const COLORS: Record<PieceType, string> = {
  I: '#3fb8ff',
  O: '#ffd23f',
  T: '#c77dff',
  S: '#4ade80',
  Z: '#ff5c7a',
  J: '#4f6bff',
  L: '#ff9a3c'
};

function block(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(x + 1, y + 1, size - 2, Math.max(2, size * 0.14));
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + 1, y + size - 1 - Math.max(2, size * 0.14), size - 2, Math.max(2, size * 0.14));
  ctx.globalAlpha = 1;
}

function miniPiece(ctx: CanvasRenderingContext2D, type: PieceType, cx: number, cy: number, size: number, color: string) {
  const cells = SHAPES[type][0];
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const w = (Math.max(...xs) - Math.min(...xs) + 1) * size;
  const h = (Math.max(...ys) - Math.min(...ys) + 1) * size;
  for (const [x, y] of cells) {
    block(ctx, cx - w / 2 + (x - Math.min(...xs)) * size, cy - h / 2 + (y - Math.min(...ys)) * size, size, color);
  }
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign) {
  ctx.font = `700 12px ${FONT}`;
  ctx.letterSpacing = '2px';
  ctx.textAlign = align;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(text, x, y);
  ctx.letterSpacing = '0px';
}

function draw(ctx: CanvasRenderingContext2D, game: SprintGame, settings: SprintSettings, mode: GameMode, best: number | null, newBest: boolean) {
  ctx.fillStyle = '#0c0c0f';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Field
  ctx.fillStyle = '#16161b';
  ctx.fillRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
  if (settings.grid) {
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < COLS; x++) {
      ctx.moveTo(BOARD_X + x * CELL + 0.5, BOARD_Y);
      ctx.lineTo(BOARD_X + x * CELL + 0.5, BOARD_Y + BOARD_H);
    }
    for (let y = 1; y < VISIBLE_ROWS; y++) {
      ctx.moveTo(BOARD_X, BOARD_Y + y * CELL + 0.5);
      ctx.lineTo(BOARD_X + BOARD_W, BOARD_Y + y * CELL + 0.5);
    }
    ctx.stroke();
  }

  const toScreenY = (row: number) => BOARD_Y + (row - FIELD_TOP) * CELL;
  for (let row = FIELD_TOP - OVERHANG; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const cell = game.board[row][col];
      if (cell) block(ctx, BOARD_X + col * CELL, toScreenY(row), CELL, game.status === 'lost' ? '#55555f' : COLORS[cell]);
    }
  }

  const active = game.active;
  if (active && game.status === 'playing') {
    if (settings.ghost) {
      const ghost = { ...active, y: game.ghostY() };
      for (const [x, y] of game.cells(ghost)) {
        if (y >= FIELD_TOP - OVERHANG) block(ctx, BOARD_X + x * CELL, toScreenY(y), CELL, COLORS[active.type], 0.22);
      }
    }
    for (const [x, y] of game.cells(active)) {
      if (y >= FIELD_TOP - OVERHANG) block(ctx, BOARD_X + x * CELL, toScreenY(y), CELL, COLORS[active.type]);
    }
  }

  // Field border (open at the top, like a well)
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(BOARD_X - 1, BOARD_Y);
  ctx.lineTo(BOARD_X - 1, BOARD_Y + BOARD_H + 1);
  ctx.lineTo(BOARD_X + BOARD_W + 1, BOARD_Y + BOARD_H + 1);
  ctx.lineTo(BOARD_X + BOARD_W + 1, BOARD_Y);
  ctx.stroke();

  // Hold
  ctx.fillStyle = '#16161b';
  ctx.fillRect(0, BOARD_Y + 22, SIDE, 3 * CELL);
  if (game.hold) {
    miniPiece(ctx, game.hold, SIDE / 2, BOARD_Y + 22 + 1.5 * CELL, CELL * 0.8,
      game.holdUsed ? '#55555f' : COLORS[game.hold]);
  }

  // Next queue
  const nextX = BOARD_X + BOARD_W + GAP;
  const slot = CELL * 2.4;
  ctx.fillStyle = '#16161b';
  ctx.fillRect(nextX, BOARD_Y + 22, SIDE, slot * game.previews.length + CELL * 0.4);
  game.previews.forEach((type, i) => {
    miniPiece(ctx, type, nextX + SIDE / 2, BOARD_Y + 22 + CELL * 0.2 + slot * (i + 0.5), CELL * 0.75, COLORS[type]);
  });

  // Timer
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(formatTime(mode === 'blitz' ? BLITZ_DURATION_MS - game.elapsed : game.elapsed), SIDE, BOARD_Y + BOARD_H - 4);
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText(`LINES ${mode === 'sprint' ? `${game.lines}/${LINE_GOAL}` : game.lines}`, SIDE, BOARD_Y + BOARD_H - 44);
  ctx.fillText(`SCORE ${game.score}`, SIDE, BOARD_Y + BOARD_H - 26);

  // Overlays
  const cx = BOARD_X + BOARD_W / 2;
  const cy = BOARD_Y + BOARD_H / 2;
  ctx.textAlign = 'center';
  if (game.status === 'countdown') {
    const step = Math.max(1, Math.ceil(game.countdown / (COUNTDOWN_MS / 3)));
    ctx.font = `800 72px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(step), cx, cy + 24);
  } else if (game.finished) {
    const retry = keyLabel(settings.bindings.reset[0] || settings.bindings.reset[1]);
    ctx.fillStyle = 'rgba(8,8,10,0.72)';
    ctx.fillRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
    ctx.fillStyle = '#ffffff';
    if (game.status === 'won') {
      label(ctx, 'FINISHED', cx, cy - 56, 'center');
      ctx.font = `800 40px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(formatTime(game.elapsed), cx, cy);
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = newBest ? '#ffd23f' : 'rgba(255,255,255,0.7)';
      ctx.fillText(newBest ? 'New personal best!' : `Best ${best ? formatTime(best) : '—'}`, cx, cy + 32);
    } else if (game.status === 'timeup') {
      label(ctx, 'TIME UP', cx, cy - 56, 'center');
      ctx.font = `800 40px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(game.score), cx, cy);
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = newBest ? '#ffd23f' : 'rgba(255,255,255,0.7)';
      ctx.fillText(newBest ? `${game.lines} lines · new best!` : `${game.lines} lines`, cx, cy + 32);
    } else {
      label(ctx, 'TOPPED OUT', cx, cy - 40, 'center');
      ctx.font = `800 32px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(game.score), cx, cy + 6);
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = newBest ? '#ffd23f' : 'rgba(255,255,255,0.7)';
      ctx.fillText(newBest ? `${game.lines} lines · new best!` : `${game.lines} lines`, cx, cy + 32);
    }
    ctx.font = `500 14px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(`Press ${retry} to retry`, cx, cy + 80);
  }
}

type Listening = { action: Action; slot: 0 | 1 } | null;

const linkButton = 'whitespace-nowrap text-sm font-semibold underline underline-offset-4 transition-opacity hover:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4';

export default function SprintModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<GameMode>('sprint');
  const [settings, setSettings] = useState<SprintSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [listening, setListening] = useState<Listening>(null);
  const [runId, setRunId] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<SprintGame | null>(null);
  const settingsRef = useRef(settings);
  const showSettingsRef = useRef(showSettings);
  const listeningRef = useRef(listening);
  const onCloseRef = useRef(onClose);
  settingsRef.current = settings;
  showSettingsRef.current = showSettings;
  listeningRef.current = listening;
  onCloseRef.current = onClose;

  useEffect(() => {
    setSettings(loadSettings());
    setLoaded(true);
    dialogRef.current?.focus();
    // Stop painting the animated site underneath while the game covers it.
    const site = document.querySelector<HTMLElement>('.desktop-site');
    const previous = site?.style.visibility ?? '';
    if (site) site.style.visibility = 'hidden';
    return () => { if (site) site.style.visibility = previous; };
  }, []);

  function update(next: SprintSettings) {
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }

  function refocus(event?: React.MouseEvent<HTMLButtonElement>) {
    event?.currentTarget.blur();
    dialogRef.current?.focus();
  }

  // Game loop: a fresh run whenever the game view is shown or retried.
  useEffect(() => {
    if (!loaded || showSettings) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !ctx) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(WIDTH * dpr);
    canvas.height = Math.round(HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const s = settingsRef.current;
    const game = new SprintGame({ das: s.das, arr: s.arr, sdf: s.sdf >= SDF_INSTANT ? Infinity : s.sdf }, mode);
    gameRef.current = game;
    let best = loadBest(mode);
    let newBest = false;
    let recorded = false;
    let last = performance.now();
    let frame = requestAnimationFrame(function loop(now) {
      game.update(Math.min(now - last, 100));
      last = now;
      if (game.finished && !recorded) {
        recorded = true;
        const value = mode === 'sprint' ? game.elapsed : game.score;
        if (value > 0 && (best === null || (mode === 'sprint' ? value < best : value > best))) {
          best = value;
          newBest = true;
          saveBest(mode, value);
        }
      }
      draw(ctx, game, s, mode, best, newBest);
      frame = requestAnimationFrame(loop);
    });
    const release = () => game.releaseAll();
    window.addEventListener('blur', release);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('blur', release);
      gameRef.current = null;
    };
  }, [loaded, showSettings, runId, mode]);

  // Keyboard: capture phase so the page behind never scrolls or reacts.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const target = listeningRef.current;
      if (target) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code !== 'Escape') {
          const code = e.code === 'Backspace' || e.code === 'Delete' ? '' : e.code;
          const current = settingsRef.current;
          const bindings = { ...current.bindings };
          for (const { id } of ACTIONS) {
            bindings[id] = bindings[id].map((k) => (code && k === code ? '' : k)) as [string, string];
          }
          const pair = [...bindings[target.action]] as [string, string];
          pair[target.slot] = code;
          bindings[target.action] = pair;
          update({ ...current, bindings });
        }
        setListening(null);
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showSettingsRef.current) { setShowSettings(false); requestAnimationFrame(() => dialogRef.current?.focus()); }
        else onCloseRef.current();
        return;
      }
      if (showSettingsRef.current) return;
      const action = actionFor(settingsRef.current.bindings, e.code);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const game = gameRef.current;
      if (action === 'reset') { setRunId((n) => n + 1); return; }
      if (!game) return;
      switch (action) {
        case 'left': case 'right': case 'soft': game.press(action); break;
        case 'hard': game.hardDrop(); break;
        case 'cw': game.rotate(1); break;
        case 'ccw': game.rotate(3); break;
        case 'flip': game.rotate(2); break;
        case 'hold': game.holdPiece(); break;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (listeningRef.current || showSettingsRef.current) return;
      const action = actionFor(settingsRef.current.bindings, e.code);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (action === 'left' || action === 'right' || action === 'soft') gameRef.current?.release(action);
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, []);

  const canvasStyle: React.CSSProperties = {
    width: `min(${WIDTH}px, calc(100vw - 80px), calc(${(BOARD_WIDTH_RATIO * 100).toFixed(2)}vh - ${(BOARD_WIDTH_RATIO * MODAL_CHROME_HEIGHT).toFixed(2)}px))`,
    aspectRatio: `${WIDTH} / ${HEIGHT}`
  };
  const settingsStyle: React.CSSProperties = {
    height: `min(${HEIGHT}px, calc(100vh - 150px))`,
    width: `${WIDTH}px`,
    maxWidth: '100%'
  };
  const modeOptions: { id: GameMode; label: string }[] = [
    { id: 'sprint', label: '40 Lines' },
    { id: 'blitz', label: 'Blitz · 2 min' },
    { id: 'zen', label: 'Zen' },
    { id: 'classic', label: 'Original Tetris' }
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#050507] p-4"
      data-lenis-prevent
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Blocks game"
        tabIndex={-1}
        className="flex max-h-[calc(100vh-2rem)] max-w-full flex-col gap-4 overflow-y-auto rounded-2xl bg-[#0c0c0f] p-6 text-white shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between gap-6">
          <h2 className="text-lg font-semibold tracking-tight">
            {modeOptions.find((option) => option.id === mode)?.label}
          </h2>
          <div className="flex items-center gap-6">
            {!showSettings && (
              <button type="button" className={linkButton} onClick={(e) => { setRunId((n) => n + 1); refocus(e); }}>
                Retry
              </button>
            )}
            <button
              type="button"
              className={linkButton}
              onClick={(e) => { setListening(null); setShowSettings((v) => !v); refocus(e); }}
            >
              {showSettings ? 'Back to game' : 'Settings'}
            </button>
            <button type="button" className={linkButton} onClick={onClose} aria-label="Close game">
              Close
            </button>
          </div>
        </div>

        {showSettings ? (
          <SettingsPanel
            settings={settings}
            listening={listening}
            style={settingsStyle}
            onChange={update}
            onListen={setListening}
          />
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Game mode">
              {modeOptions.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={mode === id}
                  onClick={(event) => {
                    setMode(id);
                    setRunId((n) => n + 1);
                    refocus(event);
                  }}
                  className={`rounded-md border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
                    mode === id ? 'border-white bg-white text-black' : 'border-white/20 hover:border-white/60'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <canvas ref={canvasRef} style={canvasStyle} className="block max-w-full" />
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

function SettingsPanel({ settings, listening, style, onChange, onListen }: {
  settings: SprintSettings;
  listening: Listening;
  style: React.CSSProperties;
  onChange: (next: SprintSettings) => void;
  onListen: (target: Listening) => void;
}) {
  const sliders: { key: 'das' | 'arr' | 'sdf'; name: string; hint: string; min: number; max: number; show: (v: number) => string }[] = [
    { key: 'das', name: 'DAS', hint: 'Delay before a held move starts repeating', min: 0, max: 333, show: (v) => `${v} ms` },
    { key: 'arr', name: 'ARR', hint: 'Time between repeated moves', min: 0, max: 83, show: (v) => (v === 0 ? 'instant' : `${v} ms`) },
    { key: 'sdf', name: 'SDF', hint: 'Soft drop speed multiplier', min: 2, max: SDF_INSTANT, show: (v) => (v >= SDF_INSTANT ? '∞' : `${v}×`) }
  ];

  return (
    <div style={style} className="w-[592px] max-w-full overflow-y-auto pr-2 text-sm" data-lenis-prevent>
      <p className="mb-5 text-white/60">
        Saved in this browser. A new run starts when you go back to the game.
      </p>

      <div className="flex flex-col gap-5">
        {sliders.map(({ key, name, hint, min, max, show }) => (
          <label key={key} className="flex flex-col gap-2">
            <span className="flex items-baseline justify-between gap-4">
              <span><span className="font-semibold">{name}</span> <span className="text-white/50">{hint}</span></span>
              <span className="tabular-nums">{show(settings[key])}</span>
            </span>
            <input
              type="range"
              min={min}
              max={max}
              value={settings[key]}
              onChange={(e) => onChange({ ...settings, [key]: Number(e.target.value) })}
              className="w-full accent-white"
            />
          </label>
        ))}

        <div className="flex gap-8">
          {(['ghost', 'grid'] as const).map((key) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={(e) => onChange({ ...settings, [key]: e.target.checked })}
                className="accent-white"
              />
              {key === 'ghost' ? 'Ghost piece' : 'Grid'}
            </label>
          ))}
        </div>

        <div>
          <h3 className="mb-2 font-semibold">Controls</h3>
          <p className="mb-3 text-white/50">Click a key, then press the new one. Backspace clears it, Esc cancels.</p>
          <div className="flex flex-col divide-y divide-white/10">
            {ACTIONS.map(({ id, label }) => (
              <div key={id} className="flex items-center justify-between gap-4 py-2">
                <span>{label}</span>
                <span className="flex gap-2">
                  {([0, 1] as const).map((slot) => {
                    const active = listening?.action === id && listening.slot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => onListen(active ? null : { action: id, slot })}
                        className={`w-24 rounded-md border px-2 py-1 text-center tabular-nums transition-colors ${active ? 'border-white bg-white text-black' : 'border-white/20 hover:border-white/60'}`}
                      >
                        {active ? 'Press a key' : keyLabel(settings.bindings[id][slot])}
                      </button>
                    );
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => { onListen(null); onChange(DEFAULT_SETTINGS); }}
          className={`${linkButton} self-start`}
        >
          Restore defaults
        </button>
      </div>
    </div>
  );
}
