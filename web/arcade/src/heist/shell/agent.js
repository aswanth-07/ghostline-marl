// Watch mode: an agent plays by the same rules and sees only what the training
// environment lets it see. The playing itself is the training code's own Pilot,
// which arrives in a file of its own (mind.js). What a trained agent learned is
// one more file (brain.js), fetched only to watch it. Until then the runner stands still.
import { NO_INPUT } from '../contract.js';

export const AGENTS = [
  { id: 'trained', name: 'Prodigy', trained: true, about: 'Learned by playing: lessons from Expert first, then millions of moves on its own.' },
  { id: 'skilled', name: 'Expert', about: 'Reads the room, hides, takes the ducts, saves its breath for the blow.' },
  { id: 'careful', name: 'Careful', about: 'Waits, sneaks and steps around people.' },
  { id: 'rusher', name: 'Bold', about: 'Runs for it and trusts its luck.' },
];

const mind = () => globalThis.GHOSTLINE_MIND;
const brain = () => globalThis.GHOSTLINE_BRAIN;
const parcel = (there, name, own) => ({
  there, coming: null, lost: false,
  load() {
    const file = globalThis.GHOSTLINE_RELEASE?.[name]; if (this.coming || there()) return this.coming; this.lost = false;
    const got = file ? new Promise((done, fail) => { const s = document.createElement('script'); s.src = file; s.onload = done; s.onerror = fail; document.head.append(s); }) : own();
    return (this.coming = got.catch(() => { this.lost = true; this.coming = null; })); // the next one to ask tries again
  },
});
const MIND = parcel(mind, 'heistMind', () => import('./mind.js')), BRAIN = parcel(brain, 'heistBrain', () => import('./brain.js'));
export const loadMind = () => MIND.load();
// What shows a person the way, once it is here.
export function guideFor(sim) { const G = mind()?.Guide; if (!G) { MIND.load(); return null; } const g = new G(); g.reset(sim); return g; }

export class Agent {
  constructor(id = 'skilled') { this.id = id; this.pilot = null; this.needs = id === 'trained' ? [MIND, BRAIN] : [MIND]; for (const n of this.needs) n.load(); }
  get ready() { return this.needs.every((n) => n.there()); }
  get lost() { return this.needs.some((n) => n.lost && !n.there()); }
  get doing() { return this.pilot?.doing || ''; }
  reset(sim, level) { this.sim = sim; this.level = level; this.pilot = null; this.wake(); return this; }
  wake() { if (!this.pilot && this.ready) { this.pilot = new (mind().Pilot)(this.id === 'trained' ? brain() : this.id); this.pilot.reset(this.sim, this.level); this.look(); } return this.pilot; }
  act() { return this.wake()?.act() || NO_INPUT; }
  after() { const p = this.pilot; if (!p) return; p.after(); if (p.due) this.look(); }
  // Where it stood when it last looked, so what it saw stays put on the floor.
  look() { this.x = this.sim.player.x; this.y = this.sim.player.y; }
  // What it knows, for the renderer to draw.
  get senses() { const p = this.pilot; return p && { data: p.seen, layout: mind().LAYOUT, view: mind().VIEW, Lens: mind().Senses, x: this.x, y: this.y, choice: p.choice, odds: p.pick?.probs?.[0] }; }
}
