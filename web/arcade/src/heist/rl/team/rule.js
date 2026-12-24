// A rule of thumb for guards, written by hand: a score for every row on offer,
// from nothing but the numbers that guard is shown. It is the bar a trained
// team has to clear and a teacher to start one from, not a good team: it
// guards places so well that many nights just run out of time.
import { ROWS, ROW } from './mind.js';
import { CTX_NAMES, ROW_NAMES } from './observe.js';
import { TYPES } from './options.js';

const C = {}, F = {}; CTX_NAMES.forEach((n, i) => { C[n] = i; }); ROW_NAMES.forEach((n, i) => { F[n] = i; });
const { min } = Math;

export function rule(ctx, rows, mask) {
  const c = (n) => ctx[C[n]], has = c('has an idea'), fresh = c('how long ago'), sees = c('sees them'), after = c('mates after them') * 3, standing = c('mates standing guard') * 3, gone = c('vault gone'), chasing = c('after them');
  let best = 0, top = -1e9;
  for (let i = 0; i < ROWS; i++) {
    if (!mask[i]) continue; const o = i * ROW, f = (n) => rows[o + F[n]], twice = f('mates bound') * 2, first = min(1, f('who is first')); let s = 0;
    switch (TYPES[rows.subarray(o, o + TYPES.length).indexOf(1)]) {
      case 'carry on': s = 0.5 + (chasing && sees ? 0.6 : 0) + (chasing ? 0.2 : 0) + (c('searching') && fresh < 0.5 ? 0.1 : 0); break;
      case 'call': s = fresh > 0.6 && c('saw it') ? (after < 1 ? 0.9 : 0.3) : 0; break;
      case 'chase': s = chasing && sees ? (after >= 1 ? 1.25 - (f('side') === 0 ? 0.5 : 0) + 0.05 * f('side') * (c('mate 0 y') > 0 ? -1 : 1) : 0.9) : sees ? 1.3 : 0; break;
      case 'listen': s = 0.1; break;
      case 'point': s = has ? 0.55 + 0.6 * (fresh - 0.3) - 0.25 * f('walk') - 0.5 * twice + 0.15 * f('ahead of them') : 0; break;
      case 'room': s = 0.35 + 0.9 * f('likely') - 0.2 * f('walk') + 0.12 * f('looked at') - 0.5 * twice; break;
      case 'hide': s = has && fresh > 0.12 ? 0.75 - 0.5 * f('from them') - 0.25 * f('walk') - 0.8 * twice + (c('knows a locker') ? 0.5 : 0) : 0; break;
      case 'door': s = has && fresh > 0.4 ? 0.55 + 0.35 * f('ahead of them') + 0.25 * first - 0.3 * f('from them') - 0.7 * twice : 0; break;
      case 'exit': s = gone ? 1 - 0.3 * f('from them') + 0.2 * first - 0.9 * twice : 0; break;
      case 'vault': s = gone ? 0 : (c('keys still there') < 0.05 ? 1 : 0.35) - 0.2 * f('walk') - 0.9 * twice; break;
      case 'key': s = gone ? 0 : 0.75 - 0.2 * f('walk') - 0.9 * twice - 0.1 * standing; break;
      case 'stand off': s = c('they had a stun gun') && after < 1 ? 1.4 : c('armed') && after >= 1 ? 1.1 : 0; break; // nobody runs at a stun gun by themselves
      case 'arm': s = 1.3 - 0.4 * f('walk'); break;
      default: s = 0;
    }
    if (i && f('already')) s += 0.35; if (s > top) { top = s; best = i; }
  }
  return best;
}
export const RULE = Object.freeze({ choose: rule });
