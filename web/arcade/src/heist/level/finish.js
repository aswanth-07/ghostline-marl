// The last pass over a furnished building: lamps and their switches, cameras
// where someone would really mount them, windows, and what there is to steal.
import { ACTOR_RADIUS, dial, dialCount } from '../contract.js';
import { Exact } from './exact.js';
import { LAMPS, ROOMS } from './catalog.js';
import { Fit, local } from './fit.js';
import { wrapAngle } from './geom.js';
import { SHELL, WALL, onRun } from './walls.js';

const OPEN = new Set(['court', 'terrace', 'garden', 'yard', 'cavern']); // no light switch out here
const ACCESS = ['public', 'staff', 'secure'];
const two = (v) => Math.round(v * 100) / 100 + 0, pt = (q) => [two(q[0]), two(q[1])];

// How far you can see from a point, walls only.
export function ray(field, x, y, a, most) {
  const c = Exact.cos(a) * 7, s = Exact.sin(a) * 7;
  let n = 0;
  for (const top = most / 7; n < top; n++) { x += c; y += s; const i = field.index(x, y); if (i < 0 || field.wall[i] <= 0) break; }
  return n * 7;
}

export function finish(site) {
  const { plan, field, fits, d, r } = site, lamps = LAMPS[site.theme], props = [], spots = [], lights = [];
  const main = plan.exits[0], inner = main.inner.get(main.a), spawn = { x: two(inner[0] + main.n[0] * 22), y: two(inner[1] + main.n[1] * 22), facing: two(Exact.atan2(main.n[1], main.n[0])) };
  // Everything is rounded first and checked after: what is checked is what ships.
  for (const f of fits) for (const q of f.props) { q.x = two(q.x); q.y = two(q.y); q.angle = Math.round(wrapAngle(q.angle) * 1e4) / 1e4 + 0; q.c = Exact.cos(q.angle); q.s = Exact.sin(q.angle); }
  const can = field.roam(spawn.x, spawn.y, fits.flatMap((f) => f.solids), ACTOR_RADIUS);
  if (!plan.exits.every((o) => can({ x: o.at[0], y: o.at[1] })) || !plan.rooms.every((p) => plan.lost.includes(p) || p.doors.every((o) => can({ x: o.inner.get(p)[0], y: o.inner.get(p)[1] })))) return null;
  for (const f of fits) f.spots = f.spots.filter((s) => {
    s.x = two(s.x); s.y = two(s.y);
    const sat = s.of && !s.of.solid && (s.of.kind === 'chair' || s.of.kind === 'stool'), ok = can(s) && can.room(s.x, s.y, sat ? 12 : 16, f.id) > (sat ? 0 : 2) && (sat || !f.props.some((q) => q.tall && !q.solid && Math.abs((s.x - q.x) * q.c + (s.y - q.y) * q.s) < q.w / 2 + 6 && Math.abs((s.y - q.y) * q.c - (s.x - q.x) * q.s) < q.h / 2 + 6)); // not in a slot beside a desk, not inside a curtain
    if (!ok && sat) f.props = f.props.filter((q) => q !== s.of); // a chair nobody could sit in
    return ok;
  });
  site.can = can;
  vents(site); chutes(site);
  const id = (list, o) => { const k = { id: list.length, ...o }; list.push(k); return k; };
  for (const f of fits) {
    for (const q of f.props) q.id = id(props, { kind: q.kind, x: two(q.x), y: two(q.y), angle: q.angle, w: q.w, h: q.h, solid: q.solid, tall: q.tall, hide: q.hide, ...(q.link === undefined ? {} : { link: q.link }) }).id;
    for (const s of f.spots) s.id = id(spots, { kind: s.kind, x: two(s.x), y: two(s.y), facing: two(s.facing), room: s.room, prop: s.of ? s.of.id : null }).id;
  }
  // Lamps down the middle of every space, one switch by the door of each room.
  for (const f of fits) {
    if (f.p.role === 'void') { f.p.light = ROOMS.void.light; continue; }
    const p = f.p, hall = p.role === 'hall', gap = hall ? 215 : 190, tone = lamps[hall ? 'hall' : ACCESS[p.level]], at = field.spread(p, gap, 14);
    let sw = null;
    if (!hall && !OPEN.has(p.use)) {
      const [q] = new Switch(f).place();
      if (q) sw = id(props, { kind: 'light_switch', x: two(q.x), y: two(q.y), angle: two(q.angle), w: q.w, h: q.h, solid: false, tall: false, hide: false }).id;
    }
    p.light = p.dark ?? ROOMS[p.use].light * dial(d, [0.86, 0.92, 0.96, 1, 1.04, 1.08]);
    const dead = r.fork(`lamp${p.id}`), out = p.dead ? 0.66 : p.light < 0.13 ? 0.8 : hall ? dial(d, [0.3, 0.26, 0.2, 0.15, 0.1, 0.06]) : 0.08; // a broken lamp is a gift
    for (const [x, y] of at) if (dead() >= out) id(lights, { x: two(x), y: two(y), ...glow(f, tone, dead), switch: sw });
    for (const q of f.props) if (q.kind === 'work_lamp') id(lights, { x: two(q.x), y: two(q.y), radius: 110, color: '#ffe9b0', kind: 'work', switch: null });
    if (!p.dead) for (const q of f.props) if (['desk', 'lead_desk', 'reception'].includes(q.kind) && dead() < 0.35) id(lights, { x: two(q.x), y: two(q.y), radius: 62, color: '#ffd28a', kind: 'desk', switch: null });
  }
  const objectives = steal(site), { front } = plan;
  if (!objectives.every(can)) return null;
  return {
    props, spots, lights, objectives, spawn, windows: windows(site), cameras: cameras(site, front, spawn),
    exits: plan.exits.map((o, i) => ({ id: i, x: two(o.at[0]), y: two(o.at[1]), radius: 28, kind: o.kind, room: o.a.id, facing: two(Exact.atan2(-o.n[1], -o.n[0])) })),
  };
}
const FESTIVE = ['#ff6f91', '#ffc75f', '#6fe3ff', '#c493ff', '#7dffa0'];
function glow(f, tone, roll) {
  const p = f.p, hall = p.role === 'hall';
  if (p.dead) return { radius: 74, color: '#ff5a48', kind: 'emergency' };
  if (p.scene === 'party') return { radius: 150, color: FESTIVE[Math.floor(roll() * 5)], kind: 'party' };
  return { radius: Math.round(hall ? 165 : 130 + Math.min(80, f.big * 0.6)), color: tone, kind: OPEN.has(p.use) ? 'garden' : hall ? 'strip' : 'ceiling' };
}

