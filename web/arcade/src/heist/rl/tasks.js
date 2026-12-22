// The task ladder: one number, 0 to 9, from a stroll across a room to the
// hardest heist in the game. Nothing here changes a rule. A rung only picks the
// building's difficulty, where the run starts, which goals are left, how many
// people turn up and how long there is.
//
//   0 to 1  Walk     reach a marker 70 to 500 units away, empty building
//   1 to 2  Cross    reach a marker 500 units away up to anywhere in the building
//   2 to 3  Finish   the heist in an empty building, begun part-way: first only the way out, then more and more of it
//   3 to 4  Company  the whole heist from the front door; the usual cast fades in from nobody to everybody
//   4 to 9  Dial     the full game at difficulty 1.0 to 6.0
import { clampDifficulty, rng } from '../contract.js';

export const LADDER_TOP = 9;
export const DIAL_START = 4; // the rung where the difficulty dial begins at 1.0
export const rungOfDifficulty = (d) => DIAL_START + clampDifficulty(d) - 1;
export const difficultyOfRung = (t) => clampDifficulty(t - DIAL_START + 1);
export const rungName = (t) => (t < 1 ? 'Walk' : t < 2 ? 'Cross' : t < 3 ? 'Finish' : t < 4 ? 'Company' : `Heist ${difficultyOfRung(t).toFixed(1)}`);

// Everything that defines an episode, worked out from a rung and one seed. The
// building can be named separately, { seed, difficulty }, so that training can
// play several nights in a building before drawing the next one.
export function plan({ rung, seed, building = null, options = {} }) {
  const t = Math.max(0, Math.min(LADDER_TOP, rung)), R = rng((seed ^ 0x7a5c) >>> 0), levelSeed = building?.seed ?? seed;
  const out = { rung: t, name: rungName(t), levelSeed, simSeed: (seed * 2654435761) >>> 0, difficulty: 1, people: 1, cameras: 1, task: 'heist', near: 0, far: Infinity, skip: 0, clock: null };
  if (t < 2) {
    const u = t < 1 ? t : 1, reach = 160 + 340 * u; // the longest walk on offer grows with the rung
    out.task = 'reach'; out.people = 0; out.cameras = 0; out.near = 70; out.far = t < 1 ? reach : 500 + 2500 * (t - 1);
    out.difficulty = 1 + Math.max(0, t - 1) * 1.5 * R();
  } else if (t < 3) {
    out.task = 'finish'; out.people = 0; out.cameras = 0; out.keep = t - 2; out.roll = R(); out.near = 60; out.far = 250 + 2200 * (t - 2);
  } else if (t < 4) {
    out.people = t - 3; out.cameras = t - 3;
  } else out.difficulty = difficultyOfRung(t);
  out.levelDifficulty = building?.difficulty ?? out.difficulty;
  return Object.assign(out, options);
}
