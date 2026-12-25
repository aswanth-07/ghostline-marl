// A locker is a hiding place only while nobody knows. Whoever watched you climb
// in says so, comes over, takes the handle and has you out. It is not a choice,
// and it is the same for every guard, however they learned the job.
import { PACE } from './tuning.js';
import { chase, faceTo, stop, there } from './body.js';
import { secs } from './building.js';
import { RADIO, SECURITY } from './senses.js';
import { MODES, believe, enter, hold, startSearch } from './mind.js';
import { Exact } from '../level/exact.js';

const { cos, hypot, sin } = Exact;
export const GRAB = 48; // ticks from a hand on the handle to an open door: three rattles and a pull
const HANDS = 3; // people round one locker; the rest have a building to watch
const BUSY = { haul: 1, strike: 1, reel: 1, call: 1, tell: 1, scream: 1, cower: 1, leave: 1, help: 1, wake: 1, sidestep: 1, arm: 1, challenge: 1, chase: 1, down: 1 };
const LEASH = 180;
const far = (a, h) => hypot(a.x - h.sx, a.y - h.sy);

// They know which one it is. What do they do about it?
export function reckon(sim, a) {
  const id = a.hideId, h = sim.hides[id], m = a.mode;
  if (h.blown > sim.tick && sim.player.hide !== id) { a.hideId = -1; return; } // it stands open: nobody in there now
  if (BUSY[m] || (m === 'respond' && sim.tick < a.until) || (m === 'search' && a.step === 3) || a.frozen > 0) return;
  if (!SECURITY[a.kind]) { a.awareness = 1; sim.stats.screams++; enter(sim, a, 'tell', 'there is someone in the locker!'); return; }
  believe(sim, a, h.sx, h.sy, 0, 0, 1, 'eye');
  const home = a.kind === 'sentry' && a.home >= 0 ? sim.level.spots[a.home] : null;
  if (a.kind === 'drone' || (home && RADIO[a.kind] && !a.mute && hypot(home.x - h.sx, home.y - h.sy) > LEASH)) { a.news = 'seen'; enter(sim, a, 'call', 'in the locker, over there'); return; } // not leaving this door: let somebody else have the pleasure
  if (a.kind === 'hound') return;
  if (sim.actors.filter((b) => b.mode === 'haul' && b.hideId === id).length >= HANDS) { a.hideId = -1; return; }
  const cold = a.awareness < 1; a.awareness = 1;
  enter(sim, a, 'haul', 'I know where you are'); a.until = sim.tick + secs(sim.T.react * (cold ? 1.2 : 0.8)); a.callAt = RADIO[a.kind] && sim.tick - sim.radioAt > secs(4) ? sim.tick + secs(sim.T.radio) : 0;
  if (cold) { sim.stats.spotted++; sim.emit('spot', a.x, a.y, a.id, 0.7); }
}
// The word goes round with the place in it: the nearest who are free to come, come.
export function tip(sim, id, by, reach) {
  const h = sim.hides[id]; let n = by && by.mode === 'haul' ? 1 : 2; for (const b of sim.actors) if (b !== by && b.hideId === id && !b.down) n--;
  const near = sim.actors.filter((b) => b !== by && b.kind === 'guard' && !b.down && !b.gone && !BUSY[b.mode] && b.mode !== 'pursue' && b.hideId < 0 && far(b, h) < reach && (by?.kind === 'hound' || !b.mute)).sort((p, q) => far(p, h) - far(q, h) || p.id - q.id);
  for (let i = 0; i < n && i < near.length; i++) near[i].hideId = id;
}
// One pair of hands on the door: the nearest. The others stand round it.
function leads(sim, a, h) {
  if (a.step >= 2) return true; const d = far(a, h);
  for (const b of sim.actors) if (b !== a && b.mode === 'haul' && b.hideId === a.hideId && !b.down && (b.step >= 2 || far(b, h) < d || (far(b, h) === d && b.id < a.id))) return false;
  return true;
}
// From here on the runner is not going anywhere, except through them at the moment the door gives.
function seize(sim, a, id) { const p = sim.player; if (p.hide !== id || p.grabBy >= 0) return; p.grab = a.until - sim.tick; p.grabBy = a.id; p.give = secs(sim.T.breakout * (a.wise > 1 ? 0.65 : 1)); p.jam = false; }
MODES.haul = (sim, a) => {
  const p = sim.player, id = a.hideId;
  if (id < 0) { if (sim.tick - a.seenT < sim.T.track) { enter(sim, a, 'pursue', 'out they come'); a.lostAt = 0; return; } startSearch(sim, a, a.fx, a.fy, 0); return; }
  const h = sim.hides[id]; a.still = 'point'; sim.seenAt = sim.tick; sim.alarm.quiet = 0;
  if (a.callAt && sim.tick >= a.callAt) { a.callAt = 0; sim.report({ kind: 'seen', x: h.sx, y: h.sy, vx: 0, vy: 0, sure: 1, by: a.id }); }
  if (a.step === 0) { faceTo(sim, a, h.x, h.y, 20, 0.24); if (sim.tick === a.since && leads(sim, a, h)) sim.say(a, 'saw_hide', null, true); if (sim.tick < a.until) return; a.step = 1; a.at0 = sim.tick; }
  if (a.step === 1) {
    if (sim.tick - a.at0 > secs(10)) { a.hideId = -1; startSearch(sim, a, h.sx, h.sy, 1); return; }
    const first = leads(sim, a, h), turn = h.face + Math.PI + (a.id % 2 ? 0.95 : -0.95), x = first ? h.sx : h.sx + cos(turn) * 44, y = first ? h.sy : h.sy + sin(turn) * 44;
    if (hypot(a.x - x, a.y - y) > (first ? 13 : 16)) { chase(sim, a, x, y, PACE.walk * sim.T.run * 0.94); if (!a.noWay) return; if (first) { a.hideId = -1; startSearch(sim, a, a.fx, a.fy, 0); return; } }
    a.walking = false; faceTo(sim, a, h.x, h.y, 14, 0.24); if (!first) return;
    a.step = 2; a.until = sim.tick + GRAB; stop(a); hold(sim, a, 'interact', GRAB); sim.emit('windup', h.x, h.y, a.id, 0.35, 'locker'); seize(sim, a, id); return;
  }
  faceTo(sim, a, h.x, h.y, 12, 0.24); if ((sim.tick - a.until + GRAB) % 12 === 0 && a.until - sim.tick > 18) sim.emit('door_locked', h.x, h.y, h.id, 0.3, 'locker');
  seize(sim, a, id);
  if (sim.tick < a.until) return;
  a.hideId = -1; if (p.hide === id) { sim.stats.hauls++; sim.found(a); return; }
  sim.spoil(id, 6); sim.emit('unhide', h.x, h.y, h.id, 0.4); if (sim.pullOut(a, id)) return;
  sim.say(a, 'haul_empty', null, true); a.nerves = 1; startSearch(sim, a, h.sx, h.sy, 2); hold(sim, a, 'look', 26);
};
// The hand on the door has to be somebody's, and still there.
export function holder(sim) { const a = sim.actors[sim.player.grabBy]; return a && !a.down && !a.gone && a.mode === 'haul' && a.step === 2 && a.hideId === sim.player.hide ? a : null; }
