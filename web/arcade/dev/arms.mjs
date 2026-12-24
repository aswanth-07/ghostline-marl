// The weapons one after another, staged in the real picture: a shove that finds
// them off balance and one that does not, a parry, the baton, the stun gun, smoke
// and glue.   node tools/film.mjs out.mp4 dev/arms.mjs 1280 720     SCENE=glue films one of them.
import { Run } from '../src/heist/shell/run.js';
import { NO_INPUT } from '../src/heist/contract.js';
import { enter } from '../src/heist/sim/mind.js';
import { clear, ring, set } from './spar.mjs';

const near = (sim) => sim.actors.filter((a) => !a.gone && !a.down).sort((a, b) => Math.hypot(a.x - sim.player.x, a.y - sim.player.y) - Math.hypot(b.x - sim.player.x, b.y - sim.player.y))[0];
const go = (dx, dy) => { const m = Math.hypot(dx, dy) || 1; return { moveX: dx / m, moveY: dy / m }; };
// Each: how long, how many guards and where, what is in hand, and the player's hands.
const dodge = (sim, a, k) => { // step aside of the blow, then use what they leave open
  const d = to(sim, a); if (a.open > sim.tick + 2) return { ...at(sim, a), strike: d < 44 };
  if (a.attack && a.attackIn < 0.42) { k.way ??= go(-Math.sin(a.facing), Math.cos(a.facing)); return { ...k.way, dash: a.attackIn < 0.05 && !k.rolled && (k.rolled = true) }; } return k.way ? {} : d > 110 ? at(sim, a) : {};
};
const to = (sim, a) => Math.hypot(a.x - sim.player.x, a.y - sim.player.y), at = (sim, a) => go(a.x - sim.player.x, a.y - sim.player.y);
export const SCENES = {
  shove: { t: 4.2, at: [[0.75, 0]], act: dodge },
  blocked: { t: 2.6, at: [[-0.02, 0]], act: (sim, a) => (a.attack ? go(sim.player.x - a.x, sim.player.y - a.y) : { ...at(sim, a), strike: to(sim, a) < 40 }) },
  parry: { t: 3.6, at: [[0.7, 0]], weapon: ['baton', 4], act: (sim, a, k) => { const d = to(sim, a); if (a.attack && a.attackIn < (a.attack === 'swing' ? 0.13 : 0.02) && d < a.attackReach + 8 && !k.hit) { k.hit = sim.tick; return { ...at(sim, a), strike: true }; } if (a.open > sim.tick && k.hit && sim.tick - k.hit > 20) return { ...at(sim, a), strike: d < 44 }; return {}; } },
  gun: { t: 3.6, me: [0.7, 0], at: [[-0.8, -0.25], [-0.7, 0.4]], weapon: ['stun', 2], act: (sim, a, k) => { const q = sim.actors.find((b) => !b.gone && !(b.floor > sim.tick)); if (!q) return {}; const e = go(q.x - sim.player.x, q.y - sim.player.y); if (sim.tick > 22 && sim.tick - (k.shot ?? 0) > 34) { k.shot = sim.tick; return { strike: true, aimX: q.x, aimY: q.y }; } return sim.tick < 20 ? go(1, 0.2) : { moveX: 0.3 * e.moveX, moveY: 0.3 * e.moveY }; } },
  smoke: { t: 4.6, me: [-0.1, 0], at: [[0.8, -0.2], [0.8, 0.3]], act: (sim, a, k) => (sim.tick === 24 ? { tool: 'smoke', aimX: sim.player.x + 60, aimY: sim.player.y } : sim.tick < 24 ? go(-1, 0) : sim.tick < 60 ? {} : sim.tick < 130 ? go(0.2, -1) : go(1, -0.3)) },
  glue: { t: 3.8, me: [0.1, 0], at: [[0.85, -0.06], [0.95, 0.12]], act: (sim, a, k) => (sim.tick === 12 ? { ...go(-1, 0), tool: 'glue', aimX: sim.player.x + 40, aimY: sim.player.y } : sim.tick < 150 ? go(-1, sim.tick < 50 ? 0 : 0.9) : {}) },
};
class Hand {
  constructor(name) { this.name = name; this.q = SCENES[name]; this.k = {}; this.ready = true; this.label = 'Arms'; this.sort = 'Staged'; this.senses = null; }
  reset(sim) {
    this.sim = sim; const c = ring(sim), p = sim.player; const [bx, by] = this.q.me || [-0.35, 0]; p.x = c.x + bx * c.r; p.y = c.y + by * c.r; this.k.c = c; p.vx = p.vy = 0; const all = sim.actors.filter((a) => a.kind === 'guard' || a.kind === 'captain'); sim.actors.forEach((a) => { if (!all.slice(0, this.q.at.length).includes(a)) a.gone = true; });
    this.q.at.forEach(([x, y], i) => { const a = all[i]; Object.assign(a, { x: c.x + x * c.r, y: c.y + y * c.r, vx: 0, vy: 0, facing: Math.atan2(p.y - c.y - y * c.r, p.x - c.x - x * c.r), awareness: 1, fx: p.x, fy: p.y, ft: sim.tick, sure: 1, fkind: 'eye', seenT: sim.tick }); enter(sim, a, 'pursue', ''); }); if (this.q.weapon) [p.weapon, p.ammo] = this.q.weapon; p.tools.smoke = 2; p.tools.glue = 2; return this;
  }
  act() { const { sim } = this, p = sim.player, a = near(sim); p.health = p.maxHealth; p.energy = Math.max(p.energy, 0.7); return { ...NO_INPUT, ...(a ? this.q.act(sim, a, this.k) : {}) }; }
  after() {}
}
const names = process.env.SCENE ? process.env.SCENE.split(',') : Object.keys(SCENES); let t0 = 0; const starts = names.map((n) => { const t = t0; t0 += SCENES[n].t; return t; });
export default { seed: set.seed, difficulty: set.d, seconds: t0, play(app, t, once) { names.forEach((n, i) => once(n, starts[i], () => { app.level = clear; app.mission = { seed: set.seed, difficulty: set.d }; app.start(false); app.run = new Run(app.mission, { level: clear, driver: new Hand(n) }); app.shownRun = null; app.show(app.run); app.coach.now = null; })); } };
