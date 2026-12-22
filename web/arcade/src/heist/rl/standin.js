// A small stand-in for heist/sim's HeistSim, shaped like the contract. It lets
// the training environment be built and tested before the real rules land, and
// stays afterwards only as a fast test fixture. Not the game: do not ship it,
// tune it or train a published agent on it.
import { ACTOR_RADIUS, DT, NO_INPUT, dial, dialCount, rng } from '../contract.js';
import { Geometry, Routes } from './geom.js';

const PACE = { walk: 118, sneak: 62, dash: 205 };
const share = (n, k) => Math.round(n * k);

export class StandinSim {
  constructor(level, { difficulty = level.difficulty, seed = level.seed, people = 1, cameras = 1 } = {}) {
    this.level = level; this.difficulty = difficulty;
    const R = rng(seed ^ 0x51ed), roll = R.fork('cast');
    this.geo = new Geometry(level); this.routes = new Routes(level, this.geo);
    this.player = { ...level.spawn, vx: 0, vy: 0, pose: 'idle', poseT: 0, energy: 1, health: 3, hidden: false, light: 0.5, noise: 0, tools: { coin: 3 }, carrying: [] };
    this.doors = level.doors.map((d) => ({ ...d, open: 0, x: (d.a[0] + d.b[0]) / 2, y: (d.a[1] + d.b[1]) / 2 }));
    this.objectives = level.objectives.map((o) => ({ ...o, done: false, progress: 0 }));
    this.exits = level.exits.map((e) => ({ ...e, open: false }));
    this.lights = level.lights.map((l) => ({ ...l, on: true }));
    const guards = share(dialCount(difficulty, [1, 2, 3, 4, 5, 7], roll()), people), workers = share(3, people);
    this.actors = [];
    const spots = level.spots, far = spots.filter((s) => Math.hypot(s.x - level.spawn.x, s.y - level.spawn.y) > 320);
    for (let i = 0; i < guards + workers; i++) {
      const guard = i < guards, s = (guard && far.length ? far : spots)[roll.int((guard && far.length ? far : spots).length)];
      this.actors.push({ id: i, kind: guard ? 'guard' : 'worker', name: guard ? `Guard ${i + 1}` : `Worker ${i + 1}`, x: s.x, y: s.y, vx: 0, vy: 0, facing: s.facing, pose: 'idle', poseT: 0, mood: 'calm', awareness: 0, sees: false, say: null, room: s.room, wait: roll() * 4, goal: null, last: null, r: R.fork('a' + i) });
    }
    const cams = level.cameras.slice(0, share(Math.min(level.cameras.length, dialCount(difficulty, [0, 1, 1, 2, 3, 3], roll())), cameras));
    this.cameras = cams.map((c) => ({ ...c, base: c.facing, awareness: 0, sees: false }));
    this.alarm = { phase: 0, t: 0 };
    this.time = 0; this.limit = dial(difficulty, [180, 180, 170, 160, 150, 140]); this.score = 0;
    this.done = false; this.outcome = null; this.events = [];
    this.keysNeeded = this.objectives.filter((o) => o.kind === 'key').length;
    this.tick = 0; this.stepT = 0;
  }
  get keys() { let n = 0; for (const o of this.objectives) if (o.kind === 'key' && o.done) n++; return n; }
  emit(type, x, y, loud = 0, id = null) { this.events.push({ type, x, y, loud, id }); }

