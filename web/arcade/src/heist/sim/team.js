// What people know together: the radio, the captain's idea of where you are,
// who is checking what. News takes time to travel and can be stopped.


import { RADIO, SECURITY } from './senses.js';
import { raiseAlarm, secs } from './building.js';
import { addPerson } from './people.js';
import { believe, enter, hold } from './mind.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

export function makeTeam(sim) {
  const n = sim.level.rooms.length; sim.likely = new Float32Array(n).fill(0.05); sim.roomSeen = new Int32Array(n); sim.roomClaim = new Int32Array(n);
  for (let i = 0; i < n; i++) sim.roomSeen[i] = -Math.floor(sim.rand() * 3000);
  sim.claims = []; sim.radioAt = -99999; sim.rollAt = sim.T.rollCall > 5 ? secs(sim.T.rollCall * (0.6 + 0.5 * sim.rand())) : 0; sim.roll = null; sim.jam = null; sim.lastReport = null; sim.thefts = 0;
}
export const jammed = (sim, x, y) => !!sim.jam && sim.jam.until > sim.tick && hypot(x - sim.jam.x, y - sim.jam.y) < sim.jam.r;
const idle = (a) => (a.kind === 'guard' || a.kind === 'captain') && !a.down && !a.gone && (a.mode === 'routine' || a.mode === 'chat' || a.mode === 'sleep' || a.mode === 'notice' || a.mode === 'inspect' || a.mode === 'fix' || a.mode === 'hold');

