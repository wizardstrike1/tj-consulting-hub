// Falling-block 40-line sprint engine. Pure logic, no DOM: the modal feeds it
// input events and a frame delta, then draws whatever state it exposes.
import { blitzClearScore, blitzGravity, blitzLevel, BLITZ_MAX_GRAVITY } from './blitz';

export type PieceType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
export type Cell = PieceType | null;
export type Rotation = 0 | 1 | 2 | 3;
export type GameMode = 'sprint' | 'blitz' | 'zen' | 'classic';
export type Status = 'countdown' | 'playing' | 'won' | 'lost' | 'timeup';

export const COLS = 10;
export const ROWS = 40; // includes a hidden buffer above the visible field
export const VISIBLE_ROWS = 20;
export const FIELD_TOP = ROWS - VISIBLE_ROWS; // first visible row (y grows downward)
export const SPAWN_Y = FIELD_TOP - 2;
export const LINE_GOAL = 40;
export const BLITZ_DURATION_MS = 120_000;
export const PREVIEWS = 5;
export const COUNTDOWN_MS = 1500;

const GRAVITY = 1.2; // cells per second
// Classic gravity multiplies by this each level (every 10 lines), up to the cap.
export const LEVEL_GRAVITY_GROWTH = 1.5;
export const MAX_GRAVITY_MULTIPLIER = 60; // 72 rows/s: the whole field in under a third of a second
const LOCK_DELAY = 500;
const MAX_LOCK_RESETS = 15;

export type Settings = {
  das: number; // ms before auto-repeat starts
  arr: number; // ms between auto-repeat moves (0 = instant)
  sdf: number; // soft drop multiplier, Infinity = instant
};

const BASE: Record<PieceType, [number, number][]> = {
  I: [[0, 1], [1, 1], [2, 1], [3, 1]],
  O: [[1, 0], [2, 0], [1, 1], [2, 1]],
  T: [[1, 0], [0, 1], [1, 1], [2, 1]],
  S: [[1, 0], [2, 0], [0, 1], [1, 1]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  J: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L: [[2, 0], [0, 1], [1, 1], [2, 1]]
};

export const PIECES: PieceType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

// SHAPES[type][rotation] -> cell offsets inside the piece's bounding box.
export const SHAPES = Object.fromEntries(PIECES.map((type) => {
  const size = type === 'I' ? 4 : 3;
  const states: [number, number][][] = [BASE[type]];
  for (let r = 1; r < 4; r++) {
    states.push(type === 'O' ? BASE.O
      : states[r - 1].map(([x, y]) => [size - 1 - y, x] as [number, number]));
  }
  return [type, states];
})) as Record<PieceType, [number, number][][]>;

// SRS kick data, written y-up as published and flipped when applied.
const KICKS_JLSTZ: Record<string, [number, number][]> = {
  '01': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '10': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '12': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '21': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '23': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '32': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '30': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '03': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]
};
const KICKS_I: Record<string, [number, number][]> = {
  '01': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '10': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '12': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  '21': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '23': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  '32': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  '30': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '03': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]
};
const KICKS_180: Record<string, [number, number][]> = {
  '02': [[0, 0], [0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0]],
  '20': [[0, 0], [0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0]],
  '13': [[0, 0], [1, 0], [1, 2], [1, 1], [0, 2], [0, 1]],
  '31': [[0, 0], [-1, 0], [-1, 2], [-1, 1], [0, 2], [0, 1]]
};

export type Active = { type: PieceType; rot: Rotation; x: number; y: number };

// One line-clear (or T-spin) event, used for on-screen callouts.
export type ClearEvent = { label: string; detail: string; at: number; big: boolean };

export type RunStats = {
  holds: number;
  clears: [number, number, number, number]; // singles, doubles, triples, quads
  tspins: number;
  tspinMinis: number;
  allClears: number;
  maxCombo: number;
  maxB2B: number;
};

// T-piece corners in its 3x3 box, and which two face the flat side for each rotation.
const T_CORNERS: [number, number][] = [[0, 0], [2, 0], [2, 2], [0, 2]];
const T_FRONT: Record<Rotation, [number, number]> = { 0: [0, 1], 1: [1, 2], 2: [2, 3], 3: [3, 0] };
const CLEAR_NAMES = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'QUAD'];

