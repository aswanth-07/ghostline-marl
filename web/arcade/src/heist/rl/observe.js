// What the agent knows, as one fixed-length Float32 vector. The browser's agent,
// the "what the agent sees" overlay and Python training all call this file.
//
// The rule: only what a player could know. People and cameras appear only with a
// clear line of sight inside the view, or while a console the runner has hacked
// shows them; anyone who slips out of sight stays where they were last seen and
// fades; sounds give a direction and a loudness through walls; goals are the
// marks on the player's own display; nothing else leaks.
//
// Everything is in the world frame (+x right, +y down), because the moves are.
import { Exact } from '../level/exact.js';
import { exp } from './curves.js';
import { HIT } from './geom.js';
import { RUN, Ways } from './ways.js';
import * as V from './adapter.js';

export const VIEW = 440; // units a player sees around the runner
export const HEAR = 620; // how far a full-volume sound carries
const TOP_SPEED = 220, FADE = 8, RAYS = 32, SIGHT = 16, PEOPLE = 8, CAMERAS = 4, SOUNDS = 4, DOORS = 4, HIDES = 3, GADGETS = 4, GOALS = 4, DARTS = 2;
export const GOAL_KINDS = Object.freeze(['marker', 'key', 'vault', 'exit', 'loot']);
const SOUND_KINDS = Object.freeze(['steps', 'voice', 'door', 'alarm', 'other']);
const SOUND_OF = { step: 0, dash: 0, land: 0, bump: 0, bark: 1, say: 1, radio: 1, notice: 1, spot: 1, search: 1, lost: 1, give_up: 1, windup: 1, strike: 1, door_open: 2, door_close: 2, door_locked: 2, vent: 2, vault_open: 2, alarm_up: 3, lockdown: 3, camera_notice: 3, camera_lock: 3, backup: 3 };

// name, rows, what each number in a row is
const P = (list, pre) => list.map((n) => `${pre} ${n}`);
export const FIELDS = [
  ['self', 1, ['velocity x', 'velocity y', 'facing cos', 'facing sin', 'energy', 'health', 'can dash', 'light on me', 'noise I make', 'hidden', 'my locker is being opened', 'reeling from a hit', 'cannot be hit yet', 'blending in with staff', 'dragging someone', ...V.TOOLS.map((n) => `${n} left /3`), 'takedowns left /3', 'blows pass through me', 'legs slow from a dart', 'next heart growing back', 'seconds in this hiding place, t / (t + 10)']],
  ['hands', 1, ['hold progress', 'button still down', 'seconds left to hold, t / (t + 6)', 'how shaken the vault is', 'the vault has called for help', ...P(V.PROMPTS, 'interact would:')]],
  ['mission', 1, ['time left', 'time left, last 20 s', 'keys still needed /3', 'prize taken', 'loot carried /4', 'alarm 0', 'alarm 1', 'alarm 2', 'alarm 3', 'strongest suspicion of me', 'watched now', 'seconds since I was watched, t / (t + 10)', ...P(V.ACCESS, 'standing in a room that is')]],
  ['goals', GOALS, ['present', 'required', ...P(GOAL_KINDS, 'is'), 'direction cos', 'direction sin', 'straight distance', 'available now']],
  ['route', 1, ['on', 'next turn cos', 'next turn sin', 'next turn distance', 'walking distance to goal']],
  ['walls', RAYS, ['free distance to walk', 'closed door', 'hiding place', 'glass', 'low furniture']],
  ['sight', SIGHT, ['clear distance to look']],
  ['people', PEOPLE, ['present', 'in view now', 'seconds since seen', 'dx', 'dy', 'closeness', 'velocity x', 'velocity y', 'looking cos', 'looking sin', 'awareness of me', 'sees me', 'about to strike', 'seconds until the blow', 'how far it reaches', ...P(V.BLOWS, 'blow is a'), ...P(V.KINDS, 'is'), ...P(V.MOOD_GROUPS, 'mood'), 'lost their radio to me']],
  ['cameras', CAMERAS, ['present', 'dx', 'dy', 'closeness', 'looking cos', 'looking sin', 'awareness of me', 'sees me', 'switched off']],
  ['sounds', SOUNDS, ['present', 'direction cos', 'direction sin', 'loudness here', 'seconds ago', ...P(SOUND_KINDS, 'is')]],
  ['doors', DOORS, ['present', 'dx', 'dy', 'closeness', 'shut', 'locked']],
  ['hides', HIDES, ['present', 'dx', 'dy', 'closeness', 'how recently I left it', 'no use for now: seconds left / 60']],
  ['gadgets', GADGETS, ['present', 'dx', 'dy', 'closeness', 'on or ready', ...P(V.GADGETS, 'is')]],
  ['darts', DARTS, ['present', 'dx', 'dy', 'flying cos', 'flying sin', 'seconds until it passes me']],
  ['danger', 9, ['in a visible watcher\'s cone if I step there (stay, then the 8 moves)']],
  ['blows', 9, ['in the way of a blow or dart I can see coming if I walk there (stay, then the 8 moves)']],
  ['ways', 8, ['how far that way goes', 'a place out of sight that way', 'a hiding place that way', 'someone that way', 'head start on whoever is after me']],
  ['trail', 16, ['how recently I was there (8 moves at 50 units, then at 130)']],
];
export const LAYOUT = (() => { let at = 0; return FIELDS.map(([name, rows, cols]) => { const o = { name, at, rows, cols: cols.length, columns: cols }; at += rows * cols.length; return o; }); })();
export const OBS_SIZE = LAYOUT.at(-1).at + LAYOUT.at(-1).rows * LAYOUT.at(-1).cols;
const AT = Object.fromEntries(LAYOUT.map((l) => [l.name, l.at])), COLS = Object.fromEntries(LAYOUT.map((l) => [l.name, l.cols]));
// Where a named number sits, so nothing else counts columns by hand.
export const slot = (field, column) => { const l = LAYOUT.find((q) => q.name === field), i = l.columns.indexOf(column); if (i < 0) throw new Error(`no ${column} in ${field}`); return l.at + i; };
const RC = Float64Array.from({ length: RAYS }, (_, i) => Exact.cos((i / RAYS) * Math.PI * 2)), RS = Float64Array.from({ length: RAYS }, (_, i) => Exact.sin((i / RAYS) * Math.PI * 2));
// moves: 0 stay, then 8 directions clockwise from right (+y is down)
export const MOVES = Object.freeze([[0, 0], ...Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return [Math.round(Exact.cos(a) * 1e6) / 1e6, Math.round(Exact.sin(a) * 1e6) / 1e6]; })]);
const TC = 32, ways = new Ways();

