// Many nights stepped together, a learner on either side or on both.
//
// A night is { id, setup, runner, team }: setup as for env.js, runner and team
// the name of a player in players.js or a number, which means a network of the
// trainer's plays it. One step is a tenth of a second. It takes the runners'
// buttons and the answers of the guards who were asked, and says who is asked
// next: at most one guard a night, so a team is a plain list of choices in time.
// `seat` says which guard it is, so that each can have a memory of their own, and
// `truth` where the runner is in their picture, which only an exercise may see.
//
// With `hold` above 1 a network's runner that has nothing to react to (nobody and
// nothing new in sight, no sound, no wall in its way) keeps its buttons as they are
// for up to that many tenths, so an empty corridor does not take thirty decisions.
//
// With `tutor` a runner by the same senses says at every decision of a network's
// runner what it would press there itself (`advice`, 255 where it says nothing)
// where it would be going (`heading`, from its own sketch of what was in sight), and
// what its word is about (`pressing`): 1 somebody who is after it, 2 the way but with a pace and hands that keep it unseen, 0 the way alone.
import { HeistEnv } from '../env.js';
import { OBS_SIZE } from '../observe.js';
import { ACTION_SIZES, MASK_SIZE, mayPress } from './hands.js';
import { plan } from '../tasks.js';
import { CTX, ROW, ROWS, TeamMind } from './mind.js';
import { RUNNERS_BY_SENSE, TEAMS, runner } from './players.js';
import { Life, SIGNALS } from './life.js';
import { WHOLE, whole } from './whole.js';
import { pictured } from './observe.js';
import { SENSE_SIZE, Senses } from './sense.js';
import { Looked } from './looked.js';

export const SIGNAL = SIGNALS.length;
export const RUNS = 1, ASKED = 2, ENDED = 4, BEGUN = 8, TOOK = 16; // bits of status; from TOOK up: how many tenths went by since the last decision, less one

// A scripted runner plays by the older, richer view (observe.js), which knows where
// things are. The new senses come along so that the judge reads every night alike.
class Both {
  constructor(old, senses) { this.old = old; this.senses = senses; }
  reset(sim, geo, routes) { this.old.reset(sim, geo, routes); this.senses.reset(sim, geo); }
  syncDoors() { this.old.syncDoors(); }
  tick(dt) { this.old.tick(dt); this.senses.tick(dt); }
  look() { this.old.look(); this.senses.look(); }
  write(...a) { this.old.write(...a); }
  get seen() { return this.old.seen; }
  get camSeen() { return this.old.camSeen; }
  get heard() { return this.old.heard; }
  get time() { return this.old.time; }
}

export class TeamBatch {
  constructor({ Sim, bank, envs = 1, judge = true, record = false, hold = 1, holdScripts = false, tutor = '', options = {} }) {
    if (tutor && !RUNNERS_BY_SENSE[tutor]) throw new Error(`${tutor} does not play by the runner's senses`); this.tutor = tutor; this.advice = new Uint8Array(envs * 3).fill(255); this.pressing = new Uint8Array(envs); this.heading = new Float32Array(envs * 4);
    this.hold = Math.min(16, hold); this.holdScripts = holdScripts; this.row = new Float32Array(SIGNAL);
    this.n = envs; this.Sim = Sim; this.bank = bank; this.judge = judge; this.record = record; this.nights = [];
    this.slots = Array.from({ length: envs }, () => { const env = new HeistEnv({ Sim, bank, ...options }), senses = new Senses(); return { env, senses, both: new Both(env.eyes, senses), old: null, looked: new Looked(), life: new Life(), team: null, play: null, night: null, ask: -1, answers: [], pad: [0, 0, 0], took: 1 }; });
    this.obs = new Float32Array(envs * SENSE_SIZE); this.mask = new Uint8Array(envs * MASK_SIZE); this.whole = new Float32Array(envs * WHOLE); this.signals = new Float32Array(envs * SIGNAL); this.status = new Uint8Array(envs);
    this.ctx = new Float32Array(envs * CTX); this.rows = new Float32Array(envs * ROWS * ROW); this.can = new Uint8Array(envs * ROWS); this.who = new Uint32Array(envs); this.seat = new Uint32Array(envs); this.truth = new Float32Array(envs * 2); this.asked = 0; this.ends = [];
  }
  // Nights to play, in order; whoever finishes takes the next one.
  add(list) { this.nights.push(...list); }
  // Fill the empty places. Call it once after the first nights are in, or when some came after a slot ran dry.
  start() { this.asked = 0; for (let i = 0; i < this.n; i++) { if (!this.slots[i].night) this._next(i); else this._show(i); } }

