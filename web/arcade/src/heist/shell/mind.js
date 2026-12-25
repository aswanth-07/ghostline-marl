// The agents' minds: the training code itself. A file of its own in the built
// page (see build.mjs), fetched when somebody first has to be played for.
import { LAYOUT, VIEW } from '../rl/observe.js';
import { Pilot } from '../rl/pilot.js';
import { Senses } from '../render/senses.js';
import { ducts } from '../render/duct.js';
import { getaway } from '../render/getaway.js'; // the doors out and the ride away are pictures and nothing more: no agent is told of them
import { controls, mapScreen, results } from './after.js';
import { Coach } from './coach.js';
import { Guide } from './guide.js'; // no agent is told of it: it is only here because a person needs it no sooner, like the picture of the ducts
import { lineup, pressed, watching } from './watch.js'; // for the people watching: no agent is told of it either

globalThis.GHOSTLINE_MIND = { Pilot, LAYOUT, VIEW, Senses, Guide, Coach, controls, mapScreen, results, ducts, getaway, lineup, pressed, watching };