// Ducts between rooms that are close through the wall and far apart on foot.
function vents(site) {
  const { plan, fits, d, r, can } = site, roll = r.fork('vents'), most = dialCount(d, [2.6, 2.6, 2.4, 2, 1.7, 1.3], roll()), used = new Set(), list = [];
  const good = fits.filter((f) => f.p.role === 'room' && f.p !== plan.vault && f.p !== plan.front && !OPEN.has(f.p.use) && !plan.lost.includes(f.p) && f.p.use !== 'anteroom');
  for (let i = 0; i < good.length; i++) for (let j = i + 1; j < good.length; j++) {
    const a = good[i].p, b = good[j].p, gap = Exact.hypot(a.hub[0] - b.hub[0], a.hub[1] - b.hub[1]);
    if (gap < 150 || gap > 760 || a.doors.some((o) => o.a === b || o.b === b)) continue;
    const step = Math.abs(a.level - b.level), key = plan.keys.includes(a) || plan.keys.includes(b);
    list.push([Math.abs(a.deep - b.deep) * 3 + (key ? 0.9 : 0) - gap / 900 - (step > 1 ? 1 + site.t : 0) + roll() * 1.4, good[i], good[j]]);
  }
  list.sort((p, q) => q[0] - p[0]);
  let link = 0;
  for (const [, a, b] of list) {
    if (link >= most) break;
    if (used.has(a) || used.has(b)) continue;
    const got = [];
    for (const f of [a, b]) {
      const q = f.wall('vent', { at: 'deep' })[0], [x, y] = q ? local(q, 0, q.h / 2 + 12) : [0, 0];
      if (q) { q.x = two(q.x); q.y = two(q.y); q.angle = Math.round(q.angle * 1e4) / 1e4 + 0; q.link = link; got.push([f, q, can({ x, y }) && can.room(x, y, 20, f.id) >= 3]); }
    }
    if (got.length === 2 && got.every((g) => g[2])) { used.add(a); used.add(b); link++; } else for (const [f, q] of got) f.props = f.props.filter((o) => o !== q);
  }
}