  _next(i) { const night = this.nights.shift(); if (night) this._open(i, night); else { this.slots[i].night = null; this.status[i] &= ENDED | 240; this.obs.fill(0, i * SENSE_SIZE, (i + 1) * SENSE_SIZE); this.whole.fill(0, i * WHOLE, (i + 1) * WHOLE); } }
  _open(i, night) {
    const s = this.slots[i], { env } = s, script = typeof night.runner === 'string', own = script && RUNNERS_BY_SENSE[night.runner]; env.onTick = null; env.eyes = script && !own ? s.both : s.senses; env.opt.guide = script && !own ? 'route' : 'none'; env.reset(night.setup); s.night = night; s.answers = []; s.ask = -1; s.took = 1; this._see(i); s.looked.reset(env, s.senses); s.life.reset(env, s.looked); const seed = night.setup.seed, view = this.obs.subarray(i * SENSE_SIZE, (i + 1) * SENSE_SIZE);
    s.tutor = !script && this.tutor ? RUNNERS_BY_SENSE[this.tutor](seed, view) : null; this._ask(i, 0);
    s.play = !script ? null : own ? own(seed, view) : runner(night.runner, env, seed, (s.old ||= new Float32Array(OBS_SIZE)));
    const make = typeof night.team === 'string' ? TEAMS[night.team] : undefined; if (typeof night.team === 'string' && make === undefined) throw new Error(`no team called ${night.team}`);
    s.team = make === null ? null : new TeamMind(make ? make(seed) : null).attach(env.sim); s.learns = make === undefined;
    const watch = env.onTick; env.onTick = !s.team ? watch : (e) => { if (watch) watch(e); const id = s.team.after(); if (id >= 0 && s.learns) s.ask = id; };
    this.status[i] = (this.status[i] & (ENDED | 240)) | BEGUN; this._show(i);
  }
  // What the runner senses now. The new senses are handed no goals and no route: only the clock on the wrist.
  _see(i) {
    const s = this.slots[i], { env } = s; if (env.eyes === s.both) env.observe((s.old ||= new Float32Array(OBS_SIZE)));
    env.clock.limit = Math.max(1, env.limit); env.clock.left = Math.max(0, env.limit - (env.sim.time - env.startTime)); s.senses.write(this.obs, i * SENSE_SIZE, null, null, env.clock);
  }
  _show(i) {
    const s = this.slots[i]; mayPress(s.env, s.senses, this.mask, i * MASK_SIZE); if (s.tutor) this._possible(i); if (this.judge) whole(s.env, s.looked, this.whole, i * WHOLE, this.obs, i * SENSE_SIZE);
    this.status[i] |= s.play ? 0 : RUNS; if (s.ask >= 0) { this.status[i] |= ASKED; const k = this.asked++; const { heads, byId } = s.team.know, p = s.env.sim.player; this.who[k] = i; this.seat[k] = heads.indexOf(byId[s.ask]); this.truth.set(pictured(byId[s.ask].stood, p.x, p.y), k * 2); s.team.observe(s.ask, this.ctx, this.rows, this.can, k); }
  }
  // pads: 3 bytes a night; answers: one byte a night, the row for the guard who was asked there.
  step(pads, answers) {
    this.asked = 0; this.ends.length = 0;
    for (let i = 0; i < this.n; i++) {
      const s = this.slots[i]; this.status[i] = 0; if (!s.night) { this.signals.fill(0, i * SIGNAL, (i + 1) * SIGNAL); continue; }
      if (s.ask >= 0) { s.team.give(s.ask, answers[i]); s.answers.push(answers[i]); s.ask = -1; }
      const a = s.play ? s.play() : (s.pad[0] = pads[i * 3], s.pad[1] = pads[i * 3 + 1], s.pad[2] = pads[i * 3 + 2], s.pad); this._turn(i, s, a);
      if (s.env.done) { this.ends.push(this._end(i, s)); this.status[i] |= ENDED; this._next(i); } else this._show(i);
    }
  }
  // One decision: the buttons go down and stay down until there is something to decide again.
  _turn(i, s, a) {
    const { env, senses } = s, o = i * SIGNAL, most = s.play && !this.holdScripts ? 1 : this.hold, before = most > 1 ? senses.moment() : null, row = this.row; senses.more = false; s.took = 0;
    for (;;) {
      this._play(s, a); s.took++; if (!env.done) this._see(i); s.life.look(row, 0); if (s.took === 1) this.signals.set(row, o); else for (let k = 0; k < SIGNAL; k++) this.signals[o + k] += row[k];
      if (env.done || s.took >= most || s.ask >= 0 || senses.stirs(a, before)) break;
      if (s.took === 1) a = [a[0], a[1] === 2 ? 0 : a[1], a[2] > 1 ? 0 : a[2]]; senses.more = true; // a dash and a throw are one press each
    }
    this.status[i] |= (s.took - 1) * TOOK; if (!env.done) this._ask(i, a[0]);
  }
  _ask(i, did) { const { tutor } = this.slots[i]; if (tutor) { this.advice.set(tutor(did), i * 3); this.pressing[i] = +tutor.pressing; if (tutor.heading) this.heading.set(tutor.heading(), i * 4); } }
  // A tutor teaches no press that does nothing: what is off the list right now becomes the first thing that is on it.
  _possible(i) { for (let h = 0, at = i * MASK_SIZE; h < 3; at += ACTION_SIZES[h++]) { const said = this.advice[i * 3 + h]; if (said < 255 && !this.mask[at + said]) this.advice[i * 3 + h] = this.mask.subarray(at, at + ACTION_SIZES[h]).indexOf(1); } }
  _play(s, a) { const { env } = s; env.decide(a[0], a[1], a[2]); while (!env.tick()); env.settle(); }
  _end(i, s) {
    const { env, night } = s, e = env.summary(), end = { env: i, id: night.id, runner: night.runner, team: night.team, outcome: e.outcome, difficulty: e.difficulty, seed: e.seed, building: e.building, length: e.length, seconds: e.seconds, limit: e.limit, goals: e.goals, goals_total: e.goals_total, alarm: e.alarm, spotted: e.spotted, life: s.life.summary(), orders: this._orders(s) };
    if (this.record) end.replay = this.keepOne(s); return end;
  }
  _orders(s) { const n = new Array(ROWS).fill(0); if (s.team) { for (const e of s.team.log) n[e[2]]++; n[0] = s.team.asks - s.team.log.length; } return n; }

