// Where a sleeper can be put, and who comes looking for them. A locker is quiet
// and shut. A skip takes two and rustles. A chute is loud, and it is a long walk
// back up from the laundry. On a sofa they look like somebody having a nap.
import { NOISE } from './tuning.js';
import { secs } from './building.js';
import { calmDown, comeTo, enter, startSearch } from './mind.js';
import { release } from './people.js';
import { boxGap, make } from './runner.js';
import { openNear } from './team.js';
import { Exact } from '../level/exact.js';

const { cos, hypot, sin } = Exact;
const DEEP = { skip: 1, hamper: 1, trunk: 1, soil_bin: 1 }, SOFT = { sofa: 1, armchair: 1, bench: 1, booth: 1, chair: 1, stool: 1, seats: 1 };
export const roomy = (h) => DEEP[h.kind] === 1; // open at the top: room for two, or for one more and you
const LONGER = { seat: 8, locker: 22, skip: 28, chute: 55 }; // seconds more of sleep than on a hard floor

export function makeSpots(sim) {
  const { level } = sim;
  sim.chutes = level.props.filter((p) => p.kind === 'chute').map((p, id) => { const k = p.h / 2 + 12; return { id, prop: p.id, x: p.x, y: p.y, sx: p.x - sin(p.angle) * k, sy: p.y + cos(p.angle) * k, used: 0 }; });
  sim.seats = level.spots.filter((s) => SOFT[level.props[s.prop]?.kind]).map((s) => ({ id: s.id, prop: s.prop, x: s.x, y: s.y, facing: s.facing }));
}

// Somewhere to put them, nearest first, or nowhere but the floor.
export function tuck(sim, p) {
  let best = null, bd = 28; const at = (kind, o, d) => { if (d < bd) { bd = d; best = { kind, id: o.id, x: o.x, y: o.y, need: 0 }; } };
  for (const c of sim.chutes) if (Math.abs(c.sx - p.x) < 30 && Math.abs(c.sy - p.y) < 30 && sim.world.clear(p.x, p.y, c.sx, c.sy, sim.shut)) at('chute', c, hypot(c.sx - p.x, c.sy - p.y) - 6);
  for (const h of sim.hides) if (h.actor < 0 && h.blown <= sim.tick) { const d = boxGap(h, p.x, p.y); if (d < 24) at('stash', h, d); }
  for (const s of sim.seats) if (sim.spotBy[s.id] < 0 && Math.abs(s.x - p.x) < 28 && Math.abs(s.y - p.y) < 28 && sim.world.clear(p.x, p.y, s.x, s.y, sim.shut)) at('seat', s, hypot(s.x - p.x, s.y - p.y) + 4);
  return best;
}
function tidy(sim, a, how) { if (a.tidy) return; a.tidy = true; a.upAt += secs(LONGER[how]); sim.stats.tucked++; sim.tally('tidy', how === 'seat' ? 40 : 60); }
export function stash(sim, a, id) {
  if (!a) return; const h = sim.hides[id], deep = roomy(h); unseat(sim, a); a.hide = id; a.x = h.x; a.y = h.y; if (deep && h.under < 0) h.under = a.id; else h.actor = a.id;
  sim.clearEvidence('body', a.id); tidy(sim, a, deep ? 'skip' : 'locker'); sim.emit('stash', h.x, h.y, id, deep ? 0.45 : 0.2, deep ? 'deep' : 'shut'); if (deep) make(sim, sim.player, NOISE.rustle, 'rustle');
}
export function drop(sim, a, id) { // down the chute, and out by the laundry door in a minute or two
  if (!a) return; const c = sim.chutes[id]; unseat(sim, a); c.used++; a.gone = a.fell = true; a.x = a.y = -999; sim.clearEvidence('body', a.id); tidy(sim, a, 'chute');
  sim.emit('chute', c.x, c.y, id, 0.9); sim.noise(c.sx, c.sy, NOISE.chute, 'chute');
}
export function sit(sim, a, id) {
  if (!a) return; const s = sim.level.spots[id]; release(sim, a); sim.spotBy[id] = a.id; a.spot = id; a.seat = true; a.x = s.x; a.y = s.y; a.facing = a.face = s.facing; a.hard = 'sit'; tidy(sim, a, 'seat');
  sim.moveEvidence('body', a.id, a.x, a.y); const e = sim.evidence.find((q) => q.kind === 'body' && q.ref === a.id); if (e) e.nap = true; sim.emit('seat', a.x, a.y, a.id, 0.15);
}
export function unseat(sim, a) { if (!a.seat) return; a.seat = false; a.hard = 'down'; release(sim, a); const e = sim.evidence.find((q) => q.kind === 'body' && q.ref === a.id); if (e) e.nap = false; }