function shuffledBag(): PieceType[] {
  const bag = [...PIECES];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export class SprintGame {
  board: Cell[][] = Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(null));
  queue: PieceType[] = [];
  active: Active | null = null;
  hold: PieceType | null = null;
  holdUsed = false;
  status: Status = 'countdown';
  countdown = COUNTDOWN_MS;
  elapsed = 0;
  lines = 0;
  score = 0;
  pieces = 0;
  inputs = 0;
  stats: RunStats = { holds: 0, clears: [0, 0, 0, 0], tspins: 0, tspinMinis: 0, allClears: 0, maxCombo: 0, maxB2B: 0 };
  lastClear: ClearEvent | null = null;
  combo = -1;
  b2b = -1;

  private lastRotate = false;
  private lastKick = 0;
  private lastTurn: 1 | 2 | 3 = 1;
  private held = { left: false, right: false, soft: false };
  private dir: -1 | 0 | 1 = 0;
  private dasTimer = 0;
  private arrTimer = 0;
  private gravityAcc = 0;
  private lockTimer = 0;
  private lockResets = 0;
  private lowestY = 0;

  constructor(public settings: Settings, public mode: GameMode = 'sprint') {
    this.fillQueue();
  }

  get previews() { return this.queue.slice(0, PREVIEWS); }
  get finished() { return this.status === 'won' || this.status === 'lost' || this.status === 'timeup'; }
  get level() { return this.mode === 'blitz' ? blitzLevel(this.lines) : Math.floor(this.lines / 10) + 1; }
  get gravity() {
    return this.mode === 'blitz' ? blitzGravity(this.level) : GRAVITY * (this.mode === 'classic'
      ? Math.min(MAX_GRAVITY_MULTIPLIER, Math.pow(LEVEL_GRAVITY_GROWTH, this.level - 1)) : 1);
  }

  // Copies only: diagnostic UI cannot mutate held keys or simulation timers.
  debugState() {
    return { status: this.status, held: { ...this.held }, direction: this.dir,
      dasMs: Math.round(this.dasTimer), arrMs: Math.round(this.arrTimer),
      active: this.active ? { ...this.active } : null, inputs: this.inputs };
  }

  private fillQueue() {
    while (this.queue.length <= PREVIEWS + 1) this.queue.push(...shuffledBag());
  }

  cells(piece: Active) {
    return SHAPES[piece.type][piece.rot].map(([cx, cy]) => [piece.x + cx, piece.y + cy]);
  }

  fits(piece: Active) {
    return this.cells(piece).every(([x, y]) =>
      x >= 0 && x < COLS && y >= 0 && y < ROWS && !this.board[y][x]);
  }

  ghostY() {
    if (!this.active) return 0;
    let y = this.active.y;
    while (this.fits({ ...this.active, y: y + 1 })) y++;
    return y;
  }

  private grounded() {
    return !!this.active && !this.fits({ ...this.active, y: this.active.y + 1 });
  }

  private spawn(type: PieceType) {
    const piece: Active = { type, rot: 0, x: 3, y: SPAWN_Y };
    if (!this.fits(piece)) {
      piece.y -= 1;
      if (!this.fits(piece)) { this.active = piece; this.end('lost'); return; }
    }
    this.active = piece;
    this.lastRotate = false;
    this.lastKick = 0;
    this.gravityAcc = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.lowestY = piece.y;
  }

  private next() {
    const type = this.queue.shift()!;
    this.fillQueue();
    this.spawn(type);
  }

  private end(status: 'won' | 'lost' | 'timeup') {
    this.status = status;
    this.held = { left: false, right: false, soft: false };
    this.dir = 0;
  }

  // Successful moves/rotations on the ground buy more lock time, up to a cap.
  private afterShift() {
    if (!this.active) return;
    if (this.active.y > this.lowestY) {
      this.lowestY = this.active.y;
      this.lockResets = 0;
    }
    if (this.grounded() && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimer = 0;
      this.lockResets++;
    }
  }

  private shift(dx: number) {
    if (!this.active || this.status !== 'playing') return false;
    const moved = { ...this.active, x: this.active.x + dx };
    if (!this.fits(moved)) return false;
    this.active = moved;
    this.lastRotate = false;
    this.afterShift();
    return true;
  }

  rotate(turn: 1 | 2 | 3) {
    if (this.status !== 'playing' || !this.active) return;
    this.inputs++;
    const from = this.active.rot;
    const to = ((from + turn) % 4) as Rotation;
    const key = `${from}${to}`;
    const table = turn === 2 ? KICKS_180 : this.active.type === 'I' ? KICKS_I : KICKS_JLSTZ;
    const kicks = this.active.type === 'O' ? [[0, 0]] : table[key];
    for (const [index, [kx, ky]] of kicks.entries()) {
      const rotated = { ...this.active, rot: to, x: this.active.x + kx, y: this.active.y - ky };
      if (this.fits(rotated)) {
        this.active = rotated;
        this.lastRotate = true;
        this.lastKick = index;
        this.lastTurn = turn;
        this.afterShift();
        return;
      }
    }
  }

  press(action: 'left' | 'right' | 'soft') {
    if (this.finished) return;
    this.held[action] = true;
    if (action === 'soft') return;
    if (this.status === 'playing') this.inputs++;
    this.dir = action === 'left' ? -1 : 1;
    this.dasTimer = 0;
    this.arrTimer = 0;
    this.shift(this.dir);
  }

  release(action: 'left' | 'right' | 'soft') {
    this.held[action] = false;
    if (action === 'soft') return;
    const other = action === 'left' ? 'right' : 'left';
    if ((action === 'left' && this.dir === -1) || (action === 'right' && this.dir === 1)) {
      if (this.held[other]) {
        this.dir = other === 'left' ? -1 : 1;
        this.dasTimer = 0;
        this.arrTimer = 0;
        this.shift(this.dir);
      } else {
        this.dir = 0;
      }
    }
  }

  releaseAll() {
    this.held = { left: false, right: false, soft: false };
    this.dir = 0;
  }

  hardDrop() {
    if (this.status !== 'playing' || !this.active) return;
    this.inputs++;
    const y = this.ghostY();
    if (this.mode === 'blitz') this.score += 2 * (y - this.active.y);
    if (y !== this.active.y) this.lastRotate = false;
    this.active = { ...this.active, y };
    this.lock();
  }

  holdPiece() {
    if (this.status !== 'playing' || !this.active || this.holdUsed) return;
    this.inputs++;
    const current = this.active.type;
    this.stats.holds++;
    if (this.hold) this.spawn(this.hold);
    else this.next();
    this.hold = current;
    this.holdUsed = true;
  }

  private lock() {
    if (!this.active) return;
    const spin = this.tSpin();
    const cells = this.cells(this.active);
    for (const [x, y] of cells) this.board[y][x] = this.active.type;
    this.pieces++;
    this.holdUsed = false;
    const lockedOut = cells.every(([, y]) => y < FIELD_TOP);
    const kept = this.board.filter((row) => row.some((cell) => !cell));
    const cleared = ROWS - kept.length;
    const level = this.level; // score uses the level before the clear
    if (cleared) {
      this.board = [...Array.from({ length: cleared }, () => Array<Cell>(COLS).fill(null)), ...kept];
      if (this.mode !== 'blitz') this.score += [0, 40, 100, 300, 1200][Math.min(cleared, 4)] * level;
      this.lines += cleared;
    }
    if (this.mode === 'blitz') {
      const allClear = cleared > 0 && this.board.every(row => row.every(cell => !cell));
      this.score += blitzClearScore(cleared, spin, level, this.combo + 1, this.b2b >= 0, allClear);
    }
    this.record(cleared, spin);
    this.active = null;
    if (this.mode === 'sprint' && this.lines >= LINE_GOAL) { this.lines = LINE_GOAL; this.end('won'); return; }
    if (lockedOut && !cleared) { this.end('lost'); return; }
    this.next();
  }

  // Three of four corners around a T that last moved by rotating. "Full" when both
  // front corners are filled or the final kick test was needed; otherwise a mini.
  private tSpin(): 'full' | 'mini' | null {
    const piece = this.active;
    if (!piece || piece.type !== 'T' || !this.lastRotate) return null;
    const filled = T_CORNERS.map(([cx, cy]) => {
      const x = piece.x + cx, y = piece.y + cy;
      return x < 0 || x >= COLS || y >= ROWS || (y >= 0 && !!this.board[y][x]);
    });
    if (filled.filter(Boolean).length < 3) return null;
    const [a, b] = T_FRONT[piece.rot];
    return (filled[a] && filled[b]) || (this.lastTurn !== 2 && this.lastKick === 4) ? 'full' : 'mini';
  }

  private record(cleared: number, spin: 'full' | 'mini' | null) {
    if (spin === 'full') this.stats.tspins++;
    if (spin === 'mini') this.stats.tspinMinis++;
    if (!cleared) {
      this.combo = -1;
      if (spin) this.lastClear = { label: spin === 'mini' ? 'T-SPIN MINI' : 'T-SPIN', detail: '', at: this.elapsed, big: false };
      return;
    }
    this.stats.clears[Math.min(cleared, 4) - 1]++;
    this.combo++;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
    const difficult = cleared >= 4 || !!spin;
    this.b2b = difficult ? this.b2b + 1 : -1;
    this.stats.maxB2B = Math.max(this.stats.maxB2B, this.b2b);
    const allClear = this.board.every((row) => row.every((cell) => !cell));
    if (allClear) this.stats.allClears++;
    const name = CLEAR_NAMES[Math.min(cleared, 4)];
    const label = allClear ? 'ALL CLEAR' : spin ? `T-SPIN ${spin === 'mini' ? 'MINI ' : ''}${name}` : name;
    const detail = [this.b2b > 0 ? `b2b ×${this.b2b}` : '', this.combo > 0 ? `${this.combo} combo` : '']
      .filter(Boolean).join('  ');
    this.lastClear = { label, detail, at: this.elapsed, big: difficult || allClear };
  }

  // Advance the simulation by dt milliseconds.
  update(dt: number) {
    if (this.finished) return;
    if (this.status === 'countdown') {
      this.countdown -= dt;
      // A direction held through the countdown charges DAS, so the first piece can shoot straight to the wall.
      if (this.dir) this.dasTimer = Math.min(this.dasTimer + dt, this.settings.das);
      if (this.countdown > 0) return;
      this.status = 'playing';
      this.next();
      dt = 0;
    }
    this.elapsed += dt;
    if (this.mode === 'blitz' && this.elapsed >= BLITZ_DURATION_MS) {
      this.elapsed = BLITZ_DURATION_MS;
      this.end('timeup');
      return;
    }
    if (!this.active) return;

    // Horizontal auto-repeat (DAS charge, then ARR).
    if (this.dir) {
      this.dasTimer += dt;
      if (this.dasTimer >= this.settings.das) {
        if (this.settings.arr <= 0) {
          while (this.shift(this.dir)) { /* slide to the wall */ }
        } else {
          this.arrTimer += dt;
          while (this.arrTimer >= this.settings.arr) {
            this.arrTimer -= this.settings.arr;
            if (!this.shift(this.dir)) { this.arrTimer = 0; break; }
          }
        }
      }
    }

    // Gravity and soft drop.
    const gravity = this.gravity;
    if ((this.held.soft && !Number.isFinite(this.settings.sdf)) ||
      (this.mode === 'blitz' && gravity >= BLITZ_MAX_GRAVITY)) {
      const y = this.ghostY();
      if (this.mode === 'blitz' && this.held.soft && gravity < BLITZ_MAX_GRAVITY) this.score += y - this.active.y;
      if (y > this.lowestY) { this.lowestY = y; this.lockResets = 0; }
      if (y !== this.active.y) this.lastRotate = false;
      this.active = { ...this.active, y };
      this.gravityAcc = 0;
    } else {
      const requestedRate = gravity * (this.held.soft ? this.settings.sdf : 1);
      const rate = this.mode === 'blitz' ? Math.min(BLITZ_MAX_GRAVITY, requestedRate) : requestedRate;
      this.gravityAcc += (dt / 1000) * rate;
      while (this.gravityAcc >= 1) {
        if (this.grounded()) { this.gravityAcc = 0; break; }
        this.gravityAcc -= 1;
        this.active = { ...this.active, y: this.active.y + 1 };
        if (this.mode === 'blitz' && this.held.soft) this.score++;
        this.lastRotate = false;
        if (this.active.y > this.lowestY) { this.lowestY = this.active.y; this.lockResets = 0; }
      }
    }

    // Lock delay.
    if (this.grounded()) {
      this.lockTimer += dt;
      if (this.lockTimer >= LOCK_DELAY ||
          (this.lockResets >= MAX_LOCK_RESETS && this.lockTimer > 0)) this.lock();
    } else {
      this.lockTimer = 0;
    }
  }
}
