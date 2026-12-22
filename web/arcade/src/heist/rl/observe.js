// What the agent knows, as one fixed-length Float32 vector. The browser's agent,
// the "what the agent sees" overlay and Python training all call this file.
//
// The rule: only what a player could know. People and cameras appear only with a
// clear line of sight inside the view; anyone who slips out of sight stays where
// they were last seen and fades; sounds give a direction and a loudness through
// walls; goals are the marks on the player's own display; nothing else leaks.
//
// Everything is in the world frame (+x right, +y down), because the moves are.
import { HIT } from './geom.js';
import * as V from './adapter.js';

export const VIEW = 440; // units a player sees around the runner
export const HEAR = 620; // how far a full-volume sound carries
const TOP_SPEED = 220, FADE = 8, RAYS = 32, SIGHT = 16, PEOPLE = 8, CAMERAS = 4, SOUNDS = 4, DOORS = 4, HIDES = 2, GOALS = 4;
export const GOAL_KINDS = Object.freeze(['marker', 'key', 'vault', 'exit', 'loot']);
const SOUND_KINDS = Object.freeze(['steps', 'voice', 'door', 'alarm', 'other']);
const SOUND_OF = { step: 0, dash: 0, bark: 1, say: 1, radio: 1, notice: 1, spot: 1, search: 1, lost: 1, give_up: 1, door_open: 2, door_close: 2, door_locked: 2, vent: 2, vault_open: 2, alarm_up: 3, lockdown: 3, camera_lock: 3, backup: 3 };

// name, count per row, rows, what each number is
const T = V.TOOLS.map((n) => `${n} left /3`);
const P = (list, pre) => list.map((n) => `${pre} ${n}`);
export const FIELDS = [
  ['self', 1, ['velocity x', 'velocity y', 'facing cos', 'facing sin', 'energy', 'health', 'hidden', 'light on me', 'noise I make', 'hold progress', 'something to interact with', 'can dash', ...T]],
  ['mission', 1, ['time left', 'time left, last 20 s', 'keys still needed /3', 'prize taken', 'loot carried /4', 'alarm 0', 'alarm 1', 'alarm 2', 'alarm 3', 'strongest suspicion of me', 'watched now']],
  ['goals', GOALS, ['present', 'required', ...P(GOAL_KINDS, 'is'), 'direction cos', 'direction sin', 'straight distance', 'available now']],
  ['route', 1, ['on', 'next turn cos', 'next turn sin', 'next turn distance', 'walking distance to goal']],
  ['walls', RAYS, ['free distance to walk', 'closed door', 'hiding place', 'glass']],
  ['sight', SIGHT, ['clear distance to look']],
  ['people', PEOPLE, ['present', 'in view now', 'seconds since seen', 'dx', 'dy', 'closeness', 'velocity x', 'velocity y', 'facing cos', 'facing sin', 'awareness of me', 'sees me', ...P(V.KINDS, 'is'), ...P(V.MOOD_GROUPS, 'mood')]],
  ['cameras', CAMERAS, ['present', 'dx', 'dy', 'closeness', 'facing cos', 'facing sin', 'awareness of me', 'sees me']],
  ['sounds', SOUNDS, ['present', 'direction cos', 'direction sin', 'loudness here', 'seconds ago', ...P(SOUND_KINDS, 'is')]],
  ['doors', DOORS, ['present', 'dx', 'dy', 'closeness', 'shut', 'locked']],
  ['hides', HIDES, ['present', 'dx', 'dy', 'closeness']],
  ['danger', 9, ['in a visible watcher\'s cone if I step there (stay, then the 8 moves)']],
  ['trail', 16, ['how recently I was there (8 moves at 50 units, then at 130)']],
];
export const LAYOUT = (() => { let at = 0; return FIELDS.map(([name, rows, cols]) => { const o = { name, at, rows, cols: cols.length, columns: cols }; at += rows * cols.length; return o; }); })();
export const OBS_SIZE = LAYOUT.at(-1).at + LAYOUT.at(-1).rows * LAYOUT.at(-1).cols;
const AT = Object.fromEntries(LAYOUT.map((l) => [l.name, l.at]));
const RC = Float64Array.from({ length: RAYS }, (_, i) => Math.cos((i / RAYS) * Math.PI * 2)), RS = Float64Array.from({ length: RAYS }, (_, i) => Math.sin((i / RAYS) * Math.PI * 2));
// moves: 0 stay, then 8 directions clockwise from right (+y is down)
export const MOVES = Object.freeze([[0, 0], ...Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return [Math.round(Math.cos(a) * 1e6) / 1e6, Math.round(Math.sin(a) * 1e6) / 1e6]; })]);
const TC = 32;