export function report(sim, r) {
  const by = r.by >= 0 ? sim.actors[r.by] : null; if (by && (by.mute || jammed(sim, by.x, by.y))) return false;
  const hide = r.hide ?? (by ? by.hideId : -1), fresh = hide >= 0 && !sim.actors.some((a) => a !== by && a.hideId === hide && !a.down); if (hide >= 0) sim.tip(hide, by, 900);
  const last = sim.lastReport; if (!fresh && last && sim.tick - last.tick < 150 && last.kind === r.kind && hypot(last.x - r.x, last.y - r.y) < 160) return true;
  if (!fresh && last && r.kind === 'seen' && last.kind === 'seen' && sim.tick - last.tick < 480 && hypot(last.x - r.x, last.y - r.y) < 280) { last.x = r.x; last.y = r.y; sim.alarm.quiet = 0; belief(sim, r.x, r.y); return true; } // everyone knows already
  const T = sim.T, room = roomOf(sim, r.x, r.y); sim.lastReport = { ...r, room, tick: sim.tick }; sim.radioAt = sim.tick; sim.stats.reports++;
  if (by) { const key = r.kind === 'odd' ? 'call_odd' : r.kind === 'running' ? 'call_run' : r.kind === 'down' ? 'call_down' : r.kind === 'vault' || r.kind === 'theft' ? 'call_vault' : 'call_seen'; if (r.kind !== 'theft') sim.say(by, key, { room: sim.roomName(room), name: r.who || by.name }, true); else sim.say(by, 'hm_gone', null, true); }
  sim.emit('radio', by ? by.x : r.x, by ? by.y : r.y, r.by, 0.5);
  if (r.kind === 'vault') { sim.lockdown(sim.T.grace * 0.15); }
  // One odd thing is odd. The same kind of thing twice is somebody.
  // A gap where a key used to be is old news: it puts people on their guard, and somebody by what is left, but it is not a sighting.
  const cold = r.kind === 'theft' && sim.tick - sim.seenAt > secs(20), was = sim.alarm.quiet;
  if (r.kind === 'theft') { sim.thefts++; for (const e of sim.evidence) if (e.kind === 'gone' && hypot(e.x - r.x, e.y - r.y) < 60) e.known = -1; } // and one call tells everybody
  const soft = cold || r.kind === 'odd' || r.kind === 'shake' || r.kind === 'told' || (sim.alarm.phase === 0 && (r.kind === 'camera' || r.kind === 'running')) || (r.kind === 'theft' && sim.thefts < 2);
  raiseAlarm(sim, soft ? 1 : 2, r.x, r.y); if (cold && sim.alarm.phase === 2) sim.alarm.quiet = was;
  if (r.kind !== 'odd') belief(sim, r.x + r.vx, r.y + r.vy);
  const team = [];
  for (const a of sim.actors) {
    if (!RADIO[a.kind] || a.mute || a.down || a.gone || a === by || jammed(sim, a.x, a.y)) continue;
    a.nerves = Math.max(a.nerves, r.kind === 'odd' ? 0.4 : 0.7); if (!a.sees && r.sure >= a.sure * 0.7) believe(sim, a, r.x, r.y, r.vx, r.vy, r.sure * 0.8, 'radio');
    if (idle(a) && (a.kind === 'guard' || sim.T.d > 4.5)) team.push(a);
  }
  team.sort((p, q) => hypot(p.x - r.x, p.y - r.y) - hypot(q.x - r.x, q.y - r.y) || p.id - q.id);
  if ((sim.alarm.phase === 2 && r.kind !== 'odd') || (cold && sim.thefts > 1)) cover(sim, team, !!by && by.kind === 'guard' && by.sees);
  const n = Math.min(team.length, Math.max(1, Math.floor(T.responders * (r.kind === 'odd' ? 0.45 : r.kind === 'camera' ? 0.7 : 1) + sim.rand())));
  for (let i = 0; i < n; i++) {
    const a = team[i], spread = i === 0 ? 0 : 60 + 30 * i;
    if (i > 0 && sim.rand() < T.cutoff) { const g = choke(sim, r.x + r.vx * 1.5, r.y + r.vy * 1.5, a); if (g) { enter(sim, a, 'hold', 'cutting them off'); a.gx = g.x; a.gy = g.y; a.gf = g.face; continue; } }
    const p = spread ? openNear(sim, r.x + r.vx, r.y + r.vy, 20, spread) : { x: r.x, y: r.y }; send(sim, a, p.x, p.y, r.kind === 'shake' ? 'somebody is at the vault' : `heading for ${sim.roomName(room)}`, i);
  }
  if (sim.alarm.phase >= 2) launch(sim);
  return true;
}
// Someone always thinks of it: what did they come for? Stand next to that.
function cover(sim, team, chased) {
  const want = []; const v = sim.vault; if (v && !v.taken && sim.rand() < sim.T.watch) want.push(v);
  for (const o of sim.objectives) if (o.kind === 'key' && !o.taken && sim.rand() < sim.T.watchKeys) want.push(o);
  for (const o of want) {
    if (team.length <= (chased ? 0 : 1)) return; if (sim.actors.some((a) => a.mode === 'hold' && a.role === 'post' && a.ref === o.id && !a.down)) continue;
    let b = 0, bd = Infinity; for (let i = 0; i < team.length; i++) { const d = hypot(team[i].x - o.x, team[i].y - o.y); if (d < bd) { bd = d; b = i; } }
    const a = team.splice(b, 1)[0], q = doorstep(sim, o); enter(sim, a, 'hold', o.kind === 'vault' ? 'to the vault' : 'they want the keys'); a.role = 'post'; a.ref = o.id; a.gx = q.x; a.gy = q.y; a.gf = q.face;
  }
}
// Where to stand to keep something safe: outside its locked door, or beside it.
function doorstep(sim, o) {
  const i = sim.level.doors.findIndex((d) => d.lock === 'key' && d.rooms.includes(o.room)), w = sim.world, m = i >= 0 && sim.doors[i].locked ? w.door[i] : null;
  if (m) for (const side of [1, -1]) { const x = m.x + m.nx * 30 * side, y = m.y + m.ny * 30 * side, c = w.nearOpen(sim.nav, x, y, 3); if (c >= 0 && w.roomAt(x, y) !== o.room) return { x: (c % w.nw + 0.5) * 8, y: (((c / w.nw) | 0) + 0.5) * 8, face: atan2(m.ny * side, m.nx * side) }; }
  const p = openNear(sim, o.x, o.y, 24, 60); return { x: p.x, y: p.y, face: atan2(p.y - o.y, p.x - o.x) };
}
export function send(sim, a, x, y, thought, i = 0) { enter(sim, a, 'respond', thought); a.gx = x; a.gy = y; a.until = sim.tick + secs(0.2 + 0.15 * i + sim.T.react * 0.5); hold(sim, a, 'radio', a.until - sim.tick); if (i < 2) { a.sayAfter = 0; sim.say(a, 'copy'); } }

