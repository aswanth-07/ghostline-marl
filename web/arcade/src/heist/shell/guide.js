// Where to go next, worked out for the person at the screen: the one thing to do
// now, the way there on foot, and a word when that changes. It reads the night and
// never writes to it, and nobody who plays by the training rules is told any of it.
// It arrives with the second file of the page (mind.js), and brings its own marks.
import { floorWay, overWay } from '../render/way.js';

const EVERY = 6, METRE = 32, SOON = 5; // ticks between looks, floor to a metre, seconds a new way stays bright
export const INKS = { key: '#ffd66b', vault: '#4ff0b8', exit: '#4ff0b8', tuck: '#ff9ee8' };
export const PLACES = { chute: 'Chute', skip: 'Skip', hamper: 'Laundry cart', trunk: 'Trunk', soil_bin: 'Soil box', locker: 'Locker', seat: 'Seat', cabinet: 'Cabinet', cubicle: 'Cubicle', drape: 'Curtain', curtain: 'Curtain', clothes_rail: 'Coats', suit_rack: 'Suits', dust_sheet: 'Dust sheet', cart: 'Cart' }; // where a sleeper goes
const EXTRA = { chute: 70, seat: 110 }; // a chute is loud and a seat fools nobody close by: worth a longer walk to a lid that shuts
const LOOKED = '#ff6a5c', TREAD = { guard: '#ffb14a', staff: '#b9c8ff' }, LASTS = 110, STAFF = /^(worker|cleaner)$/, AFTER = /^(pursue|haul|search|respond)$/; // a mark somebody is looking at; footsteps through a wall, and how many ticks they stay
const metres = (n) => Math.max(1, Math.round(n / METRE));

export class Guide {
  constructor() { this.reset(null); }
  reset(sim) { this.sim = sim; this.next = null; this.at = -99; this.lock = null; this.fresh = 0; this.idle = 0; this.load = false; this.job = null; this.best = Infinity; this.lost = false; this.path = []; this.news = []; this.prints = []; this.eyes = []; this.red = false; this.ghost = null; this.map = sim && Object.create(sim.world, { fields: { value: new Map() } }); }

  // The floor as the runner may walk it: the vault's door opens to all the keys, and a door the alarm sealed is a wall, unless there is no other way.
  floors() {
    const { sim } = this, shut = sim.doors.filter((d) => d.locked && (d.lock === 'alarm' || (d.lock === 'key' && sim.goal.keys < sim.goal.need))), key = `${shut.map((d) => d.id)}`; if (key === this.lock) return false;
    this.lock = key; this.map.fields.clear(); this.open = Uint8Array.from(sim.world.open); for (const d of shut) for (const c of sim.world.doorCells[d.id]) this.open[c] = 0;
    this.any = Uint8Array.from(this.open); for (const d of shut) if (d.lock === 'alarm') for (const c of sim.world.doorCells[d.id]) this.any[c] = 1; return true;
  }
  goals() { const { sim } = this, G = sim.goal; return G.vault ? sim.exits.filter((e) => e.open).map((e) => ({ kind: 'exit', id: e.id, x: e.x, y: e.y })) : sim.objectives.filter((o) => !o.taken && o.kind === (G.keys < G.need ? 'key' : 'vault')).map((o) => ({ kind: o.kind, id: o.id, x: o.x, y: o.y })); }
  room(x, y) { const w = this.sim.world, c = w.nearOpen(w.open, x, y, 6), i = c < 0 ? -1 : w.roomGrid[c]; return i < 0 ? null : this.sim.level.rooms[i]; }
  walk(open, set, q) {
    const p = this.sim.player, out = new Float32Array(128), n = this.map.follow(open, set, p.x, p.y, q.x, q.y, out); if (n < 0) return null;
    let far = 0, x = p.x, y = p.y; for (let i = 0; i < n; i++) { far += Math.hypot(out[i * 2] - x, out[i * 2 + 1] - y); x = out[i * 2]; y = out[i * 2 + 1]; } return { ...q, far, path: out.subarray(0, n * 2) };
  }

  // Hands full: the nearest place that takes somebody, whichever way you were going.
  nook() {
    const { sim } = this, p = sim.player, f = this.map.field(this.open, p.x, p.y), was = this.next?.kind === 'tuck' ? this.next.id : ''; let best = null, bd = 60000;
    const at = (id, what, o) => { const c = sim.world.nearOpen(this.open, o.sx ?? o.x, o.sy ?? o.y, 3), d = c < 0 ? 65535 : (f[c] + (EXTRA[what] || 0)) * (id === was ? 0.7 : 1); if (d < bd) { bd = d; best = { kind: 'tuck', id, what, x: o.sx ?? o.x, y: o.sy ?? o.y, px: o.x, py: o.y }; } };
    for (const h of sim.hides) if (h.actor < 0 && h.blown <= sim.tick) at(`stash${h.id}`, h.kind, h); for (const c of sim.chutes) at(`chute${c.id}`, 'chute', c); for (const s of sim.seats) if (sim.spotBy[s.id] < 0) at(`seat${s.id}`, 'seat', s);
    const to = best && this.walk(this.open, 0, best); if (!to) return false; const here = this.room(p.x, p.y), there = this.room(to.x, to.y);
    this.next = { ...to, x: to.px, y: to.py, ink: INKS.tuck, m: metres(to.far), room: there?.name || '', here: there === here, forced: false, act: to.id, name: PLACES[to.what] || 'Leaves' }; this.fresh = 1; return true;
  }

