// The runner who finds its own way, on a page that made the game and steps it.
// It is used like any other pilot (rl/pilot.js):
//
//   const pilot = new Explorer(file);  pilot.reset(sim, level);
//   each tick:  sim.step(pilot.act(sim)); pilot.after();
//
// Its brain gets the senses of sense.js and which buttons do something now. The
// route and the goals that the older agents are shown never reach it, and the
// caption only names what it has in sight.
import { HeistEnv } from '../env.js';
import { Pilot } from '../pilot.js';
import { MASK_SIZE, mayPress } from './hands.js';
import { Recall } from './recall.js';
import { SENSES, SENSE_SIZE, Senses, senseSlot } from './sense.js';

const IN_SIGHT = [['is key', 'sees a key'], ['is vault', 'sees the vault'], ['is exit', 'sees a way out']], ROWS = SENSES.find((l) => l.name === 'things').rows;

export class Explorer extends Pilot {
  // random: a source of chance to draw its buttons with, as in training; without one it presses the likeliest
  constructor(file, random = null) {
    const net = new Recall(file, random), can = new Uint8Array(MASK_SIZE);
    super((env) => { mayPress(env, env.eyes, can, 0); return net.step(this.seen, can); });
    this.net = net; this.env = new HeistEnv({ guide: 'none', shaping: 'none' }); this.env.eyes = new Senses(); this.seen = new Float32Array(SENSE_SIZE);
  }
  reset(sim, level) { this.net.clear(); return super.reset(sim, level); }
  say() {
    for (const [what, words] of IN_SIGHT) for (let r = 0; r < ROWS; r++) if (this.seen[senseSlot('things', what, r)] > 0) return super.say(words);
    return super.say('looking around');
  }
}
