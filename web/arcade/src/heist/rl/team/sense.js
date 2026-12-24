// What the runner of the two-sided game knows: what it can see, hear and feel at
// this very moment, and nothing else.
//
// Nobody tells it where a key, the vault or a way out is, how to walk there, how
// many keys there are or what the building looks like. A thing counts only while
// it stands in clear sight. How many keys the vault still wants is read off its
// door, or off the vault itself. There is no memory in here either: whoever plays
// has to remember for themselves, and people who step out of sight are gone.
//
// The marks on a person's screen and the released single agent (observe.js) are
// another matter and stay as they are.
//
// Smoke counts as a wall for the eyes: past an arm's length nothing in it or behind
// it is seen, no more than a guard would see it.
import { Exact } from '../../level/exact.js';
import { exp } from '../curves.js';
import { HIT } from '../geom.js';
import { HEAR, MOVES, Perception, VIEW } from '../observe.js';
import * as V from '../adapter.js';

const TOP_SPEED = 220, RAYS = 32, THINGS = 4, PEOPLE = 8, CAMERAS = 4, SOUNDS = 4, DOORS = 6, HIDES = 3, GADGETS = 4, DARTS = 2, ARMS = 3, CLOUDS = 2, PUDDLES = 3, SMOG = 26;
export const STRIDE = 22; // units one full step in "steps" stands for
export const THING_KINDS = Object.freeze(['key', 'vault', 'exit', 'loot']);
const SOUND_KINDS = Object.freeze(['steps', 'voice', 'door', 'alarm', 'other']);
const SOUND_OF = { step: 0, dash: 0, land: 0, bump: 0, bark: 1, say: 1, radio: 1, notice: 1, spot: 1, search: 1, lost: 1, give_up: 1, windup: 1, strike: 1, door_open: 2, door_close: 2, door_locked: 2, vent: 2, vault_open: 2, alarm_up: 3, lockdown: 3, camera_notice: 3, camera_lock: 3 };
const SILENT = new Set(['exit_open', 'backup']); // these ring out from the ways out, which would give them away
const P = (list, pre) => list.map((n) => `${pre} ${n}`);
export const FIELDS = [
  ['self', 1, ['velocity x', 'velocity y', 'steps taken x', 'steps taken y', 'facing cos', 'facing sin', 'energy', 'health', 'can dash', 'light on me', 'noise I make', 'hidden', 'my locker is being opened', 'reeling from a hit', 'cannot be hit yet', 'blending in with staff', 'dragging someone', 'crawling through a duct', ...V.TOOLS.map((n) => `${n} left /3`), 'takedowns left /3', 'blows pass through me', 'legs slow from a dart', 'next heart growing back', ...V.CAPSULES.map((n) => `${n} left /3`), ...P(V.WEAPONS, 'in my hand:'), 'blows or shots left in it /4', 'my own blow, how far along', 'feet in smoke or glue']],
  ['hands', 1, ['hold progress', 'button still down', 'seconds left to hold, t / (t + 6)', 'how shaken the vault is', 'the vault has called for help', ...P(V.PROMPTS, 'interact would:')]],
  ['night', 1, ['time left', 'time left, last minute', 'keys in my pocket /4', 'the prize is in my bag', 'loot carried /4', 'alarm 0', 'alarm 1', 'alarm 2', 'alarm 3', 'strongest suspicion of me', 'watched now', ...P(V.ACCESS, 'standing in a room that is')]],
  ['things', THINGS, ['present', ...P(THING_KINDS, 'is'), 'dx', 'dy', 'closeness', 'direction cos', 'direction sin', 'open to me now', 'locks still shut /4']],
  ['walls', RAYS, ['free distance to walk', 'closed door', 'hiding place', 'glass', 'low furniture', 'smoke']],
  ['sight', RAYS, ['clear distance to look']],
  ['people', PEOPLE, ['present', 'dx', 'dy', 'closeness', 'velocity x', 'velocity y', 'looking cos', 'looking sin', 'awareness of me', 'sees me', 'about to strike', 'seconds until the blow', 'how far it reaches', ...P(V.BLOWS, 'blow is a'), ...P(V.KINDS, 'is'), ...P(V.MOOD_GROUPS, 'mood'), 'lost their radio to me', 'off balance', 'on the floor', 'arms up', 'has a stun gun', 'has lost their baton']],
  ['cameras', CAMERAS, ['present', 'dx', 'dy', 'closeness', 'looking cos', 'looking sin', 'awareness of me', 'sees me', 'switched off']],
  ['sounds', SOUNDS, ['present', 'direction cos', 'direction sin', 'loudness here', ...P(SOUND_KINDS, 'is')]],
  ['doors', DOORS, ['present', 'dx', 'dy', 'closeness', 'shut', 'locked', 'has a keyhole', 'locks still shut /4']],
  ['hides', HIDES, ['present', 'dx', 'dy', 'closeness', 'no use for now: seconds left / 60']],
  ['gadgets', GADGETS, ['present', 'dx', 'dy', 'closeness', 'on or ready', ...P(V.GADGETS, 'is')]],
  ['darts', DARTS, ['present', 'dx', 'dy', 'flying cos', 'flying sin', 'seconds until it passes me']],
  ['arms', ARMS, ['present', 'dx', 'dy', 'closeness', ...P(V.WEAPONS, 'is'), 'blows or shots left in it /4']],
  ['clouds', CLOUDS, ['present', 'dx', 'dy', 'closeness', 'how wide', 'I am in it']],
  ['puddles', PUDDLES, ['present', 'dx', 'dy', 'closeness', 'I am in it']],
  ['danger', 9, ['in a visible watcher\'s cone if I step there (stay, then the 8 moves)']],
  ['blows', 9, ['in the way of a blow or dart I can see coming if I walk there (stay, then the 8 moves)']],
];
export const SENSES = (() => { let at = 0; return FIELDS.map(([name, rows, cols]) => { const o = { name, at, rows, cols: cols.length, columns: cols }; at += rows * cols.length; return o; }); })();
export const SENSE_SIZE = SENSES.at(-1).at + SENSES.at(-1).rows * SENSES.at(-1).cols;
const AT = Object.fromEntries(SENSES.map((l) => [l.name, l.at])), COLS = Object.fromEntries(SENSES.map((l) => [l.name, l.cols]));
export const senseSlot = (field, column, row = 0) => { const l = SENSES.find((q) => q.name === field), i = l.columns.indexOf(column); if (i < 0) throw new Error(`no ${column} in ${field}`); return l.at + row * l.cols + i; };
const RC = Float64Array.from({ length: RAYS }, (_, i) => Exact.cos((i / RAYS) * Math.PI * 2)), RS = Float64Array.from({ length: RAYS }, (_, i) => Exact.sin((i / RAYS) * Math.PI * 2));
export const RAY = Object.freeze({ n: RAYS, cos: RC, sin: RS });
const clip = (v) => (v < -1 ? -1 : v > 1 ? 1 : v), byDistance = (a, b) => a[0] - b[0];

