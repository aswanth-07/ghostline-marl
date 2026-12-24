// One game as a training environment. It steps the real sim and adds nothing to
// its rules: only an action code, an observation, a reward and an ending.
import { Exact } from '../level/exact.js';
import { DT } from '../contract.js';
import { Geometry, routesFor } from './geom.js';
import { MOVES, OBS_SIZE, Perception } from './observe.js';
import { Mission, place, taskRandom } from './mission.js';
import { plan } from './tasks.js';
import * as V from './adapter.js';

export const PACES = Object.freeze(['walk', 'sneak', 'dash']);
export const ACTS = Object.freeze(['nothing', 'interact', ...V.TOOLS]);
export const ACTION_SIZES = Object.freeze([MOVES.length, PACES.length, ACTS.length]);
export const MASK_SIZE = ACTION_SIZES.reduce((a, b) => a + b, 0);
// The two-sided game's runner has more in its hands. The first five stay what they are for the released agent.
export const HANDS = Object.freeze([...ACTS, ...V.CAPSULES, 'strike']);
export const DEFAULTS = Object.freeze({
  ticks: 6, // sim ticks per decision: 10 decisions a second
  guide: 'route', // 'route' shows the way on the floor plan, 'compass' only the straight-line direction
  memory: true, // last-seen people, faded sounds and the trail
  reward: 'sparse', // 'sparse' 1 for getting away | 'milestones' the same 1 in equal parts per key, vault and way out | 'score' the game's own points / 2000
  shaping: 'none', // 'none' | 'potential' (leaves the best policy unchanged) | 'progress' (no refund at the end)
  shapingScale: 1 / 400, gamma: 0.995,
  seenCost: 0, // subtracted per second in someone's view
  hitCost: 0, // subtracted per heart lost
  maxDecisions: 0, // an outside step limit; reaching it truncates. 0 = none
});

// Buildings are pure functions of (seed, difficulty), so finished ones are kept and shared.
export class LevelBank {
  constructor(generate, size = 256) { this.generate = generate; this.size = size; this.map = new Map(); this.made = 0; this.ms = 0; }
  get(seed, difficulty) {
    const key = `${seed}@${difficulty.toFixed(3)}`; let e = this.map.get(key);
    if (e) { this.map.delete(key); this.map.set(key, e); return e; }
    const t = performance.now(), level = this.generate(seed, difficulty), geo = new Geometry(level); e = { level, geo, routes: routesFor(level, geo) };
    this.made++; this.ms += performance.now() - t;
    this.map.set(key, e); if (this.map.size > this.size) this.map.delete(this.map.keys().next().value);
    return e;
  }
}

