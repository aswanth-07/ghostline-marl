// The night shift. One class, one step() a tick, plain data to look at.
//
//   const sim = new HeistSim(level, { difficulty, seed });
//   sim.step({ moveX, moveY, sneak, dash, interact, tool, aimX, aimY });
//
// Same level, options and inputs give the same night, to the bit.
import { DT, NO_INPUT, clampDifficulty } from '../contract.js';
import { worldOf } from './world.js';
import { tuningFor } from './tuning.js';
import { LINES } from './lines.js';
import { makeAlarm, makeCameras, makeDoors, makeLights, nightLights, secs, stepAlarm, stepCameras, stepDoors, stepLights } from './building.js';
import { carry } from './senses.js';
import { mingle, move } from './body.js';
import { fillBuilding } from './people.js';
import { THINK, collide, enter, hear, hold, land, notice, reel, reflex, tell, think } from './mind.js';
import * as team from './team.js';
import * as things from './things.js';
import * as bodies from './bodies.js';
import { holder, reckon, tip } from './haul.js';
import { direct } from './orders.js';
import { hurt, makeRunner, mend, stepRunner } from './runner.js';
import { Exact } from '../level/exact.js';

const { cos, hypot, sin } = Exact; // no Math.sin and the like in here: browsers round those differently, and then a night is not the same night everywhere

const AREA = 420000; // floor of an ordinary building
export { NOISE, PACE, tuningFor } from './tuning.js';
export { worldOf } from './world.js';

export class HeistSim {
  constructor(level, options = {}) {
    this.level = level; this.world = worldOf(level); this.difficulty = clampDifficulty(options.difficulty ?? level.difficulty ?? 1); this.seed = (options.seed ?? level.seed ?? 1) >>> 0;
    this.T = tuningFor(this.difficulty); this.share = Math.max(0, options.people ?? 1); this.dice = (Math.imul(this.seed ^ 0x9e3779b9, 0x85ebca6b) ^ 0x5bd1e995) >>> 0;
    this.scale = Math.min(1.9, Math.max(0.7, Math.sqrt(this.world.area / AREA)));
    this.tick = 0; this.time = 0; this.score = 0; this.done = false; this.outcome = null; this.events = []; this.pool = []; this.top = 0;
    this.nav = Uint8Array.from(this.world.open); this.navKey = 0;
    this.stats = { spotted: 0, screams: 0, notices: 0, reports: 0, told: 0, escapes: 0, dodges: 0, bursts: 0, hits: 0, hides: 0, vents: 0, takedowns: 0, dashes: 0, tools: 0, nearMisses: 0, cameraLocks: 0, blows: 0, slips: 0, zaps: 0, lifts: 0, mends: 0, rolls: 0, missed: 0, seenTicks: 0, huntTicks: 0, crashes: 0, strikes: 0, parries: 0, blocks: 0, floored: 0, shots: 0, trips: 0, rude: 0, tucked: 0, sought: 0, dunks: 0, hauls: 0, breaks: 0, slams: 0, disarms: 0 };
    this.tallies = {}; this.seenAt = -99999; this.joltAt = 0; this.racket = 0; this.racketAt = 0; this.nearAt = 0; this.hotAt = -99999; this.intel = 0; this.launched = false; this.lineAt = {};
    this.objectives = level.objectives.map((o) => ({ ...o, taken: false, progress: 0, shake: 0, called: 0 })); this.vault = this.objectives.find((o) => o.kind === 'vault') || null;
    this.exits = level.exits.map((e) => ({ ...e, open: false })); this.goal = { keys: 0, need: this.objectives.filter((o) => o.kind === 'key').length, vault: false, exit: false, left: this.T.shift, hold: 0 };
    this.roomIds = []; this.spotsIn = level.rooms.map((_, i) => level.spots.filter((s) => s.room === i)); this.spotBy = new Int16Array(level.spots.length).fill(-1);
    this.actors = []; things.makeThings(this); makeDoors(this); this.openRooms(); makeLights(this); makeAlarm(this); team.makeTeam(this);
    makeCameras(this, Math.max(0, options.cameras ?? 1)); makeRunner(this); fillBuilding(this, this.share); nightLights(this);
    this.emit('start', level.spawn.x, level.spawn.y, -1, 0.5);
  }