export class Senses extends Perception {
  constructor() { super({ memory: false }); this.far = new Float32Array(RAYS); this.met = []; this.flying = []; }
  reset(sim, geo) {
    this.sim = sim; this.geo = geo; this.time = 0; this.seen = new Map(); this.camSeen = new Map(); this.heard = new Map();
    this.x = this.lastX = sim.player.x; this.y = this.lastY = sim.player.y; this.vx = this.vy = this.stepX = this.stepY = 0; this.more = false; this.syncDoors(); this.look();
  }
  // Every tick: ears, and what the legs are doing.
  tick(dt) {
    const { sim } = this, p = sim.player; if (this.told) { this.heard.clear(); this.told = false; } this.time += dt; this.vx = (p.x - this.x) / dt; this.vy = (p.y - this.y) / dt; this.x = p.x; this.y = p.y;
    for (const e of sim.events) {
      const kind = SOUND_OF[e.type] ?? 4, someone = kind <= 1; if (!(e.loud > 0.02) || (someone && e.id === V.PLAYER) || SILENT.has(e.type)) continue;
      const dx = e.x - p.x, dy = e.y - p.y, d = Exact.hypot(dx, dy), here = e.loud * (1 - d / (HEAR * (0.35 + 0.65 * e.loud))); if (here <= 0.01 || d < 26) continue;
      const key = someone ? e.id : kind === 2 ? 1000 + e.id : 100000 + ((e.y / 40) | 0) * 512 + ((e.x / 40) | 0), h = this.heard.get(key); if (h && h.here > here) continue;
      this.heard.set(key, { cos: dx / d, sin: dy / d, here, kind, actor: someone ? e.id : -1 });
    }
  }
  // Every tenth of a second: eyes, and how far the legs have carried it since it last decided something
  // (`more`: it has not decided since the last look, it only kept its buttons as they were).
  look() {
    const { sim } = this, p = sim.player, x = V.eyeX(sim), y = V.eyeY(sim); this.blind = V.inDuct(sim); this.told = true; this.seen.clear(); this.camSeen.clear();
    if (!this.more) this.stepX = this.stepY = 0; this.stepX += p.x - this.lastX; this.stepY += p.y - this.lastY; this.lastX = p.x; this.lastY = p.y; if (this.blind) return;
    for (const a of sim.actors) { if (V.isAway(a) || !this.sees(x, y, a.x, a.y)) continue; this.seen.set(a.id, { a, x: a.x, y: a.y, f: V.lookOf(a), m: V.floored(sim, a) ? 3 : V.moodOf(a), b: V.blowOf(a), in: V.blowIn(a), r: V.blowReach(a), age: 0 }); }
    for (const c of sim.cameras) if (this.shows(x, y, c.x, c.y)) this.camSeen.set(c.id, c);
  }
  // Is there anything to react to? Someone or something in sight that was not there a moment ago, a sound, a wall in the way.
  stirs(buttons, before) {
    const { sim } = this, p = sim.player; if (this.seen.size || this.camSeen.size || this.heard.size || this.flying.length || p.health !== before.health || V.suspicion(sim) > 0 || sim.alarm.phase !== before.alarm || V.promptOf(sim) !== before.prompt) return true;
    if (this.met.length !== before.met.length || this.met.some((id) => !before.met.includes(id))) return true;
    return buttons[0] > 0 && Exact.hypot(this.vx, this.vy) < 30;
  }
  moment() { const { sim } = this; return { health: sim.player.health, alarm: sim.alarm.phase, prompt: V.promptOf(sim), met: this.met.slice() }; }
  sees(x, y, u, v) { return Exact.hypot(u - x, v - y) < VIEW && !V.smoky(this.sim, x, y, u, v) && this.geo.clear(x, y, u, v); }
  // How far the eye gets along a ray before smoke closes in: an arm's length, or a hand's breadth into a cloud.
  fog(x, y, dx, dy) {
    let near = Infinity; for (const c of V.clouds(this.sim)) { const on = (c.x - x) * dx + (c.y - y) * dy, off = (c.x - x) * dy - (c.y - y) * dx, h2 = c.r * c.r - off * off; if (h2 <= 0) continue; const h = Math.sqrt(h2), from = Math.max(0, on - h); if (on + h - from > SMOG) near = Math.min(near, Math.max(34, from + SMOG)); }
    return near;
  }
  // Something that hangs on a wall or lies in an open cabinet is seen when nothing stands before it.
  shows(x, y, u, v) { const d = Exact.hypot(u - x, v - y); return d < VIEW && (d < 1 || (!V.smoky(this.sim, x, y, u, v) && this.geo.ray(x, y, (u - x) / d, (v - y) / d, d, false) >= d - 18)); }