export class Perception {
  // memory: last-seen people, sounds that have ended and the trail. Turn it off
  // to study agents that must remember for themselves.
  constructor({ memory = true } = {}) { this.memory = memory; this.near = []; this.goalList = []; this.list = []; }

  reset(sim, geo, routes) {
    this.sim = sim; this.geo = geo; this.routes = routes; this.time = 0; this.locked = new Uint8Array(sim.doors.length);
    this.seen = new Map(); this.camSeen = new Map(); this.heard = new Map(); this.lootKnown = new Set();
    this.hidT = 0; this.x = sim.player.x; this.y = sim.player.y; this.vx = this.vy = 0; this.lastWatched = -1e9; this.left = new Map();
    this.tw = Math.ceil(geo.w / TC) + 1; this.th = Math.ceil(geo.h / TC) + 1;
    this.trail = new Float32Array(this.tw * this.th).fill(-1e9);
    this.syncDoors(); this.look();
  }
  syncDoors() {
    const { sim, geo } = this, n = sim.doors.length;
    for (let i = 0; i < n; i++) geo.shut[i] = V.doorShut(sim, i) ? 1 : 0;
    for (let k = geo.firstGlass; k < geo.lastGlass; k++) geo.glassGone[k] = V.glassBroken(sim, k - geo.firstGlass) ? 1 : 0;
  }
  // Every tick: ears, and where I have been.
  tick(dt) {
    const { sim } = this, p = sim.player; this.time += dt;
    this.vx = (p.x - this.x) / dt; this.vy = (p.y - this.y) / dt; this.x = p.x; this.y = p.y; // what my legs achieve, walls included
    for (const e of sim.events) {
      const kind = SOUND_OF[e.type] ?? 4, someone = kind <= 1;
      if (!(e.loud > 0.02) || (someone && e.id === V.PLAYER)) continue;
      const dx = e.x - p.x, dy = e.y - p.y, d = Exact.hypot(dx, dy), here = e.loud * (1 - d / (HEAR * (0.35 + 0.65 * e.loud)));
      if (here <= 0.01 || d < 26) continue; // at arm's length it is the runner's own doing
      const key = someone ? e.id : kind === 2 ? 1000 + e.id : 100000 + ((e.y / 40) | 0) * 512 + ((e.x / 40) | 0);
      const h = this.heard.get(key); if (h && h.here > here && this.time - h.t < 0.3) continue;
      this.heard.set(key, { x: e.x, y: e.y, here, t: this.time, kind, actor: someone ? e.id : -1 });
    }
    this.trail[((p.y / TC) | 0) * this.tw + ((p.x / TC) | 0)] = this.time;
    if (V.watched(sim)) this.lastWatched = this.time;
    this.hidT = p.hidden ? this.hidT + dt : 0; if (p.hide >= 0) this.left.set(p.hide, this.time);
  }
  // Every decision: eyes.
  look() {
    const { sim, geo } = this, x = V.eyeX(sim), y = V.eyeY(sim), all = V.showsEveryone(sim);
    for (const a of sim.actors) {
      if (V.isAway(a)) { this.seen.delete(a.id); continue; }
      const d = Exact.hypot(a.x - x, a.y - y);
      if (all || d < 14 || (d < VIEW && geo.clear(x, y, a.x, a.y))) {
        let m = this.seen.get(a.id); if (!m) this.seen.set(a.id, (m = { a }));
        m.x = a.x; m.y = a.y; m.vx = a.vx; m.vy = a.vy; m.f = V.lookOf(a); m.k = V.kindOf(a); m.m = V.moodOf(a); m.aw = a.awareness; m.s = a.sees ? 1 : 0; m.b = V.blowOf(a); m.in = V.blowIn(a); m.r = V.blowReach(a); m.t = this.time;
      }
    }
    for (const c of sim.cameras) {
      const d = Exact.hypot(c.x - x, c.y - y);
      if (all || (d < VIEW && geo.clear(x, y, c.x + (x - c.x) * 0.06, c.y + (y - c.y) * 0.06))) this.camSeen.set(c.id, c);
      else if (!this.memory) this.camSeen.delete(c.id);
    }
  }