// A hatch in the wall, down to the laundry. One way for anybody who goes in. Only on walls that face us, where it can be seen.
const SERVICE = new Set(['wc', 'kitchen', 'store', 'bunks', 'medbay', 'changing', 'dressing', 'canteen', 'loading', 'mail', 'stair', 'gym', 'suits', 'backstage', 'potting', 'workshop']);
function chutes(site) {
  const { plan, fits, d, r, can } = site, roll = r.fork('chutes'), most = Math.max(1, dialCount(d, [2.7, 2.5, 2.2, 2, 1.7, 1.4], roll())), done = [];
  const good = fits.filter((f) => f.p.role !== 'void' && f.p !== plan.vault && f.p !== plan.front && !OPEN.has(f.p.use) && !plan.lost.includes(f.p) && !plan.keys.includes(f.p) && f.p.use !== 'anteroom').map((f) => [(SERVICE.has(f.p.use) ? 1.1 : f.p.role === 'hall' ? 1 : 0) + roll(), f]).sort((a, b) => b[0] - a[0]);
  for (const [, f] of good) {
    if (done.length >= most) break; const q = f.wall('chute', { on: 'blank', score: (o) => (Exact.cos(o.angle) < 0.2 || done.some((c) => Exact.hypot(c.x - o.x, c.y - o.y) < 420) ? -Infinity : 0) })[0]; if (!q) continue;
    const [x, y] = local(q, 0, q.h / 2 + 12); q.x = two(q.x); q.y = two(q.y); q.angle = Math.round(q.angle * 1e4) / 1e4 + 0;
    if (can({ x, y }) && can.room(x, y, 22, f.id) >= 4 && !done.some((c) => Exact.hypot(c.x - q.x, c.y - q.y) < 420)) done.push(q); else f.props = f.props.filter((o) => o !== q);
  }
}

class Switch {
  constructor(f) { this.f = f; }
  place() { const f = this.f, n = f.props.length, got = f.wall('light_switch', { at: 'door', on: 'any' }); f.props.length = n; return got; }
}

