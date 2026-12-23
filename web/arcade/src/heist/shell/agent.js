// Watch mode: an agent plays by the same rules and sees only what the training
// environment lets it see. The playing itself is the training code's own Pilot,
// which arrives in a file of its own (mind.js). Until then the runner stands still.
import { NO_INPUT } from '../contract.js';

export const AGENTS = [
  { id: 'skilled', name: 'Expert', about: 'Reads the room, hides, takes the ducts, saves its breath for the blow.' },
  { id: 'careful', name: 'Careful', about: 'Waits, sneaks and steps around people.' },
  { id: 'rusher', name: 'Bold', about: 'Runs for it and trusts its luck.' },
];

const mind = () => globalThis.GHOSTLINE_MIND;
let coming = null, lost = false;
export function loadMind() {
  const file = globalThis.GHOSTLINE_RELEASE?.heistMind; if (coming || mind()) return coming; lost = false;
  coming = file ? new Promise((done, fail) => { const s = document.createElement('script'); s.src = file; s.onload = done; s.onerror = fail; document.head.append(s); }) : import('./mind.js');
  return (coming = coming.catch(() => { lost = true; coming = null; })); // the next one to ask tries again
}

export class Agent {
  constructor(id = 'skilled') { this.id = id; this.pilot = null; loadMind(); }
  get ready() { return Boolean(mind()); }
  get lost() { return lost && !this.ready; }
  get doing() { return this.pilot?.doing || ''; }
  reset(sim, level) { this.sim = sim; this.level = level; this.pilot = null; this.wake(); return this; }
  wake() { if (!this.pilot && mind()) { this.pilot = new (mind().Pilot)(this.id); this.pilot.reset(this.sim, this.level); this.look(); } return this.pilot; }
  act() { return this.wake()?.act() || NO_INPUT; }
  after() { const p = this.pilot; if (!p) return; p.after(); if (p.due) this.look(); }
  // Where it stood when it last looked, so what it saw stays put on the floor.
  look() { this.x = this.sim.player.x; this.y = this.sim.player.y; }
  // What it knows, for the renderer to draw.
  get senses() { const p = this.pilot; return p && { data: p.seen, layout: mind().LAYOUT, view: mind().VIEW, x: this.x, y: this.y, choice: p.choice, odds: p.pick?.probs?.[0] }; }
}
