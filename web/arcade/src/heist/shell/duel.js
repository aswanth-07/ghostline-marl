// The players who learned by playing each other: the runner who finds its own way,
// and the guards who each decide for themselves. It is the training code itself,
// in a file of its own, fetched when somebody picks one of them.
import { rng } from '../contract.js';
import { Explorer } from '../rl/team/explorer-pilot.js';
import { Looked } from '../rl/team/looked.js';
import { TeamMind } from '../rl/team/mind.js';
import { TeamNet } from '../rl/team/net.js';
import { SENSES, VIEW } from '../rl/team/sense.js';

// The same night plays out the same way twice: both draw from the building's own seed.
class Scout extends Explorer {
  constructor(file, seed) { super(file, rng(seed + 5)); this.layout = SENSES; this.view = VIEW; this.looked = new Looked(); }
  reset(sim, level) { super.reset(sim, level); this.looked.reset(this.env, this.env.eyes); return this; }
  // What it has laid eyes on so far is kept for the people watching. It is never told.
  after() { super.after(); if (this.due) this.looked.look(); }
}
const team = (file, sim) => new TeamMind(new TeamNet(file, rng(sim.seed + 9))).attach(sim);

globalThis.GHOSTLINE_DUEL = { Scout, team };