  step(input = NO_INPUT) {
    if (this.tick > 0 || this.done) this.clear(); if (this.done) return this; this.tick++; this.time = this.tick * DT;
    const p = this.player; stepRunner(this, input); if (p.health <= 0) this.end('caught');
    stepDoors(this); stepLights(this); stepCameras(this); things.stepThings(this); team.stepTeam(this);
    if (this.tick % THINK === 0) p.crowd = this.crowdAt(p.x, p.y);
    let top = 0, seen = 0, hunted = false;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i]; if (a.gone) { if (a.fell && this.tick >= a.upAt) bodies.wakeUp(this, a); continue; }
      if ((this.tick + a.id) % THINK === 0) { if (a.down && this.tick >= a.upAt && !a.dragged) { if (a.kind === 'drone') a.down = false; else bodies.wakeUp(this, a); } else think(this, a); }
      if (!a.down) { reflex(this, a); move(this, a); land(this, a); if (!p.hidden && !p.ghost && a.kind !== 'drone') this.apart(a, p); } tell(this, a);
      if (a.sayT > 0 && --a.sayT === 0) a.say = null;
      const pose = a.hardT > this.tick ? a.hard : a.held < 9 && a.vx * a.vx + a.vy * a.vy > 150 ? (a.pace > 90 ? 'run' : 'walk') : a.still; if (pose !== a.pose) { a.pose = pose; a.poseT = 0; } else a.poseT++;
      if (a.awareness > top) top = a.awareness; if (a.sees) seen++; if (a.mode === 'pursue' || a.mode === 'strike' || a.mode === 'chase' || a.mode === 'reel' || a.mode === 'arm' || a.mode === 'haul' || a.mode === 'sidestep') hunted = true;
      if (a.sees || a.mode === 'challenge') this.hotAt = this.tick;
    }
    mingle(this); for (const c of this.cameras) { if (c.awareness > top) top = c.awareness; if (c.sees) seen++; }
    p.heat = top; p.seen = seen; mend(this, hunted); if (seen) this.stats.seenTicks++; if (hunted) { this.stats.huntTicks++; this.hotAt = this.tick; } stepAlarm(this);
    if (p.health <= 0 && !this.done) this.end('caught');
    const G = this.goal; G.hold = p.hold; G.left = Math.max(0, this.T.shift - this.time);
    if (!this.done && G.exit && !p.hidden) for (const e of this.exits) if (e.open && hypot(e.x - p.x, e.y - p.y) < e.radius) { this.emit('escape', e.x, e.y, e.id, 0.8); this.end('escaped'); break; }
    if (!this.done && G.left <= 0) { this.emit('timeout', p.x, p.y, -1, 0.6); this.end('timeout'); }
    return this;
  }

  // -------------------------------------------------------------- the ending
  end(outcome) {
    this.done = true; this.outcome = outcome; const p = this.player, s = this.stats;
    if (outcome === 'caught') { p.pose = 'caught'; p.poseT = 0; this.emit('caught', p.x, p.y, -1, 1); }
    if (outcome === 'escaped') { p.pose = 'cheer'; p.poseT = 0; this.tally('time', Math.round(this.goal.left)); if (!s.spotted && !s.screams && !s.cameraLocks) this.tally('ghost', 750); else if (!s.reports) this.tally('quiet', 300); if (!s.takedowns && !s.floored && !s.rude) this.tally('gentle', 200); if (p.health === 3) this.tally('untouched', 200); this.tally('level', Math.round(100 * (this.difficulty - 1))); }
  }
  tally(name, points) { this.tallies[name] = (this.tallies[name] || 0) + points; this.score += points; }
  // What a blow does to somebody, for the hands in arms.js, which the minds lean on themselves.
  enter(a, mode, thought) { enter(this, a, mode, thought); }
  hold(a, pose, ticks) { hold(this, a, pose, ticks); }
  reel(a, ux, uy, push, ticks, floored) { return reel(this, a, ux, uy, push, ticks, floored); }
  // Said once a thing has missed, never while it still might not. A dart speaks for whoever fired it.
  nearMiss(a, kind) { if (this.tick < this.nearAt || (kind === 'dodge' && this.player.safe > 0)) return; this.close(a.x, a.y, a.by ?? a.id, 0.3, kind); }
  close(x, y, id, loud, kind) { this.nearAt = this.tick + 150; this.stats.nearMisses++; this.emit('near_miss', x, y, id, loud, kind); if ((this.tallies.style || 0) < 500) this.tally('style', kind === 'locker' || kind === 'behind' ? 25 : 50); }

  // Nobody stands inside anybody else: they give way first, and you do if they cannot.
  apart(a, p) {
    const near = a.size + 11, dx = a.x - p.x, dy = a.y - p.y; if (dx > near || dx < -near || dy > near || dy < -near) return; const d = hypot(dx, dy); if (d >= near) return; const w = this.world, c = d > 0.01 ? dx / d : cos(p.facing), s = d > 0.01 ? dy / d : sin(p.facing), k = Math.min(2.4, near - d), on = a.vx * c + a.vy * s; if (on < 0 && a.step !== 1) { a.vx -= c * on * 0.5; a.vy -= s * on * 0.5; }
    w.resolve(a.x + c * k, a.y + s * k, a.size, this.shut, this.pane); const got = (w.px - a.x) * c + (w.py - a.y) * s; a.x = w.px; a.y = w.py; if (got < k * 0.5) { w.resolve(p.x - c * k * 0.5, p.y - s * k * 0.5, 9, this.shut, this.pane); p.x = w.px; p.y = w.py; }
  }

  // Straight through a blow at the last moment: the best feeling in the building, and it gives you your breath back.
  slip(a) { const p = this.player; p.energy = Math.min(1, p.energy + 0.36); this.stats.slips++; this.close(p.x, p.y, a.by ?? a.id, 0.5, 'slip'); }

  // Rooms people can walk into tonight; the vault joins them once it is open.
  openRooms() { const w = this.world, s = this.level.spawn, far = w.field(this.nav, s.x, s.y); this.roomIds = this.level.rooms.map((_, i) => i).filter((i) => w.heart[i] && far[w.cellOf(w.heart[i].x, w.heart[i].y)] !== 65535); }

  // ------------------------------------------------------------------ chance
  rand() { let t = (this.dice = (this.dice + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(n) { return Math.floor(this.rand() * n); }
  range(a, b) { return a + (b - a) * this.rand(); }
  pick(list) { return list[Math.floor(this.rand() * list.length)]; }

  // ------------------------------------------------------- events and voices
  // Events are reused from tick to tick: read them before the next step.
  emit(type, x, y, id = -1, loud = 0, text = null) { const n = this.events.length, e = this.pool[n] || (this.pool[n] = { type: '', x: 0, y: 0, id: -1, loud: 0, text: null }); e.type = type; e.x = x; e.y = y; e.id = id; e.loud = loud > 1 ? 1 : loud; e.text = text; this.events.push(e); }
  clear() { this.events.length = 0; }
  noise(x, y, radius, kind, by = -1) { if (radius > 0) carry(this, x, y, radius, kind, by); }
  hear(a, x, y, near, kind, thick) { hear(this, a, x, y, near, kind, thick); }
  shout(a, k = 1) { this.noise(a.x, a.y, 300 * k, 'shout', a.id); }
  say(a, key, words = null, now = false) {
    if (!now && (a.sayT > 0 || this.tick < a.sayAfter)) return; const list = LINES[key]; let i = this.int(list.length); if (list.length > 1 && this.lineAt[key] === i) i = (i + 1) % list.length; this.lineAt[key] = i;
    let t = list[i]; if (words) for (const k in words) t = t.replaceAll(`{${k}}`, words[k]); this.speak(a, t.replaceAll('{me}', a.name)); a.sayAfter = this.tick + 100;
  }
  speak(a, text) { a.say = text; a.sayT = 60 + Math.min(120, Math.round(text.length * 2.6)); this.emit('say', a.x, a.y, a.id, 0.25, text); }
  startle(a, x, y) { notice(this, a, x, y, 0.7, 'light'); }
  roomName(i) { return i >= 0 && this.level.rooms[i] ? this.level.rooms[i].name.replace(/^The /, '') : 'hall'; } // as in "in the {room}"

  // ----------------------------------------------------------------- lookups
  count(mode) { let n = 0; for (const a of this.actors) if (a.mode === mode && !a.down) n++; return n; }
  crowdAt(x, y) { let n = 0; for (const a of this.actors) if ((a.kind === 'worker' || a.kind === 'cleaner') && !a.down && !a.gone && a.mode !== 'scream' && a.mode !== 'cower' && hypot(a.x - x, a.y - y) < 62) n++; return n; }
  valueNear(x, y) { let v = 0; for (const o of this.level.objectives) if (o.kind !== 'loot') v = Math.max(v, (o.kind === 'vault' ? 1.3 : 1) * (1 - hypot(o.x - x, o.y - y) / 420)); return v; }
  frontDoor() { return this.exits.find((e) => e.kind === 'front') || [...this.exits].sort((a, b) => hypot(a.x - this.level.spawn.x, a.y - this.level.spawn.y) - hypot(b.x - this.level.spawn.x, b.y - this.level.spawn.y) || a.id - b.id)[0]; }

  // ------------------------------------------------------------------- alarm
  lockdown(wait) { const a = this.alarm; if (a.phase === 3) return; const t = this.tick + Math.max(1, secs(wait)); if (!a.lockdownAt || t < a.lockdownAt) a.lockdownAt = t; }
  onLockdown() {
    const v = this.vault; team.belief(this, v.x, v.y);
    for (const a of this.actors) { if (a.gone || a.down) continue; if (a.kind === 'worker' || a.kind === 'cleaner') { if (a.mode !== 'scream' && a.mode !== 'cower' && a.mode !== 'tell') enter(this, a, 'leave', 'everybody out'); } else if (a.kind !== 'drone') a.nerves = 1; }
    this.lastReport = null; this.report({ kind: 'theft', x: v.x, y: v.y, vx: 0, vy: 0, sure: 0.7, by: -1 });
    for (const a of this.actors) if (a.kind === 'guard' && !a.down && (a.mode === 'routine' || a.mode === 'chat')) team.nextDuty(this, a);
    const c = this.actors.find((a) => a.kind === 'captain' && !a.down && a.mode === 'routine'); if (c) enter(this, c, 'command', 'running the search');
  }
  onStandDown() { if (this.alarm.phase === 0) this.launched = false; }
  sendBackup() { team.backup(this); }
  hurtBy(a) { return hurt(this, a); }
  reckon(a) { reckon(this, a); }
  tip(id, by, reach) { tip(this, id, by, reach); }
  held() { return holder(this); }
  collide(a, b, ux, uy) { collide(this, a, b, ux, uy); }

  // A word to one guard from whoever runs the team; see orders.js.
  direct(id, order) { return direct(this, id, order); }

  // A moment can be kept and gone back to: everything but the building itself.
  snapshot() { const s = {}; for (const k of Object.keys(this)) if (k !== 'level' && k !== 'world' && k !== 'T' && k !== 'pool') s[k] = this[k]; return structuredClone(s); }
  restore(snap) { Object.assign(this, structuredClone(snap)); this.pool = []; return this; }
}
// The rest of the building's habits live in their own files; these are the
// doors between them.
for (const k of ['report', 'order', 'nextDuty', 'claim', 'placesNear', 'choke', 'corner', 'somewhere', 'likelyRoom', 'belief']) HeistSim.prototype[k] = function (...a) { return team[k](this, ...a); };
for (const k of ['addEvidence', 'clearEvidence', 'moveEvidence', 'removeThing', 'scentNear', 'take', 'lift', 'knockOut', 'found', 'shoved', 'sawHide', 'hideNear', 'spoil', 'pulse']) HeistSim.prototype[k] = function (...a) { return things[k](this, ...a); };
HeistSim.prototype.pickUp = function (e) { things.removeThing(this, e.ref); };
for (const k of ['stash', 'drop', 'sit', 'pullOut', 'missing', 'seek', 'unfound', 'topple', 'unseat', 'tuck']) HeistSim.prototype[k] = function (...args) { return bodies[k](this, ...args); };
