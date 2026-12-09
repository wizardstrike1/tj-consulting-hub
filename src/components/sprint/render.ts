// Canvas drawing for the playfield: hold, board, queue, live stats and callouts.
import {
  BLITZ_DURATION_MS, COLS, COUNTDOWN_MS, FIELD_TOP, LINE_GOAL, PieceType, ROWS, SHAPES, SprintGame, VISIBLE_ROWS
} from './engine';
import type { ModeInfo } from './modes';
import { formatTime, type SprintSettings } from './settings';

export const CELL = 30;
const OVERHANG = 2;
const SIDE = 190;
const GAP = 26;
const BOARD_X = SIDE + GAP;
const BOARD_Y = OVERHANG * CELL + 10;
const BOARD_W = COLS * CELL;
const BOARD_H = VISIBLE_ROWS * CELL;
const NEXT_X = BOARD_X + BOARD_W + GAP;
export const WIDTH = NEXT_X + SIDE;
export const HEIGHT = BOARD_Y + BOARD_H + 22;

const INK = '#0b0b0b';
export const PIECE_COLORS: Record<PieceType, string> = {
  I: '#2ee6ff',
  O: '#ffe02e',
  T: '#b45cff',
  S: '#3dff8b',
  Z: '#ff2d55',
  J: '#3d6bff',
  L: '#ff8a1f'
};

export type Fonts = { display: string; body: string };

// Parallelogram slanting right-to-left, the house shape for tags and panels.
function slant(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x + s, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - s, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function block(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
  // Comic-style shading: a bright nick in one corner, a dark edge opposite.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(x + 3, y + 3);
  ctx.lineTo(x + size * 0.45, y + 3);
  ctx.lineTo(x + 3, y + size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x + 1, y + size - 5, size - 2, 4);
  ctx.fillRect(x + size - 5, y + 1, 4, size - 2);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, size - 2, size - 2);
  ctx.globalAlpha = 1;
}

function ghostBlock(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = color;
  ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 3, y + 3, CELL - 6, CELL - 6);
  ctx.globalAlpha = 1;
}

function miniPiece(ctx: CanvasRenderingContext2D, type: PieceType, cx: number, cy: number, size: number, color: string) {
  const cells = SHAPES[type][0];
  const minX = Math.min(...cells.map(([x]) => x)), maxX = Math.max(...cells.map(([x]) => x));
  const minY = Math.min(...cells.map(([, y]) => y)), maxY = Math.max(...cells.map(([, y]) => y));
  const w = (maxX - minX + 1) * size, h = (maxY - minY + 1) * size;
  for (const [x, y] of cells) block(ctx, cx - w / 2 + (x - minX) * size, cy - h / 2 + (y - minY) * size, size, color);
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, accent: string) {
  ctx.fillStyle = accent;
  ctx.fillRect(x + 8, y + 8, w, h);
  ctx.fillStyle = INK;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
}

function tag(ctx: CanvasRenderingContext2D, fonts: Fonts, text: string, x: number, y: number, mode: ModeInfo, align: 'left' | 'right') {
  ctx.font = `26px ${fonts.display}`;
  const w = ctx.measureText(text).width + 34;
  const left = align === 'left' ? x : x - w;
  slant(ctx, left, y, w, 34, 10);
  ctx.fillStyle = mode.color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = mode.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + w / 2, y + 18);
  ctx.textBaseline = 'alphabetic';
}

