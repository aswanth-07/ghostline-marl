// A skilled player to learn from. It is the game's own scripted player
// (heist/sim/bots.js) with two things taken away, so that what it does can be
// copied: it knows only the people the agent has seen or still remembers, and it
// plays with the agent's buttons, ten decisions a second and eight directions.
//
// It can play, and it can also sit beside an agent that plays and say, at every
// decision, what it would have pressed there. That is what learning by watching
// needs (see imitate.py).
import { makeBot, SKILLS } from '../sim/bots.js';
import { MOVES } from './observe.js';
import { ACTS } from './env.js';
import * as V from './adapter.js';
import { BOTS } from './bots.js';

// The scripted expert with quicker hands, more patience and a cooler head. It wins more than the plain one does through the agent's buttons.
export const SHARP = Object.freeze({ ...SKILLS.expert, look: 6, react: 1, poise: 1, dodge: 1, hide: 0.55, ears: 110, patience: 6, leave: 0.4 });
const HOLDS = new Set(['key', 'loot', 'vault', 'pick']); // held; everything else is a press
const toward = (x, y) => { let best = 0, bd = 0.35; for (let m = 1; m < 9; m++) { const d = MOVES[m][0] * x + MOVES[m][1] * y; if (d > bd) { bd = d; best = m; } } return best; };

// Seconds: a sound tells where somebody is for HEARD, a glimpse for LIVE, and after KEEP without either they are forgotten.
const HEARD = 1, LIVE = 0.5, KEEP = 2.5;
const NERVE = 6; // seconds after stepping aside before it does so again
const WAIT = 14; // seconds in a locker at most while somebody who was after it may still be there
const HEELS = 90; // units: closer than this and a locker is no refuge
// Somebody who slipped out of sight, frozen as they were.
const memoryOf = (m) => { const a = Object.create(m.a); for (const [k, v] of Object.entries({ x: m.a.x, y: m.a.y, vx: m.a.vx, vy: m.a.vy, mode: m.a.mode, facing: m.a.facing, glance: 0, awareness: m.aw, sees: false })) Object.defineProperty(a, k, { value: v }); return a; };

const CALM = { t: Infinity, until: Infinity }; // for its memory: nothing to duck from, and nothing to step aside for

