// The agents' minds: the training code itself. A file of its own in the built
// page (see build.mjs), fetched when somebody first has to be played for.
import { LAYOUT, VIEW } from '../rl/observe.js';
import { Pilot } from '../rl/pilot.js';
import { Senses } from '../render/senses.js';

globalThis.GHOSTLINE_MIND = { Pilot, LAYOUT, VIEW, Senses };