  // A night in progress is its setup and everything that was pressed and answered,
  // so that is all a saved run keeps of it. load() plays them up to the same moment.
  keepOne(s) { return { night: s.night, pads: s.env.actions.slice(), answers: s.answers.slice(), took: s.took }; }
  keep() { return { slots: this.slots.map((s) => (s.night ? { ...this.keepOne(s), sum: s.env.checksum() } : null)), nights: this.nights.slice() }; }
  load(saved) {
    this.nights = saved.nights.slice(); this.asked = 0; this.status.fill(0);
    saved.slots.forEach((k, i) => {
      const s = this.slots[i]; if (!k) { s.night = null; return; } this.asked = 0; this._open(i, k.night); let n = 0; const row = new Float32Array(SIGNAL);
      s.took = k.took ?? 1; k.pads.forEach((a, j) => { s.senses.more = j > k.pads.length - s.took; if (s.ask >= 0) { s.team.give(s.ask, k.answers[n]); s.answers.push(k.answers[n++]); s.ask = -1; } if (s.play) s.play(); this._play(s, [a % 9, Math.floor(a / 9) % 3, Math.floor(a / 27)]); this._see(i); s.life.look(row, 0); if (s.tutor) this._ask(i, a % 9); });
      if (s.env.checksum() !== k.sum) throw new Error('this run was saved under other rules or buildings: a night came out differently');
    });
    this.status.fill(0); this.asked = 0; for (let i = 0; i < this.n; i++) if (this.slots[i].night) this._show(i);
  }
  // Buildings for nights still to come, drawn while the trainer is busy learning.
  stock(setups) { for (const s of setups) { const p = plan(s), { level } = this.bank.get(p.levelSeed, p.levelDifficulty); new this.Sim(level, { difficulty: p.difficulty, seed: 1 }); } }
}