  step(input = NO_INPUT) {
    this.events.length = 0;
    if (this.done) return;
    this.tick++; this.time += DT;
    this._player(input); this._doors(); this._interact(input);
    for (const a of this.actors) this._actor(a);
    this._cameras();
    if (this.alarm.phase) { this.alarm.t += DT; if (this.alarm.t > 12) { this.alarm.phase--; this.alarm.t = 0; this.emit('alarm_down', this.player.x, this.player.y, 0.2); } }
    if (!this.done && this.time >= this.limit) this._end('timeout');
  }
  _end(outcome) { this.done = true; this.outcome = outcome; this.emit(outcome === 'escaped' ? 'escape' : outcome, this.player.x, this.player.y, 1); }
  _collide(o, r) {
    for (let pass = 0; pass < 2; pass++) {
      const g = this.geo, cx = g._bx(o.x), cy = g._by(o.y); let moved = false;
      const push = (ax, ay, ex, ey) => {
        const l = ex * ex + ey * ey, t = l ? Math.max(0, Math.min(1, ((o.x - ax) * ex + (o.y - ay) * ey) / l)) : 0, dx = o.x - ax - ex * t, dy = o.y - ay - ey * t, d = Math.hypot(dx, dy);
        if (d < r && d > 1e-6) { o.x += (dx / d) * (r - d); o.y += (dy / d) * (r - d); moved = true; }
      };
      for (let y = Math.max(0, cy - 1); y <= Math.min(g.bh - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(g.bw - 1, cx + 1); x++) {
        const c = y * g.bw + x; for (let k = g.start[c]; k < g.start[c + 1]; k++) { const i = g.items[k]; if (g.walk[i]) push(g.ax[i], g.ay[i], g.ex[i], g.ey[i]); }
      }
      for (let i = 0; i < g.dn; i++) if (g.shut[i]) push(g.dax[i], g.day[i], g.dex[i], g.dey[i]);
      if (!moved) break;
    }
  }
  _player(input) {
    const p = this.player, l = Math.hypot(input.moveX, input.moveY), k = l > 1 ? 1 / l : 1;
    const dash = input.dash && p.energy > 0.05 && l > 0.1, top = dash ? PACE.dash : input.sneak ? PACE.sneak : PACE.walk;
    p.energy = Math.max(0, Math.min(1, p.energy + (dash ? -DT / 1.4 : DT / 5)));
    const tx = input.moveX * k * top, ty = input.moveY * k * top;
    p.vx += (tx - p.vx) * 0.25; p.vy += (ty - p.vy) * 0.25;
    const ox = p.x, oy = p.y;
    p.x += p.vx * DT; p.y += p.vy * DT; this._collide(p, ACTOR_RADIUS);
    p.vx = (p.x - ox) / DT; p.vy = (p.y - oy) / DT;
    const s = Math.hypot(p.vx, p.vy);
    if (s > 8) p.facing = Math.atan2(p.vy, p.vx);
    p.pose = dash ? 'dash' : s < 8 ? 'idle' : input.sneak ? 'sneak' : 'walk'; p.poseT += DT;
    p.noise = dash ? 1 : s < 8 ? 0 : input.sneak ? 0.08 : 0.35;
    this.stepT += s * DT; if (this.stepT > 34) { this.stepT = 0; this.emit(dash ? 'dash' : 'step', p.x, p.y, p.noise, 'player'); if (p.noise > 0.2) this._hear(p.x, p.y, p.noise * 230); }
    let light = 0.25; for (const q of this.lights) if (q.on) light = Math.max(light, 1 - Math.hypot(q.x - p.x, q.y - p.y) / (q.radius * 1.4)); p.light = light;
    p.hidden = false; if (s < 20) for (const h of this.level.props) if (h.hide && Math.hypot(h.x - p.x, h.y - p.y) < Math.max(h.w, h.h) / 2 + 16) p.hidden = true;
    if (input.tool === 'coin' && p.tools.coin > 0 && !this._toolHeld) { p.tools.coin--; const x = p.x + input.aimX * 170, y = p.y + input.aimY * 170; this.emit('clink', x, y, 0.7); this._hear(x, y, 260); }
    this._toolHeld = !!input.tool;
  }
  _hear(x, y, r) { for (const a of this.actors) if (a.kind === 'guard' && a.mood !== 'hunting' && Math.hypot(a.x - x, a.y - y) < r) { a.mood = 'curious'; a.goal = [x, y]; a.wait = 0; a.field = null; } }
  _doors() {
    this.doors.forEach((d, i) => {
      const locked = d.lock === 'key' && this.keys < this.keysNeeded; let near = false;
      if (!locked) { near = Math.hypot(this.player.x - d.x, this.player.y - d.y) < 42; for (const a of this.actors) near ||= Math.hypot(a.x - d.x, a.y - d.y) < 42; }
      const was = d.open; d.open = Math.max(0, Math.min(1, d.open + (near ? DT * 5 : -DT * 3)));
      if (was === 0 && d.open > 0) this.emit('door_open', d.x, d.y, 0.3, i); if (was > 0 && d.open === 0) this.emit('door_close', d.x, d.y, 0.3, i);
      this.geo.shut[i] = d.open > 0.5 ? 0 : 1;
    });
  }
  _interact(input) {
    const p = this.player; this.hold = 0; this.prompt = null;
    for (const o of this.objectives) {
      if (o.done || Math.hypot(o.x - p.x, o.y - p.y) > 30) continue;
      if (o.kind === 'vault' && this.keys < this.keysNeeded) continue;
      this.prompt = o.kind;
      if (!input.interact) { o.progress = Math.max(0, o.progress - DT); continue; }
      o.progress += DT / (o.kind === 'vault' ? 2 : 0.4); this.hold = o.progress; p.pose = 'interact'; 
      if (o.progress >= 1) {
        o.done = true; p.carrying.push(o.id); this.emit(o.kind === 'vault' ? 'vault_open' : o.kind, o.x, o.y, o.kind === 'vault' ? 0.8 : 0.2, o.id); this.score += o.kind === 'vault' ? 500 : 100;
        if (o.kind === 'vault') { for (const e of this.exits) e.open = true; this.emit('exit_open', p.x, p.y, 0); this._alarm(2); }
      }
      break;
    }
    for (const e of this.exits) if (e.open && Math.hypot(e.x - p.x, e.y - p.y) < e.radius) this._end('escaped');
  }
  _alarm(phase) { if (phase > this.alarm.phase) { this.alarm.phase = phase; this.alarm.t = 0; this.emit('alarm_up', this.player.x, this.player.y, 1); } }
  _sees(o, range, half) {
    const p = this.player; if (p.hidden) return 0;
    const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy), r = range * (0.55 + 0.45 * p.light);
    if (d > r) return 0; let a = Math.abs(Math.atan2(dy, dx) - o.facing) % (Math.PI * 2); if (a > Math.PI) a = Math.PI * 2 - a;
    if (a > half && d > 26) return 0; return this.geo.clear(o.x, o.y, p.x, p.y) ? 1 - (0.7 * d) / r : 0;
  }
  _actor(a) {
    a.poseT += DT; const guard = a.kind === 'guard';
    if ((this.tick + a.id) % 3 === 0) {
      const v = this._sees(a, guard ? 230 : 170, 0.62); a.sees = v > 0;
      a.awareness = Math.max(0, Math.min(1, a.awareness + (v ? v * 3 * DT * dial(this.difficulty, [1.1, 1.4, 1.8, 2.2, 2.6, 3.2]) : -0.35 * 3 * DT)));
      if (a.awareness >= 1 && a.mood !== 'hunting' && v) { a.mood = guard ? 'hunting' : 'scared'; this.emit('spot', a.x, a.y, 0.8, a.id); this._alarm(1); if (!guard) this._hear(this.player.x, this.player.y, 420); }
      if (v && a.mood === 'hunting') { a.goal = [this.player.x, this.player.y]; a.field = null; a.lost = 0; }
      if (!v && a.mood === 'hunting') { a.lost = (a.lost || 0) + 3 * DT; if (a.lost > 4) { a.mood = 'wary'; a.goal = null; this.emit('lost', a.x, a.y, 0.3, a.id); } }
    }
    if (a.wait > 0) { a.wait -= DT; a.vx = a.vy = 0; a.pose = 'look'; a.facing += Math.sin(a.poseT * 1.3 + a.id) * DT * 0.8; if (a.mood === 'curious' && a.wait <= 0) a.mood = 'calm'; return; }
    if (!a.goal) { const s = this.level.spots[a.r.int(this.level.spots.length)]; a.goal = [s.x, s.y]; a.field = null; }
    if (!a.field) { a.field = this.routes.field(Math.round(a.goal[0] / 24) * 24, Math.round(a.goal[1] / 24) * 24); if (this.routes.fields.size > 60) this.routes.fields.clear(); }
    const speed = a.mood === 'hunting' ? dial(this.difficulty, [112, 118, 124, 130, 136, 142]) : a.mood === 'curious' ? 85 : 58;
    if ((this.tick + a.id) % 6 === 0 || !a.way) { a.way = a.way || [0, 0]; this.routes.waypoint(a.field, a.x, a.y, a.way, 8); }
    const dx = a.way[0] - a.x, dy = a.way[1] - a.y, d = Math.hypot(dx, dy) || 1;
    a.vx = (dx / d) * speed; a.vy = (dy / d) * speed; a.x += a.vx * DT; a.y += a.vy * DT; this._collide(a, ACTOR_RADIUS - 1);
    const want = Math.atan2(a.vy, a.vx); let t = want - a.facing; t = Math.atan2(Math.sin(t), Math.cos(t)); a.facing += t * 0.12; a.pose = a.mood === 'hunting' ? 'run' : 'walk';
    a.stride = (a.stride || 0) + speed * DT; if (a.stride > 36) { a.stride = 0; this.emit('step', a.x, a.y, a.mood === 'hunting' ? 0.6 : 0.3, a.id); }
    if (this.routes.at(a.field, a.x, a.y) < 24) { a.goal = null; a.wait = 1.5 + a.r() * 4; }
    if (a.mood === 'hunting' && !this.done && Math.hypot(this.player.x - a.x, this.player.y - a.y) < 24) {
      a.strike = (a.strike || 0) + DT; if (a.strike > 0.35) { a.strike = 0; this.player.health--; this.emit('hit', this.player.x, this.player.y, 0.9); if (this.player.health <= 0) this._end('caught'); }
    }
  }
  _cameras() {
    for (const c of this.cameras) {
      c.facing = c.base + Math.sin(this.time * 0.7 + c.id) * c.sweep; if ((this.tick + c.id) % 3) continue;
      const v = this._sees(c, c.range, 0.42); c.sees = v > 0; const was = c.awareness; c.awareness = Math.max(0, Math.min(1, was + (v ? 0.06 : -0.02)));
      if (c.awareness >= 1 && was < 1) { this.emit('camera_lock', c.x, c.y, 0.7, c.id); this._alarm(1); this._hear(this.player.x, this.player.y, 500); }
    }
  }
}
