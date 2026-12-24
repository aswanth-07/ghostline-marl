// What is going on in the building tonight. An event is decided before the
// furniture goes in, so it changes the rooms themselves: which are dark, which
// are crowded, which have dust sheets to crawl under, which doors stand open.
import { Exact } from './exact.js';
import { clamp, perimeter } from './geom.js';
import { chat } from './sets.js';

export const EVENTS = Object.freeze(['quiet', 'works', 'party', 'blackout', 'cleaning', 'quiet', 'delivery', 'late']);
const SPECIAL = new Set(['court', 'terrace', 'garden', 'yard', 'cavern', 'siding', 'street', 'club', 'theatre', 'casting', 'mill', 'palmhouse', 'lobby', 'liftlobby', 'anteroom', 'vault', 'loading', 'stair', 'security', 'wc', 'desert']);
const FEAST = ['canteen', 'lounge', 'gallery', 'bar', 'cafe', 'diner', 'openplan', 'club', 'palmhouse', 'terrace', 'court', 'garden', 'desert', 'orchid', 'boardroom', 'yard', 'workshop', 'studio'];
const GOODS = ['loading', 'siding', 'yard', 'backstage', 'coils', 'potting', 'studio', 'suits', 'store', 'mail', 'gallery', 'archive', 'plant'];
const DESKS = ['openplan', 'studio', 'lab', 'workshop', 'office', 'clean', 'grow', 'meeting', 'booth', 'dressing', 'server'];

const beside = (p) => [...p.links.keys()].filter((q) => q.role !== 'void');
const room = (p) => p.role === 'room';
const indoors = (p) => p.role === 'hall' && p.use === 'hall'; // no trolleys in an ice cave
const wide = (p) => (4 * p.area) / p.loops.reduce((s, l) => s + perimeter(l.v || l), 0); // across, roughly
const best = (list, score) => { let top = null, ts = -Infinity; for (const p of list) { const v = score(p); if (v > ts) { ts = v; top = p; } } return top; };
// Rooms that hang together, grown from one until they hold a share of the building.
function cluster(from, ok, area, most) {
  const out = [from];
  for (let sum = from.area; out.length < most;) {
    const next = best([...new Set(out.flatMap(beside))].filter((p) => !out.includes(p) && ok(p) && sum + p.area <= area), (p) => out.filter((q) => p.links.has(q)).length * 2 - p.area / 60000);
    if (!next) break;
    out.push(next); sum += next.area;
  }
  return out;
}
function side(plan, list) {
  let x = 0, y = 0, a = 0, [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of plan.rooms) { x0 = Math.min(x0, p.box[0]); y0 = Math.min(y0, p.box[1]); x1 = Math.max(x1, p.box[2]); y1 = Math.max(y1, p.box[3]); }
  for (const p of list) { x += p.hub[0] * p.area; y += p.hub[1] * p.area; a += p.area; }
  x = (x / a - x0) / (x1 - x0) - 0.5; y = (y / a - y0) / (y1 - y0) - 0.5;
  const far = Math.max(Math.abs(x), Math.abs(y));
  if (far < 0.12) return 'middle';
  return `${Math.abs(y) > far * 0.55 ? (y < 0 ? 'north' : 'south') : ''}${Math.abs(x) > far * 0.55 ? (x < 0 ? 'west' : 'east') : ''}`.replace('hw', 'h-w').replace('he', 'h-e').replace(/^north-?$/, 'north');
}

