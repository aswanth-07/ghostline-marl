// The whole building in numbers, for training only: what the judge of a night
// sees while it learns how nights end. No player and no guard is ever shown any
// of this, and the game never loads this file.
//
// Everybody who is after the runner has a row, nearest on foot first, so a new
// kind of guard or another weapon needs nothing here. What the runner's own
// hands, legs and pockets are doing is copied from the runner's own view.
import { ON_DUTY } from '../../sim/orders.js';
import { SENSES } from './sense.js';
import * as V from '../adapter.js';
import { GROUPS, groupOf } from './know.js';
import { NO_WAY, floorOf, straight } from './floor.js';
import { Exact } from '../../level/exact.js';

const { cos, hypot, sin } = Exact, SEC = 60, WHO = 10, WAYS = 4, NEEDS = 5;
const EYES = ['self', 'hands', 'night', 'danger', 'blows'].map((n) => SENSES.find((l) => l.name === n));
const KINDS = { guard: 0, sentry: 1, captain: 2, hound: 3, drone: 4 };
const FIELDS = [
  ['night', 1, ['time left', 'last minute', 'dial', 'alarm 0', 'alarm 1', 'alarm 2', 'alarm 3', 'time in this alarm', 'quiet for', 'backup due in', 'waves sent', 'racket', 'vault about to lock down', 'walk left', 'walk left for the time left', 'keys left', 'prize taken', 'a way out is open', 'cameras that see', 'consoles show all']],
  ['team', 1, ['on their feet', 'on duty', 'after them', 'standing guard', 'searching', 'see them', 'nearest on foot', 'second nearest', 'nearest who hunts', 'down or gone', 'both sides']],
  ['who', WHO, ['present', 'x', 'y', 'close', 'walk', 'looking at them', 'looking across', 'moving towards', 'moving across', 'awareness', 'sees them', ...Object.keys(KINDS), ...GROUPS, 'down', 'legs left', 'armed', 'winding up', 'blow in', 'radio is dead', 'has an idea', 'idea off by', 'idea is old', 'time at it', 'off balance', 'on the floor', 'lost their baton']],
  // How far along the search is: what is still needed, whether the runner has laid eyes on it yet, and the straight way there.
  ['search', 1, ['share looked through', 'needed things not found yet', 'next turn cos', 'next turn sin', 'next turn distance', 'moving that way']],
  ['need', NEEDS, ['present', 'key', 'vault', 'has been seen', 'in view now', 'walk', 'x', 'y']],
  ['way out', WAYS, ['present', 'open', 'walk', 'nearest guard walk', 'ahead of them', 'has been seen', 'x', 'y']],
];
export const WHOLE_LAYOUT = (() => { let at = 0; const put = (name, rows, cols) => { const o = { name, at, rows, cols: cols.length, columns: cols }; at += rows * cols.length; return o; }; return [...FIELDS.map((f) => put(...f)), ...EYES.map((l) => put(`runner's ${l.name}`, l.rows, l.columns))]; })();
export const WHOLE = WHOLE_LAYOUT.at(-1).at + WHOLE_LAYOUT.at(-1).rows * WHOLE_LAYOUT.at(-1).cols;
const AT = Object.fromEntries(WHOLE_LAYOUT.map((l) => [l.name, l]));
const cap = (v, m = 1) => (v > m ? m : v < -m ? -m : v), list = [];

// How far on foot from a spot to the runner: through whichever door of their room is best.
function walks(sim, floor, p, room) {
  const doors = []; if (room >= 0) floor.doors.forEach((d) => { if (d.rooms.includes(room)) doors.push(d); }); const from = doors.map((d) => straight(d.x, d.y, p.x, p.y));
  return (x, y) => { let best = sim.world.roomAt(x, y) === room || !doors.length ? straight(x, y, p.x, p.y) : NO_WAY; for (let i = 0; i < doors.length; i++) { const w = floor.walk(doors[i], x, y) + from[i]; if (w < best) best = w; } return best; };
}

