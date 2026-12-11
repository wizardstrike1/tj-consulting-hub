// TETR.IO BLITZ rules documented at https://tetris.wiki/TETR.IO#Solo
// Gravity parameters: base 0.65, increase 0.007; 60 simulation frames per second.
export const BLITZ_RULESET = 2;
export const BLITZ_MAX_GRAVITY = 20 * 60; // rows per second (20G)
export type Spin = 'full' | 'mini' | null;

export function blitzLevelGoal(level: number) {
  return 2 * level + Math.ceil(level / 10);
}

export function blitzLevel(lines: number) {
  let remaining = Math.max(0, lines);
  let level = 1;
  while (remaining >= blitzLevelGoal(level)) {
    remaining -= blitzLevelGoal(level);
    level++;
  }
  return level;
}

export function blitzGravity(level: number) {
  if (level >= 14) return BLITZ_MAX_GRAVITY;
  return Math.min(BLITZ_MAX_GRAVITY, 1 / Math.pow(0.65 - (level - 1) * 0.007, level - 1));
}

export function blitzClearScore(lines: number, spin: Spin, level: number, combo: number, backToBack: boolean, allClear: boolean) {
  const base = spin === 'full' ? [400, 800, 1200, 1600, 2600][lines]
    : spin === 'mini' ? [100, 200, 400, 800, 1600][lines]
    : [0, 100, 300, 500, 800][lines];
  // No-line spins do not get B2B/combo bonuses or break the existing B2B chain.
  const difficult = lines > 0 && (lines === 4 || spin !== null);
  const action = base * (difficult && backToBack ? 1.5 : 1);
  return (action + (lines > 0 ? 50 * Math.max(0, combo) : 0) + (allClear ? 3500 : 0)) * level;
}