  // The clock is the watch on the runner's own wrist.
  write(out, o, _goals, _route, clock) {
    const { sim, geo } = this, p = sim.player, ex = V.eyeX(sim), ey = V.eyeY(sim); out.fill(0, o, o + SENSE_SIZE); let k = o + AT.self;
    out[k++] = clip(this.vx / TOP_SPEED / 2) * 2; out[k++] = clip(this.vy / TOP_SPEED / 2) * 2; out[k++] = this.stepX / STRIDE; out[k++] = this.stepY / STRIDE; out[k++] = Exact.cos(p.facing); out[k++] = Exact.sin(p.facing);
    out[k++] = p.energy; out[k++] = p.health / p.maxHealth; out[k++] = V.canDash(sim) ? 1 : 0; out[k++] = p.light; out[k++] = p.noise; out[k++] = p.hidden ? 1 : 0; out[k++] = p.burst > 0 ? 1 : 0; out[k++] = p.stagger > 0 ? 1 : 0; out[k++] = Math.min(1, p.safe / 60); out[k++] = p.crowd >= 2 ? 1 : 0; out[k++] = p.carrying !== null ? 1 : 0; out[k++] = this.blind ? 1 : 0;
    for (const t of V.TOOLS) out[k++] = Math.min(1, V.toolCount(sim, t) / 3); out[k++] = Math.min(1, V.patches(sim) / 3); out[k++] = V.untouchable(sim); out[k++] = V.slowed(sim); out[k++] = p.mend;
    for (const t of V.CAPSULES) out[k++] = Math.min(1, V.toolCount(sim, t) / 3); const w = V.weaponOf(sim); if (w >= 0) out[k + w] = 1; k += V.WEAPONS.length; out[k++] = V.blowsLeft(sim) / 4; out[k++] = V.striking(sim); out[k++] = V.mired(sim);
    k = o + AT.hands; const q = V.promptOf(sim); out[k] = Math.min(1, V.holdProgress(sim)); out[k + 1] = V.buttonHeld(sim) ? 1 : 0; if (q >= 0) { const t = V.promptHold(sim); out[k + 2] = t / (t + 6); if (V.PROMPTS[q] === 'vault') { out[k + 3] = V.vaultShake(sim); out[k + 4] = V.vaultCalled(sim); } out[k + 5 + q] = 1; }
    k = o + AT.night; const G = sim.goal; out[k++] = clock.left / clock.limit; out[k++] = Math.min(1, clock.left / 60); out[k++] = G.keys / 4; out[k++] = G.vault ? 1 : 0; out[k++] = Math.min(1, p.loot / 4); out[k + Math.min(3, sim.alarm.phase | 0)] = 1; k += 4; out[k++] = V.suspicion(sim); out[k++] = V.watched(sim) ? 1 : 0; const room = V.roomAccess(sim); if (room >= 0) out[k + room] = 1;
    this._sounds(out, o + AT.sounds); this.met.length = 0; this.near.length = 0; this.flying.length = 0; if (this.blind) { this.far.fill(0); return; } // it is dark in there

    k = o + AT.walls; const far = o + AT.sight, smog = V.clouds(sim).length > 0;
    for (let i = 0; i < RAYS; i++) {
      let go = geo.ray(ex, ey, RC[i], RS[i], VIEW, true), h = geo.hitKind; const fog = smog ? this.fog(ex, ey, RC[i], RS[i]) : Infinity; this.far[i] = Math.min(fog, geo.eye); out[far + i] = this.far[i] / VIEW;
      if (fog < go) { go = fog; h = -1; } out[k++] = go / VIEW;
      if (h === HIT.DOOR) out[k] = 1; else if (h === HIT.HIDE) out[k + 1] = 1; else if (h === HIT.GLASS) out[k + 2] = 1; else if (h === HIT.LOW) out[k + 3] = 1; else if (h === -1) out[k + 4] = 1; k += COLS.walls - 1;
    }
    this._things(out, o + AT.things, ex, ey); this._people(out, o + AT.people); this._eyesOnWalls(out, o + AT.cameras); this._doors(out, o + AT.doors, ex, ey); this._hides(out, o + AT.hides, ex, ey); this._gadgets(out, o + AT.gadgets, ex, ey); this._darts(out, o + AT.darts); this._floor(out, o, ex, ey); this._danger(out, o + AT.danger); this._blows(out, o + AT.blows, o + AT.walls);
  }
  _things(out, k, ex, ey) {
    const { sim, list, met } = this, p = sim.player, G = sim.goal; list.length = 0;
    const put = (kind, id, x, y, open, shut) => { if (this.shows(ex, ey, x, y)) { list.push([Exact.hypot(x - p.x, y - p.y), kind, x - p.x, y - p.y, open, shut]); met.push(kind * 100 + id); } };
    for (const q of sim.objectives) if (!q.taken) put(q.kind === 'key' ? 0 : q.kind === 'vault' ? 1 : 3, q.id, q.x, q.y, q.kind !== 'vault' || G.keys >= G.need ? 1 : 0, q.kind === 'vault' ? Math.max(0, G.need - G.keys) : 0);
    for (const e of sim.exits) put(2, e.id, e.x, e.y, e.open ? 1 : 0, 0);
    list.sort((a, b) => (a[1] === 3) - (b[1] === 3) || a[0] - b[0]);
    for (let i = 0; i < Math.min(THINGS, list.length); i++, k += COLS.things) { const [d, kind, x, y, open, shut] = list[i]; out[k] = 1; out[k + 1 + kind] = 1; out[k + 5] = x / VIEW; out[k + 6] = y / VIEW; out[k + 7] = exp(-d / 120); out[k + 8] = d > 1 ? x / d : 0; out[k + 9] = d > 1 ? y / d : 0; out[k + 10] = open; out[k + 11] = shut / 4; }
  }
  _people(out, k) {
    const { near } = this, p = this.sim.player; for (const m of this.seen.values()) { m.d = Exact.hypot(m.x - p.x, m.y - p.y); near.push(m); } near.sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(PEOPLE, near.length); i++, k += COLS.people) {
      const m = near[i], a = m.a; out[k] = 1; out[k + 1] = (m.x - p.x) / VIEW; out[k + 2] = (m.y - p.y) / VIEW; out[k + 3] = exp(-m.d / 120); out[k + 4] = clip(a.vx / TOP_SPEED / 2) * 2; out[k + 5] = clip(a.vy / TOP_SPEED / 2) * 2; out[k + 6] = Exact.cos(m.f); out[k + 7] = Exact.sin(m.f); out[k + 8] = a.awareness; out[k + 9] = a.sees ? 1 : 0;
      if (m.b >= 0) { out[k + 10] = 1; out[k + 11] = Math.min(1, m.in); out[k + 12] = Math.min(1, m.r / 300); out[k + 13 + m.b] = 1; } const q = k + 13 + V.BLOWS.length; out[q + V.kindOf(a)] = 1; out[q + V.KINDS.length + m.m] = 1; let s = q + V.KINDS.length + V.MOOD_GROUPS.length; out[s++] = V.isMute(a); out[s++] = V.offBalance(this.sim, a) ? 1 : 0; out[s++] = V.floored(this.sim, a) ? 1 : 0; out[s++] = V.guarding(a) ? 1 : 0; out[s++] = a.armed ? 1 : 0; out[s] = V.bare(a) ? 1 : 0;
    }
  }
  _eyesOnWalls(out, k) {
    const { sim } = this, p = sim.player, list = [...this.camSeen.values()].map((c) => [Exact.hypot(c.x - p.x, c.y - p.y), c]).sort(byDistance);
    for (let i = 0; i < Math.min(CAMERAS, list.length); i++, k += COLS.cameras) { const [d, c] = list[i]; out[k] = 1; out[k + 1] = (c.x - p.x) / VIEW; out[k + 2] = (c.y - p.y) / VIEW; out[k + 3] = exp(-d / 120); out[k + 4] = Exact.cos(c.look); out[k + 5] = Exact.sin(c.look); out[k + 6] = c.awareness; out[k + 7] = c.sees ? 1 : 0; out[k + 8] = V.cameraOn(sim, c) ? 0 : 1; }
  }
  // Only what can be heard this moment, loudest first, and nobody who is in plain view.
  _sounds(out, k) {
    const list = []; for (const h of this.heard.values()) if (h.actor < 0 || !this.seen.has(h.actor)) list.push(h); list.sort((a, b) => b.here - a.here);
    for (let i = 0; i < Math.min(SOUNDS, list.length); i++, k += COLS.sounds) { const h = list[i]; out[k] = 1; out[k + 1] = h.cos; out[k + 2] = h.sin; out[k + 3] = h.here; out[k + 4 + h.kind] = 1; }
  }
  // Any side of a door frame in view will do, or an open door seen edge-on would vanish.
  _doors(out, k, ex, ey) {
    const { sim, list } = this, p = sim.player; list.length = 0;
    for (const d of sim.doors) { const x = (d.a[0] + d.b[0]) / 2, y = (d.a[1] + d.b[1]) / 2, r = Exact.hypot(x - ex, y - ey); if (r < VIEW && (r < 1 || (!V.smoky(sim, ex, ey, x, y) && this.geo.ray(ex, ey, (x - ex) / r, (y - ey) / r, r, false) >= r - 10))) list.push([r, x - p.x, y - p.y, d]); }
    list.sort(byDistance);
    for (let i = 0; i < Math.min(DOORS, list.length); i++, k += COLS.doors) { const [r, x, y, d] = list[i]; out[k] = 1; out[k + 1] = x / VIEW; out[k + 2] = y / VIEW; out[k + 3] = exp(-r / 120); out[k + 4] = V.doorShut(sim, d.id) ? 1 : 0; out[k + 5] = d.locked ? 1 : 0; if (d.lock === 'key') { out[k + 6] = 1; out[k + 7] = Math.max(0, sim.goal.need - sim.goal.keys) / 4; } }
  }
  _hides(out, k, ex, ey) {
    const { sim, list } = this, p = sim.player; list.length = 0; for (const h of sim.hides) if (h.actor < 0 && this.sees(ex, ey, h.sx, h.sy)) list.push([Exact.hypot(h.sx - p.x, h.sy - p.y), h]); list.sort(byDistance);
    for (let i = 0; i < Math.min(HIDES, list.length); i++, k += COLS.hides) { const [d, h] = list[i]; out[k] = 1; out[k + 1] = (h.sx - p.x) / VIEW; out[k + 2] = (h.sy - p.y) / VIEW; out[k + 3] = exp(-d / 120); out[k + 4] = Math.min(1, V.spoilt(sim, h.id) / 60); }
  }
  _gadgets(out, k, ex, ey) {
    const { sim, list } = this, p = sim.player; list.length = 0; V.gadgets(sim, (kind, x, y, on) => { if (this.shows(ex, ey, x, y)) list.push([Exact.hypot(x - p.x, y - p.y), x - p.x, y - p.y, kind, on]); }); list.sort(byDistance);
    for (let i = 0; i < Math.min(GADGETS, list.length); i++, k += COLS.gadgets) { const [d, x, y, kind, on] = list[i]; out[k] = 1; out[k + 1] = x / VIEW; out[k + 2] = y / VIEW; out[k + 3] = exp(-d / 120); out[k + 4] = on; out[k + 5 + kind] = 1; }
  }
  // What lies on the floor and hangs in the air. The near side of a cloud is enough to know it is there.
  _floor(out, o, ex, ey) {
    const { sim, list } = this, p = sim.player, put = (at, rows, cols, fill) => { list.sort(byDistance); for (let i = 0, k = o + at; i < Math.min(rows, list.length); i++, k += cols) { const [d, x, y] = list[i]; out[k] = 1; out[k + 1] = (x - p.x) / VIEW; out[k + 2] = (y - p.y) / VIEW; out[k + 3] = exp(-d / 120); fill(k + 4, list[i]); } list.length = 0; }, off = (x, y) => Exact.hypot(x - p.x, y - p.y);
    list.length = 0; V.weaponsDown(sim, (kind, x, y, left) => { if (this.sees(ex, ey, x, y)) list.push([off(x, y), x, y, kind, left]); }); put(AT.arms, ARMS, COLS.arms, (k, q) => { out[k + q[3]] = 1; out[k + V.WEAPONS.length] = q[4] / 4; });
    for (const c of V.clouds(sim)) { const d = Exact.hypot(c.x - ex, c.y - ey), q = Math.max(0, d - c.r) / (d || 1); if (d - c.r < VIEW && this.geo.clear(ex, ey, ex + (c.x - ex) * q, ey + (c.y - ey) * q)) list.push([off(c.x, c.y), c.x, c.y, c.r]); } put(AT.clouds, CLOUDS, COLS.clouds, (k, q) => { out[k] = q[3] / 100; out[k + 1] = q[0] < q[3] ? 1 : 0; });
    for (const g of V.puddles(sim)) if (this.sees(ex, ey, g.x, g.y)) list.push([off(g.x, g.y), g.x, g.y, g.r]); put(AT.puddles, PUDDLES, COLS.puddles, (k, q) => { out[k] = q[0] < q[3] ? 1 : 0; });
  }
  _darts(out, k) {
    const { sim, geo, flying } = this, p = sim.player; V.darts(sim, (x, y, vx, vy) => { const dx = x - p.x, dy = y - p.y, d = Exact.hypot(dx, dy); if (d < VIEW && !V.smoky(sim, p.x, p.y, x, y) && geo.clear(p.x, p.y, x, y)) flying.push([d, dx, dy, vx, vy]); }); flying.sort(byDistance);
    for (let i = 0; i < Math.min(DARTS, flying.length); i++, k += COLS.darts) { const [, dx, dy, vx, vy] = flying[i], v = Exact.hypot(vx, vy) || 1; out[k] = 1; out[k + 1] = dx / VIEW; out[k + 2] = dy / VIEW; out[k + 3] = vx / v; out[k + 4] = vy / v; out[k + 5] = clip(-(dx * vx + dy * vy) / (v * v)); }
  }
}
export { MOVES, VIEW };

// The numbers as named rows, for overlays, tests and people.
export const describeSenses = (out, o = 0) => Object.fromEntries(SENSES.map((l) => [l.name, Array.from({ length: l.rows }, (_, r) => Object.fromEntries(l.columns.map((c, i) => [c, out[o + l.at + r * l.cols + i]])))]));
