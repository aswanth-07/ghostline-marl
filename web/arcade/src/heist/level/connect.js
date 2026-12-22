// Doors with reasons. Halls flow together, checkpoints stand where the access
// level changes, rooms open onto their hall, partners share a door, and then
// the routes are counted: anything worth stealing gets a second way in.
import { ROOMS } from './catalog.js';
import { dial, dialCount } from '../contract.js';
import { dist } from './geom.js';
import { Doors, reached, routes, walk } from './plan.js';

const FLOW = new Set(['lobby', 'lounge', 'cafe', 'gallery', 'liftlobby', 'court', 'terrace']);
const QUIET = new Set(['wc', 'store', 'mail', 'stair']); // never a way through
// Neighbours that would share a side door: people with people, machines with machines.
const PLANTY = new Set(['server', 'plant', 'security', 'store', 'archive', 'mail', 'workshop', 'loading', 'kitchen']);
const GLASSY = new Set(['meeting', 'office', 'openplan', 'boardroom', 'lounge', 'cafe', 'court', 'terrace', 'gallery', 'lab', 'security', 'executive', 'canteen', 'grow', 'control']);
const doorKind = (a, b) => (Math.max(a.level, b.level) === 2 ? 'slide' : a.role === 'hall' && b.role === 'hall' ? 'slide' : 'swing');