// ---------------------------------------------------- where could they be?
export function roomOf(sim, x, y) {
  const w = sim.world, r = w.roomAt(x, y); if (r >= 0) return r; const c = w.nearOpen(w.open, x, y, 8); let best = 0, bd = Infinity; if (c < 0) return 0;
  for (let i = 0; i < w.toRoom.length; i++) if (w.toRoom[i] && w.toRoom[i][c] < bd) { bd = w.toRoom[i][c]; best = i; } return best;
}
export function belief(sim, x, y) { sim.likely.fill(0.02); sim.likely[roomOf(sim, x, y)] = 1; }
export function stepTeam(sim) {
  if (sim.tick % 30 === 0) {
    const L = sim.likely, n = L.length, next = sim.world.next; let sum = 0;
    for (let i = 0; i < n; i++) if (L[i] > 0.06 && next[i].length) { const out = L[i] * 0.06; L[i] -= out; for (const j of next[i]) L[j] += out / next[i].length; }
    for (const a of sim.actors) if (SECURITY[a.kind] && !a.down && !a.gone && a.room >= 0 && !a.sees) { L[a.room] *= 0.72; if (a.kind === 'guard') sim.roomSeen[a.room] = sim.tick; }
    for (let i = 0; i < n; i++) sum += L[i]; if (sum > 0) for (let i = 0; i < n; i++) L[i] = Math.min(1, Math.max(0.01, L[i] / Math.max(0.4, sum)));
    for (let i = sim.claims.length - 1; i >= 0; i--) if (sim.claims[i].until < sim.tick) sim.claims.splice(i, 1);
  }
  rollCall(sim);
}
export function likelyRoom(sim, a) {
  const w = sim.world; let best = sim.roomIds[0], bs = -1; const c = w.nearOpen(w.open, a.x, a.y, 6);
  for (const r of sim.roomIds) { const d = c >= 0 ? w.toRoom[r][c] : 400; if (d === 65535) continue; const s = (sim.likely[r] + 0.03 * sim.rand()) / (0.6 + d / 700) * (sim.roomClaim[r] > sim.tick ? 0.15 : 1); if (s > bs) { bs = s; best = r; } }
  sim.roomClaim[best] = sim.tick + secs(14); return best;
}
export function nextDuty(sim, a) {
  if (a.kind === 'sentry') { enter(sim, a, 'routine', 'holding this door'); a.act = null; return; } if (a.kind === 'captain') { enter(sim, a, 'command', 'running the search'); return; }
  const doors = sim.goal.exit ? sim.exits.filter((e) => e.open) : sim.exits, ways = Math.max(1, doors.length - 1), held = sim.actors.filter((b) => b.mode === 'hold' && b.role === 'exit' && !b.down).length;
  if (sim.T.d > 2.4 && held < ways && sim.rand() < 0.18 + 0.05 * sim.T.d) { const e = doors[(held + sim.int(doors.length)) % doors.length], p = openNear(sim, e.x, e.y, 26, 60); enter(sim, a, 'hold', 'covering the way out'); a.role = 'exit'; a.gx = p.x; a.gy = p.y; a.gf = atan2(p.y - e.y, p.x - e.x); return; }
  a.role = null; const r = likelyRoom(sim, a), p = somewhere(sim, r); enter(sim, a, 'respond', `sweeping ${sim.roomName(r)}`); a.gx = p.x; a.gy = p.y; a.until = sim.tick + 20;
}
export function order(sim, a) { // the captain hands out rooms
  for (const b of sim.actors) if (b.kind === 'guard' && !b.down && !b.gone && (b.mode === 'routine' || b.mode === 'chat') && !jammed(sim, a.x, a.y) && !jammed(sim, b.x, b.y)) { const r = likelyRoom(sim, b), p = somewhere(sim, r); sim.say(a, 'order', { name: b.name, room: sim.roomName(r) }, true); sim.emit('radio', a.x, a.y, a.id, 0.3); send(sim, b, p.x, p.y, `ordered to ${sim.roomName(r)}`, 1); return; }
}
export function claim(sim, a, pl) { sim.claims.push({ x: pl.x, y: pl.y, by: a.id, until: sim.tick + secs(16) }); }
export function placesNear(sim, a, x, y, n) {
  const T = sim.T, pool = [], dir = hypot(a.fvx, a.fvy) > 30 ? atan2(a.fvy, a.fvx) : null;
  const add = (px, py, hide, face, bonus) => { let s = hypot(px - x, py - y) + sim.rand() * 110 - bonus; if (dir !== null) s += (1 - cos(atan2(py - y, px - x) - dir)) * 45 * Math.min(1, T.guess); for (const c of sim.claims) if (c.by !== a.id && hypot(c.x - px, c.y - py) < 50) s += 260; pool.push({ x: px, y: py, hide, face, s }); };
  if (a.hideId >= 0) { const h = sim.hides[a.hideId]; pool.push({ x: h.sx, y: h.sy, hide: h.id, face: h.face, s: -9999 }); }
  for (const h of sim.hides) if (h.id !== a.hideId && h.blown <= sim.tick && hypot(h.sx - x, h.sy - y) < 330) add(h.sx, h.sy, h.id, h.face, 90 * T.checkHide + 60 * a.wise);
  for (let i = 0; i < 4 + Math.round(T.d); i++) { const p = openNear(sim, x, y, 30, 170 + 18 * T.d); add(p.x, p.y, -1, 0, 0); }
  pool.sort((p, q) => p.s - q.s); const pick = pool.slice(0, n), out = []; let cx = a.x, cy = a.y;
  while (pick.length) { let b = 0, bd = Infinity; for (let i = 0; i < pick.length; i++) { const d = pick[i].s < -9000 ? -1 : hypot(pick[i].x - cx, pick[i].y - cy); if (d < bd) { bd = d; b = i; } } const q = pick.splice(b, 1)[0]; out.push({ x: q.x, y: q.y, hide: q.hide, face: q.face }); cx = q.x; cy = q.y; }
  return out;
}
export function openNear(sim, x, y, r0, r1) {
  const w = sim.world; for (let i = 0; i < 9; i++) { const h = sim.rand() * 6.2832, r = r0 + (r1 - r0) * sim.rand(), c = w.cellOf(x + cos(h) * r, y + sin(h) * r); if (c >= 0 && sim.nav[c]) return { x: (c % w.nw + 0.5) * 8, y: (((c / w.nw) | 0) + 0.5) * 8 }; }
  const c = w.nearOpen(sim.nav, x, y, 12); return c < 0 ? { x, y } : { x: (c % w.nw + 0.5) * 8, y: (((c / w.nw) | 0) + 0.5) * 8 };
}
// A sensible place to stand in a room: by one of its things, or somewhere open.
export function somewhere(sim, r) {
  const h = sim.world.heart[r]; if (!h) return { x: sim.level.spawn.x, y: sim.level.spawn.y }; const near = sim.spotsIn[r]; if (near.length && sim.rand() < 0.55) { const s = sim.pick(near); return { x: s.x, y: s.y }; }
  for (let i = 0; i < 6; i++) { const p = openNear(sim, h.x, h.y, 0, 130); if (sim.world.roomAt(p.x, p.y) === r) return p; } return { x: h.x, y: h.y };
}
export function choke(sim, x, y, a) {
  let best = null, bs = Infinity; for (let i = 0; i < sim.doors.length; i++) { const m = sim.world.door[i], d = hypot(m.x - x, m.y - y); if (d > 420 || sim.level.doors[i].lock === 'key') continue; if (sim.claims.some((c) => c.by !== a.id && hypot(c.x - m.x, c.y - m.y) < 60)) continue; const s = d + 0.5 * hypot(m.x - a.x, m.y - a.y); if (s < bs) { bs = s; best = i; } }
  if (best === null) return null; const m = sim.world.door[best], side = Math.sign((a.x - m.x) * m.nx + (a.y - m.y) * m.ny) || 1, w = sim.world, c = w.nearOpen(sim.nav, m.x + m.nx * 34 * side, m.y + m.ny * 34 * side, 5); if (c < 0) return null;
  const px = (c % w.nw + 0.5) * 8, py = (((c / w.nw) | 0) + 0.5) * 8; claim(sim, a, { x: m.x, y: m.y }); return { x: px, y: py, face: atan2(m.y - py, m.x - px) };
}
export function corner(sim, a) { const p = sim.player; let best = { x: a.x, y: a.y }, bs = -1; for (let i = 0; i < 7; i++) { const q = openNear(sim, a.x, a.y, 30, 190), s = hypot(q.x - p.x, q.y - p.y) - 0.4 * hypot(q.x - a.x, q.y - a.y); if (s > bs) { bs = s; best = q; } } return best; }

