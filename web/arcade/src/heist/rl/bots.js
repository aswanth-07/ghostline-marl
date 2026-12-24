// Scripted players. Each takes a game and returns [move, pace, act] from the same
// observation an agent gets, so they show what the observation is worth.
import { Exact } from '../level/exact.js';
import { rng } from '../contract.js';
import { LAYOUT, MOVES, OBS_SIZE, slot } from './observe.js';

const F = Object.fromEntries(LAYOUT.map((l) => [l.name, l]));
const S = { haul: slot('self', 'dragging someone'), reel: slot('self', 'reeling from a hit'), hold: slot('hands', 'hold progress'), vent: slot('hands', 'interact would: vent'), knock: slot('hands', 'interact would: takedown'), pocket: slot('hands', 'interact would: pocket'), pulses: slot('self', 'pulse left /3'), inside: slot('self', 'seconds in this hiding place, t / (t + 10)'), leftIt: slot('hides', 'how recently I left it'), vx: slot('self', 'velocity x'), energy: slot('self', 'energy'), dash: slot('self', 'can dash'), hidden: slot('self', 'hidden'), opened: slot('self', 'my locker is being opened'), down: slot('hands', 'button still down'),
  take: slot('hands', 'interact would: take'), vault: slot('hands', 'interact would: vault'), pick: slot('hands', 'interact would: pick lock'), hide: slot('hands', 'interact would: hide'), coins: slot('self', 'coin left /3'),
  suspicion: slot('mission', 'strongest suspicion of me'), watched: slot('mission', 'watched now'), route: slot('route', 'next turn cos'), wall: slot('walls', 'free distance to walk'), danger: F.danger.at,
  person: F.people.at, seen: slot('people', 'in view now') - F.people.at, close: slot('people', 'closeness') - F.people.at, staff: slot('people', 'is staff') - F.people.at, hunting: slot('people', 'mood hunting') - F.people.at, out: slot('people', 'mood out') - F.people.at, strike: slot('people', 'about to strike') - F.people.at, soon: slot('people', 'seconds until the blow') - F.people.at, dart: slot('people', 'blow is a dart') - F.people.at, blow: F.blows.at, flying: F.darts.at, passes: slot('darts', 'seconds until it passes me'), px: slot('people', 'dx') - F.people.at,
  since: slot('people', 'seconds since seen') - F.people.at, pvx: slot('people', 'velocity x') - F.people.at, sees: slot('people', 'sees me') - F.people.at, aware: slot('people', 'awareness of me') - F.people.at, alarm: slot('mission', 'alarm 0'), ways: F.ways.at, pulses: slot('self', 'pulse left /3'), left: slot('mission', 'time left') };
const toward = (cos, sin) => { let best = 0, bd = -2; for (let m = 1; m < 9; m++) { const d = MOVES[m][0] * cos + MOVES[m][1] * sin; if (d > bd) { bd = d; best = m; } } return best; };
const free = (o, m, need = 0.05) => m === 0 || o[S.wall + ((m - 1) * 4) * F.walls.cols] > need;