export function connect(plan) {
  const D = new Doors(plan), { r } = D, rooms = plan.rooms, d = plan.d;
  const halls = rooms.filter((p) => p.role === 'hall'), rest = rooms.filter((p) => p.role !== 'hall');
  const front = plan.front, vault = plan.vault;
  const want = (a, b) => plan.wants.find(([x, y]) => (x === a.cell && y === b.cell) || (x === b.cell && y === a.cell));
  const joined = (a, b) => a.doors.some((o) => o.a === b || o.b === b);
  const pairs = function* (list) { for (const a of list) for (const b of a.links.keys()) if (a.id < b.id && list.includes(b)) yield [a, b]; };

  for (const [a, b] of pairs(rooms)) {
    const w = want(a, b);
    if (!w || w[2] === 'none') continue;
    if (w[2] === 'open') for (const run of a.links.get(b)) D.open(a, b, 1e9, false, run);
    else if (w[2] === 'glass') D.open(a, b, 240, true);
    else D.add(a, b, { kind: w[2] || doorKind(a, b), middle: 1 });
  }
  for (const [a, b] of pairs(halls)) {
    if (want(a, b)) continue;
    for (const run of a.links.get(b)) {
      if (a.level === b.level && a.cell.gate !== b.cell.gate) D.add(a, b, { kind: 'slide', only: run, middle: 2 });
      else if (a.level === b.level) D.open(a, b, 1e9, false, run);
      else D.add(a, b, { kind: 'slide', only: run, middle: 2, gate: true });
    }
  }
  // Each room onto a hall: the one of its own level if there is a choice.
  for (const p of rest) {
    if (p === vault) continue;
    const near = [...p.links.keys()].filter((q) => q.role === 'hall' && !(want(p, q)?.[2] === 'none'));
    const rank = (q) => (joined(p, q) ? -9 : 0) - Math.abs(p.level - q.level) * 3 + Math.min(300, p.links.get(q).reduce((s, x) => Math.max(s, x.length), 0)) / 150;
    near.sort((a, b) => rank(b) - rank(a) || a.id - b.id);
    const big = p.area > 46000 ? 2 : 1, most = QUIET.has(p.use) ? 1 : big;
    let n = p.doors.length;
    for (const q of near) {
      if (n >= most) break;
      const flow = FLOW.has(p.use) && q.level <= 1;
      if (p.use === 'court' || p.use === 'terrace') { if (D.add(p, q, { kind: 'slide' })) n++; continue; }
      if (flow ? D.open(p, q, r.range(90, 170)) : D.add(p, q, { kind: doorKind(p, q) })) n++;
    }
    if (big > 1 && n === 1 && near.length && !FLOW.has(p.use)) { const o = p.doors[0]; D.add(p, near[0], { kind: doorKind(p, near[0]), far: o.at }); }
  }
  for (const p of rest) for (const use of ROOMS[p.use].near) for (const q of p.links.keys()) if (q.use === use && !joined(p, q) && q !== vault && p !== vault) D.add(p, q, { kind: doorKind(p, q) });
  // Rooms with no hall beside them open off a neighbour.
  for (let k = 0; k < 3; k++) for (const p of rest) if (!p.doors.length && p !== vault) {
    const q = [...p.links.keys()].filter((x) => x.doors.length && x !== vault).sort((a, b) => Math.abs(a.level - p.level) - Math.abs(b.level - p.level) || a.id - b.id)[0];
    if (q) D.add(p, q, { kind: doorKind(p, q) });
  }
  // The vault: the great door, and a service way in on another side.
  if (!vault.doors.length) {
    const around = [...vault.links.keys()].filter((q) => !QUIET.has(q.use) && want(vault, q)?.[2] !== 'none')
      .sort((a, b) => (b.use === 'anteroom') * 4 - (a.use === 'anteroom') * 4 + (b.role === 'hall') * 2 - (a.role === 'hall') * 2 + b.level - a.level || a.id - b.id);
    let first = null;
    for (const q of around) { first = D.add(vault, q, { kind: 'vault', lock: 'key', middle: 1, w: 48 }); if (first) break; }
    if (first) for (const q of [...around.filter((x) => x !== first.a && x !== first.b), ...around]) if (D.add(vault, q, { kind: 'slide', lock: 'key', far: first.at })) break;
  }
  // Loops. Side doors between neighbours give a quiet way past the halls.
  const side = dial(d, [0.5, 0.45, 0.4, 0.36, 0.34, 0.32]);
  for (const [a, b] of pairs(rest)) if (!joined(a, b) && !want(a, b) && a !== vault && b !== vault && !QUIET.has(a.use) && !QUIET.has(b.use) && a.level === b.level && PLANTY.has(a.use) === PLANTY.has(b.use) && r() < side) D.add(a, b, { kind: doorKind(a, b) });
  const strengthen = (target, need) => {
    for (let k = 0; k < 4 && routes(D.list, front, target, need) < need; k++) {
      let best = null, bs = -Infinity;
      for (const [a, b] of pairs(rooms)) {
        if (a === vault || b === vault || want(a, b)?.[2] === 'none' || (QUIET.has(a.use) || QUIET.has(b.use)) && !(a === target || b === target)) continue;
        const before = routes(D.list, front, target, need), o = D.add(a, b, { kind: doorKind(a, b), gate: a.level !== b.level });
        if (!o) continue;
        const gain = routes(D.list, front, target, need) - before;
        D.drop(o);
        const s = gain * 10 - Math.abs(a.level - b.level) * 2 - (joined(a, b) ? 3 : 0) + (a.role === 'hall' || b.role === 'hall' ? 1 : 0) + r();
        if (gain > 0 && s > bs) { bs = s; best = [a, b]; }
      }
      if (!best) return false;
      const old = best[0].doors.find((o) => o.a === best[1] || o.b === best[1]);
      if (!D.add(...best, { kind: doorKind(...best), gate: best[0].level !== best[1].level, far: old?.at })) return false;
    }
    return routes(D.list, front, target, need) >= need;
  };
  plan.doors = D.list; plan.panes = D.panes;
  if (!vault.doors.length || !strengthen(vault, 2)) return null;
  const seen = reached(front);
  plan.lost = rooms.filter((p) => !seen.has(p));

  // Where the keys are kept: worth guarding, far apart, never a one-door trap.
  const far = walk(front), keys = [], n = dialCount(d, [1, 1.5, 2.2, 2.8, 3.4, 4], r()), good = rest.filter((p) => seen.has(p) && p !== vault && p !== front && !QUIET.has(p.use) && !['terrace', 'court', 'stair', 'anteroom', 'liftlobby', 'loading'].includes(p.use));
  while (keys.length < n && keys.length < good.length) {
    let best = null, bs = -Infinity;
    for (const p of good) {
      if (keys.includes(p)) continue;
      const gap = Math.min(700, ...keys.map((k) => dist(k.hub, p.hub)), dist(vault.hub, p.hub) * 1.2, dist(front.hub, p.hub) * 1.1);
      const s = gap / 100 + (p.level === 1 ? 1 : 0) + (p.level === 2 ? plan.t * 2 : 0) + ({ office: 0.6, executive: 1.5, security: 1.5, boardroom: 0.8 }[p.use] || 0) + r() * 2.5;
      if (s > bs) { bs = s; best = p; }
    }
    keys.push(best);
  }
  for (const k of keys) strengthen(k, 2);
  plan.keys = keys;

  // Ways out, well apart: the front, then loading bays, stairs and roofs.
  const out = [], taken = [], kinds = { loading: 'loading-dock', stair: 'fire-escape', terrace: 'roof', court: 'garden-gate', lobby: 'front' };
  const door = D.exit(front, 'front', plan.door || null);
  if (!door) return null;
  out.push({ ...door, kind: plan.doorKind || 'front' }); taken.push(door.at);
  const count = dialCount(d, [2, 2, 2.2, 2.5, 2.8, 3], r());
  while (out.length < count) {
    let best = null, bs = -Infinity;
    for (const p of rooms) {
      if (!p.outer.length || !seen.has(p) || p === vault || p === front) continue;
      const gap = Math.min(...out.map((o) => dist(o.at, p.hub)));
      const s = gap / 120 + (kinds[p.use] ? 4 : p.role === 'hall' ? 2.5 : 0) + (routes(D.list, vault, p, 2) >= 2 ? 1.5 : 0) + r() * 2;
      if (gap > 260 && s > bs && !out.some((o) => o.a === p)) { const e = D.exit(p, kinds[p.use] || (p.role === 'hall' ? 'fire-escape' : 'window-line'), null, taken); if (e) { bs = s; best = e; } }
    }
    if (!best) break;
    out.push(best); taken.push(best.at);
  }
  if (out.length < 2) return null;
  plan.exits = out;

  // Glass walls: light and sight, but not feet. More of them, more to worry about.
  const glazed = dial(d, [0.35, 0.42, 0.5, 0.58, 0.66, 0.75]);
  for (const [a, b] of pairs(rooms)) if ((a.role === 'hall') !== (b.role === 'hall') || a.use === 'court' || b.use === 'court') {
    const q = a.role === 'hall' ? b : a;
    if (q === vault || !GLASSY.has(q.use) || want(a, b)?.[2] === 'none' || r() > glazed) continue;
    D.open(a, b, r.range(64, 150), true);
  }

  // Alarm doors slam shut once the alarm goes up. Never the only way to anything.
  const share = dial(d, [0, 0.15, 0.35, 0.5, 0.65, 0.8]);
  for (const o of D.list) if (o.kind === 'slide' && !o.lock && (o.gate || o.a.level === 2 && o.b.level === 2) && r() < share) {
    o.lock = 'alarm';
    const open = reached(front, (q) => q.lock === 'alarm');
    if (open.size < seen.size) o.lock = null;
  }
  return plan;
}
