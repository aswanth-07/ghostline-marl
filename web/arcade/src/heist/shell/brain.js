// What the trained agent learned: its weights, written by the training code
// (Policy.export). A file of its own in the built page, fetched to watch it.
import { BRAIN } from '../rl/brain.js';

globalThis.GHOSTLINE_BRAIN = BRAIN;
