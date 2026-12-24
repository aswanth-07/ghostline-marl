// A fixed 60 Hz game under a screen of any speed. The game advances in whole
// ticks; what is drawn is blended between the last two, so 144 Hz screens look
// smooth and slow ones still play at the right pace.
import { DT } from '../contract.js';

const TAU = Math.PI * 2;
export const blendAngle = (a, b, t) => { const d = ((((b - a) % TAU) + TAU * 1.5) % TAU) - Math.PI; return a + d * t; };
const TELEPORT = 60; // a jump this long in one tick is a cut, not a stride
export const MAX_CATCH_UP = 5; // ticks per frame before we let time slip

export class FixedLoop {
  constructor() { this.left = 0; this.dropped = 0; }
  reset() { this.left = 0; }
  // Runs tick() zero or more times and returns how far we are into the next one.
  advance(seconds, tick, speed = 1) {
    this.left += Math.min(0.25, Math.max(0, seconds)) * speed;
    const most = Math.ceil(MAX_CATCH_UP * Math.max(1, speed));
    let n = 0;
    while (this.left >= DT - 1e-9) {
      if (n++ >= most) { this.dropped += Math.floor(this.left / DT); this.left %= DT; break; }
      this.left = Math.max(0, this.left - DT);
      if (tick() === false) { this.left = 0; break; }
    }
    return Math.min(1, this.left / DT);
  }
}

// A read-only stand-in for the simulation whose player and actors stand where
// they are at this very frame. Everything else reads straight through.
export class BlendedView {
  constructor(sim) {
    this.sim = sim; this.before = new Map(); this.slots = new Map();
    this.view = Object.create(sim, { player: { value: null, writable: true }, actors: { value: [], writable: true }, shots: { value: [], writable: true }, darts: { value: [], writable: true }, alpha: { value: 1, writable: true } });
    this.remember(); this.at(1);
  }
  // Call just before each tick.
  remember() {
    const keep = (key, o) => { let b = this.before.get(key); if (!b) this.before.set(key, (b = {})); b.x = o.x; b.y = o.y; b.facing = o.facing; };
    keep('player', this.sim.player);
    for (const a of this.sim.actors) keep(a.id, a);
  }
  blend(key, o, t) {
    let v = this.slots.get(key);
    if (!v || Object.getPrototypeOf(v) !== o) {
      v = Object.create(o, { x: { value: 0, writable: true }, y: { value: 0, writable: true }, facing: { value: 0, writable: true } });
      this.slots.set(key, v);
    }
    const b = this.before.get(key), far = !b || Math.abs(o.x - b.x) + Math.abs(o.y - b.y) > TELEPORT;
    v.x = far ? o.x : b.x + (o.x - b.x) * t;
    v.y = far ? o.y : b.y + (o.y - b.y) * t;
    v.facing = far ? o.facing : blendAngle(b.facing ?? 0, o.facing ?? 0, t);
    return v;
  }
  at(t) {
    const { view, sim } = this;
    view.alpha = t;
    view.player = this.blend('player', sim.player, t);
    view.actors.length = sim.actors.length;
    for (let i = 0; i < sim.actors.length; i++) view.actors[i] = this.blend(sim.actors[i].id, sim.actors[i], t);
    const back = DT * (1 - t); for (const k of ['shots', 'darts']) { view[k].length = 0; for (const s of sim[k] || []) view[k].push({ ...s, x: s.x - s.vx * back, y: s.y - s.vy * back }); } // darts fly straight
    return view;
  }
}
