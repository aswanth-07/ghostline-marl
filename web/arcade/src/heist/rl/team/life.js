// How a night was to watch, apart from who won it: did they hide for minutes, did
// guards stand about, did two of them close in from two sides, how close was it.
// `signals` are the same things as they happen, one row a decision, so a trainer
// can weigh them; what they are worth is not decided here.
import { ON_DUTY } from '../../sim/orders.js';
import { Exact } from '../../level/exact.js';
import * as V from '../adapter.js';
import { groupOf } from './know.js';
import { floorOf } from './floor.js';
import { USES, Uses } from './uses.js';
import { sides } from './whole.js';

const { hypot } = Exact;
export const SIGNALS = Object.freeze(['hearts lost', 'in hiding', 'idle', 'blows slipped', 'walk covered', 'in a chase', 'both sides', 'guards standing', 'guards camping', 'in their sight', 'tools used', 'knock-outs', 'newly seen', 'keys taken', 'vault opened', 'guards floored', 'blows met', 'blows blocked', 'staff hurt', 'made out', 'watched']);
const S = SIGNALS.length;
export const LIFE = Object.freeze(['hide', 'longest_hide', 'idle', 'longest_idle', 'chase', 'chases', 'longest_chase', 'broken_chases', 'both_sides', 'both_sides_moments', 'crowd', 'standing', 'camping', 'alarm', 'unseen', 'longest_unseen', 'rooms', 'swings', 'slips', 'close_calls', 'hits', 'dashes', 'tools', 'vents', 'takedowns', 'stillest', 'searched', 'searched_for_vault', 'walked', 'strikes', 'shots', 'floored', 'trips', 'met', 'blocked', 'staff_hurt', ...USES]);

export class Life {
  constructor() { this.uses = new Uses(); }
  reset(env, looked = null) {
    this.env = env; this.looked = looked; this.keys = env.sim.goal.keys; this.prize = env.sim.goal.vault; const { sim } = env, p = sim.player; this.n = 0; this.dt = env.opt.ticks / 60; this.floor = floorOf(sim);
    this.health = p.health; this.slips = this.tools = this.outs = this.felled = this.met = this.blocked = this.rude = 0; this.left = env.left; this.idle = this.hid = this.run = this.dark = 0; this.pinned = false; this.lull = 99; this.visited = new Set(); this.uses.reset(sim);
    this.t = Object.fromEntries(LIFE.map((k) => [k, 0])); return this;
  }
  // After every decision has played out; fills one row of signals.
  look(out, o) {
    const { env, t, dt } = this, { sim } = env, p = sim.player, st = sim.stats, on = sim.alarm.phase >= 1; this.n++; out.fill(0, o, o + S);
    const hiding = p.hide >= 0 || p.hidden, still = p.vx * p.vx + p.vy * p.vy < 100 && !hiding && !p.duct && !(p.hold > 0);
    out[o] = Math.max(0, this.health - p.health); this.health = p.health; out[o + 1] = hiding ? 1 : 0;
    this.hid = hiding ? this.hid + dt : 0; if (hiding) t.hide += dt; t.longest_hide = Math.max(t.longest_hide, this.hid);
    this.idle = still ? this.idle + dt : 0; if (this.idle > 2) { t.idle += dt; out[o + 2] = 1; } t.longest_idle = Math.max(t.longest_idle, this.idle);
    out[o + 3] = st.slips - this.slips; this.slips = st.slips; out[o + 4] = (this.left - env.left) / 1000; this.left = env.left;

    const hunters = []; let duty = 0, stood = 0, camps = 0, sight = false;
    for (const a of sim.actors) {
      if (!V.isThreat(a) || a.down || a.gone) continue; const d = hypot(a.x - p.x, a.y - p.y), g = groupOf(a); if (a.sees) sight = true; if (g === 5 && d < 330) hunters.push({ a, d });
      if (!on || !ON_DUTY[a.kind]) continue; duty++; if (a.room >= 0) this.visited.add(a.room);
      if (g === 3 && a.vx * a.vx + a.vy * a.vy < 64) { stood++; if (this.floor.exits.some((e) => hypot(e.x - a.x, e.y - a.y) < 90)) camps++; }
    }
    const chased = hunters.length > 0 && !hiding; this.lull = chased ? 0 : this.lull + dt;
    if (chased) { if (this.run === 0) t.chases++; this.run += dt; t.chase += dt; } else if (this.run > 0 && this.lull > 3) { t.broken_chases++; this.run = 0; } t.longest_chase = Math.max(t.longest_chase, this.run);
    const both = sides(p, hunters) > 0.6; if (both) { t.both_sides += dt; if (!this.pinned) t.both_sides_moments++; } this.pinned = both; t.crowd = Math.max(t.crowd, hunters.length);
    if (on) { t.alarm += dt; if (duty) { t.standing += (dt * stood) / duty; t.camping += (dt * camps) / duty; } this.dark = sight ? 0 : this.dark + dt; if (!sight) t.unseen += dt; t.longest_unseen = Math.max(t.longest_unseen, this.dark); }
    out[o + 5] = chased ? 1 : 0; out[o + 6] = both ? 1 : 0; out[o + 7] = duty ? stood / duty : 0; out[o + 8] = duty ? camps / duty : 0; out[o + 9] = sight ? 1 : 0;
    out[o + 10] = st.tools - this.tools; this.tools = st.tools; out[o + 11] = st.takedowns - this.outs; this.outs = st.takedowns;
    if (this.looked) out[o + 12] = this.looked.look(); const G = sim.goal; out[o + 13] = Math.max(0, G.keys - this.keys); this.keys = G.keys; out[o + 14] = G.vault && !this.prize ? 1 : 0; this.prize = G.vault;
    const felled = st.floored + st.trips; out[o + 15] = felled - this.felled; this.felled = felled; out[o + 16] = st.parries - this.met; this.met = st.parries; out[o + 17] = st.blocks - this.blocked; this.blocked = st.blocks; out[o + 18] = st.rude - this.rude; this.rude = st.rude;
    out[o + 19] = this.uses.look(dt, chased); out[o + 20] = V.watched(sim) ? 1 : 0; // by anybody at all: guards, staff, cameras
  }
  summary() {
    const t = this.t, st = this.env.sim.stats; t.rooms = this.visited.size; t.swings = st.blows; t.slips = st.slips; t.close_calls = st.nearMisses; t.hits = st.hits; t.dashes = st.dashes; t.tools = st.tools; t.vents = st.vents; t.takedowns = st.takedowns; t.stillest = Math.max(t.longest_hide, t.longest_idle); t.walked = this.env.stats.dist;
    t.strikes = st.strikes; t.shots = st.shots; t.floored = st.floored; t.trips = st.trips; t.met = st.parries; t.blocked = st.blocks; t.staff_hurt = st.rude; this.uses.into(t);
    if (this.looked) { t.searched = this.looked.share; const v = Object.entries(this.looked.firsts).find(([id]) => id >= 100 && id < 200); t.searched_for_vault = v ? v[1].share : 1; }
    return Object.fromEntries(LIFE.map((k) => [k, Math.round(t[k] * 100) / 100]));
  }
}
