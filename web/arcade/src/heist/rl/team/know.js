// What each guard knows, head by head. Nothing in here is shared by magic: a
// guard knows what they saw, heard and were told, and what everybody on the
// radio knows for as long as their own radio works. Take the radio away and
// they are left with what they knew then. The sim's own shared notes (where it
// thinks you are, who claimed which room) are never read.
import { ON_DUTY, onAir } from '../../sim/orders.js';
import { roomOf } from '../../sim/team.js';
import { floorOf } from './floor.js';

export const GROUPS = Object.freeze(['on their round', 'having a look', 'on the way', 'standing guard', 'searching', 'after them', 'running the search', 'busy']);
const GROUP_OF = { routine: 0, chat: 0, sleep: 0, notice: 1, inspect: 1, fix: 1, respond: 2, hold: 3, search: 4, pursue: 5, challenge: 5, strike: 5, haul: 5, command: 6 };
export const groupOf = (a) => GROUP_OF[a.mode] ?? 7;
const NEVER = -99999, CLOSE = 260;

// What is common knowledge on one radio net, or in one head cut off from it.
function board(sim) { return { mates: [], looked: new Int32Array(sim.level.rooms.length).fill(NEVER), blown: new Int32Array(sim.hides.length), gone: new Uint8Array(sim.objectives.length), calls: [], heard: 0, vault: false }; }
const copy = (b) => ({ mates: b.mates.map((m) => m && { ...m }), looked: b.looked.slice(), blown: b.blown.slice(), gone: b.gone.slice(), calls: b.calls.map((c) => ({ ...c })), heard: b.heard, vault: b.vault });
function merge(from, to) {
  from.mates.forEach((m, i) => { if (m && (!to.mates[i] || to.mates[i].t < m.t)) to.mates[i] = m; });
  for (const k of ['looked', 'blown']) for (let i = 0; i < to[k].length; i++) if (from[k][i] > to[k][i]) to[k][i] = from[k][i];
  for (let i = 0; i < to.gone.length; i++) to.gone[i] |= from.gone[i]; to.vault ||= from.vault;
}