  // goals: [{ kind, x, y, required, done, ready }]; route: null or { cos, sin, near, far }
  write(out, o, goals, route, clock) {
    const { sim, geo, time } = this, p = sim.player;
    out.fill(0, o, o + OBS_SIZE);
    let k = o + AT.self;
    out[k++] = Math.max(-2, Math.min(2, this.vx / TOP_SPEED)); out[k++] = Math.max(-2, Math.min(2, this.vy / TOP_SPEED)); out[k++] = Exact.cos(p.facing); out[k++] = Exact.sin(p.facing);
    out[k++] = p.energy; out[k++] = p.health / p.maxHealth; out[k++] = V.canDash(sim) ? 1 : 0; out[k++] = p.light; out[k++] = p.noise; out[k++] = p.hidden ? 1 : 0;
    out[k++] = p.burst > 0 ? 1 : 0; out[k++] = p.stagger > 0 ? 1 : 0; out[k++] = Math.min(1, p.safe / 60); out[k++] = p.crowd >= 2 ? 1 : 0; out[k++] = p.carrying !== null ? 1 : 0;
    for (const t of V.TOOLS) out[k++] = Math.min(1, V.toolCount(sim, t) / 3); out[k++] = Math.min(1, V.patches(sim) / 3);
    out[k++] = V.untouchable(sim); out[k++] = V.slowed(sim); out[k++] = p.mend; if (this.memory) out[k] = this.hidT / (this.hidT + 10);
    k = o + AT.hands; const q = V.promptOf(sim); out[k] = Math.min(1, V.holdProgress(sim)); out[k + 1] = V.buttonHeld(sim) ? 1 : 0; if (q >= 0) { const t = V.promptHold(sim); out[k + 2] = t / (t + 6); if (V.PROMPTS[q] === 'vault') { out[k + 3] = V.vaultShake(sim); out[k + 4] = V.vaultCalled(sim); } out[k + 5 + q] = 1; }
    k = o + AT.mission;
    let keys = 0, loot = 0, prize = 0; for (const g of goals) { if (g.kind === 'key' && !g.done) keys++; if (g.kind === 'vault' && g.done) prize = 1; if (g.kind === 'loot' && g.done) loot++; }
    out[k++] = clock.left / clock.limit; out[k++] = Math.min(1, clock.left / 20); out[k++] = Math.min(1, keys / 3); out[k++] = prize; out[k++] = Math.min(1, loot / 4);
    out[k + Math.min(3, sim.alarm.phase | 0)] = 1; k += 4; out[k++] = V.suspicion(sim); out[k++] = V.watched(sim) ? 1 : 0; { const t = time - this.lastWatched; out[k++] = this.memory ? t / (t + 10) : 0; }
    const room = V.roomAccess(sim); if (room >= 0) out[k + room] = 1;
    this._goals(out, o + AT.goals, goals);
    k = o + AT.route; if (route) { out[k] = 1; out[k + 1] = route.cos; out[k + 2] = route.sin; out[k + 3] = Math.min(1, route.near / VIEW); out[k + 4] = route.far / (route.far + 600); }
    k = o + AT.walls;
    const far = o + AT.sight, ex = V.eyeX(sim), ey = V.eyeY(sim);
    for (let i = 0; i < RAYS; i++) {
      out[k++] = geo.ray(ex, ey, RC[i], RS[i], VIEW, true) / VIEW; const h = geo.hitKind; if (!(i & 1)) out[far + (i >> 1)] = geo.eye / VIEW;
      if (h === HIT.DOOR) out[k] = 1; else if (h === HIT.HIDE) out[k + 1] = 1; else if (h === HIT.GLASS) out[k + 2] = 1; else if (h === HIT.LOW) out[k + 3] = 1; k += 4;
    }
    this._people(out, o + AT.people); this._cameras(out, o + AT.cameras); this._sounds(out, o + AT.sounds); this._doors(out, o + AT.doors); this._hides(out, o + AT.hides); this._gadgets(out, o + AT.gadgets); this._darts(out, o + AT.darts); this._danger(out, o + AT.danger); this._blows(out, o + AT.blows, o + AT.walls); this._ways(out, o + AT.ways, ex, ey);
    if (this.memory) {
      k = o + AT.trail;
      for (const r of [50, 130]) for (let m = 1; m < 9; m++) {
        const x = ((p.x + MOVES[m][0] * r) / TC) | 0, y = ((p.y + MOVES[m][1] * r) / TC) | 0;
        out[k++] = x < 0 || y < 0 || x >= this.tw || y >= this.th ? 0 : exp((this.trail[y * this.tw + x] - time) / 15);
      }
    }
  }
  _goals(out, k, goals) {
    const { sim, geo } = this, p = sim.player, list = this.goalList; list.length = 0;
    for (const g of goals) {
      if (g.done) continue;
      const d = Exact.hypot(g.x - p.x, g.y - p.y);
      if (g.kind === 'loot' && !this.lootKnown.has(g)) { if (d < VIEW && geo.clear(p.x, p.y, g.x, g.y)) this.lootKnown.add(g); else continue; }
      g._d = d + (g.required ? 0 : 3000) + (g.ready ? 0 : 1500); list.push(g); g._r = d;
    }
    list.sort((a, b) => a._d - b._d);
    const cols = COLS.goals;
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
      m.d = Exact.hypot(m.x - p.x, m.y - p.y); near.push(m);
    }
    near.sort((a, b) => a.d + a.age * 60 - b.d - b.age * 60);
    const cols = COLS.people;
    for (let i = 0; i < Math.min(PEOPLE, near.length); i++, k += cols) {
      const m = near[i];
      out[k] = 1; out[k + 1] = m.age < 0.001 ? 1 : 0; out[k + 2] = m.age / FADE; out[k + 3] = clip((m.x - p.x) / VIEW); out[k + 4] = clip((m.y - p.y) / VIEW); out[k + 5] = exp(-m.d / 120);
      out[k + 6] = Math.max(-2, Math.min(2, m.vx / TOP_SPEED)); out[k + 7] = Math.max(-2, Math.min(2, m.vy / TOP_SPEED)); out[k + 8] = Exact.cos(m.f); out[k + 9] = Exact.sin(m.f); out[k + 10] = m.aw; out[k + 11] = m.age < 0.001 ? m.s : 0;
      if (m.b >= 0 && m.age < 0.001) { out[k + 12] = 1; out[k + 13] = Math.min(1, m.in); out[k + 14] = Math.min(1, m.r / 300); out[k + 15 + m.b] = 1; }
      const q = k + 15 + V.BLOWS.length; out[q + m.k] = 1; out[q + V.KINDS.length + m.m] = 1; out[q + V.KINDS.length + V.MOOD_GROUPS.length] = V.isMute(m.a);
    }
  }
  _cameras(out, k) {
    const { sim } = this, p = sim.player, list = [...this.camSeen.values()].map((c) => [Exact.hypot(c.x - p.x, c.y - p.y), c]).filter((c) => c[0] < VIEW * 1.3).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(CAMERAS, list.length); i++, k += 9) { const [d, c] = list[i]; out[k] = 1; out[k + 1] = clip((c.x - p.x) / VIEW); out[k + 2] = clip((c.y - p.y) / VIEW); out[k + 3] = exp(-d / 120); out[k + 4] = Exact.cos(c.look); out[k + 5] = Exact.sin(c.look); out[k + 6] = c.awareness; out[k + 7] = c.sees ? 1 : 0; out[k + 8] = V.cameraOn(sim, c) ? 0 : 1; }
  }
  _sounds(out, k) {
    const { sim, time } = this, p = sim.player, list = [];
    for (const [key, h] of this.heard) {
      const age = time - h.t; if (age > (this.memory ? 2 : 0.11)) { this.heard.delete(key); continue; }
      const m = h.actor < 0 ? null : this.seen.get(h.actor); if (m && m.t === time) continue; // you can see who that is
      h.w = h.here * (1 - age / 2.2); list.push(h);
    }
    list.sort((a, b) => b.w - a.w);
    for (let i = 0; i < Math.min(SOUNDS, list.length); i++, k += 10) { const h = list[i], dx = h.x - p.x, dy = h.y - p.y, d = Exact.hypot(dx, dy) || 1; out[k] = 1; out[k + 1] = dx / d; out[k + 2] = dy / d; out[k + 3] = h.here; out[k + 4] = (time - h.t) / 2; out[k + 5 + h.kind] = 1; }
  }
  _doors(out, k) {
    const { sim } = this, p = sim.player, list = [];
    for (const d of sim.doors) { const x = (d.a[0] + d.b[0]) / 2 - p.x, y = (d.a[1] + d.b[1]) / 2 - p.y, r = Exact.hypot(x, y); if (r < VIEW) list.push([r, x, y, d]); }
    list.sort((a, b) => a[0] - b[0]); let n = 0;
    for (const [r, x, y, d] of list) { if (n === DOORS) break; if (this.geo.ray(p.x, p.y, x / r, y / r, r, false) < r - 10) continue; out[k] = 1; out[k + 1] = x / VIEW; out[k + 2] = y / VIEW; out[k + 3] = exp(-r / 120); out[k + 4] = V.doorShut(sim, d.id) ? 1 : 0; out[k + 5] = V.doorLocked(sim, d) ? 1 : 0; k += 6; n++; }
  }
  // Hiding places in view that nobody is stuffed into, by where you stand to open them.
  _hides(out, k) {
    const { sim, geo } = this, p = sim.player, list = this.list; list.length = 0;
    for (const h of sim.hides) { if (h.actor >= 0) continue; const x = h.sx - p.x, y = h.sy - p.y, d = x * x + y * y; if (d < VIEW * VIEW) list.push([d, x, y, h.id]); }
    list.sort((a, b) => a[0] - b[0]); let n = 0;
    for (const [q, x, y, id] of list) { if (n === HIDES) break; if (!geo.clear(p.x, p.y, p.x + x, p.y + y)) continue; out[k] = 1; out[k + 1] = x / VIEW; out[k + 2] = y / VIEW; out[k + 3] = exp(-Math.sqrt(q) / 120); if (this.memory) out[k + 4] = exp(((this.left.get(id) ?? -1e9) - this.time) / 10); out[k + 5] = Math.min(1, V.spoilt(sim, id) / 60); k += COLS.hides; n++; }
  }
  _gadgets(out, k) {
    const { sim, geo } = this, p = sim.player, list = this.list; list.length = 0;
    V.gadgets(sim, (kind, x, y, on) => { const dx = x - p.x, dy = y - p.y, d = dx * dx + dy * dy; if (d < VIEW * VIEW) list.push([d, dx, dy, kind, on]); });
    list.sort((a, b) => a[0] - b[0]); let n = 0;
    for (const [q, x, y, kind, on] of list) { if (n === GADGETS) break; if (!geo.clear(p.x, p.y, p.x + x * 0.94, p.y + y * 0.94)) continue; out[k] = 1; out[k + 1] = x / VIEW; out[k + 2] = y / VIEW; out[k + 3] = exp(-Math.sqrt(q) / 120); out[k + 4] = on; out[k + 5 + kind] = 1; k += COLS.gadgets; n++; }
  }
  // Darts in the air that the runner can see.
  _darts(out, k) {
    const { sim, geo } = this, p = sim.player, list = this.flying || (this.flying = []); list.length = 0;
    V.darts(sim, (x, y, vx, vy) => { const dx = x - p.x, dy = y - p.y, d = Exact.hypot(dx, dy); if (d < VIEW && geo.clear(p.x, p.y, x, y)) list.push([d, dx, dy, vx, vy]); });
    list.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(DARTS, list.length); i++, k += COLS.darts) { const [, dx, dy, vx, vy] = list[i], v = Exact.hypot(vx, vy) || 1; out[k] = 1; out[k + 1] = dx / VIEW; out[k + 2] = dy / VIEW; out[k + 3] = vx / v; out[k + 4] = vy / v; out[k + 5] = clip(-(dx * vx + dy * vy) / (v * v)); }
  }
  // Where blows are about to land: the line each one will take from the way it is
  // aimed now, against where a walking runner would be when it comes.
  _blows(out, k, walls) {
    const { sim } = this, p = sim.player, cols = COLS.walls * 4;
    const line = (x, y, c, s, length, wide, when) => {
      const walk = V.WALK * Math.min(0.8, when);
      for (let m = 0; m < 9; m++) {
        const go = m ? Math.min(walk, out[walls + (m - 1) * cols] * VIEW) : 0, v = clip((wide + 10 - offLine(p.x + MOVES[m][0] * go, p.y + MOVES[m][1] * go, x, y, c, s, length)) / 10);
        if (v > out[k + m]) out[k + m] = v;
      }
    };
    for (const m of this.near) if (m.b >= 0 && m.age < 0.001) { const dart = V.BLOWS[m.b] === 'dart', d = Exact.hypot(p.x - m.x, p.y - m.y); line(m.x, m.y, Exact.cos(m.a.facing), Exact.sin(m.a.facing), dart ? 300 : Math.max(0, m.r - 26), dart ? 13 : 26, m.in + (dart ? d / 430 : 0.08)); }
    for (const [, dx, dy, vx, vy] of this.flying) { const v = Exact.hypot(vx, vy) || 1, t = -(dx * vx + dy * vy) / (v * v); if (t > 0) line(p.x + dx, p.y + dy, vx / v, vy / v, 300, 13, t); }
  }
  // Which way could I run: see ways.js. People count from where they were last seen.
  _ways(out, k, x, y) {
    const { sim, near, locked } = this, people = [], hides = [];
    for (const m of near) if (m.m !== 3 && m.age < 3) people.push({ x: m.x, y: m.y, hunts: m.m === 2, guards: V.isThreat(m.a) });
    for (const h of sim.hides) if (h.actor < 0 && !V.spoilt(sim, h.id) && Math.abs(h.sx - x) < RUN && Math.abs(h.sy - y) < RUN) hides.push({ x: h.sx, y: h.sy });
    for (let i = 0; i < locked.length; i++) locked[i] = V.doorLocked(sim, sim.doors[i]) ? 1 : 0;
    ways.write(out, k, this.routes, x, y, { people, hides, locked, shut: this.geo.shut });
  }
  _danger(out, k) {
    const { sim } = this, p = sim.player;
    const cone = (x, y, f, range, half) => { for (let m = 0; m < 9; m++) { const dx = p.x + MOVES[m][0] * 44 - x, dy = p.y + MOVES[m][1] * 44 - y, d = Exact.hypot(dx, dy); if (d >= range) continue; let a = Math.abs(Exact.atan2(dy, dx) - f) % (Math.PI * 2); if (a > Math.PI) a = Math.PI * 2 - a; if (a > half + 0.08) continue; const v = 1 - 0.7 * (d / range); if (v > out[k + m]) out[k + m] = v; } };
    for (const m of this.near) if (m.age < 0.001 && m.m !== 3) cone(m.x, m.y, m.f, V.reachOf(m.a, p.light), V.spreadOf(m.a));
    for (const c of this.camSeen.values()) if (V.cameraOn(sim, c)) cone(c.x, c.y, c.look, c.range, c.cone);
  }
}
// How far a point is from the line a blow or a dart will travel.
const offLine = (x, y, ax, ay, c, s, length) => { const t = Math.max(0, Math.min(length, (x - ax) * c + (y - ay) * s)); return Exact.hypot(x - ax - c * t, y - ay - s * t); };
const clip = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);

// The vector as named rows, for overlays, tests and people.
export function describe(out, o = 0) {
  return Object.fromEntries(LAYOUT.map((l) => [l.name, Array.from({ length: l.rows }, (_, r) => Object.fromEntries(l.columns.map((c, i) => [c, out[o + l.at + r * l.cols + i]])))]));
}
