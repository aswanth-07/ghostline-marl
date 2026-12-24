// A staged fight in the real picture: one thief with quick feet, a few guards who
// have already seen them, an open room. The same hand and the same room before
// and after a change, so that two films can be laid side by side.
//   node tools/film.mjs out.mp4 dev/spar.mjs 1280 720
//   SPAR='{"d":3,"seed":3,"guards":2,"seconds":14}' picks who and where; "drill":true is the dodge by itself.
import { Run } from '../src/heist/shell/run.js';
import { generateLevel } from '../src/heist/level/index.js';
import { NO_INPUT } from '../src/heist/contract.js';
import { enter } from '../src/heist/sim/mind.js';
export const set = { d: 3, seed: 3, guards: 2, seconds: 14, ...JSON.parse(process.env.SPAR || '{}') };

// The widest open floor in the building.
export function ring(sim) {
  const w = sim.world; let best = null; for (let c = 0; c < sim.nav.length; c += 5) { if (!sim.nav[c]) continue; const x = (c % w.nw + 0.5) * 8, y = (((c / w.nw) | 0) + 0.5) * 8; let r = 260; for (let k = 0; k < 12 && r > (best?.r || 0); k++) { const a = k * Math.PI / 6; let q = 0; while (q < r && w.strideClear(sim.nav, x, y, x + Math.cos(a) * (q + 8), y + Math.sin(a) * (q + 8))) q += 8; r = Math.min(r, q); } if (!best || r > best.r) best = { r, x, y }; } return best;
}
// With "drill": the same presses each time, nobody else about. Run, roll and bend, roll straight back, three in a row.
const DRILL = [[0, 1, 0], [0.45, 1, 0, 1], [0.52, 0.5, 1], [0.8, -1, 0.4, 1], [0.87, -1, -0.6], [1.15, -0.3, -1], [1.4, 1, -0.6, 1], [1.47, 1, 0.5], [1.72, 1, 0.6, 1], [1.8, -0.4, 1], [2.05, -1, 0.3, 1], [2.12, -1, -0.8], [2.5, 0, 0], [2.75, -1, 0], [3.0, 1, 0, 1], [3.05, 1, -0.4], [3.35, 0, 0]];
// Walks a slow circle, and dashes aside when a blow is about to land.
export class Dancer {
  constructor(o = {}) { this.o = o; this.ready = true; this.label = 'Spar'; this.sort = 'Staged'; this.senses = null; }
  reset(sim) {
    this.sim = sim; const c = (this.c = ring(sim)), p = sim.player; p.x = c.x - c.r * 0.35; p.y = c.y; p.vx = p.vy = 0; this.cool = 0; this.way = 1; this.go = null;
    const hunters = sim.actors.filter((a) => a.kind === 'guard' || a.kind === 'sentry' || a.kind === 'captain').slice(0, set.guards); sim.actors.forEach((a) => { if (!hunters.includes(a)) a.gone = true; });
    hunters.forEach((a, i) => { a.x = c.x + c.r * 0.72; a.y = c.y + (i - (hunters.length - 1) / 2) * 46; a.vx = a.vy = 0; a.facing = Math.PI; if (set.armed !== undefined) a.armed = i < set.armed; }); return this;
  }
  act() {
    const sim = this.sim, p = sim.player, c = this.c; p.health = p.maxHealth; this.cool--;
    if (set.drill) { p.energy = 1; const t = (sim.tick / 60) % 3.6; let q = DRILL[0]; for (const k of DRILL) if (t >= k[0]) q = k; const m = Math.hypot(q[1], q[2]) || 1; return { ...NO_INPUT, moveX: q[1] / m, moveY: q[2] / m, dash: !!q[3] && t - q[0] < 0.05 }; }
    let mx = 0, my = 0, dash = false; const dx = p.x - c.x, dy = p.y - c.y, r = Math.hypot(dx, dy) || 1, want = c.r * 0.55;
    mx = -dy / r * this.way + dx / r * (want - r) / 40; my = dx / r * this.way + dy / r * (want - r) / 40;
    for (const a of sim.actors) {
      if (a.gone || a.down || !a.attack || a.attackIn > 0.2) continue; const ex = p.x - a.x, ey = p.y - a.y, e = Math.hypot(ex, ey) || 1; if (e > a.attackReach + 30) continue; const s = ex * Math.sin(a.facing) - ey * Math.cos(a.facing) > 0 ? 1 : -1, fx = Math.cos(a.facing), fy = Math.sin(a.facing);
      mx = fy * s + ex / e * 0.35; my = -fx * s + ey / e * 0.35; const out = Math.hypot(p.x + mx * 80 - c.x, p.y + my * 80 - c.y) > c.r * 1.05; if (out) { mx = -fy * s; my = fx * s; } if (a.attackIn < 0.1 && this.cool <= 0) { dash = true; this.cool = 18; this.way = -this.way; this.go = { mx, my, t: 14 }; }
    }
    if (this.go && this.go.t-- > 0) { mx = this.go.mx; my = this.go.my; } const m = Math.hypot(mx, my) || 1; return { ...NO_INPUT, moveX: mx / m, moveY: my / m, dash };
  }
  after() {}
}
export const level = generateLevel(set.seed, set.d), clear = { ...level, props: set.bare ? [] : level.props.filter((q) => !q.solid || q.tall) };
export default { seed: set.seed, difficulty: set.d, seconds: set.seconds, play(app, t, once) {
  once('on', 0, () => { app.level = clear; app.mission = { seed: set.seed, difficulty: set.d }; app.start(false); const d = new Dancer(); app.run = new Run(app.mission, { level: clear, driver: d }); app.shownRun = null; app.show(app.run); app.coach.now = null; spook(app.run.sim); });
} };
export function spook(sim) { const p = sim.player; for (const a of sim.actors) if (!a.gone) { a.awareness = 1; a.fx = p.x; a.fy = p.y; a.ft = sim.tick; a.sure = 1; a.fkind = 'eye'; a.seenT = sim.tick; enter(sim, a, 'pursue', ''); } }