export class Teacher {
  // fair: false lets it know everybody within earshot, as the scripted player does in the game's own tests.
  constructor(env, { skill = SHARP, seed = 1, fair = true } = {}) {
    this.env = env; const sim = env.sim, eyes = env.eyes;
    this.bot = makeBot(typeof skill === 'string' ? SKILLS[skill] : skill, seed);
    // It goes where the agent's arrow points, so that the two never disagree about what comes next.
    const only = (list, kinds) => { const one = Object.create(list); one[Symbol.iterator] = function* () { const g = env.mission.next; if (g && kinds.includes(g.kind)) yield list[g.id]; else yield* list; }; return one; };
    const aims = { objectives: { value: only(sim.objectives, ['key']) }, exits: { value: only(sim.exits, ['exit']) } };
    // It knows who the agent knows: people in view or making a sound as they are, the rest as they were when last noticed.
    const people = Object.create(sim.actors); people[Symbol.iterator] = function* () {
      const now = eyes.time; for (const m of eyes.seen.values()) {
        const h = eyes.heard.get(m.a.id), t = h && now - h.t < HEARD ? now : m.t; if (t === now) m.kept = now; const last = Math.max(m.t, m.kept || 0); if (now - last > KEEP) continue;
        yield now - last < LIVE ? m.a : m.gone?.t === last ? m.gone.a : (m.gone = { t: last, a: memoryOf(m) }).a;
      }
    };
    const cameras = Object.create(sim.cameras); cameras[Symbol.iterator] = () => eyes.camSeen.values(); // only those it has seen
    // A locker it was found in is no good for a while, and none is with somebody at its heels: they would only open it again.
    const self = this, hides = Object.create(sim.hides); hides[Symbol.iterator] = function* () { if (!self.heels()) for (const h of sim.hides) if (!(self.burnt.get(h) > sim.tick)) yield h; };
    const knows = { actors: { value: people }, cameras: { value: cameras } }, sane = { hides: { value: hides } };
    this.view = Object.create(sim, fair ? { ...aims, ...sane, ...knows } : { ...aims, ...sane });
    this.burnt = new Map(); this.dash = 0; this.tool = null; this.press = 0; this.calm = 0; this.aside = false; this.inside = 0; this.idle = 0; this.look();
  }
  // Having just stepped aside for somebody, it does not jump at the next one who walks by for a while, unless they start to notice it.
  steady() {
    const M = this.bot.memory, { tick, player: p } = this.env.sim; if (!M) return;
    if (M.toHide && p.hide < 0 && this.heels()) M.toHide = null;
    if (M.yield) this.aside = true; else if (this.aside) { this.aside = false; this.calm = tick + 60 * NERVE; }
    if (tick < this.calm && p.heat <= this.bot.skill.leave && p.hide < 0) M.duck ||= CALM; else if (M.duck === CALM) M.duck = null;
  }
  // Somebody after it close by, as far as it knows?
  heels() { const { eyes, sim } = this.env, p = sim.player; for (const m of eyes.seen.values()) if (m.m === 2 && V.isThreat(m.a) && eyes.time - m.t < 1.5 && Math.hypot(m.x - p.x, m.y - p.y) < HEELS) return true; return false; }
  // Three things the scripted player gets wrong: it leaves a locker while the one who chased it there is still about, it cannot
  // put down somebody it has picked up, and it stands still in a room that only a duct leads out of.
  sense(i) {
    const { env, bot } = this, { sim, eyes } = env, p = sim.player, M = bot.memory, tap = sim.tick % 8 < 4;
    if (p.hide >= 0) {
      this.idle = 0; this.inside++; if (p.burst > 0) this.burnt.set(sim.hides[p.hide], sim.tick + 60 * 45);
      if (i.interact && p.burst <= 0 && this.inside < 60 * WAIT) for (const m of eyes.seen.values()) if (m.m && V.isThreat(m.a) && eyes.time - m.t < 6 && Math.hypot(m.x - p.x, m.y - p.y) < 420) { i.interact = false; break; }
      return;
    }
    if (this.inside) { this.inside = 0; for (const h of sim.hides) if (Math.hypot(h.sx - p.x, h.sy - p.y) < 40) this.burnt.set(h, Math.max(this.burnt.get(h) || 0, sim.tick + 60 * 6)); }
    const q = p.prompt?.kind; if (q === 'drop') { i.interact = tap; return; }
    const lost = !i.moveX && !i.moveY && !i.interact && !p.duct && !(p.hold > 0) && M.plan.length < 2; this.idle = lost ? this.idle + 1 : 0;
    if (this.idle > 90) { if (q === 'vent') i.interact = tap; else { let v = null, b = 160; for (const w of sim.vents) { const d = Math.hypot(w.outX - p.x, w.outY - p.y); if (d < b) { b = d; v = w; } } if (v) { i.moveX = (v.outX - p.x) / (b || 1); i.moveY = (v.outY - p.y) / (b || 1); } } }
  }
  // Every tick: it watches all the time, and remembers a button it wanted in between.
  look() {
    if (this.env.sim.done) return; this.steady(); const i = (this.now = this.bot.act(this.view)); this.sense(i);
    if (i.dash) this.dash = 10; else if (this.dash) this.dash--;
    if (i.interact) this.press = 7; else if (this.press) this.press--;
    if (i.tool) { const p = this.env.sim.player; this.tool = { kind: i.tool, x: i.aimX - p.x, y: i.aimY - p.y, aimed: !!(i.aimX || i.aimY), t: 12 }; } else if (this.tool && --this.tool.t < 0) this.tool = null;
  }
  // The same as a choice of buttons, without using anything up. For showing.
  get choice() { const i = this.now || this.look(); return [toward(i.moveX, i.moveY), i.dash ? 2 : i.sneak ? 1 : 0, i.interact ? 1 : 0]; }
  // What it would press now: [move, pace, act].
  say() {
    const { sim } = this.env, p = sim.player, i = this.now, q = p.prompt;
    if (this.tool) { const t = this.tool; this.tool = null; return [t.aimed ? toward(t.x, t.y) : 0, 0, ACTS.indexOf(t.kind)]; }
    const dash = this.dash > 0 && (i.moveX || i.moveY); if (dash) this.dash = 0;
    const act = q && HOLDS.has(q.kind) ? (i.interact ? 1 : 0) : this.press > 0 && !p.usedUse ? 1 : 0; if (act) this.press = 0;
    return [toward(i.moveX, i.moveY), dash ? 2 : i.sneak ? 1 : 0, act];
  }
}

// Who sits beside a game: 'skilled' or any other player of bots.js, who decides from what the agent sees, or 'expert', the player above.
export function beside(name) {
  if (name !== 'expert') { const make = BOTS[name === true ? 'skilled' : name]; if (!make) throw new Error(`no teacher called ${name}`); return (env, seed) => { const play = make(seed); env.onTick = null; return { say: (obs) => play.read(obs) }; }; }
  return (env, seed) => { const t = new Teacher(env, { seed }); env.onTick = () => t.look(); return t; };
}