function base(pick) {
  return (seed) => { const o = new Float32Array(OBS_SIZE), R = rng((seed ^ 0xb07) >>> 0), mem = {}; const play = (env) => { env.observe(o); return pick(o, R, mem); }; play.read = (seen) => pick(seen, R, mem); return play; };
}
// Follow the route arrow; hold interact when a goal or a sealed door is in reach.
function follow(o, R, mem, pace) {
  if (o[S.hidden]) return [0, 0, o[S.down] ? 0 : 1];
  let m = toward(o[S.route], o[S.route + 1]); const act = o[S.take] || o[S.vault] || o[S.pick] ? 1 : 0;
  const speed = Exact.hypot(o[S.vx], o[S.vx + 1]);
  mem.stuck = speed < 0.05 && mem.move && !act ? (mem.stuck || 0) + 1 : 0; if (mem.stuck > 4) { mem.slip = 5; mem.dir = 1 + R.int(8); mem.stuck = 0; }
  if (mem.slip > 0) { mem.slip--; m = mem.dir; }
  mem.move = m; return [m, pace, act];
}
// A blow or a dart about to land where I stand: dash through it at the last
// moment, along the way on if that is clear. Too early and the dash is over first.
function dodge(o) {
  if (!o[S.dash] || o[S.blow] < 0.05) return 0;
  let soon = o[S.flying] ? o[S.passes] : 9; people(o, (k) => { if (o[k + S.strike]) soon = Math.min(soon, o[k + S.soon] + (o[k + S.dart] ? Exact.hypot(o[k + S.px], o[k + S.px + 1]) : 0)); });
  if (soon > 0.12) return 0;
  let best = 0, bs = Infinity; for (let m = 1; m < 9; m++) { if (!free(o, m, 0.12)) continue; const s = o[S.blow + m] - 0.5 * (MOVES[m][0] * o[S.route] + MOVES[m][1] * o[S.route + 1]); if (s < bs) { bs = s; best = m; } }
  return best;
}
const people = (o, f) => { for (let i = 0; i < F.people.rows; i++) { const k = S.person + i * F.people.cols; if (o[k] && !o[k + S.out]) f(k); } };
// vault: 'mixed' is quiet with company and fast without, 'quiet' and 'loud' always so
const careful = (vault) => base((o, R, mem) => {
  let hunted = 0, near = 0, inView = 0;
  people(o, (k) => { const c = o[k + S.close]; if (!o[k + S.staff]) { near = Math.max(near, c); if (o[k + S.hunting] && o[k + S.seen]) { hunted = Math.max(hunted, c); inView = 1; } } });
  mem.heat = hunted > 0.02 ? 60 : Math.max(0, (mem.heat || 0) - 1);
  if (o[S.hidden]) { mem.in = (mem.in || 0) + 1; const leave = o[S.opened] || (mem.in > 25 && !hunted && near < 0.25) || mem.in > 140; if (leave && !o[S.down]) mem.in = 0; return [0, 0, leave && !o[S.down] ? 1 : 0]; }
  const slip = dodge(o); if (slip) return [slip, 2, 0];
  if (mem.heat > 0) {
    const h = F.hides.at;
    if (!inView && o[S.hide] && !o[S.watched]) return [0, 0, 1];
    if (!inView && o[h] && !o[S.watched] && !(mem.tried > 40)) { mem.tried = (mem.tried || 0) + 1; return [toward(o[h + 1], o[h + 2]), 0, o[S.hide] ? 1 : 0]; }
    return follow(o, R, mem, o[S.dash] && inView ? 2 : 0);
  }
  mem.tried = 0;
  if (o[S.vault]) return [0, vault === 'quiet' || (vault === 'mixed' && near > 0.05) ? 1 : 0, 1]; // slow and quiet with company, fast without
  const a = follow(o, R, mem, near > 0.1 ? 1 : 0), here = o[S.danger], there = o[S.danger + a[0]];
  if (there > 0.05 && !mem.slip && !a[2]) {
    let best = -1, bs = Infinity;
    for (let m = 0; m < 9; m++) { if (!free(o, m, 0.08)) continue; const d = MOVES[m][0] * o[S.route] + MOVES[m][1] * o[S.route + 1], s = o[S.danger + m] * 3 - d * 0.4 + (m === 0 ? 0.1 : 0); if (s < bs) { bs = s; best = m; } }
    mem.wait = (mem.wait || 0) + 1;
    if (mem.wait < 60) { mem.move = 0; return [best < 0 ? 0 : best, o[S.watched] || o[S.suspicion] > 0.3 ? 0 : 1, 0]; }
    if (mem.wait > 90) mem.wait = 0;
  } else if (here < 0.05) mem.wait = Math.max(0, (mem.wait || 0) - 0.5);
  return a;
});
// The best of the eight ways by what the agent sees of each, a little in favour of the way it is already going.
const way = (o, want) => {
  const vx = o[S.vx], vy = o[S.vx + 1], v = Exact.hypot(vx, vy) || 1; let best = 0, bs = -Infinity;
  for (let m = 1; m < 9; m++) { if (!free(o, m, 0.05)) continue; const k = S.ways + (m - 1) * F.ways.cols, s = want(o[k], o[k + 1], o[k + 2], o[k + 3], o[k + 4], o[S.danger + m], m) + W.keep * (MOVES[m][0] * vx + MOVES[m][1] * vy) / v; if (s > bs) { bs = s; best = m; } }
  return best;
};
export const W = { keep: 0.3, lead: 1.2, cover: 0.6, nook: 0.8, room: 0.4, someone: 1, danger: 0.6, aside: 0.8, leave: 0.25, near: 190, low: 1, out: 0.12, heat: 0.75, trouble: 0.25, along: 0.4, sneak: 0.35, fades: 0.4, back: 0.4, stale: 0.2, patience: 0.75, stun: 0.6 };
// A skilled player who decides only from what is on screen now, with next to no memory, so that what it does can be copied.
const skilled = base((o, R, mem) => { const a = wits(o, R, mem); mem.moved = a[0] > 0; return a; });
const wits = (o, R, mem) => {
  let hunter = 0, after = 0, near = 0, coming = 0, seen = 0, aware = 0;
  people(o, (k) => {
    if (o[k + S.staff]) { if (o[k + S.sees]) aware = Math.max(aware, o[k + S.aware]); return; } const c = o[k + S.close], x = o[k + S.px], y = o[k + S.px + 1], d = Exact.hypot(x, y) || 1, vx = o[k + S.pvx], vy = o[k + S.pvx + 1], v = Exact.hypot(vx, vy);
    near = Math.max(near, c); if (o[k + S.sees]) { seen = 1; aware = Math.max(aware, o[k + S.aware]); } if (o[k + S.hunting] && o[k + S.since] < W.fades) { after = 1; if (o[k + S.seen]) hunter = Math.max(hunter, c); }
    if (o[k + S.seen] && v > 0.1 && d * 440 < W.near && -(vx * x + vy * y) > 0.8 * v * d) coming = 1;
  });
  const fresh = o[S.leftIt] <= W.back, nook = fresh ? 1 : W.stale;
  const alarm = o[S.alarm + 3] ? 3 : o[S.alarm + 2] ? 2 : o[S.alarm + 1] ? 1 : 0, calm = !after && alarm < 2;
  if (o[S.hidden]) return [0, 0, !o[S.down] && (o[S.opened] || (calm && near < 0.25) || (!after && near < W.out) || o[S.inside] > W.patience) ? 1 : 0];
  const slip = dodge(o); if (slip) return [slip, 2, 0];
  if (o[S.haul]) return [0, 0, o[S.down] ? 0 : 1]; // hands free again
  // pushing against something the eyes call free: step aside for half a second
  if (mem.go > 0) { mem.go--; return [mem.to, 0, 0]; }
  mem.push = mem.moved && Exact.hypot(o[S.vx], o[S.vx + 1]) < 0.04 && !o[S.reel] ? (mem.push || 0) + 1 : 0;
  if (mem.push > 8) { mem.push = 0; mem.go = 5; mem.to = 1 + R.int(8); }
  const watched = o[S.watched];
  if (after) {
    if (o[S.pulses] && hunter > W.stun && !o[S.dash]) return [0, 0, 4];
    if (o[S.vent]) return [0, 0, 1];
    if (o[S.hide] && !watched && fresh && near < 0.6) return [0, 0, o[S.down] ? 0 : 1];
    const m = way(o, (room, cover, hole, someone, lead, danger) => W.lead * lead + W.cover * cover + (watched ? 0 : W.nook * nook * hole) + W.room * room - W.someone * someone - W.danger * danger);
    return [m, 0, 0];
  }
  if (o[S.knock] && !watched && alarm < 3) return [0, 1, o[S.down] && !o[S.hold] ? 0 : 1];
  if (o[S.pocket] && !watched) return [0, 1, 1];
  if (o[S.take] || o[S.vault] || o[S.pick]) { if (!watched || aware < W.heat || !o[S.take]) return [0, o[S.vault] && near > 0.05 ? 1 : 0, 1]; }
  const aside = (nook) => way(o, (room, cover, hide, someone, lead, danger) => W.cover * cover + nook * hide + 0.2 * room - W.someone * someone - 2 * danger);
  if (alarm === 2 && W.low) { if (o[S.hide] && !watched && fresh && near > 0.25 && near < 0.6) return [0, 0, o[S.down] ? 0 : 1]; if (o[S.danger] > 0.05 || watched) return [aside(1), 0, 0]; if (near > 0.1 && (mem.low = (mem.low || 0) + 1) < 60) return [0, 1, 0]; if (mem.low > 120) mem.low = 0; }
  if ((seen && aware > W.leave) || (coming && alarm < 3)) return [aside(0.5), 0, 0];
  const a = follow(o, R, mem, near > W.sneak && alarm < 3 ? 1 : 0), here = o[S.danger], there = o[S.danger + a[0]];
  if (there > W.trouble && !mem.slip && alarm < 3 && o[S.left] > 0.25) {
    mem.wait = (mem.wait || 0) + 1; if (mem.wait > 80) { if (mem.wait > 120) mem.wait = 0; return a; }
    let best = 0, bs = 3 * here - 0.1; for (let m = 1; m < 9; m++) { if (!free(o, m, 0.08)) continue; const s = 3 * o[S.danger + m] - W.along * (MOVES[m][0] * o[S.route] + MOVES[m][1] * o[S.route + 1]); if (s < bs) { bs = s; best = m; } }
    mem.move = 0; return [best, here > 0.3 ? 0 : 1, 0];
  }
  mem.wait = Math.max(0, (mem.wait || 0) - 0.5); return a;
};
export const BOTS = {
  skilled,
  random: base((o, R) => [R.int(9), R.int(3), R.int(2)]),
  // keeps a random heading for a while: a fairer floor than jitter
  wander: base((o, R, mem) => { if (!(mem.n-- > 0) || !free(o, mem.m)) { mem.n = 5 + R.int(15); mem.m = 1 + R.int(8); } return [mem.m, 0, o[S.take] || o[S.vault] ? 1 : 0]; }),
  walker: base((o, R, mem) => follow(o, R, mem, 0)),
  rusher: base((o, R, mem) => follow(o, R, mem, o[S.dash] ? 2 : 0)),
  // walks the route but reads the room: sneaks near people, waits or steps aside
  // when the next step is in someone's view, hides or runs when hunted
  careful: careful('mixed'), 'careful-quiet': careful('quiet'), 'careful-loud': careful('loud'),
};
