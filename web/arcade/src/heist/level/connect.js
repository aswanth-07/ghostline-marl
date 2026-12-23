// Doors with reasons. Halls flow together, checkpoints stand where the access
// level changes, rooms open onto their hall, partners share a door, and then
// the routes are counted: anything worth stealing gets a second way in.
import { ROOMS } from './catalog.js';
import { DOOR_WIDTH, dial, dialCount } from '../contract.js';
import { dist } from './geom.js';
import { Doors, reached, routes, walk } from './plan.js';

const is = (flag) => ({ has: (use) => !!ROOMS[use][flag] });
const FLOW = is('flow'), QUIET = is('quiet'), PLANTY = is('tech'), GLASSY = is('glass');
const doorKind = (a, b) => (Math.max(a.level, b.level) === 2 ? 'slide' : a.role === 'hall' && b.role === 'hall' ? 'slide' : 'swing');

export function connect(plan) {
  const D = new Doors(plan), { r } = D, rooms = plan.rooms.filter((p) => p.role !== 'void'), d = plan.d;
  const halls = rooms.filter((p) => p.role === 'hall'), front = plan.front, vault = plan.vault;
  const rest = rooms.filter((p) => p.role !== 'hall').sort((a, b) => (b === front) - (a === front)); // the front door has first call on wall space
  const want = (a, b) => plan.wants.find(([x, y]) => (x === a.cell && y === b.cell) || (x === b.cell && y === a.cell));
  const joined = (a, b) => a.doors.some((o) => o.a === b || o.b === b);
  const pairs = function* (list) { for (const a of list) for (const b of a.links.keys()) if (a.id < b.id && list.includes(b)) yield [a, b]; };

  for (const v of plan.rooms) if (v.role === 'void') for (const q of v.links.keys()) D.rail(v, q);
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
    const big = p.area > 46000 || p === front ? 2 : 1, most = QUIET.has(p.use) ? 1 : big;
    let n = p.doors.length;
    if (p === front && near.length && p.links.get(near[0]).length + near.length === 2) { // one wall for everybody: a way through on either side of the desk
      const [run] = p.links.get(near[0]), w = Math.min(104, (run.length - 62) / 2), o = w >= DOOR_WIDTH && { w, kind: 'open', leaf: false, only: run, middle: -4 }, first = o && D.add(p, near[0], o);
      if (first) { n++; if (D.add(p, near[0], { ...o, far: first.at })) n++; }
    }
    for (const q of near) {
      if (n >= most) break;
      const flow = FLOW.has(p.use) && q.level <= 1;
      if (['court', 'terrace', 'garden', 'yard', 'siding'].includes(p.use)) { if (D.add(p, q, { kind: 'slide' })) n++; continue; }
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
  // A passage that goes nowhere is a mistake: give each hall both its ends, and
  // mend whatever is still cut off from the front door.
  for (const h of halls) {
    const met = () => new Set(h.doors.map((o) => (o.a === h ? o.b : o.a)));
    for (const q of [...h.links.keys()].filter((x) => x !== vault && x.role !== 'void' && !joined(h, x) && want(h, x)?.[2] !== 'none').sort((a, b) => QUIET.has(a.use) - QUIET.has(b.use) || Math.abs(a.level - h.level) - Math.abs(b.level - h.level) || b.area - a.area)) {
      if (met().size >= 2) break;
      D.add(h, q, { kind: doorKind(h, q), gate: h.level !== q.level });
    }
  }
  for (let k = 0; k < 12; k++) {
    const seen = reached(front), cut = [];
    for (const [a, b] of pairs(rooms)) if (seen.has(a) !== seen.has(b) && a !== vault && b !== vault && want(a, b)?.[2] !== 'none') cut.push([a, b]);
    cut.sort((x, y) => (y[0].role === 'hall') + (y[1].role === 'hall') - (x[0].role === 'hall') - (x[1].role === 'hall') || Math.abs(x[0].level - x[1].level) - Math.abs(y[0].level - y[1].level) || x[0].id - y[0].id);
    if (!cut.some(([a, b]) => D.add(a, b, { kind: doorKind(a, b), gate: a.level !== b.level }))) break;
  }
  // The vault: the great door, and a service way in on another side.
  if (!vault.doors.length) {
    const around = [...vault.links.keys()].filter((q) => !QUIET.has(q.use) && want(vault, q)?.[2] !== 'none')
      .sort((a, b) => (b.use === 'anteroom') * 4 - (a.use === 'anteroom') * 4 + (b.role === 'hall') * 2 - (a.role === 'hall') * 2 + b.level - a.level || a.id - b.id);
    let first = null;
    for (const q of around) { first = D.add(vault, q, { kind: 'vault', lock: 'key', middle: around.length > 1 ? 1 : -1, w: 48 }); if (first) break; }
    if (first) for (const q of [...around.filter((x) => x !== first.a && x !== first.b), ...around]) if (D.add(vault, q, { kind: 'slide', lock: 'key', far: first.at })) break;
  }
  // Loops. Side doors between neighbours give a quiet way past the halls.
  const side = dial(d, [0.5, 0.45, 0.4, 0.36, 0.34, 0.32]);
  for (const [a, b] of pairs(rest)) if (!joined(a, b) && !want(a, b) && a !== vault && b !== vault && !QUIET.has(a.use) && !QUIET.has(b.use) && a.level === b.level && PLANTY.has(a.use) === PLANTY.has(b.use) && r() < side) D.add(a, b, { kind: doorKind(a, b) });
  // Find the narrowest point between the front and the target and open a door
  // across it, until there are enough separate ways; then take back the spares.
  const strengthen = (target, need) => {
    const made = [];
    for (let k = 0; k < 14; k++) {
      const side = new Set();
      if (routes(D.list, front, target, need, null, side) >= need) break;
      const list = [];
      for (const [a, b] of pairs(rooms)) {
        if (side.has(a) === side.has(b) || a === vault || b === vault || want(a, b)?.[2] === 'none') continue;
        const shy = [a, b].some((q) => QUIET.has(q.use) && q !== target) ? 6 : 0, twice = joined(a, b);
        list.push([Math.abs(a.level - b.level) * 2 + (twice ? 3 : 0) + shy - (a.role === 'hall') - (b.role === 'hall') + r() * 1.5, a, b, twice]);
      }
      list.sort((x, y) => x[0] - y[0]);
      let o = null;
      for (const [, a, b, twice] of list) { o = D.add(a, b, { kind: doorKind(a, b), gate: a.level !== b.level, far: twice ? a.doors.find((q) => q.a === b || q.b === b)?.at : null }); if (o) break; }
      if (!o) break;
      made.push(o);
    }
    const good = routes(D.list, front, target, need) >= need;
    for (const o of made.reverse()) { D.drop(o); if (good && routes(D.list, front, target, need) < need) { D.list.push(o); o.a.doors.push(o); o.b.doors.push(o); } }
    return good;
  };
  plan.doors = D.list; plan.panes = D.panes;
  if (!vault.doors.length || !strengthen(vault, 2)) return null;
  const seen = reached(front);
  plan.lost = rooms.filter((p) => !seen.has(p));

  // Where the keys are kept: worth guarding, a long walk apart, never a one-door trap.
  const paces = new Map(), feet = (a, b) => { if (!paces.has(a)) paces.set(a, walk(a)); return paces.get(a).get(b) ?? 0; }, keys = [], n = dialCount(d, [1, 1.5, 2.2, 2.8, 3.4, 4], r()), good = rest.filter((p) => seen.has(p) && p !== vault && p !== front && !QUIET.has(p.use) && !['terrace', 'court', 'garden', 'yard', 'siding', 'cavern', 'anteroom', 'liftlobby', 'loading'].includes(p.use));
  const poor = new Set(); // rooms with a single way in are a trap, not a hiding place
  while (keys.length < n && keys.length < good.length) {
    let best = null, bs = -Infinity;
    for (const p of good) {
      if (keys.includes(p) || (poor.has(p) && poor.size < good.length - keys.length)) continue;
      const gap = Math.min(1100, ...keys.map((k) => feet(k, p)), feet(vault, p) * 1.1, feet(front, p) * 1.1);
      const s = gap / 110 + (p.level === 1 ? 1 : 0) + (p.level === 2 ? plan.t * 2 : 0) + ({ office: 0.6, executive: 1.5, security: 1.5, boardroom: 0.8 }[p.use] || 0) + r() * 2.5;
      if (s > bs) { bs = s; best = p; }
    }
    if (!strengthen(best, 2) && !poor.has(best)) { poor.add(best); continue; }
    keys.push(best);
  }
  plan.keys = keys;

  // Ways out, well apart: the front, then loading bays, stairs and roofs.
  const out = [], taken = [], kinds = { loading: 'loading-dock', siding: 'loading-dock', yard: 'loading-dock', stair: 'fire-escape', terrace: 'roof', court: 'garden-gate', garden: 'garden-gate', cavern: 'ice-tunnel', suits: 'airlock', street: 'side-street' };
  const door = D.exit(front, 'front', plan.door || null);
  if (!door) return null;
  out.push({ ...door, kind: plan.doorKind || 'front' }); taken.push(door.at);
  const count = dialCount(d, [2, 2, 2.2, 2.5, 2.8, 3], r());
  while (out.length < count) {
    let best = null, bs = -Infinity;
    for (const p of rooms) {
      if (!p.outer.length || !seen.has(p) || p === vault || p === front) continue;
      const gap = Math.min(...out.map((o) => dist(o.at, p.hub)));
      const s = gap / 120 + (kinds[p.use] ? 4 : p.role === 'hall' ? 2.5 : 0) + (routes(D.list, vault, p, 2) >= 2 ? 1.5 : 0) + Math.min(700, feet(vault, p)) / 200 + r() * 2;
      if (gap > 260 && s > bs && !out.some((o) => o.a === p)) { const e = D.exit(p, kinds[p.use] || (p.role === 'hall' ? 'fire-escape' : 'window-line'), null, taken); if (e) { bs = s; best = e; } }
    }
    if (!best) break;
    out.push(best); taken.push(best.at);
  }
  if (out.length < 2) return null;
  plan.exits = out; D.ways = out;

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