// env: the runner's environment (env.js); looked: how far its search is (looked.js); seen: what it senses just now.
export function whole(env, looked, out, o, seen, so) {
  out.fill(0, o, o + WHOLE); const { sim } = env, p = sim.player, floor = floorOf(sim), alarm = sim.alarm, now = sim.tick, T = sim.T, G = sim.goal;
  const room = sim.world.roomAt(p.x, p.y), walk = walks(sim, floor, p, room); list.length = 0; let duty = 0, up = 0, after = 0, standing = 0, search = 0, sees = 0, out2 = 0;
  for (const a of sim.actors) {
    if (KINDS[a.kind] === undefined) continue; const on = ON_DUTY[a.kind]; if (on) duty++; if (a.gone || a.down) { out2++; if (a.gone) continue; }
    const g = groupOf(a), w = walk(a.x, a.y); if (!a.down) { if (on) up++; if (g === 5) after++; if (g === 3 && on) standing++; if (g === 4) search++; if (a.sees) sees++; } list.push({ a, g, w: a.down ? w + 5000 : w, d: hypot(a.x - p.x, a.y - p.y) });
  }
  list.sort((x, y) => x.w - y.w || x.a.id - y.a.id);

  let k = o + AT.night.at; const left = V.timeLeft(sim), tour = env.left, keys = sim.objectives.reduce((n, q) => n + (q.kind === 'key' && !q.taken ? 1 : 0), 0);
  out[k++] = left / T.shift; out[k++] = Math.min(1, left / 60); out[k++] = T.d / 6; out[k + Math.min(3, alarm.phase)] = 1; k += 4; out[k++] = alarm.t / (alarm.t + 30); out[k++] = alarm.quiet / (alarm.quiet + 15);
  out[k++] = alarm.backupAt ? 1 / (1 + Math.max(0, alarm.backupAt - now) / (10 * SEC)) : 0; out[k++] = alarm.waves / 3; out[k++] = Math.min(1, sim.racket); out[k++] = alarm.lockdownAt ? 1 / (1 + Math.max(0, alarm.lockdownAt - now) / (3 * SEC)) : 0;
  out[k++] = tour / (tour + 1500); out[k++] = cap(tour / 90 / Math.max(1, left), 2); out[k++] = keys / 3; out[k++] = sim.vault?.taken ? 1 : 0; out[k++] = G.exit ? 1 : 0; let cams = 0; for (const c of sim.cameras) if (c.sees) cams++; out[k++] = Math.min(1, cams / 2); out[k++] = V.showsEveryone(sim) ? 1 : 0;

  k = o + AT.team.at; const awake = list.filter((e) => !e.a.down), hunts = awake.filter((e) => e.g === 5), near = (e) => (e ? 1 / (1 + e.w / 200) : 0);
  out[k++] = up / 8; out[k++] = duty / 8; out[k++] = after / 4; out[k++] = standing / 4; out[k++] = search / 4; out[k++] = sees / 4; out[k++] = near(awake[0]); out[k++] = near(awake[1]); out[k++] = near(hunts[0]); out[k++] = out2 / 4; out[k++] = sides(p, hunts);

  const cols = AT.who.cols;
  for (let i = 0; i < Math.min(WHO, list.length); i++) {
    k = o + AT.who.at + i * cols; const { a, g, d } = list[i], w = list[i].w >= 5000 ? list[i].w - 5000 : list[i].w, ux = (p.x - a.x) / (d || 1), uy = (p.y - a.y) / (d || 1), look = V.lookOf(a), cx = cos(look), cy = sin(look);
    out[k++] = 1; out[k++] = cap((a.x - p.x) / 600, 2); out[k++] = cap((a.y - p.y) / 600, 2); out[k++] = 1 / (1 + d / 90); out[k++] = 1 / (1 + w / 300); out[k++] = cx * ux + cy * uy; out[k++] = cx * uy - cy * ux; out[k++] = cap((a.vx * ux + a.vy * uy) / 150, 1.5); out[k++] = cap((a.vx * uy - a.vy * ux) / 150, 1.5);
    out[k++] = a.awareness; out[k++] = a.sees ? 1 : 0; out[k + KINDS[a.kind]] = 1; k += 5; out[k + g] = 1; k += GROUPS.length; out[k++] = a.down ? 1 : 0; out[k++] = cap(a.stamina / T.stamina); out[k++] = a.armed ? 1 : 0; out[k++] = a.attack ? 1 : 0; out[k++] = a.attack ? Math.min(1, a.attackIn) : 0; out[k++] = a.mute ? 1 : 0;
    const heard = a.ft > 0, age = (now - a.ft) / SEC; out[k++] = heard ? 1 : 0; out[k++] = heard ? 1 / (1 + straight(a.fx, a.fy, p.x, p.y) / 150) : 0; out[k++] = heard ? age / (age + 5) : 1; out[k++] = cap((now - a.since) / (10 * SEC)); out[k++] = V.offBalance(sim, a) ? 1 : 0; out[k++] = V.floored(sim, a) ? 1 : 0; out[k++] = V.bare(a) ? 1 : 0;
  }
  const { known } = looked, N = AT.need, met = looked.senses.met; let row = 0, lost = 0;
  for (const g of env.mission.goals) {
    if (g.done || g.kind === 'exit' || g.kind === 'marker' || g.kind === 'loot') continue; const id = (g.kind === 'vault' ? 100 : 0) + g.id, been = known.has(id), d = env.mission.span(g, p.x, p.y); if (!been) lost++; if (row >= NEEDS) continue;
    k = o + N.at + row++ * N.cols; out[k] = 1; out[k + (g.kind === 'vault' ? 2 : 1)] = 1; out[k + 3] = been ? 1 : 0; out[k + 4] = met.includes(id) ? 1 : 0; out[k + 5] = d / (d + 500); out[k + 6] = cap((g.x - p.x) / 600, 2); out[k + 7] = cap((g.y - p.y) / 600, 2);
  }
  k = o + AT.search.at; const turn = env.mission.guide(); out[k++] = looked.share; out[k++] = lost / 4; if (turn) { out[k++] = turn.cos; out[k++] = turn.sin; out[k++] = turn.near / (turn.near + 200); out[k++] = cap((p.vx * turn.cos + p.vy * turn.sin) / 150, 1.5); }
  const E = AT['way out'];
  for (let i = 0; i < Math.min(WAYS, floor.exits.length); i++) { const e = floor.exits[i], mine = Math.min(NO_WAY, floor.walk(e, p.x, p.y)); let theirs = NO_WAY; for (const q of awake) if (ON_DUTY[q.a.kind]) theirs = Math.min(theirs, floor.walk(e, q.a.x, q.a.y)); k = o + E.at + i * E.cols; out[k] = 1; out[k + 1] = V.exitOpen(sim, i) ? 1 : 0; out[k + 2] = mine / (mine + 500); out[k + 3] = theirs / (theirs + 500); out[k + 4] = cap((theirs - mine) / 500, 2); out[k + 5] = known.has(200 + i) ? 1 : 0; out[k + 6] = cap((e.x - p.x) / 600, 2); out[k + 7] = cap((e.y - p.y) / 600, 2); }
  for (const l of EYES) { const n = l.rows * l.cols, at = o + AT[`runner's ${l.name}`].at; for (let i = 0; i < n; i++) out[at + i] = seen[so + l.at + i]; }
}

// Closing in from more than one side: 0 all from one way, 1 from opposite ways.
export function sides(p, hunters) {
  let most = 0; const near = hunters.filter((e) => e.d < 330);
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) { const a = near[i], b = near[j], c = ((a.a.x - p.x) * (b.a.x - p.x) + (a.a.y - p.y) * (b.a.y - p.y)) / ((a.d * b.d) || 1); most = Math.max(most, (1 - c) / 2); }
  return most;
}
