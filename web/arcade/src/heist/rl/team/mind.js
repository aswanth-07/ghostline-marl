// The guards' own minds, one guard at a time. Hang it on a night and, whenever
// somebody on alert has a real decision to make, it says who; show them their
// choices, take one, and the sim carries it out. Asking changes
// nothing: a team that always answers 0 plays the scripted night to the bit.
//
//   const team = new TeamMind(); team.attach(sim);
//   each tick:  sim.step(input); let id = team.after();
//               if (id >= 0) { team.observe(id, ctx, rows, mask); team.give(id, row); }
//
// Or let a brain answer:  new TeamMind(brain)  with brain.choose(ctx, rows, mask, team, id).
import { ON_DUTY, listening } from '../../sim/orders.js';
import { Know, groupOf } from './know.js';
import { ROWS, optionsFor } from './options.js';
import { CTX, ROW, observe, viewpoint } from './observe.js';

export const EVERY = 6; // the team is looked at ten times a second, and at most one guard is asked each time
const AGAIN = 72, STALE = 150; // ticks: never sooner than this, and always after this
export { CTX, ROW, ROWS };

export class TeamMind {
  constructor(brain = null) { this.brain = brain; this.ctx = new Float32Array(CTX); this.rows = new Float32Array(ROWS * ROW); this.mask = new Uint8Array(ROWS); }
  attach(sim) { this.sim = sim; this.know = new Know(sim); this.log = []; this.asks = 0; this.asked = -1; this.options = null; return this; }

  // After every step of the sim. The id of the guard who wants a word, or -1.
  after() {
    const { sim, know } = this; if (sim.done || sim.tick % EVERY) return -1; know.tick(); let who = null;
    for (const h of know.heads) { if (this.wants(h)) { if (h.wants < 0) h.wants = sim.tick; if (!who || h.wants < who.wants) who = h; } else h.wants = -99999; }
    if (!who) return -1; this.asked = who.id; this.options = optionsFor(know, who); this.asks++; this.settle(who);
    if (this.brain) { this.observe(who.id, this.ctx, this.rows, this.mask); this.give(who.id, this.brain.choose(this.ctx, this.rows, this.mask, this, who.id)); }
    return who.id;
  }
  alert(h) { const a = h.a; return this.know.phase(h) >= 1 || a.nerves > 0.3 || groupOf(a) >= 2 && groupOf(a) <= 6 || (a.ft > 0 && this.sim.tick - a.ft < 600); }
  wants(h) {
    const { sim } = this, a = h.a, wait = sim.tick - h.asked;
    if (h.post && a.mode !== 'hold') { h.postEnd = sim.tick; h.last = h.post; h.post = ''; } // somebody who has just left a post does not walk straight back to it
    if (a.mode === 'call' && h.mode !== 'call') h.calledAt = sim.tick;
    if (!ON_DUTY[a.kind] || wait < AGAIN || !listening(sim, a) || !this.alert(h)) return false;
    return wait >= STALE || a.mode !== h.mode || a.since !== h.since || a.sees !== h.saw || h.on.heard !== h.heard || a.fkind !== h.bk || Math.abs(a.fx - h.bx) + Math.abs(a.fy - h.by) > 120;
  }
  settle(h) { const a = h.a; h.stoodBefore = h.stood; h.stood = viewpoint(this.know, h); h.asked = this.sim.tick; h.wants = -99999; h.mode = a.mode; h.since = a.since; h.saw = a.sees; h.heard = h.on.heard; h.bk = a.fkind; h.bx = a.fx; h.by = a.fy; }

  observe(id, ctx, rows, mask, at = 0) { observe(this.know, this.know.byId[id], this.options, ctx, rows, mask, at); }
  // Take the answer. A row that cannot be done now counts as carrying on.
  give(id, row) {
    const o = this.options?.[row], { sim } = this, h = this.know.byId[id]; if (id !== this.asked) return false; this.asked = -1; let took = false;
    if (row > 0 && o?.ok && o.order) { this.log.push([sim.tick, id, row]); took = sim.direct(id, o.order); if (took && !o.mine) { if (o.order.kind === 'hold') h.post = o.key; if (o.order.kind === 'call') h.calledAt = sim.tick; h.since = h.a.since; h.mode = h.a.mode; } }
    return took;
  }

  snapshot() { return { know: this.know.snapshot(), asks: this.asks, log: this.log.slice() }; }
  restore(s) { this.know.restore(s.know); this.asks = s.asks; this.log = s.log.slice(); this.asked = -1; this.options = null; return this; }
}

// Plays back a recorded team: the same night, the same answers.
export class Echo { constructor(log) { this.log = log; this.at = 0; } choose(ctx, rows, mask, team, id) { const e = this.log[this.at]; if (!e || e[0] !== team.sim.tick || e[1] !== id) return 0; this.at++; return e[2]; } }
