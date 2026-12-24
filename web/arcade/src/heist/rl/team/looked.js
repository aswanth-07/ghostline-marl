// How much of a building the runner has looked through so far and which of the
// things it needs it has laid eyes on. This is for training and for judging how
// well somebody searches. No player is ever shown any of it.
import { FAR } from '../geom.js';
import { RAY } from './sense.js';

const CELL = 32, STEP = 20, plans = new WeakMap();
function floorOfBuilding(level, routes) {
  let f = plans.get(routes); if (f) return f; const w = Math.ceil(level.width / CELL) + 1, h = Math.ceil(level.height / CELL) + 1, on = new Uint8Array(w * h), home = routes.field(level.spawn.x, level.spawn.y, null); let n = 0;
  for (let i = 0; i < home.length; i++) if (home[i] !== FAR) { const c = ((((i / routes.w) | 0) + 0.5) * routes.cell / CELL | 0) * w + (((i % routes.w) + 0.5) * routes.cell / CELL | 0); if (!on[c]) { on[c] = 1; n++; } }
  plans.set(routes, (f = { w, h, on, n: Math.max(1, n) })); return f;
}
export class Looked {
  reset(env, senses) { this.env = env; this.senses = senses; this.floor = floorOfBuilding(env.level, env.routes); this.done = new Uint8Array(this.floor.on.length); this.n = 0; this.known = new Set(); this.firsts = {}; this.look(); return this; }
  /** The share of the building that came into view for the first time just now. */
  look() {
    const { senses, floor, done, known } = this, { sim } = this.env, p = sim.player, before = this.n; if (senses.blind) return 0; const x = p.hide >= 0 ? p.outX : p.x, y = p.hide >= 0 ? p.outY : p.y;
    for (let i = 0; i < RAY.n; i++) for (let r = 0, far = senses.far[i]; r <= far; r += STEP) { const u = ((x + RAY.cos[i] * r) / CELL) | 0, v = ((y + RAY.sin[i] * r) / CELL) | 0; if (u < 0 || v < 0 || u >= floor.w || v >= floor.h) break; const c = v * floor.w + u; if (floor.on[c] && !done[c]) { done[c] = 1; this.n++; } }
    for (const id of senses.met) if (!known.has(id)) { known.add(id); this.firsts[id] = { t: sim.time, share: this.share }; }
    return (this.n - before) / floor.n;
  }
  get share() { return this.n / this.floor.n; }
}
