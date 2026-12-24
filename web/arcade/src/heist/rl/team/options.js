// The things a guard on alert can choose between, always in the same rows: 0 is to
// carry on as they would have, the rest are orders for sim/orders.js. Which
// rooms, doors and lockers fill the rows is worked out from that guard's own
// knowledge, nearest and likeliest first.
//
// A new move or weapon is one line in LAYOUT, one line that fills its row below,
// and one case in sim/orders.js. The sizes follow by themselves.
import { SENTRY_ROAM } from '../../sim/orders.js';
import { WEAPON, wants } from '../../sim/arms.js';
import { NO_WAY, straight } from './floor.js';
import { Exact } from '../../level/exact.js';

const { atan2, cos, hypot } = Exact;
const LAYOUT = [['carry on', 1], ['call', 1], ['chase', 3], ['listen', 1], ['point', 2], ['room', 7], ['hide', 4], ['door', 5], ['exit', 4], ['vault', 1], ['key', 3], ['stand off', 1], ['arm', 1]];
export const TYPES = Object.freeze(LAYOUT.map((l) => l[0]));
export const ROWS = LAYOUT.reduce((n, l) => n + l[1], 0);
const T = {}, AT = {}, COUNT = {}; { let at = 0; LAYOUT.forEach(([name, n], i) => { T[name] = i; AT[name] = at; COUNT[name] = n; at += n; }); }
export const START = Object.freeze(AT);
const HOLDS = new Set([T.door, T.exit, T.vault, T.key]);
const SEC = 60;

