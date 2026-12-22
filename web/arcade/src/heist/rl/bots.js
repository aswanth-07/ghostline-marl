// Scripted players. Each takes a game and returns [move, pace, act] from the same
// observation an agent gets, so they show what the observation is worth.
import { rng } from '../contract.js';
import { LAYOUT, MOVES, OBS_SIZE } from './observe.js';

const AT = Object.fromEntries(LAYOUT.map((l) => [l.name, l.at])), COL = Object.fromEntries(LAYOUT.map((l) => [l.name, l.cols]));
const toward = (cos, sin) => { let best = 0, bd = -2; for (let m = 1; m < 9; m++) { const d = MOVES[m][0] * cos + MOVES[m][1] * sin; if (d > bd) { bd = d; best = m; } } return best; };
const free = (o, m, need = 0.05) => m === 0 || Math.min(o[AT.walls + ((m - 1) * 4 % 32) * 4], 1) > need;

function base(pick) {
  return (seed) => { const o = new Float32Array(OBS_SIZE), R = rng((seed ^ 0xb07) >>> 0), mem = {}; return (env) => { env.observe(o); return pick(o, R, mem, env); }; };
}
// Follow the route arrow, holding interact whenever something is in reach.
function follow(o, R, mem, pace) {
  const cos = o[AT.route + 1], sin = o[AT.route + 2]; let m = toward(cos, sin);
  const speed = Math.hypot(o[AT.self], o[AT.self + 1]);
  mem.stuck = speed < 0.05 && mem.move ? (mem.stuck || 0) + 1 : 0; if (mem.stuck > 3) { mem.slip = 4; mem.dir = 1 + R.int(8); mem.stuck = 0; }
  if (mem.slip > 0) { mem.slip--; m = mem.dir; }
  const near = o[AT.goals] && o[AT.goals + 9] < 0.05, act = o[AT.self + 10] ? 1 : 0;
  if (act && near && !mem.slip) m = 0;
  mem.move = m; return [m, pace, act];
}
export const BOTS = {
  random: base((o, R) => [R.int(9), R.int(3), R.int(2)]),
  // keeps a random heading for a while: a fairer floor than jitter
  wander: base((o, R, mem) => { if (!(mem.n-- > 0) || !free(o, mem.m)) { mem.n = 5 + R.int(15); mem.m = 1 + R.int(8); } return [mem.m, 0, 1]; }),
  walker: base((o, R, mem) => follow(o, R, mem, 0)),
  rusher: base((o, R, mem) => follow(o, R, mem, o[AT.self + 11] && (mem.go = o[AT.self + 4] > 0.6 || (mem.go && o[AT.self + 4] > 0.15)) ? 2 : 0)),
  // walks the route but reads the room: sneaks near people, waits or steps aside
  // when the next step is in someone's view, runs when hunted
  careful: base((o, R, mem) => {
    let people = 0, hunted = 0, closest = 0;
    for (let i = 0; i < 8; i++) { const k = AT.people + i * COL.people; if (!o[k]) continue; const staff = o[k + 16]; const c = o[k + 5]; if (!staff) closest = Math.max(closest, c); if (o[k + 17 + 2]) hunted = Math.max(hunted, c); people++; }
    const watched = o[AT.mission + 10], suspicion = o[AT.mission + 9];
    if (hunted > 0.02) return follow(o, R, mem, o[AT.self + 11] ? 2 : 0);
    const a = follow(o, R, mem, closest > 0.12 ? 1 : 0), here = o[AT.danger], there = o[AT.danger + a[0]];
    if (there > 0.05 && !mem.slip) {
      let best = -1, bs = Infinity;
      for (let m = 0; m < 9; m++) { if (!free(o, m, 0.08)) continue; const d = MOVES[m][0] * o[AT.route + 1] + MOVES[m][1] * o[AT.route + 2], s = o[AT.danger + m] * 3 - d * 0.4 + (m === 0 ? 0.1 : 0); if (s < bs) { bs = s; best = m; } }
      mem.wait = (mem.wait || 0) + 1;
      if (mem.wait < 60) { mem.move = 0; return [best < 0 ? 0 : best, watched || suspicion > 0.3 ? 0 : 1, a[2]]; }
      if (mem.wait > 90) mem.wait = 0;
    } else if (here < 0.05) mem.wait = Math.max(0, (mem.wait || 0) - 0.5);
    return a;
  }),
};
