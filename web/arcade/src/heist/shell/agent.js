// Watch mode: an agent plays by the same rules and sees only what the training
// environment lets it see. The playing itself is the training code's own Pilot.
import { Pilot } from '../rl/pilot.js';
import { drawSenses } from '../rl/overlay.js';

export const AGENTS = [
  { id: 'careful', name: 'Careful', about: 'Waits, sneaks and steps around people.' },
  { id: 'rusher', name: 'Bold', about: 'Runs for it and trusts its luck.' },
];

export class Agent extends Pilot {
  constructor(id = 'careful') { super(id); this.id = id; }
  reset(sim, level) { this.sim = sim; super.reset(sim, level); this.look(); return this; }
  after() { super.after(); if (this.due) this.look(); }
  // Where it stood when it last looked, so what it saw stays put on the floor.
  look() { this.x = this.sim.player.x; this.y = this.sim.player.y; }
  drawView(ctx) { drawSenses(ctx, this.seen, this.x, this.y); }
}
