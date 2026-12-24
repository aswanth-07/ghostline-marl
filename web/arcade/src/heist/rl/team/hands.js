// What the runner of the two-sided game can press: the released agent's buttons,
// and smoke, glue and a blow besides.
import * as env from '../env.js';
import { MOVES } from '../observe.js';
import * as V from '../adapter.js';

export const { PACES, HANDS } = env;
export const ACTION_SIZES = Object.freeze([MOVES.length, PACES.length, HANDS.length]);
export const MASK_SIZE = ACTION_SIZES.reduce((a, b) => a + b, 0);

// 1 where a choice can do something now, as far as the runner can tell: a blow
// needs a guard on their feet, in plain view, who could come within reach of it.
export function mayPress(game, senses, out, at) {
  game.mask(out, at); const { sim } = game, p = sim.player, k = at + MOVES.length + PACES.length, old = env.ACTS.length, hands = V.canThrow(sim);
  V.CAPSULES.forEach((t, i) => { out[k + old + i] = hands && V.toolCount(sim, t) > 0 ? 1 : 0; });
  let near = false; if (V.canHit(sim)) { const r = V.hitReach(sim); for (const m of senses.seen.values()) if (Math.abs(m.x - p.x) < r && Math.abs(m.y - p.y) < r && m.m !== 3 && V.isThreat(m.a)) { near = true; break; } }
  out[k + old + V.CAPSULES.length] = near ? 1 : 0; return out;
}
