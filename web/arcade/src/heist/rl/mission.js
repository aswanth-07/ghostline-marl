// The goals of one episode, how far there is to go, and the way there.
import { Exact } from '../level/exact.js';
import { rng } from '../contract.js';
import * as V from './adapter.js';
import { FAR } from './geom.js';

const perms = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => perms([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p])));

export class Mission {
  constructor(sim, routes, task, marker = null) {
    this.sim = sim; this.routes = routes; this.task = task;
    this.goals = [];
    const keyLocks = sim.doors.map((d, i) => (d.lock === 'key' ? i : -1)).filter((i) => i >= 0);
    this.locks = keyLocks.length ? keyLocks : null; // shut until the keys are in hand
    if (task === 'reach') this.goals.push({ kind: 'marker', x: marker.x, y: marker.y, required: true, done: false, ready: true, radius: 26 });
    else {
      sim.objectives.forEach((o, i) => this.goals.push({ kind: o.kind, id: i, x: o.x, y: o.y, required: o.kind !== 'loot', done: false, ready: true }));
      sim.exits.forEach((e, i) => this.goals.push({ kind: 'exit', id: i, x: e.x, y: e.y, required: true, done: false, ready: false }));
      this.keys = this.goals.filter((g) => g.kind === 'key'); this.vault = this.goals.find((g) => g.kind === 'vault'); this.exits = this.goals.filter((g) => g.kind === 'exit');
    }
    this.sealed = []; this.way = [0, 0]; this.route = { cos: 0, sin: 0, near: 0, far: 0 };
    this.sync(); this.next = null;
  }
  // The walking-distance map to a goal, worked out once per building and shared.
  // It never changes during a run, so distances left never jump.
  field(g) { return (g.f ||= this.routes.field(g.x, g.y, g.kind === 'key' || g.kind === 'marker' ? this.locks : null)); }
  span(g, x, y) { const d = this.routes.at(this.field(g), x, y); return d === FAR ? (g.last ?? 4000) : (g.last = d); }
  // The same map for the arrow, which also goes round doors the alarm has sealed.
  arrow(g) {
    const s = this.sealed; if (!s.length) return this.field(g);
    const key = s.join(); if (g.key !== key) { g.key = key; g.a = this.routes.field(g.x, g.y, g.kind !== 'vault' && g.kind !== 'exit' && this.locks ? [...this.locks, ...s] : s); }
    const p = this.sim.player; return this.routes.at(g.a, p.x, p.y) === FAR ? this.field(g) : g.a;
  }

  sync() {
    this.sealed = this.sim.alarm.phase >= 2 ? V.sealedDoors(this.sim) : [];
    if (this.task === 'reach') { const g = this.goals[0], p = this.sim.player; g.done ||= Exact.hypot(g.x - p.x, g.y - p.y) < g.radius; return; }
    let keys = 0;
    for (const g of this.goals) if (g.kind !== 'exit') { g.done = V.objectiveDone(this.sim, g.id); if (g.kind === 'key' && !g.done) keys++; }
    this.vault.ready = keys === 0;
    for (const g of this.exits) g.ready = V.exitOpen(this.sim, g.id);
  }
  // Walking distance left through everything required, in the best order; sets this.next.
  remaining() {
    const p = this.sim.player;
    if (this.task === 'reach') { this.next = this.goals[0]; return this.next.done ? 0 : this.span(this.next, p.x, p.y); }
    // Exits too near the vault lock themselves behind you, so the way out is the nearest that stays open.
    const out = (x, y, use) => { let b = Infinity, e = null; for (const g of this.exits) { if (!use(g)) continue; const d = this.span(g, x, y); if (d < b) { b = d; e = g; } } return e ? [b, e] : out(x, y, () => true); };
    if (this.vault.done) { const [d, e] = out(p.x, p.y, (g) => g.ready); this.next = e; return d; }
    if (this.tail === undefined) { const ahead = V.exitsAhead(this.sim, this.vault); this.tail = out(this.vault.x, this.vault.y, (g) => ahead[g.id])[0]; }
    const keys = this.keys.filter((g) => !g.done);
    if (!keys.length) { this.next = this.vault; return this.span(this.vault, p.x, p.y) + this.tail; }
    let best = Infinity;
    const orders = (this.orders ||= new Map()), sig = keys.map((g) => g.id).join();
    let list = orders.get(sig);
    if (!list) orders.set(sig, (list = (keys.length < 5 ? perms(keys) : [keys]).map((o) => { let d = this.span(this.vault, o.at(-1).x, o.at(-1).y); for (let i = 0; i + 1 < o.length; i++) d += this.span(o[i + 1], o[i].x, o[i].y); return [o[0], d]; })));
    for (const [first, rest] of list) { const d = this.span(first, p.x, p.y) + rest; if (d < best) { best = d; this.next = first; } }
    return best + this.tail;
  }
  // The route arrow a player can switch on: next turn and walking distance to the current goal.
  guide() {
    const g = this.next, p = this.sim.player; if (!g) return null;
    const f = this.arrow(g); this.routes.waypoint(f, p.x, p.y, this.way);
    let dx = this.way[0] - p.x, dy = this.way[1] - p.y, d = Exact.hypot(dx, dy);
    if (d < 4) { dx = g.x - p.x; dy = g.y - p.y; d = Exact.hypot(dx, dy) || 1; }
    const r = this.route; r.cos = dx / d; r.sin = dy / d; r.near = d; r.far = Math.min(4000, this.routes.at(f, p.x, p.y));
    return r;
  }
}

// A free place to stand whose walking distance to `field` lies in [near, far].
export function place(routes, field, near, far, roll, reachable) {
  const { w, cell, open, lockCells } = routes; let any = -1, closest = -1, gap = Infinity;
  for (let i = 0; i < 600; i++) {
    const c = Math.floor(roll() * open.length); if (!open[c] || field[c] === FAR || lockCells[c] >= 0 || (reachable && reachable[c] === FAR)) continue;
    any = c; const d = field[c]; if (d >= near && d <= far) return [(c % w + 0.5) * cell, (((c / w) | 0) + 0.5) * cell];
    const g = d < near ? near - d : d - far; if (g < gap) { gap = g; closest = c; }
  }
  const c = closest >= 0 ? closest : any; return c < 0 ? null : [(c % w + 0.5) * cell, (((c / w) | 0) + 0.5) * cell];
}
export const taskRandom = (seed) => rng((seed ^ 0x2f6e2b1) >>> 0);