export function wakeUp(sim, a) {
  unseat(sim, a); a.tidy = false; a.hardT = 0; const you = a.hide >= 0 && sim.player.hide === a.hide;
  if (a.hide >= 0) { const h = lift(sim, a); sim.emit('unhide', h.x, h.y, h.id, 0.25); }
  if (a.fell) { const e = sim.frontDoor(), q = openNear(sim, e.x, e.y, 0, 34); a.gone = a.fell = false; a.x = q.x; a.y = q.y; comeTo(sim, a, null); sim.say(a, 'laundry', null, true); return; }
  comeTo(sim, a, null); if (you) sim.found(a); // two in a skip, and one of them has just opened his eyes
}
function lift(sim, a) { const h = sim.hides[a.hide]; if (h.under === a.id) { h.under = h.actor; h.actor = -1; } else h.actor = -1; a.x = h.sx; a.y = h.sy; a.hide = -1; return h; }
// Somebody has the lid up. Whoever is in there comes out, and wants waking.
export function pullOut(sim, by, id) {
  const h = sim.hides[id]; let b = null; while (h.under >= 0 || h.actor >= 0) { b = sim.actors[h.actor >= 0 ? h.actor : h.under]; lift(sim, b); b.tidy = false; sim.addEvidence('body', b.id, b.x, b.y, 1, b.id); }
  if (!b) return false; by.ref = b.id; sim.say(by, 'found_mate', { name: b.name }, true); enter(sim, by, 'help', `${b.name} was in there!`); return true;
}

// ------------------------------------------------------- who is missing whom
// Guards keep half an eye on one another. Somebody who has not been heard from
// is looked for where they were meant to be: nobody knows where they really are.
export function missing(sim, a) {
  if (sim.alarm.phase > 1) return null; let best = null, bd = 900;
  for (const b of sim.actors) {
    if (!b.down || b.sought || (b.kind !== 'guard' && b.kind !== 'sentry') || sim.tick - b.outAt < secs(sim.T.miss * (a.friend === b.id || b.friend === a.id ? 0.8 : 1.25))) continue;
    const d = hypot(b.dueX - a.x, b.dueY - a.y); if (d < bd) { bd = d; best = b; }
  }
  if (!best) return null; best.sought = true; sim.say(a, 'where_is', { name: best.name }); sim.stats.sought++;
  return { kind: 'seek', spot: -1, x: best.dueX, y: best.dueY, facing: null, pose: 'look', secs: 2, why: `looking for ${best.name}`, say: null, room: sim.world.roomAt(best.dueX, best.dueY), who: best.id };
}
// Where they were meant to be, and they are not.
export function seek(sim, a, id) {
  const b = sim.actors[id]; if (!b.down) return calmDown(sim, a, 'there you are'); sim.say(a, 'missing', { name: b.name }, true);
  startSearch(sim, a, b.dueX, b.dueY, 2 + (sim.T.d > 3 ? 1 : 0)); a.quietly = true; a.seek = id; a.thought = `where is ${b.name}?`;
}
// Looked everywhere. Now it is somebody else's problem as well.
export function unfound(sim, a) {
  const b = sim.actors[a.seek]; a.seek = -1; if (!b || !b.down) return false; a.nerves = 1; if (sim.T.d < 1.8 || a.mute || sim.alarm.phase > 1) return false;
  a.fx = b.dueX; a.fy = b.dueY; a.news = 'odd'; sim.say(a, 'no_sign', { name: b.name }, true); enter(sim, a, 'call', `${b.name} is missing`); return true;
}

// ----------------------------------------------------------------- slapstick
// Shoved, sliding, and there is something open in the way.
export function topple(sim, a) {
  const v = hypot(a.vx, a.vy); if (v < 74 || a.kind === 'hound' || a.kind === 'drone' || a.down) return false; const ux = a.vx / v, uy = a.vy / v;
  let h = null, c = null; for (const q of sim.hides) if (roomy(q) && q.actor < 0 && sim.player.hide !== q.id && boxGap(q, a.x, a.y) < 3 && (q.x - a.x) * ux + (q.y - a.y) * uy > 4) h = q;
  for (const q of sim.chutes) if (hypot(q.sx - a.x, q.sy - a.y) < 17 && (q.x - a.x) * ux + (q.y - a.y) * uy > 4) c = q;
  if (!h && !c) return false; lay(sim, a, secs(c ? 22 : 6), 'head first'); a.tidy = true; a.skid = a.floor = 0; sim.stats.dunks++; sim.tally('dunk', 150); if (c) drop(sim, a, c.id); else stash(sim, a, h.id); sim.emit('dunk', (c || h).x, (c || h).y, a.id, 0.7); return true;
}
export function lay(sim, a, ticks, why) { // flat out, for a while
  enter(sim, a, 'down', why); release(sim, a); a.act = null; a.down = true; a.awareness = 0; a.sees = false; a.vx = a.vy = 0; a.hard = 'down'; a.hardT = sim.tick + 1e9; a.upAt = sim.tick + ticks; a.say = null; a.outAt = sim.tick; a.sought = false; a.hitX = a.x; a.hitY = a.y;
}