function steal({ plan, fits, d, r, can }) {
  const out = [], roll = r.fork('loot'), by = new Map(fits.map((f) => [f.p, f]));
  const put = (kind, f, spot, extra = {}) => { out.push({ id: out.length, kind, x: two(spot.x), y: two(spot.y), room: f.id, prop: spot.of ? spot.of.id : null, ...extra }); };
  const best = (f, kinds) => {
    let top = null, ts = -Infinity;
    for (const s of f.spots) {
      const k = s.of ? kinds.indexOf(s.of.kind) : -1;
      if (s.of && (s.of.kind === 'chair' || s.of.hide) || f.props.some((q) => q.hide && Exact.hypot(q.x - s.x, q.y - s.y) < 40)) continue; // never a hand on a locker and a key at once
      if (out.some((o) => Exact.hypot(o.x - s.x, o.y - s.y) < 30)) continue;
      const stand = can.room(s.x, s.y, 25, f.id);
      if (stand < 7) continue; // room to stand, turn and get away
      const v = Math.min(stand, 14) * 0.2 + (k >= 0 ? 6 - k * 0.4 : s.of ? 1 : 0) + f.toDoor(s.x, s.y) / 90 + roll() * 1.5;
      if (v > ts) { ts = v; top = s; }
    }
    return top;
  };
  for (const p of plan.keys) { const f = by.get(p), s = best(f, ['safe', 'lead_desk', 'console', 'gate_desk', 'desk', 'workbench', 'lab_bench', 'potting_bench', 'bookshelf', 'shelf', 'printer', 'side_table', 'counter', 'panel']) || deepest(f, can); put('key', f, s); }
  const v = by.get(plan.vault), stand = v.vault ? v.vault[0] : null, near = [];
  if (stand) for (const [u, w] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const [x, y] = local(stand, u * (stand.w / 2 + ACTOR_RADIUS + 5), w * (stand.h / 2 + ACTOR_RADIUS + 5)), q = { x, y, of: stand }; if (can(q)) near.push([v.toDoor(x, y), q]); }
  near.sort((a, b) => a[0] - b[0]);
  put('vault', v, near.length ? near[0][1] : deepest(v, can));
  const n = dialCount(d, [2, 2.6, 3.2, 3.8, 4.4, 5], roll()), worth = ['statue', 'display', 'plinth', 'safe', 'art_wall', 'painting', 'deposit_boxes', 'lead_desk', 'side_table', 'bookshelf', 'desk'];
  const rooms = fits.filter((f) => f.p.role === 'room' && !['wc', 'liftlobby', 'stair', 'terrace', 'court', 'garden', 'yard', 'cavern', 'lobby'].includes(f.p.use) && !plan.keys.includes(f.p) && f.spots.length);
  const rank = new Map(rooms.map((f) => [f, ({ gallery: 3, executive: 3, boardroom: 2, vault: 2.5, archive: 1 }[f.p.use] || 0) + f.p.level + roll() * 2.5]));
  rooms.sort((a, b) => rank.get(b) - rank.get(a));
  for (const f of rooms.slice(0, n)) { const s = best(f, worth); if (s && f.p.use !== 'works') put('loot', f, s, { value: 1 + f.p.level }); }
  return out;
}
// Out in the open, away from the doors, with nothing tall in the way of a hand.
function deepest(f, can) {
  let top = f.heart, ts = -1;
  for (const i of (f.state.open || []).filter((_, k) => k % 7 === 0)) {
    const [x, y] = f.field.at(i), v = f.toDoor(x, y) + Math.min(14, can.room(x, y, 25, f.id)) * 30;
    if (v > ts && !f.props.some((q) => q.tall && Math.abs((x - q.x) * q.c + (y - q.y) * q.s) < q.w / 2 + 12 && Math.abs((y - q.y) * q.c - (x - q.x) * q.s) < q.h / 2 + 12)) { ts = v; top = [x, y]; }
  }
  return { x: top[0], y: top[1], of: null };
}

// Bare walls only: doors open, glass is clear and furniture moves.
function inSight(loops, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[j], ex = loop[i][0] - ax, ey = loop[i][1] - ay, k = dx * ey - dy * ex;
    if (!k) continue;
    const t = ((ax - x0) * ey - (ay - y0) * ex) / k, u = ((ax - x0) * dy - (ay - y0) * dx) / k;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) return false;
  }
  return true;
}