export class Know {
  constructor(sim) {
    this.sim = sim; this.floor = floorOf(sim); this.air = board(sim); this.heads = []; this.byId = []; this.said = { t: NEVER, x: 0, y: 0 }; this.stood = new Int32Array(sim.hides.length); this.n = sim.level.rooms.length;
    this.next = new Float32Array(this.n); this.tick();
  }
  // Ten times a second, after the sim has stepped.
  tick() {
    const { sim, air, heads } = this, now = sim.tick;
    for (const a of sim.actors) if (ON_DUTY[a.kind] && !this.byId[a.id]) { const h = { id: a.id, a, on: air, live: true, likely: new Float32Array(this.n).fill(0.05), ft: a.ft, sureAt: NEVER, asked: NEVER, wants: NEVER, mode: '', since: -1, heard: 0, bx: 0, by: 0, bk: null, saw: false, post: '', last: '', postEnd: NEVER, calledAt: NEVER, hand: 0, limp: false, stood: null, stoodBefore: null }; heads.push(h); this.byId[a.id] = h; if (a.ft > 0) this.think(h); }
    for (const h of heads) { h.a = sim.actors[h.id]; const live = onAir(sim, h.a); if (live !== h.live) { if (live) { merge(h.on, air); h.on = air; } else h.on = copy(air); h.live = live; } }
    for (const h of heads) if (h.live) air.mates[h.id] = this.note(h.a);
    for (const h of heads) { // somebody in plain sight needs no radio
      if (h.a.down || h.a.gone) continue;
      for (const q of heads) if (q !== h && !(h.live && q.live) && !q.a.gone) { const dx = q.a.x - h.a.x, dy = q.a.y - h.a.y; if (dx * dx + dy * dy < CLOSE * CLOSE && sim.world.clear(h.a.x, h.a.y, q.a.x, q.a.y, sim.shut)) h.on.mates[q.id] = this.note(q.a); }
    }
    this.radio(); this.look();
    for (const h of heads) if (h.a.ft !== h.ft) this.think(h);
    if (now % 30 === 0) for (const h of heads) this.wonder(h);
  }
  note(a) { const g = groupOf(a), walks = g >= 2 && g <= 4; return { t: this.sim.tick, x: a.x, y: a.y, group: g, down: a.down, sees: a.sees && a.awareness > 0.3, going: walks, gx: walks ? (g === 4 ? a.places[a.at]?.x ?? a.x : a.gx) : a.x, gy: walks ? (g === 4 ? a.places[a.at]?.y ?? a.y : a.gy) : a.y }; }
  // A call reaches every working radio, and only those.
  radio() {
    const { sim, air, said } = this, r = sim.lastReport; if (!r || (r.tick === said.t && r.x === said.x && r.y === said.y)) return;
    const fresh = r.tick !== said.t; said.t = r.tick; said.x = r.x; said.y = r.y; if (!this.heads.some((h) => h.live)) return;
    if (fresh) { air.calls.unshift({ x: 0, y: 0, vx: 0, vy: 0, kind: r.kind, sure: r.sure, t: 0, by: r.by }); if (air.calls.length > 3) air.calls.pop(); air.heard++; }
    const c = air.calls[0]; if (!c) return; c.x = r.x; c.y = r.y; c.vx = fresh ? r.vx : 0; c.vy = fresh ? r.vy : 0; c.t = sim.tick;
    if (r.kind === 'vault') air.vault = true;
    if (r.kind === 'theft') for (const o of sim.objectives) if (o.kind === 'key' && o.taken && Math.abs(o.x - r.x) < 60 && Math.abs(o.y - r.y) < 60) air.gone[o.id] = 1;
  }
  look() {
    const { sim } = this;
    for (const h of this.heads) {
      const { a, on } = h; if (a.down || a.gone) continue; if (a.sees && a.awareness >= 1) h.sureAt = sim.tick;
      if (a.sees) { const p = sim.player; h.hand = p.weapon === 'stun' ? 2 : p.weapon === 'baton' ? 1 : 0; h.limp = p.slow > 0; } // what was in it when last they looked
      if (a.room >= 0 && !a.sees) on.looked[a.room] = sim.tick;
      for (const o of sim.objectives) if (o.taken && o.kind !== 'loot' && !on.gone[o.id]) { const dx = o.x - a.x, dy = o.y - a.y; if (dx * dx + dy * dy < 22500 && sim.world.clear(a.x, a.y, o.x, o.y, sim.shut)) { on.gone[o.id] = 1; if (o.kind === 'vault') on.vault = true; } }
    }
    for (let i = 0; i < sim.hides.length; i++) if (sim.hides[i].blown !== this.stood[i]) { // whoever opened it knows, and says so
      const h = sim.hides[i]; this.stood[i] = h.blown; for (const q of this.heads) if (!q.a.down && Math.abs(q.a.x - h.sx) < 60 && Math.abs(q.a.y - h.sy) < 60) q.on.blown[i] = h.blown;
    }
  }
  // New word of where they are: that room, and a little doubt.
  think(h) {
    const { a, likely: L } = h; h.ft = a.ft; const s = Math.max(0.3, Math.min(1, a.sure)), r = roomOf(this.sim, a.fx, a.fy); for (let i = 0; i < L.length; i++) L[i] = Math.max(0.01, L[i] * (1 - s)); L[r] = Math.max(L[r], s);
  }
  // No word: they could have slipped next door by now, and are not where somebody has just looked.
  wonder(h) {
    const L = h.likely, n = this.n, { next } = this.sim.world, out = this.next, looked = h.on.looked, now = this.sim.tick; out.fill(0);
    for (let i = 0; i < n; i++) { const go = L[i] > 0.04 && next[i].length ? L[i] * 0.06 : 0; out[i] += L[i] - go; if (go) for (const j of next[i]) out[j] += go / next[i].length; }
    let sum = 0; for (let i = 0; i < n; i++) { if (now - looked[i] < 30) out[i] *= 0.72; sum += out[i]; } const k = 1 / Math.max(0.4, sum); for (let i = 0; i < n; i++) L[i] = Math.min(1, Math.max(0.01, out[i] * k));
  }
  // The siren is for everybody; a quiet word over the radio is not.
  phase(h) { const p = this.sim.alarm.phase; return p >= 2 ? p : p === 1 && (h.live || h.a.nerves > 0.3) ? 1 : 0; }
  knowsVault(h) { return h.on.vault || this.sim.alarm.phase === 3; }

  // For going back to a moment, together with the sim's own snapshot.
  snapshot() { const as = this.heads.map((h) => h.a); for (const h of this.heads) h.a = null; const s = structuredClone({ air: this.air, heads: this.heads, said: this.said, stood: this.stood }); this.heads.forEach((h, i) => { h.a = as[i]; }); return s; }
  restore(snap) { Object.assign(this, structuredClone(snap)); this.byId = []; for (const h of this.heads) { h.a = this.sim.actors[h.id]; this.byId[h.id] = h; } return this; }
}
