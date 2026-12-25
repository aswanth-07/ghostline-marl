// One run of one building: the game, its smooth view, and what gets remembered
// for the results.
import { DT, NO_INPUT, inLoop } from '../contract.js';
import { BlendedView, FixedLoop } from './loop.js';
import { isTaken, makeLevel, makeSim, roomAt, toSim } from './parts.js';
import { guideFor } from './agent.js';
import { Plan } from './plan.js';

const MARK = { key: 'key', vault_open: 'vault', spot: 'eye', camera_lock: 'eye', hit: 'heart', loot: 'loot' };
export class Run {
  constructor({ seed, difficulty }, { level = null, driver = null, team = null } = {}) {
    this.mission = { seed, difficulty };
    this.level = level || makeLevel(seed, difficulty);
    this.sim = makeSim(this.level, { difficulty, seed });
    this.view = new BlendedView(this.sim); this.loop = new FixedLoop(); this.plan = new Plan(this.level);
    this.guide = driver ? null : guideFor(this.sim); this.driver = driver; if (driver) driver.reset(this.sim, this.level); this.team = team; team?.reset(this.sim);
    this.path = [this.sim.player.x, this.sim.player.y]; this.marks = []; this.n = 0; this.helped = Boolean(driver || team); // no record is kept of a night somebody else played, or of one against guards who are still learning
    this.stats = { spotted: 0, hits: 0, alarm: 0, dist: 0, hidden: 0 };
    this.shown = this.view.at(1); this.last = NO_INPUT;
  }
  get over() { return this.sim.done; }
  // One tick. Returns the tick's events.
  tick(input) {
    const { sim, stats } = this, p = sim.player, x = p.x, y = p.y;
    this.last = this.driver ? this.driver.act(sim) : input;
    this.team?.wake(); this.view.remember(); sim.step(this.driver ? this.last : toSim(sim, this.last)); // an agent's input is the game's own
    this.driver?.after(sim); this.team?.mind?.after();
    if (!this.driver) (this.guide ||= guideFor(sim))?.tick(sim.events); // for a person's eyes only: an agent finds its own way
    stats.dist += Math.hypot(p.x - x, p.y - y); if (p.hidden) stats.hidden += DT;
    if (sim.alarm.phase > stats.alarm) stats.alarm = sim.alarm.phase;
    if (++this.n % 12 === 0 && Math.hypot(p.x - this.path.at(-2), p.y - this.path.at(-1)) > 6) this.path.push(p.x, p.y);
    for (const e of sim.events) {
      if (e.type === 'spot') stats.spotted++; if (e.type === 'hit' && e.text !== 'dart') { stats.hits++; this.by = sim.actors[e.id] || null; }
      const icon = e.text === 'dart' ? null : MARK[e.type];
      if (icon && this.marks.length < 24) { const mine = icon === 'eye' || icon === 'heart', mx = mine ? p.x : e.x, my = mine ? p.y : e.y; if (!this.marks.some((m) => m.icon === icon && Math.hypot(m.x - mx, m.y - my) < 90)) this.marks.push({ icon, x: mx, y: my, k: this.path.length / 2 }); }
    }
    if (sim.done) { this.path.push(p.x, p.y); for (const m of this.marks) m.at = m.k / (this.path.length / 2); }
    return sim.events;
  }
  room() { const p = this.sim.player; return roomAt(this.level, p.x, p.y, inLoop)?.name || ''; }
  takeOver() { this.driver = null; }
  // What the results screen shows.
  summary() {
    const { sim, stats } = this, won = sim.outcome === 'escaped', loot = sim.objectives.filter((o) => o.kind === 'loot'), room = this.room();
    const by = !won && sim.outcome === 'caught' ? this.by?.name || '' : '';
    const headline = won ? (stats.spotted === 0 ? 'Like you were never there' : stats.alarm >= 2 ? 'Out, by a hair' : 'Clean away') : sim.outcome === 'timeout' ? 'Out of time' : room ? `Caught in the ${room}` : 'Caught';
    const line = won ? (stats.spotted === 0 ? 'Nobody saw a thing.' : `Seen ${stats.spotted === 1 ? 'once' : `${stats.spotted} times`}, and gone all the same.`) : sim.outcome === 'timeout' ? 'The day shift walked in on you.' : by ? `${by} got you.` : 'So close.';
    return { won, headline, line, outcome: sim.outcome, time: sim.time, score: Math.round(sim.score), spotted: stats.spotted, hits: stats.hits, alarm: stats.alarm, loot: loot.filter(isTaken).length, lootAll: loot.length, dist: stats.dist, tucked: sim.stats.tucked, dunks: sim.stats.dunks, difficulty: this.mission.difficulty, helped: this.helped };
  }
}