// In a corner, looking down the longest stretch of what is worth watching. The
// place where the night starts, and a step around it, is on nobody's screen.
const SWING = 0.85 + 0.42 + 0.08; // the widest sweep, half of what a lens takes in, and a little over
function cameras({ plan, field, fits, d, r }, front, spawn) {
  const list = [], roll = r.fork('cameras'), range = dial(d, [210, 225, 240, 255, 270, 285]);
  const first = [[spawn.x, spawn.y], ...Array.from({ length: 8 }, (_, i) => [spawn.x + 30 * Exact.cos((i * Math.PI) / 4), spawn.y + 30 * Exact.sin((i * Math.PI) / 4)]).filter(([x, y]) => inSight(plan.floor, spawn.x, spawn.y, x, y))];
  for (const f of fits) {
    const hall = f.p.role === 'hall';
    if (f.p.role === 'void' || f.p.dead || f.p.use === 'works') continue;
    if (!hall && f.p.level === 0 && f.p !== plan.front || ['wc', 'terrace', 'stair'].includes(f.p.use)) continue;
    for (const w of f.walls) for (const s of w.closed ? [0, w.length / 3, (2 * w.length) / 3] : w.length > 340 ? [7, w.length / 2, w.length - 7] : [7, w.length - 7]) {
      const [x0, y0, nx, ny] = w.normal(s), x = x0 + nx * 7, y = y0 + ny * 7;
      if (field.clear(x, y) < 3 || f.keep.some((q) => Exact.hypot(q.x - x, q.y - y) < 34)) continue;
      const see = Array.from({ length: 24 }, (_, i) => Math.min(range, ray(field, x, y, (i * Math.PI) / 12, range)));
      const shy = first.filter(([u, v]) => Exact.hypot(u - x, v - y) < range + 6 && inSight(plan.floor, x, y, u, v)).map(([u, v]) => Exact.atan2(v - y, u - x));
      let top = 0, face = 0;
      for (let i = 0; i < 24; i++) { if (shy.some((a) => Math.abs(wrapAngle(a - (i * Math.PI) / 12)) < SWING)) continue; let v = 0; for (let k = -2; k <= 2; k++) v += see[(i + k + 24) % 24]; if (v > top) { top = v; face = i; } }
      if (shy.length && top < 450) continue; // nothing else worth watching from here
      const guard = f.keep.some((q) => q.door.gate || q.door.lock === 'key') ? 220 : 0;
      list.push({ x, y, facing: (face * Math.PI) / 12, room: f.id, v: top + guard + (hall ? 160 : 0) + f.p.level * 110 + roll() * 160 });
    }
  }
  list.sort((a, b) => b.v - a.v);
  const out = [], most = Math.round(dial(d, [6, 8, 10, 12, 14, 16]));
  for (const c of list) { if (out.length >= most) break; if (out.some((o) => Exact.hypot(o.x - c.x, o.y - c.y) < (o.room === c.room ? 330 : 150))) continue; out.push({ id: out.length, x: two(c.x), y: two(c.y), facing: two(wrapAngle(c.facing)), sweep: two(roll.range(0.45, 0.85)), range: Math.round(range), room: c.room }); }
  return out;
}

// Window bands along the outer walls, broken by piers.
function windows({ plan }) {
  const out = [], blind = new Set(['vault', 'server', 'store', 'archive', 'wc', 'plant', 'stair', 'anteroom', 'mail', 'club', 'theatre', 'arcade', 'karaoke', 'studio', 'booth', 'backstage', 'corestore', 'coils', 'casting', 'chiller', 'clean', 'cells', 'siding', 'yard', 'cavern', 'changing']);
  for (const p of plan.rooms) if (!blind.has(p.use)) for (const q of p.outer) {
    const doors = plan.exits.filter((o) => o.run === q), lo = SHELL + 14, hi = q.length - lo, n = Math.max(1, Math.round((hi - lo) / 84)), w = (hi - lo) / n;
    if (hi - lo < 40) continue;
    for (let i = 0; i < n; i++) { const a = lo + i * w + 6, b = lo + (i + 1) * w - 6, m = (a + b) / 2; if (!doors.some((o) => Math.abs((o.s0 + o.s1) / 2 - m) < w / 2 + 32)) out.push({ a: pt(onRun(q, a)), b: pt(onRun(q, b)), room: p.id }); }
  }
  return out;
}
export { WALL, Fit };