// "Frank, check in." Silence travels fast.
function rollCall(sim) {
  if (sim.roll) { const r = sim.roll, b = sim.actors[r.who], c = sim.actors[r.by]; if (sim.tick < r.until) return; sim.roll = null; if (!c || c.down) return;
    if (b.down || b.mute || jammed(sim, b.x, b.y)) { sim.say(c, 'roll_silent', { name: b.name }, true); const f = openNear(sim, b.down ? b.dueX : b.x, b.down ? b.dueY : b.y, 0, 110); sim.stats.missed++; c.fx = f.x; c.fy = f.y; sim.report({ kind: 'odd', x: f.x, y: f.y, vx: 0, vy: 0, sure: 0.5, by: c.id }); } else { sim.say(b, 'roll_ok'); sim.emit('radio', b.x, b.y, b.id, 0.2); } return; }
  if (!sim.rollAt || sim.tick < sim.rollAt || sim.alarm.phase > 1) return; sim.rollAt = sim.tick + secs(sim.T.rollCall);
  const c = sim.actors.find((a) => a.kind === 'captain' && !a.down && !a.gone && a.mode === 'routine'), team = sim.actors.filter((a) => (a.kind === 'guard' || a.kind === 'sentry') && (!a.gone || a.fell) && (a.down || a.mode === 'routine' || a.mode === 'chat')); if (!c || !team.length || jammed(sim, c.x, c.y)) return;
  const b = team[(sim.stats.rolls++) % team.length]; sim.say(c, 'roll_call', { name: b.name }, true); sim.emit('radio', c.x, c.y, c.id, 0.3); sim.roll = { who: b.id, by: c.id, until: sim.tick + 110 };
}
function launch(sim) {
  if (sim.launched) return; sim.launched = true; const n = Math.floor(sim.T.drones * sim.share + sim.rand() * (sim.share > 0 ? 1 : 0)); const s = sim.level.spots.find((q) => q.kind === 'console') || sim.frontDoor();
  for (let i = 0; i < n; i++) { const a = addPerson(sim, 'drone', s.x + i * 12, s.y, 0); a.eyes = a.sharp = 0.95; enter(sim, a, 'sweep', 'SCANNING'); }
}
export function backup(sim) {
  if (sim.actors.length > 28 || sim.share === 0) return; const p = sim.player, e = [...sim.exits].sort((a, b) => hypot(b.x - p.x, b.y - p.y) - hypot(a.x - p.x, a.y - p.y) || a.id - b.id)[0], n = 1 + (sim.rand() < (sim.T.d - 1.5) / 4 ? 1 : 0);
  sim.emit('backup', e.x, e.y, n, 0.8); for (let i = 0; i < n; i++) { const q = openNear(sim, e.x, e.y, 0, 30), a = addPerson(sim, 'guard', q.x, q.y, 0); a.nerves = 1; a.tired = 0; a.beat = sim.roomIds.slice(); a.job = 'backup'; nextDuty(sim, a); }
}