// Fresh every ask: { type, ok, x, y, walk, from, key, order } for each row.
export function optionsFor(know, h) {
  const { sim, floor } = know, a = h.a, now = sim.tick, world = sim.world, out = Array.from({ length: ROWS }, () => null), on = h.on;
  const heard = a.ft > 0 && now - a.ft < 90 * SEC, bx = heard ? a.fx : a.x, by = heard ? a.fy : a.y, fast = heard && hypot(a.fvx, a.fvy) > 30, age = heard ? (now - a.ft) / SEC : 99;
  const home = a.kind === 'sentry' && a.home >= 0 ? sim.level.spots[a.home] : null;
  const mates = on.mates.filter((m, i) => m && i !== a.id && !m.down && now - m.t < 20 * SEC), standing = mates.filter((m) => m.group === 3).length, most = Math.max(1, Math.ceil((mates.length + 1) / 3));
  // `at` is the place on the floor plan that p is measured from; a bare point has none and goes as the crow flies.
  const put = (i, type, p, order, ok = true, at = null) => {
    const { x, y } = p, walk = at ? floor.walk(at, a.x, a.y) : straight(a.x, a.y, x, y) * 1.2, from = !heard ? NO_WAY : at ? floor.walk(at, bx, by) : straight(bx, by, x, y) * 1.2, key = at ? `${type}:${at.ref}` : `${type}`, mine = doing(a, order);
    if (walk >= NO_WAY || (home && (at ? floor.walk(at, home.x, home.y) : straight(home.x, home.y, x, y) * 1.2) > SENTRY_ROAM)) ok = false;
    if (HOLDS.has(type) && !mine && (standing >= most || (h.last === key && now - h.postEnd < 10 * SEC) || mates.some((m) => m.group === 3 && hypot((m.going ? m.gx : m.x) - x, (m.going ? m.gy : m.y) - y) < 70))) ok = false;
    out[i] = { type, ok, x, y, walk, from, key, order, mine, room: at?.room ?? -1, side: 0 };
  };
  const here = (type, ok, order, side = 0) => ({ type, ok, x: bx, y: by, walk: straight(a.x, a.y, bx, by), from: 0, key: TYPES[type], order, mine: false, room: -1, side });

  { const n = on.mates[a.id], x = n?.going ? n.gx : a.x, y = n?.going ? n.gy : a.y; out[0] = { ...here(T['carry on'], true, null), x, y, walk: straight(a.x, a.y, x, y), from: heard ? straight(bx, by, x, y) : NO_WAY, mine: true }; }
  const spotted = now - h.sureAt < 8 * SEC, own = heard && a.fkind !== 'radio' && age < 12, dead = a.mute && a.missAt === 0, last = on.calls[0];
  out[AT.call] = here(T.call, own && !dead && now - h.calledAt > 8 * SEC && !(last && now - last.t < 3 * SEC) && a.mode !== 'command', { kind: 'call', news: spotted ? 'seen' : 'odd', why: spotted ? 'letting them know' : 'calling it in' });
  const after = a.mode === 'pursue' || (a.sees && a.awareness >= 1);
  const closing = (i, type, ok, side, shown, why) => { out[i] = here(type, ok, { kind: 'chase', side, why }, shown); out[i].mine = a.mode === 'pursue' && a.side === side; };
  [2, -1, 1].forEach((side, i) => closing(AT.chase + i, T.chase, after, side, side === 2 ? 0 : side));
  closing(AT['stand off'], T['stand off'], a.mode === 'pursue' && a.sees, 3, 0, 'keeping my distance');
  { const t = dropped(sim, a), p = t || a; put(AT.arm, T.arm, p, { kind: 'arm', ref: t ? t.id : -1, why: 'that is mine' }, !!t); }
  out[AT.listen] = here(T.listen, heard && !a.sees && !(a.mode === 'hold' && a.step === 2), { kind: 'wait', x: bx, y: by });
  const point = (i, x, y, why) => { const c = world.nearOpen(world.open, x, y, 10), ok = heard && age < 60 && c >= 0, p = ok ? { x: (c % world.nw + 0.5) * 8, y: (((c / world.nw) | 0) + 0.5) * 8 } : { x: a.x, y: a.y }; put(i, T.point, p, { kind: 'go', ...p, why }, ok && straight(a.x, a.y, p.x, p.y) > 60); };
  point(AT.point, bx, by, 'they were over there'); const lead = fast ? 1.8 : 0; point(AT.point + 1, bx + a.fvx * lead, by + a.fvy * lead, 'I know where they are going'); if (!fast) out[AT.point + 1].ok = false;

  const stand = (i, type, p, role, ref, why, spot = { x: p.sx, y: p.sy, face: p.face }) => put(i, type, spot, { kind: 'hold', ...spot, role, ref, why }, true, p);
  // Rooms, by this guard's own idea of where they could be and how far that is.
  best(COUNT.room, floor.rooms, (p) => (!p || (floor.locked[p.room] && !on.vault) ? -1 : (h.likely[p.room] + 0.02) / (0.6 + floor.walk(p, a.x, a.y) / 700))).forEach((p, i) => put(AT.room + i, T.room, p, { kind: 'go', x: p.x, y: p.y, room: p.room, why: `taking ${sim.roomName(p.room)}` }, true, p));
  best(COUNT.hide, floor.hides, (p) => { if (on.blown[p.ref] > now) return -1; if (p.ref === a.hideId) return 9; const d = straight(bx, by, p.x, p.y); return heard && d < 330 ? 1 / (1 + d / 100) : -1; }).forEach((p, i) => put(AT.hide + i, T.hide, p, { kind: 'check', hide: p.ref, x: p.x, y: p.y, why: 'one look in there' }, true, p));
  const ax = bx + a.fvx * (fast ? 1.5 : 0), ay = by + a.fvy * (fast ? 1.5 : 0);
  best(COUNT.door, floor.doors, (p) => { if (p.lock === 'key' || !(p.sides[0] || p.sides[1])) return -1; const d = straight(ax, ay, p.x, p.y); return d > 420 ? -1 : 1 / (1 + d + 0.5 * straight(a.x, a.y, p.x, p.y)); }).forEach((p, i) => {
    const [s, t] = p.sides, q = !s ? t : !t || straight(a.x, a.y, s.sx, s.sy) <= straight(a.x, a.y, t.sx, t.sy) ? s : t; stand(AT.door + i, T.door, p, null, 1000 + p.ref, 'cutting them off', { x: q.sx, y: q.sy, face: q.face });
  });
  best(COUNT.exit, floor.exits, (p) => 1 / (1 + (heard ? straight(bx, by, p.x, p.y) : p.ref))).forEach((p, i) => stand(AT.exit + i, T.exit, p, 'exit', 2000 + p.ref, 'covering the way out'));
  if (!know.knowsVault(h)) {
    for (const p of floor.prizes) if (p?.kind === 'vault') stand(AT.vault, T.vault, p, 'post', p.ref, 'to the vault');
    best(COUNT.key, floor.prizes, (p) => (p?.kind !== 'key' || on.gone[p.ref] ? -1 : 1 / (1 + floor.walk(p, a.x, a.y)))).forEach((p, i) => stand(AT.key + i, T.key, p, 'post', p.ref, 'they want the keys'));
  }
  return out;
}
// Their own weapon, on a floor they are looking at.
function dropped(sim, a) {
  let b = null, bd = 260; for (const t of sim.things) if (WEAPON[t.kind] && t.state === 'down' && wants(a, t)) { const d = hypot(t.x - a.x, t.y - a.y); if (d < bd && (d < 95 || cos(atan2(t.y - a.y, t.x - a.x) - a.facing - a.glance) > 0.4) && sim.world.clear(a.x, a.y, t.x, t.y, sim.shut)) { bd = d; b = t; } } return b;
}
function best(n, list, score) { const s = []; for (const p of list) { const v = score(p); if (v > 0) s.push([v, p]); } s.sort((p, q) => q[0] - p[0] || p[1].ref - q[1].ref); return s.slice(0, n).map((e) => e[1]); }
// Is this what they are doing already?
function doing(a, o) {
  if (o.kind === 'go') return a.mode === 'respond' && hypot(a.gx - o.x, a.gy - o.y) < 60;
  if (o.kind === 'check') return a.mode === 'search' && a.places[a.at]?.hide === o.hide;
  if (o.kind === 'hold') return a.mode === 'hold' && hypot(a.gx - o.x, a.gy - o.y) < 60;
  return false;
}