// Big outlined text with a hard drop shadow.
function shout(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fonts: Fonts, fill: string, align: CanvasTextAlign = 'center') {
  ctx.font = `${size}px ${fonts.display}`;
  ctx.textAlign = align;
  ctx.lineJoin = 'round';
  ctx.fillStyle = INK;
  ctx.fillText(text, x + size * 0.07, y + size * 0.07);
  ctx.lineWidth = Math.max(4, size * 0.09);
  ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

type Stat = { label: string; value: string; primary?: boolean };

function liveStats(game: SprintGame): Stat[] {
  const seconds = game.elapsed / 1000;
  const pps = seconds > 0 ? (game.pieces / seconds).toFixed(2) : '0.00';
  switch (game.mode) {
    case 'sprint':
      return [
        { label: 'LINES', value: `${game.lines}/${LINE_GOAL}` },
        { label: 'PPS', value: pps },
        { label: 'TIME', value: formatTime(game.elapsed), primary: true }
      ];
    case 'blitz':
      return [
        { label: 'TIME LEFT', value: formatTime(BLITZ_DURATION_MS - game.elapsed) },
        { label: 'LINES', value: String(game.lines) },
        { label: 'LEVEL', value: String(game.level) },
        { label: 'SCORE', value: game.score.toLocaleString('en-US'), primary: true }
      ];
    case 'classic':
      return [
        { label: 'LEVEL', value: String(game.level) },
        { label: 'LINES', value: String(game.lines) },
        { label: 'TIME', value: formatTime(game.elapsed) },
        { label: 'SCORE', value: game.score.toLocaleString('en-US'), primary: true }
      ];
    default:
      return [
        { label: 'TIME', value: formatTime(game.elapsed) },
        { label: 'PPS', value: pps },
        { label: 'LINES', value: String(game.lines), primary: true }
      ];
  }
}

export function drawGame(ctx: CanvasRenderingContext2D, game: SprintGame, settings: SprintSettings, mode: ModeInfo, fonts: Fonts, now: number) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const lost = game.status === 'lost';

  // Danger when the stack reaches the top quarter of the field.
  const danger = !game.finished && game.board.slice(FIELD_TOP, FIELD_TOP + 5).some((row) => row.some(Boolean));
  const pulse = danger ? 0.5 + 0.5 * Math.sin(now / 90) : 0;

  // Field: coloured hard shadow, black well, white frame.
  ctx.fillStyle = danger ? `rgba(255,45,85,${0.6 + 0.4 * pulse})` : mode.color;
  ctx.fillRect(BOARD_X + 12, BOARD_Y + 12, BOARD_W, BOARD_H);
  ctx.fillStyle = '#101012';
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

  const screenY = (row: number) => BOARD_Y + (row - FIELD_TOP) * CELL;
  for (let row = FIELD_TOP - OVERHANG; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const cell = game.board[row][col];
      if (cell) block(ctx, BOARD_X + col * CELL, screenY(row), CELL, lost ? '#4a4a52' : PIECE_COLORS[cell]);
    }
  }

  const active = game.active;
  if (active && game.status === 'playing') {
    if (settings.ghost) {
      for (const [x, y] of game.cells({ ...active, y: game.ghostY() })) {
        if (y >= FIELD_TOP - OVERHANG) ghostBlock(ctx, BOARD_X + x * CELL, screenY(y), PIECE_COLORS[active.type]);
      }
    }
    for (const [x, y] of game.cells(active)) {
      if (y >= FIELD_TOP - OVERHANG) block(ctx, BOARD_X + x * CELL, screenY(y), CELL, PIECE_COLORS[active.type]);
    }
  }

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(BOARD_X - 2, BOARD_Y - 4);
  ctx.lineTo(BOARD_X - 2, BOARD_Y + BOARD_H + 2);
  ctx.lineTo(BOARD_X + BOARD_W + 2, BOARD_Y + BOARD_H + 2);
  ctx.lineTo(BOARD_X + BOARD_W + 2, BOARD_Y - 4);
  ctx.stroke();

  // Hold
  panel(ctx, 0, BOARD_Y + 22, SIDE, 108, mode.color);
  tag(ctx, fonts, 'HOLD', SIDE - 6, BOARD_Y, mode, 'right');
  if (game.hold) {
    miniPiece(ctx, game.hold, SIDE / 2, BOARD_Y + 22 + 58, 24, game.holdUsed ? '#4a4a52' : PIECE_COLORS[game.hold]);
  }

  // Next queue
  const slot = 78;
  panel(ctx, NEXT_X, BOARD_Y + 22, SIDE, slot * game.previews.length + 22, mode.color);
  tag(ctx, fonts, 'NEXT', NEXT_X + 6, BOARD_Y, mode, 'left');
  game.previews.forEach((type, i) => {
    const size = i === 0 ? 26 : 22;
    miniPiece(ctx, type, NEXT_X + SIDE / 2, BOARD_Y + 22 + 14 + slot * (i + 0.5), size, PIECE_COLORS[type]);
  });

  // Live stats, stacked up from the bottom-left.
  let y = BOARD_Y + BOARD_H;
  for (const stat of [...liveStats(game)].reverse()) {
    if (stat.primary) {
      shout(ctx, stat.value, SIDE, y, 50, fonts, mode.color, 'right');
      y -= 58;
    } else {
      ctx.font = `30px ${fonts.display}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(stat.value, SIDE, y);
      y -= 34;
    }
    ctx.font = `800 12px ${fonts.body}`;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.textAlign = 'right';
    ctx.fillText(stat.label, SIDE, y);
    y -= 22;
  }

  // Line-clear callout: pops in, holds, fades.
  const clear = game.lastClear;
  const age = clear ? game.elapsed - clear.at : Infinity;
  if (clear && age < 1600 && !game.finished) {
    const t = Math.min(1, age / 140);
    const scale = 0.6 + 0.4 * (1 - Math.pow(1 - t, 3));
    const alpha = age > 1200 ? 1 - (age - 1200) / 400 : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(SIDE / 2, BOARD_Y + 230);
    ctx.rotate(-0.07);
    ctx.scale(scale, scale);
    ctx.font = `${clear.big ? 34 : 28}px ${fonts.display}`;
    const w = Math.min(SIDE + 20, ctx.measureText(clear.label).width + 34);
    slant(ctx, -w / 2, -24, w, 46, 12);
    ctx.fillStyle = clear.big ? mode.color : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clear.label, 0, 0, SIDE);
    ctx.textBaseline = 'alphabetic';
    if (clear.detail) {
      ctx.font = `800 14px ${fonts.body}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(clear.detail, 0, 44);
    }
    ctx.restore();
  }

  // Countdown and finish stamps over the field.
  const cx = BOARD_X + BOARD_W / 2, cy = BOARD_Y + BOARD_H / 2;
  if (game.status === 'countdown') {
    const step = Math.max(1, Math.ceil(game.countdown / (COUNTDOWN_MS / 3)));
    const within = 1 - ((game.countdown % (COUNTDOWN_MS / 3)) / (COUNTDOWN_MS / 3));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.08);
    ctx.scale(1.25 - 0.25 * Math.min(1, within * 3), 1.25 - 0.25 * Math.min(1, within * 3));
    shout(ctx, String(step), 0, 50, 170, fonts, mode.color);
    ctx.restore();
  } else if (game.finished) {
    ctx.fillStyle = 'rgba(11,11,11,0.55)';
    ctx.fillRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
    const text = game.status === 'won' ? 'CLEAR!' : game.status === 'timeup' ? 'TIME UP!' : 'GAME OVER';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.12);
    slant(ctx, -BOARD_W / 2 - 30, -50, BOARD_W + 60, 92, 22);
    ctx.fillStyle = game.status === 'lost' && game.mode !== 'classic' && game.mode !== 'zen' ? '#ffffff' : mode.color;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.font = `72px ${fonts.display}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.fillText(text, 0, 26, BOARD_W + 20);
    ctx.restore();
  }
}