const PLOTS = {
  works(plan, r) {
    const total = plan.rooms.reduce((s, p) => s + p.area, 0), ok = (p) => room(p) && !SPECIAL.has(p.use) && p !== plan.front && p !== plan.vault && !plan.keys.includes(p) && p.area < 90000;
    const from = best(plan.rooms.filter(ok), (p) => beside(p).filter(ok).length + (p.outer.length ? 1 : 0) + r() * 2.5);
    if (!from) return null;
    const list = cluster(from, ok, total * 0.24, 4);
    if (list.reduce((s, p) => s + p.area, 0) < 26000) return null;
    const names = ['Building site', 'Stripped room', 'Dust room', 'Works store'], turn = r.int(4), where = side(plan, list);
    list.forEach((p, i) => { p.use = 'works'; p.name = names[(i + turn) % 4]; p.dark = 0.12; });
    for (const o of plan.doors) if (!o.lock && !o.gate && list.includes(o.a) && list.includes(o.b)) o.kind = 'open'; // the doors are off their hinges
    return { rooms: list, name: 'Building works', text: `Builders have closed the ${where} ${where === 'middle' ? 'of the building' : 'end'}. Dust sheets, ladders and hardly a light.` };
  },
  party(plan, r) {
    const p = best(plan.rooms.filter((q) => FEAST.includes(q.use) && q !== plan.vault && q !== plan.front && !plan.keys.includes(q) && q.area > 27000 && wide(q) > 92), (q) => Math.min(q.area, 90000) / 30000 - FEAST.indexOf(q.use) * 0.06 + r() * 2.5);
    if (!p) return null;
    p.scene = 'party'; p.dark = 0.5;
    const why = r.pick(['A leaving party', 'A winter party', 'A birthday', 'An opening night', 'A prize night']);
    return { rooms: [p], name: 'Party', text: `${why} in ${place(p)}. Music, guests and plenty of noise.` };
  },
  blackout(plan, r) {
    const total = plan.rooms.reduce((s, p) => s + p.area, 0), ok = (p) => p.role !== 'void' && p !== plan.front && p !== plan.vault && !['court', 'terrace', 'garden'].includes(p.use);
    const from = best(plan.rooms.filter((p) => ok(p) && room(p)), (p) => (['plant', 'server', 'chiller'].includes(p.use) ? 1.5 : 0) + r() * 3);
    if (!from) return null;
    const near = plan.rooms.filter(ok).sort((p, q) => Exact.hypot(p.hub[0] - from.hub[0], p.hub[1] - from.hub[1]) - Exact.hypot(q.hub[0] - from.hub[0], q.hub[1] - from.hub[1])), list = [];
    let sum = 0;
    for (const p of near) { if (sum > total * 0.3 || sum + p.area > total * 0.5) break; list.push(p); sum += p.area; }
    if (list.length < 3) return null;
    for (const p of list) { p.dark = 0.04; p.dead = true; }
    from.scene2 = 'fault';
    const where = side(plan, list);
    return { rooms: list, name: 'Power fault', text: `The power is out ${where === 'middle' ? 'in the middle of the building' : `on the ${where} side`}. Cameras there are dead and the lamps are off.` };
  },
  cleaning(plan, r) {
    const list = plan.rooms.filter(indoors);
    const doors = plan.doors.filter((o) => o.kind === 'swing' && !o.lock && !o.gate && r() < 0.4);
    if (!list.length || doors.length < 2) return null;
    for (const o of doors) o.kind = 'open'; // propped
    for (const p of list) p.scene2 = 'trolleys';
    return { rooms: list, name: 'Cleaning night', text: 'Cleaning night. Doors are propped open and trolleys line the halls.' };
  },
  delivery(plan, r) {
    const near = (q) => { const a = beside(q).filter(indoors), b = a.flatMap(beside).filter((o) => indoors(o) && !a.includes(o)); return [...a, ...new Set(b)].slice(0, 4); }, long = (q) => near(q).reduce((s, o) => s + o.area, 0);
    const p = best(plan.rooms.filter((q) => GOODS.includes(q.use) && q !== plan.vault && q !== plan.front && long(q) > 22000), (q) => 3 - GOODS.indexOf(q.use) * 0.3 + (plan.exits.some((o) => o.a === q) ? 3 : 0) + Math.min(60000, long(q) + q.area) / 15000 + r());
    if (!p) return null;
    const list = [p, ...near(p)];
    for (const q of list) q.scene2 = 'goods';
    p.dark = 0.75;
    return { rooms: list, name: 'Late delivery', text: `A late delivery at ${place(p)}. Crates, drums and trolleys stand in the halls.` };
  },
  late(plan, r) {
    const ok = (p) => room(p) && DESKS.includes(p.use) && p !== plan.front && p !== plan.vault, from = best(plan.rooms.filter(ok), (p) => Math.min(p.area, 60000) / 20000 - DESKS.indexOf(p.use) * 0.12 + r() * 1.5);
    if (!from) return null;
    const list = cluster(from, ok, from.area * 3, 3);
    for (const p of plan.rooms) if (p.role === 'room') p.dark = list.includes(p) ? 0.9 : null;
    for (const p of list) p.scene2 = 'deadline';
    return { rooms: list, name: 'Late shift', text: `Late shift ${/floor$/.test(from.name) ? 'on' : 'in'} ${place(from)}. The lights are on and people are still at work.` };
  },
};
const place = ({ name }) => `the ${/^VIP/.test(name) ? name : name[0].toLowerCase() + name.slice(1)}`;

// The event for this night, or the next one along that this building can hold.
export function plot(plan, r, first) {
  const from = EVENTS.indexOf(first);
  for (let i = 0; i < EVENTS.length; i++) {
    const kind = EVENTS[(from + i) % EVENTS.length];
    if (kind === 'quiet') return null;
    const e = PLOTS[kind](plan, r.fork(kind));
    if (e) return { kind, name: e.name, text: e.text, rooms: e.rooms.map((p) => p.id) };
  }
  return null;
}

// What the event adds to a room that keeps its own furniture.
export const DRESS = {
  trolleys(f) {
    const long = f.area / 68;
    f.wall('cart', { n: clamp(Math.round(long / 260), 1, 4), apart: 150, spot: 'clean' });
    f.float([['wet_sign', 0, 0]], { near: 'any', n: clamp(Math.round(long / 300), 1, 4), tries: 12 });
  },
  goods(f) {
    if (f.p.role !== 'hall') { // first in, so there is room for it
      f.float([['crate', -18, -18], ['crate', 18, -18], ['crate', -18, 18, 0, 'shelf'], ['pallet', 23, 18]], { angles: [0, 0.4, -0.4], near: 'any', n: f.n(16000, 1, 3), tries: 60 });
      f.wall('crate', { n: f.n(9000, 2, 5), apart: 38, spot: 'shelf' });
      return;
    }
    const n = clamp(Math.round(f.area / 68 / 115), 3, 9), narrow = f.big < 34;
    for (let i = 0; i < n; i++) f.wall(...(i % 3 === 0 ? ['cart', { h: 22 }] : i % 3 === 1 ? ['crate', narrow ? { w: 28, h: 22 } : {}] : ['drum', { w: 20, h: 20 }]).map((q, k) => (k ? { ...q, spot: i % 2 ? 'shelf' : null, score: (o) => Math.min(260, ...f.solids.map((b) => Exact.hypot(b.x - o.x, b.y - o.y))) / 40 } : q)));
  },
  deadline(f) { f.wall('side_table', { on: 'blank', spot: 'coffee' }); f.wall('whiteboard', { on: 'blank', spot: 'board' }); chat(f, 1); },
  fault(f) { f.wall('panel', { on: 'blank', spot: 'repair' }); f.wall('tool_chest', { spot: 'repair' }); },
};