export class HeistEnv {
  constructor({ Sim, bank, ...options }) {
    this.Sim = Sim; this.bank = bank; this.opt = { ...DEFAULTS, ...options };
    this.eyes = new Perception({ memory: this.opt.memory });
    this.input = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0, strike: false };
    this.actions = []; this.clock = { left: 1, limit: 1 };
  }

  // setup: { rung, seed, building?, options? }. The same setup and actions always give the same episode.
  reset(setup) {
    this.setup = setup; const p = (this.plan = plan(setup)), { level, geo, routes } = this.bank.get(p.levelSeed, p.levelDifficulty);
    const sim = (this.sim = new this.Sim(level, { difficulty: p.difficulty, seed: p.simSeed, people: p.people, cameras: p.cameras })), roll = taskRandom(setup.seed);
    this.level = level; this.routes = routes; this.geo = geo.fork(); this.actions.length = 0;
    let marker = null;
    if (p.task === 'reach') {
      const locks = level.doors.map((d, i) => (d.lock === 'key' ? i : -1)).filter((i) => i >= 0), home = routes.field(level.spawn.x, level.spawn.y, locks);
      const at = place(routes, home, 0, Infinity, roll) || [level.spawn.x, level.spawn.y], field = routes.field(at[0], at[1], locks);
      const to = place(routes, field, p.near, p.far, roll, home) || [level.spawn.x, level.spawn.y];
      sim.player.x = to[0]; sim.player.y = to[1]; marker = { x: at[0], y: at[1] };
    }
    this.mission = new Mission(sim, routes, p.task === 'reach' ? 'reach' : 'heist', marker);
    if (p.task === 'finish') this._begin(p, roll);
    return this._open();
  }
  // Watch a game that somebody else made and steps, such as the one on the page.
  // See pilot.js, which drives it.
  attach(sim, level) {
    const geo = new Geometry(level), d = sim.difficulty ?? level.difficulty;
    this.setup = { rung: 3 + d, seed: level.seed }; this.plan = { task: 'heist', name: 'dial', rung: 3 + d, difficulty: d, levelSeed: level.seed };
    this.sim = sim; this.level = level; this.routes = routesFor(level, geo); this.geo = geo.fork(); this.actions.length = 0;
    this.mission = new Mission(sim, this.routes, 'heist', null);
    return this._open();
  }
  _open() {
    const { sim, plan: p } = this; this.eyes.reset(sim, this.geo, this.routes);
    this.startTime = sim.time; this.decisions = 0; this.done = this.truncated = false; this.outcome = null;
    this.left = this.mission.remaining(); this.tour = this.left;
    const limit = V.timeLeft(sim); this.limit = p.task === 'heist' ? limit : Math.min(limit, p.clock ?? 8 + this.tour / 40);
    this.required = this.mission.goals.filter((g) => g.required && !g.done && (g.kind !== 'exit')).length + (p.task === 'reach' ? 0 : 1); this.got = 0;
    this.potential = -this.left * this.opt.shapingScale;
    this.stats = { return: 0, seen: 0, dist: 0, hits: 0, alarm: 0 }; this.px = sim.player.x; this.py = sim.player.y; this.health = sim.player.health; this.cost = 0; this.score = sim.score;
    return this;
  }
  // Start part-way through: play the first goals out with the sim's own rules in
  // the empty building, then stand somewhere on the way to the next one.
  _begin(p, roll) {
    const { sim, mission: m, routes } = this, order = []; m.remaining();
    const legs = m.keys.length + 2, keep = Math.min(legs, 1 + Math.floor(p.keep * (legs - 1) + p.roll)), hold = { ...this.input, moveX: 0, moveY: 0, interact: true };
    for (let n = legs; n > keep; n--) {
      m.sync(); m.remaining(); const g = m.next; order.push(g);
      const c = routes.nearest(g.x, g.y, true); sim.player.x = (c % routes.w + 0.5) * routes.cell; sim.player.y = (((c / routes.w) | 0) + 0.5) * routes.cell;
      for (let i = 0; i < 1200 && !V.objectiveDone(sim, g.id) && !sim.done; i++) sim.step(hold);
    }
    m.sync(); m.remaining();
    const locks = m.vault.ready ? [] : m.locks, home = routes.field(this.level.spawn.x, this.level.spawn.y, locks), at = place(routes, m.field(m.next), p.near, p.far, roll, home);
    if (at) { sim.player.x = at[0]; sim.player.y = at[1]; sim.player.vx = sim.player.vy = 0; }
  }

  // action: [move 0..8, pace 0..2, act 0..]
  step(move, pace, act) { this.decide(move, pace, act); while (!this.tick()); return this.settle(); }
  // The same in three parts, for a page that draws every tick: decide once, call
  // tick() at 60 Hz until it returns true, then settle() for the reward.
  decide(move, pace, act) {
    const { sim, input } = this, d = MOVES[move], strike = act === HANDS.length - 1, tool = act > 1 && !strike ? HANDS[act] : null;
    this.actions.push(move + 9 * (pace + 3 * act));
    input.moveX = d[0]; input.moveY = d[1]; input.sneak = pace === 1; input.dash = pace === 2; input.interact = act === 1; input.tool = tool; input.strike = strike;
    if (act >= ACTS.length) input.aimX = input.aimY = 0; // smoke falls at the feet, glue behind the back, a blow finds who is that way
    else if (tool) { if (move) V.aim(sim, input, d[0], d[1]); else V.aim(sim, input, Exact.cos(sim.player.facing), Exact.sin(sim.player.facing)); }
    this.over = null; this.seenTicks = 0; this.ticked = 0;
  }
  tick() { this.sim.step(this.input); return this.after(); }
  after() {
    const { sim, input } = this;
    this.eyes.tick(DT);
    input.dash = false; input.tool = null; input.strike = false; // a press, not a hold: choosing it again next time is a new press
    if (this.onTick) this.onTick(this);
    if (V.watched(sim)) this.seenTicks++;
    if (sim.alarm.phase > this.stats.alarm) this.stats.alarm = sim.alarm.phase;
    if (this.plan.task === 'reach') { const g = this.mission.goals[0]; if (Exact.hypot(g.x - sim.player.x, g.y - sim.player.y) < g.radius) this.over = 'escaped'; }
    if (sim.done) this.over = sim.outcome; else if (!this.over && sim.time - this.startTime >= this.limit) this.over = 'timeout';
    return ++this.ticked >= this.opt.ticks || !!this.over;
  }
  settle() {
    const { sim, opt, over } = this, seen = this.seenTicks, goalsBefore = this.got;
    this.eyes.syncDoors(); this.eyes.look(); this.mission.sync(); this.decisions++;
    const st = this.stats, p = sim.player; st.seen += seen * DT; st.dist += Exact.hypot(p.x - this.px, p.y - this.py); this.px = p.x; this.py = p.y;
    const hurt = Math.max(0, this.health - p.health); st.hits += hurt; this.health = p.health;
    this.got = 0; for (const g of this.mission.goals) if (g.required && g.done && g.kind !== 'exit' && g.kind !== 'marker') this.got++;
    // reward
    const won = over === 'escaped'; let r = 0;
    if (opt.reward === 'score') { r += (sim.score - this.score) / 2000; this.score = sim.score; }
    else if (opt.reward === 'milestones') { r += (this.got - goalsBefore) / this.required; if (won) r += 1 / this.required; if (this.decisions === 1) r -= goalsBefore / this.required; } else if (won) r += 1;
    if (over) this.left = won ? 0 : this.left; else this.left = this.mission.remaining();
    if (opt.shaping !== 'none') {
      const next = over && opt.shaping === 'potential' ? 0 : -this.left * opt.shapingScale;
      r += (opt.shaping === 'potential' ? opt.gamma * next : next) - this.potential; this.potential = next;
    }
    this.cost = seen / opt.ticks; if (opt.seenCost) r -= opt.seenCost * seen * DT; if (opt.hitCost) r -= opt.hitCost * hurt;
    st.return += r; this.reward = r; this.done = !!over; this.outcome = over;
    this.truncated = !over && opt.maxDecisions > 0 && this.decisions >= opt.maxDecisions;
    return r;
  }

  observe(out, at = 0) {
    this.clock.limit = Math.max(1, this.limit); this.clock.left = Math.max(0, this.limit - (this.sim.time - this.startTime));
    this.eyes.write(out, at, this.mission.goals, this.opt.guide === 'route' ? this.mission.guide() : null, this.clock);
    return out;
  }
  // 1 where a choice can do something now. Masked choices are allowed, they just do nothing.
  mask(out, at = 0) {
    out.fill(1, at, at + MASK_SIZE);
    if (!V.canDash(this.sim)) out[at + MOVES.length + 2] = 0;
    const k = at + MOVES.length + PACES.length; out[k + 1] = V.promptOf(this.sim) >= 0 ? 1 : 0; const hands = V.canThrow(this.sim);
    V.TOOLS.forEach((t, i) => { out[k + 2 + i] = hands && V.toolCount(this.sim, t) > 0 ? 1 : 0; });
    return out;
  }
  // Why the episode ended and what it was, for info["episode"].
  summary() {
    const s = this.stats, g = this.mission.goals.filter((x) => x.required && x.kind !== 'exit' && x.kind !== 'marker');
    return { outcome: this.outcome ?? 'cut', success: this.outcome === 'escaped', rung: this.plan.rung, task: this.plan.name, difficulty: this.plan.difficulty, seed: this.setup.seed, building: this.plan.levelSeed,
      return: s.return, length: this.decisions, seconds: this.sim.time - this.startTime, limit: this.limit, goals: g.filter((x) => x.done).length, goals_total: g.length, left: Math.round(this.left), tour: Math.round(this.tour),
      seen_seconds: s.seen, spotted: this.sim.stats.spotted, hits: s.hits, darts: this.sim.stats.zaps, dodges: this.sim.stats.slips, hearts_back: this.sim.stats.mends, alarm: s.alarm, hides: this.sim.stats.hides, tools: this.sim.stats.tools, takedowns: this.sim.stats.takedowns, loot: this.sim.player.loot, score: this.sim.score, efficiency: Math.min(1, this.outcome === 'escaped' ? this.tour / Math.max(1, s.dist) : 0) };
  }
  // A short fingerprint of the whole live state, to prove two runs are the same.
  checksum() {
    let h = 2166136261; const f = new Float64Array(1), u = new Uint32Array(f.buffer), add = (v) => { f[0] = +v || 0; h = Math.imul(h ^ u[0], 16777619); h = Math.imul(h ^ u[1], 16777619); }, s = this.sim;
    add(s.time); for (const o of [s.player, ...s.actors]) { add(o.x); add(o.y); add(o.facing); add(o.awareness ?? 0); } add(s.alarm.phase); add(s.player.health); for (const d of s.doors) add(d.open); add(s.dice); add(s.score); add(s.player.energy); add(s.player.hold);
    return (h >>> 0).toString(16);
  }
}
