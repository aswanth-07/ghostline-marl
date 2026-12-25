// Players of either side that need no network: the scripts, and a few plain
// habits. They are the outsiders in training, who never learn, so that a side
// that only beats its own sparring partner is found out.
import { rng } from '../../contract.js';
import { beside } from '../teacher.js';
import { BOTS } from '../bots.js';
import { explorer } from './explorer.js';
import { fighter } from './fighter.js';
import { manners } from './shade.js';
import { ROWS, START } from './options.js';
import { RULE } from './rule.js';

/** Runners: every scripted player of bots.js, and 'expert' of teacher.js. */
export const RUNNERS = Object.freeze([...Object.keys(BOTS), 'expert']);
// (env, seed) => () => [move, pace, act]. `seen` is what the env's runner was shown just now.
export function runner(name, env, seed, seen) { const b = beside(name)(env, seed); return () => b.say(seen); }

// Runners who play by the same senses as the trained one (sense.js): (seed, senses) => () => [move, pace, act].
export const RUNNERS_BY_SENSE = { explorer: explorer(), 'bold explorer': explorer(true), fighter: fighter(), shade: fighter(undefined, manners()) };

const first = (mask, from, n) => { for (let i = from; i < from + n; i++) if (mask[i]) return i; return 0; };
const { call, chase, listen, point, room, hide, door, exit, vault, key } = START;
/** Teams: null is the scripted night, where nobody is asked anything. */
export const TEAMS = {
  script: null,
  rule: () => RULE,
  // whatever comes to mind, half of the time
  random: (seed) => { const R = rng((seed ^ 0x51a7) >>> 0); return { choose: (c, r, mask) => { if (R() < 0.5) return 0; let n = 0; for (let i = 0; i < ROWS; i++) n += mask[i] ? 1 : 0; let u = Math.floor(R() * n); for (let i = 0; i < ROWS; i++) if (mask[i] && u-- === 0) return i; return 0; } }; },
  // everybody straight at them, always
  swarm: () => ({ choose: (c, r, mask) => first(mask, chase, 3) || first(mask, call, 1) || first(mask, point + 1, 1) || first(mask, point, 1) || first(mask, hide, 1) || first(mask, room, 1) }),
  // chase whoever is in view, and otherwise stand in every doorway and way out there is
  posts: (seed) => { const R = rng((seed ^ 0x9057) >>> 0); return { choose: (c, r, mask) => first(mask, chase, 3) || (R() < 0.5 ? first(mask, door, 5) : 0) || first(mask, exit, 4) || first(mask, vault, 1) || first(mask, key, 3) || first(mask, room, 7) }; },
  // pick the building apart, room by room and locker by locker
  search: () => ({ choose: (c, r, mask) => first(mask, chase, 3) || first(mask, hide, 4) || first(mask, room, 7) || first(mask, listen, 1) }),
};