  // Once a tick. What there is to say about it lands in `news`.
  tick(events = []) {
    const { sim } = this; if (!sim || sim.done) return; this.listen(events); const load = sim.player.carrying !== null, turn = load !== this.load || events.some((e) => e.type === 'key' || e.type === 'vault_open' || e.type === 'exit_open'); this.load = load; if (!turn && sim.tick - this.at < EVERY) return; this.at = sim.tick; if (sim.player.duct) return;
    const sealed = this.floors(); if (load) { if (this.next?.kind !== 'tuck') this.job = this.next; if (this.nook()) return; } const was = this.next?.kind === 'tuck' ? this.job : this.next; if (was !== this.next) this.fresh = 2; let ways = this.goals().map((q) => this.walk(this.open, 0, q)).filter(Boolean), forced = false;
    if (!ways.length) { ways = this.goals().map((q) => this.walk(this.any, 1, q)).filter(Boolean); forced = ways.length > 0; } if (!ways.length) return;
    ways.sort((a, b) => a.far - b.far || a.id - b.id); let to = ways[0]; const same = was && ways.find((q) => q.id === was.id && q.kind === was.kind); if (same && same.far < to.far * 1.4 + 90) to = same; // it does not change its mind over a few steps
    const here = this.room(sim.player.x, sim.player.y), there = this.room(to.x, to.y); this.next = { ...to, ink: INKS[to.kind], m: metres(to.far), room: there?.name || '', here: there === here, forced };
    if (!was || was.kind !== to.kind || was.id !== to.id) { this.fresh = SOON; this.best = to.far; if (was && was.kind === 'exit') this.news.push(`Now the ${this.next.room} is nearer.`); }
    else if (sealed && was && (to.far > was.far + 120 || (forced && !was.forced))) { this.fresh = SOON; this.best = to.far; this.news.push(forced ? 'Every way is sealed. Force the door ahead.' : 'Your way is sealed. Follow the new one.'); }
    if (to.kind === 'exit' && was?.kind !== 'exit' && sim.exits.some((e) => !e.open)) this.news.push('The way out by the vault has shut. Follow the marks.');
    this.best = Math.min(this.best, to.far); this.lost = to.far > this.best + 260; if (this.lost && to.far > this.best + 900) this.best = to.far - 260;
  }
  // Who is about. Those in plain sight have eyes, and a mark they are looking at turns red: not now. Those behind a wall leave the
  // footsteps you hear, and somebody standing still shifts their feet.
  listen(events) {
    const { sim } = this, p = sim.player, now = sim.tick, plain = (a) => sim.world.clear(p.x, p.y, a.x, a.y, sim.shut), step = (a, side) => this.prints.push({ id: a.id, x: a.x, y: a.y, a: a.facing, side, t: now, ink: a.mood === 'hunting' ? LOOKED : STAFF.test(a.kind) ? TREAD.staff : TREAD.guard });
    if (this.prints.length && now - this.prints[0].t > LASTS) this.prints.shift();
    for (const e of events) if (e.type === 'step' && e.id >= 0) { const a = sim.actors[e.id]; if (a && !a.down && Math.hypot(a.x - p.x, a.y - p.y) < 300 && !plain(a)) step(a, (this.foot = -this.foot || 1)); }
    if (now % EVERY) return; this.eyes = []; let after = null, seen = false;
    for (const a of sim.actors) {
      if (a.gone || a.down || a.mode === 'sleep' || a.floor > now) continue; seen ||= a.sees && a.awareness >= 1; if (AFTER.test(a.mode) && (!after || a.seenT > after.seenT)) after = a; const d = Math.hypot(a.x - p.x, a.y - p.y); if (d > 470) continue;
      if (plain(a)) { this.prints = this.prints.filter((q) => q.id !== a.id); this.eyes.push({ x: a.x, y: a.y, a: a.facing + (a.glance || 0), half: sim.T.cone + 0.15, far: sim.T.range * a.sharp * 0.85 }); } else if (!STAFF.test(a.kind) && d < 250 && now % 96 === 0 && a.vx * a.vx + a.vy * a.vy < 100) { step(a, 1); step(a, -1); }
    }
    // Lost you: where they think you are, until they give up or see you again.
    this.ghost = after && !seen && now - sim.seenAt > 40 && now - sim.seenAt < 1500 && Math.hypot(after.fx - p.x, after.fy - p.y) > 60 ? { x: after.fx, y: after.fy } : null;
    this.red = false; for (const c of sim.cameras) if (!(c.off > now) && Math.hypot(c.x - p.x, c.y - p.y) < 470 && plain(c)) this.eyes.push({ x: c.x, y: c.y, a: c.look, half: c.cone, far: c.range });
  }
  watched(x, y) {
    for (const e of this.eyes) { const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy); if (d < e.far && Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - e.a), Math.cos(Math.atan2(dy, dx) - e.a))) < e.half && this.sim.world.clear(e.x, e.y, x, y, this.sim.shut)) return (this.red = true); }
    return false;
  }

  // Bright when it is new, when you stand still or when you stray; otherwise a hint on the floor.
  update(dt) { const p = this.sim?.player; if (!p) return; this.fresh = Math.max(0, this.fresh - dt); this.idle = p.vx * p.vx + p.vy * p.vy < 200 ? this.idle + dt : 0; }
  get marks() { return { floor: floorWay, over: overWay, looked: LOOKED, watched: (x, y) => this.watched(x, y), prints: this.prints, ghost: this.ghost, now: this.sim.tick, lasts: LASTS }; }
  get glow() { return Math.max(0.45, Math.min(1, this.fresh), Math.min(1, (this.idle - 0.9) * 2), this.lost ? 0.8 : 0); }
}