export class Perception {
  // memory: last-seen people, sounds that have ended and the trail. Turn it off
  // to study agents that must remember for themselves.
  constructor({ memory = true } = {}) { this.memory = memory; this.near = []; this.goalList = []; }

  reset(sim, geo) {
    this.sim = sim; this.geo = geo; this.time = 0;
    this.seen = new Map(); this.camSeen = new Map(); this.heard = new Map(); this.lootKnown = new Set();
    this.tw = Math.ceil(geo.w / TC) + 1; this.th = Math.ceil(geo.h / TC) + 1;
    this.trail = new Float32Array(this.tw * this.th).fill(-1e9);
    this.watched = 0; this.suspicion = 0;
    this.syncDoors(); this.look();
  }
  syncDoors() {
    const { sim, geo } = this; let i = 0;
    for (const d of sim.doors) geo.shut[i++] = V.doorShut(d) ? 1 : 0;
    if (geo.lastGlass > geo.firstGlass) for (let k = geo.firstGlass; k < geo.lastGlass; k++) geo.glassGone[k] = V.glassBroken(sim, k - geo.firstGlass) ? 1 : 0;
  }
  // Every tick: ears, and where I have been.
  tick(dt) {
    const { sim } = this, p = sim.player; this.time += dt;
    for (const e of sim.events) {
      if (!(e.loud > 0.02) || e.id === 'player') continue;
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy), here = e.loud * (1 - d / (HEAR * (0.35 + 0.65 * e.loud)));
      if (here <= 0.01 || d < 12) continue;
      const key = e.id === null || e.id === undefined ? `${e.type}@${Math.round(e.x / 40)},${Math.round(e.y / 40)}` : `${SOUND_OF[e.type] === 2 ? 'd' : 'a'}${e.id}`;
      const h = this.heard.get(key); if (h && h.here > here && this.time - h.t < 0.3) continue;
      this.heard.set(key, { x: e.x, y: e.y, here, t: this.time, kind: SOUND_OF[e.type] ?? 4, actor: SOUND_OF[e.type] <= 1 ? e.id : null });
    }
    this.trail[((p.y / TC) | 0) * this.tw + ((p.x / TC) | 0)] = this.time;
  }
  // Every decision: eyes.
  look() {
    const { sim, geo } = this, p = sim.player; let watched = 0, suspicion = 0;
    for (const a of sim.actors) {
      const d = Math.hypot(a.x - p.x, a.y - p.y), vis = d < 14 || (d < VIEW && geo.clear(p.x, p.y, a.x, a.y));
      if (vis) {
        let m = this.seen.get(a.id); if (!m) this.seen.set(a.id, (m = {}));
        m.x = a.x; m.y = a.y; m.vx = a.vx; m.vy = a.vy; m.f = a.facing; m.k = V.kindOf(a); m.m = V.moodOf(a); m.aw = a.awareness; m.s = a.sees ? 1 : 0; m.t = this.time; m.a = a;
      }
      if (a.awareness > suspicion) suspicion = a.awareness; if (a.sees) watched = 1;
    }
    for (const c of sim.cameras) {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < VIEW && geo.clear(p.x, p.y, c.x + (p.x - c.x) * 0.06, c.y + (p.y - c.y) * 0.06)) this.camSeen.set(c.id, c);
      else if (!this.memory) this.camSeen.delete(c.id);
      if ((c.awareness || 0) > suspicion) suspicion = c.awareness; if (c.sees) watched = 1;
    }
    this.watched = watched; this.suspicion = suspicion;
  }

  // goals: [{ kind, x, y, required, done, ready }]; route: null or { cos, sin, near, far }
  write(out, o, goals, route, clock) {
    const { sim, geo, time } = this, p = sim.player;
    out.fill(0, o, o + OBS_SIZE);
    let k = o + AT.self;
    out[k++] = p.vx / TOP_SPEED; out[k++] = p.vy / TOP_SPEED; out[k++] = Math.cos(p.facing); out[k++] = Math.sin(p.facing);
    out[k++] = p.energy; out[k++] = p.health / V.maxHealth(sim); out[k++] = p.hidden ? 1 : 0; out[k++] = p.light; out[k++] = p.noise; out[k++] = Math.min(1, V.holdProgress(sim));
    out[k++] = V.canInteract(sim) ? 1 : 0; out[k++] = V.canDash(sim) ? 1 : 0; for (const t of V.TOOLS) out[k++] = Math.min(1, V.toolCount(sim, t) / 3);
    k = o + AT.mission;
    let keys = 0, loot = 0, prize = 0; for (const g of goals) { if (g.kind === 'key' && !g.done) keys++; if (g.kind === 'vault' && g.done) prize = 1; if (g.kind === 'loot' && g.done) loot++; }
    out[k++] = clock.left / clock.limit; out[k++] = Math.min(1, clock.left / 20); out[k++] = Math.min(1, keys / 3); out[k++] = prize; out[k++] = Math.min(1, loot / 4);
    out[k + Math.min(3, sim.alarm.phase | 0)] = 1; k += 4; out[k++] = this.suspicion; out[k++] = this.watched;
    this._goals(out, o + AT.goals, goals);
    k = o + AT.route; if (route) { out[k] = 1; out[k + 1] = route.cos; out[k + 2] = route.sin; out[k + 3] = Math.min(1, route.near / VIEW); out[k + 4] = route.far / (route.far + 600); }
    k = o + AT.walls;
    const far = o + AT.sight;
    for (let i = 0; i < RAYS; i++) { out[k++] = geo.ray(p.x, p.y, RC[i], RS[i], VIEW, true) / VIEW; const h = geo.hitKind; if (!(i & 1)) out[far + (i >> 1)] = geo.eye / VIEW; if (h === HIT.DOOR) out[k] = 1; else if (h === HIT.HIDE) out[k + 1] = 1; else if (h === HIT.GLASS) out[k + 2] = 1; k += 3; }
    this._people(out, o + AT.people); this._cameras(out, o + AT.cameras); this._sounds(out, o + AT.sounds); this._doors(out, o + AT.doors); this._hides(out, o + AT.hides); this._danger(out, o + AT.danger);
    if (this.memory) {
      k = o + AT.trail;
      for (const r of [50, 130]) for (let m = 1; m < 9; m++) {
        const x = ((p.x + MOVES[m][0] * r) / TC) | 0, y = ((p.y + MOVES[m][1] * r) / TC) | 0;
        out[k++] = x < 0 || y < 0 || x >= this.tw || y >= this.th ? 0 : Math.exp((this.trail[y * this.tw + x] - time) / 15);
      }
    }
  }
  _goals(out, k, goals) {
    const { sim, geo } = this, p = sim.player, list = this.goalList; list.length = 0;
    for (const g of goals) {
      if (g.done) continue;
      const d = Math.hypot(g.x - p.x, g.y - p.y);
      if (g.kind === 'loot' && !this.lootKnown.has(g)) { if (d < VIEW && geo.clear(p.x, p.y, g.x, g.y)) this.lootKnown.add(g); else continue; }
      g._d = d + (g.required ? 0 : 3000) + (g.ready ? 0 : 1500); list.push(g); g._r = d;
    }
    list.sort((a, b) => a._d - b._d);
    const cols = LAYOUT[2].cols;
    for (let i = 0; i < Math.min(GOALS, list.length); i++, k += cols) {
      const g = list[i], d = g._r || 1;
      out[k] = 1; out[k + 1] = g.required ? 1 : 0; out[k + 2 + GOAL_KINDS.indexOf(g.kind)] = 1;
      out[k + 7] = (g.x - p.x) / d; out[k + 8] = (g.y - p.y) / d; out[k + 9] = d / (d + 400); out[k + 10] = g.ready ? 1 : 0;
    }
  }
  _people(out, k) {
    const { sim, time, near } = this, p = sim.player; near.length = 0;
    for (const [id, m] of this.seen) {
      m.age = time - m.t; if (m.age > (this.memory ? FADE : 0.001)) { this.seen.delete(id); continue; }
      m.d = Math.hypot(m.x - p.x, m.y - p.y); near.push(m);
    }
    near.sort((a, b) => a.d + a.age * 60 - b.d - b.age * 60);
    const cols = LAYOUT[6].cols;
    for (let i = 0; i < Math.min(PEOPLE, near.length); i++, k += cols) {
      const m = near[i];
      out[k] = 1; out[k + 1] = m.age < 0.001 ? 1 : 0; out[k + 2] = m.age / FADE; out[k + 3] = clip((m.x - p.x) / VIEW); out[k + 4] = clip((m.y - p.y) / VIEW); out[k + 5] = Math.exp(-m.d / 120);
      out[k + 6] = m.vx / TOP_SPEED; out[k + 7] = m.vy / TOP_SPEED; out[k + 8] = Math.cos(m.f); out[k + 9] = Math.sin(m.f); out[k + 10] = m.aw; out[k + 11] = m.age < 0.001 ? m.s : 0;
      out[k + 12 + m.k] = 1; out[k + 12 + V.KINDS.length + m.m] = 1;
    }
  }
  _cameras(out, k) {
    const { sim } = this, p = sim.player, list = [...this.camSeen.values()].map((c) => [Math.hypot(c.x - p.x, c.y - p.y), c]).filter((c) => c[0] < VIEW * 1.3).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(CAMERAS, list.length); i++, k += 8) { const [d, c] = list[i]; out[k] = 1; out[k + 1] = clip((c.x - p.x) / VIEW); out[k + 2] = clip((c.y - p.y) / VIEW); out[k + 3] = Math.exp(-d / 120); out[k + 4] = Math.cos(c.facing); out[k + 5] = Math.sin(c.facing); out[k + 6] = c.awareness || 0; out[k + 7] = c.sees ? 1 : 0; }
  }
  _sounds(out, k) {
    const { sim, time } = this, p = sim.player, list = [];
    for (const [key, h] of this.heard) {
      const age = time - h.t; if (age > (this.memory ? 2 : 0.11)) { this.heard.delete(key); continue; }
      const m = h.actor === null ? null : this.seen.get(h.actor); if (m && m.t === time) continue; // you can see who that is
      h.w = h.here * (1 - age / 2.2); list.push(h);
    }
    list.sort((a, b) => b.w - a.w);
    for (let i = 0; i < Math.min(SOUNDS, list.length); i++, k += 10) { const h = list[i], dx = h.x - p.x, dy = h.y - p.y, d = Math.hypot(dx, dy) || 1; out[k] = 1; out[k + 1] = dx / d; out[k + 2] = dy / d; out[k + 3] = h.here; out[k + 4] = (time - h.t) / 2; out[k + 5 + h.kind] = 1; }
  }
  _doors(out, k) {
    const { sim } = this, p = sim.player, list = [];
    for (const d of sim.doors) { const x = (d.a[0] + d.b[0]) / 2 - p.x, y = (d.a[1] + d.b[1]) / 2 - p.y, r = Math.hypot(x, y); if (r < VIEW) list.push([r, x, y, d]); }
    list.sort((a, b) => a[0] - b[0]); let n = 0;
    for (const [r, x, y, d] of list) { if (n === DOORS) break; if (this.geo.ray(p.x, p.y, x / r, y / r, r, false) < r - 6) continue; out[k] = 1; out[k + 1] = x / VIEW; out[k + 2] = y / VIEW; out[k + 3] = Math.exp(-r / 120); out[k + 4] = V.doorShut(d) ? 1 : 0; out[k + 5] = V.doorLocked(sim, d) ? 1 : 0; k += 6; n++; }
  }
  _hides(out, k) {
    const { sim, geo } = this, p = sim.player; let a = null, b = null, ad = VIEW, bd = VIEW;
    for (const h of sim.level.props) { if (!h.hide) continue; const d = Math.hypot(h.x - p.x, h.y - p.y); if (d >= bd) continue; const t = Math.max(0, 1 - (Math.max(h.w, h.h) / 2 + 2) / (d || 1)); if (!geo.clear(p.x, p.y, p.x + (h.x - p.x) * t * 0.98, p.y + (h.y - p.y) * t * 0.98)) continue; if (d < ad) { b = a; bd = ad; a = h; ad = d; } else { b = h; bd = d; } }
    for (const [h, d] of [[a, ad], [b, bd]]) if (h) { out[k] = 1; out[k + 1] = (h.x - p.x) / VIEW; out[k + 2] = (h.y - p.y) / VIEW; out[k + 3] = Math.exp(-d / 120); k += 4; }
  }
  _danger(out, k) {
    const { sim } = this, p = sim.player;
    const cone = (x, y, f, range, half) => { for (let m = 0; m < 9; m++) { const dx = p.x + MOVES[m][0] * 44 - x, dy = p.y + MOVES[m][1] * 44 - y, d = Math.hypot(dx, dy); if (d >= range) continue; let a = Math.abs(Math.atan2(dy, dx) - f) % (Math.PI * 2); if (a > Math.PI) a = Math.PI * 2 - a; if (a > half + 0.08) continue; const v = 1 - 0.7 * (d / range); if (v > out[k + m]) out[k + m] = v; } };
    for (const m of this.near) if (m.age < 0.001 && m.m !== 3) { const [r, h] = V.coneOf(m.a); cone(m.x, m.y, m.f, r, h); }
    for (const c of this.camSeen.values()) { const [r, h] = V.cameraCone(c); cone(c.x, c.y, c.facing, r, h); }
  }
}
const clip = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);

// The vector as named rows, for overlays, tests and people.
export function describe(out, o = 0) {
  return Object.fromEntries(LAYOUT.map((l) => [l.name, Array.from({ length: l.rows }, (_, r) => Object.fromEntries(l.columns.map((c, i) => [c, out[o + l.at + r * l.cols + i]])))]));
}
