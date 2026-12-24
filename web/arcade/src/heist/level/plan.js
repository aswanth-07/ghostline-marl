// The drawing board a building style works on, and the part that turns its
// drawing into rooms, doors and routes.
import { DOOR_WIDTH, inLoop } from '../contract.js';
import { Exact } from './exact.js';
import { area, block, bounds, centroid, dist, offset, perimeter, resolve } from './geom.js';
import { SHELL, WALL, bow, build, cutOpening, onRun } from './walls.js';

export class Plan {
  constructor(r, d, theme) {
    this.r = r; this.d = d; this.theme = theme;
    this.t = (d - 1) / 5; // 0 at difficulty 1, 1 at difficulty 6
    this.zones = []; this.shell = []; this.features = []; this.outside = [];
    this.wants = []; // pairs of cells that must share a door, or must not
  }
  // The outline of the building. Several outlines make one joined building.
  outline(...loops) { this.shell.push(...loops); return loops[0]; }
  paint(cell, ...loops) { for (const loop of loops) this.zones.push({ loop, cell }); return cell; }
  // Ground inside the outline that is open to the sky and cannot be walked on.
  hole(...loops) { this.outside.push(...loops); return this.paint(null, ...loops); }
  // One of several structural ideas. Buildings of a kind take turns through all of them.
  opt(label, options) { return options[this.choice(label, options.length)]; }
  // The same, but only where the paint falls inside `mask`.
  paintIn(mask, cell, ...loops) { for (const loop of loops) this.zones.push({ loop, cell, mask }); return cell; }
  room(loop, o = {}) { return this.paint({ role: 'room', ...o }, ...(loop ? [loop] : [])); }
  hall(loop, o = {}) { return this.paint({ role: 'hall', use: 'hall', access: 1, ...o }, ...(loop ? [loop] : [])); }
  // Lift shafts, risers and other solid parts of the building.
  mass(...loops) { return this.paint({ role: 'mass', solid: true }, ...loops); }
  void(...loops) { return this.paint(null, ...loops); }
  // Something to see that is not a room: a ring of railing, columns, rails.
  feature(kind, o) { this.features.push({ kind, ...o }); }
  join(a, b, kind) { this.wants.push([a, b, kind]); }

  // Rooms along a path, one after another, each `depth` deep on one side.
  strip(path, v0, v1, s0, s1, most, make = () => ({}), { least = 118, jitter = 0.28 } = {}) {
    const n = Math.max(1, Math.round((s1 - s0) / most)), w = Array.from({ length: n }, () => 1 + (this.r() * 2 - 1) * jitter);
    const total = w.reduce((a, b) => a + b, 0), cells = [];
    let s = s0;
    for (let i = 0; i < n; i++) {
      const e = i === n - 1 ? s1 : s + Math.max(least, ((s1 - s0) * w[i]) / total);
      if (e - s < least * 0.7 || s >= s1) break;
      cells.push(this.room(path.band(v0, v1, s, Math.min(e, s1)), make(i, n)));
      s = e;
      if (s1 - s < least * 0.7) { if (cells.length && s1 > s) this.paint(cells.at(-1), path.band(v0, v1, s - 0.01, s1)); break; }
    }
    return cells;
  }

  // Pull the drawing out along one direction: circles become ovals. Only ever
  // longer, so no corridor gets narrower.
  stretch(a, k) { if (k !== 1) { const c = Exact.cos(a), s = Exact.sin(a), m = k - 1; this.transform(([x, y]) => { const d = (x * c + y * s) * m; return [x + c * d, y + s * d]; }); } }
  // Move, turn or mirror everything drawn so far.
  transform(f, flip = false) {
    const map = (loop) => { const l = loop.map(f); return flip ? l.reverse() : l; }, done = new Map();
    const once = (loop) => { if (!done.has(loop)) done.set(loop, map(loop)); return done.get(loop); };
    this.zones = this.zones.map((z) => ({ ...z, loop: once(z.loop), mask: z.mask && once(z.mask) }));
    this.shell = this.shell.map(once);
    for (const o of this.features) { if (o.loop) o.loop = once(o.loop); if (o.at) o.at = f(o.at); if (o.line) o.line = o.line.map(f); }
    this.outside = this.outside.map(once);
    const cells = new Set(this.zones.map((z) => z.cell));
    for (const c of cells) if (c) { if (c.focus) c.focus = f(c.focus); if (c.rows) c.rows = c.rows.map((l) => l.map(f)); }
    if (this.door) this.door = f(this.door);
  }

  // Resolve the drawing. Crumbs become solid wall.
  resolve() {
    const slim = (p) => (2 * p.area) / p.loops.reduce((s, l) => s + perimeter(l.v), 0);
    const crumb = (p) => !p.cell.solid && p.cell.role === 'room' && !p.cell.keep && (p.area < 11000 || slim(p) < 52) && slim(p) > 16;
    const pieces = resolve(this.zones, this.shell.length ? this.shell : null, crumb);
    for (const p of pieces) {
      p.role = p.cell.role; p.use = p.cell.use; p.access = p.cell.access; p.tag = p.cell.tag; p.name = p.cell.name;
      const ring = p.loops[0].v, girth = p.loops.reduce((s, l) => s + perimeter(l.v), 0);
      p.solid = !!p.cell.solid || p.area < (p.role === 'hall' ? 2600 : 7600) || (2 * p.area) / girth < (p.role === 'hall' ? 40 : 52);
      p.c = centroid(ring);
    }
    const rooms = pieces.filter((p) => !p.solid), core = { solid: true, cell: { solid: true } };
    // Unpainted ground inside the outline is solid building, not a view.
    for (const p of rooms) for (const { v, other } of p.loops) for (let i = 0; i < v.length; i++) if (!other[i]) {
      const a = v[i], b = v[(i + 1) % v.length], l = dist(a, b) || 1, x = (a[0] + b[0]) / 2 + ((b[1] - a[1]) / l) * 9, y = (a[1] + b[1]) / 2 - ((b[0] - a[0]) / l) * 9;
      if (this.shell.some((s) => inLoop(s, x, y)) && !this.outside.some((s) => inLoop(s, x, y))) other[i] = core;
    }
    for (const p of rooms) build(p);
    this.rooms = rooms.filter((p) => { p.solid = !p.clear.length || p.clear.reduce((s, l) => s + area(l), 0) < 3000; return !p.solid; });
    this.rooms.forEach((p, i) => {
      p.id = i; p.doors = []; p.box = bounds(p.loops[0].v);
      p.hub = inside(p) ? p.c : heart(p);
      p.outer = p.runs.filter((q) => !q.to);
      p.day = p.outer.reduce((s, q) => s + q.length, 0);
      p.dayEdges = p.loops.map((l) => new Uint8Array(l.v.length)); // which stretches of wall could have windows
      for (const q of p.outer) for (let i = 0; i < q.count; i++) p.dayEdges[q.loop][(q.first + i) % p.dayEdges[q.loop].length] = 1;
      p.links = new Map();
      for (const q of p.runs) if (q.to && !q.to.solid && q.length >= DOOR_WIDTH + 2 * WALL + 4) { if (!p.links.has(q.to)) p.links.set(q.to, []); p.links.get(q.to).push(q); }
    });
    return this.rooms;
  }
  find(cell) { return this.rooms.filter((p) => p.cell === cell); }
  use(kind) { return this.rooms.filter((p) => p.use === kind); }
}
function inside(p) { let hit = false; for (const l of p.loops) if (inLoop(l.v, p.c[0], p.c[1])) hit = !hit; return hit; }
// A point well inside a room whose centre of gravity falls outside it.
export function heart(p) {
  const [x0, y0, x1, y1] = bounds(p.loops[0].v);
  let best = p.loops[0].v[0], far = -1;
  for (let j = 1; j < 12; j++) for (let i = 1; i < 12; i++) {
    const x = x0 + ((x1 - x0) * i) / 12, y = y0 + ((y1 - y0) * j) / 12;
    let hit = false, near = Infinity;
    for (const l of p.loops) { if (inLoop(l.v, x, y)) hit = !hit; for (const q of l.v) near = Math.min(near, dist(q, [x, y])); }
    if (hit && near > far) { far = near; best = [x, y]; }
  }
  return best;
}

// ------------------------------------------------------------------ openings
export class Doors {
  constructor(plan) { this.plan = plan; this.list = []; this.panes = []; this.ways = []; this.r = plan.r.fork('doors'); }
  // Is there another opening of these two rooms right beside this one?
  crowded(a, b, p0, p, p1, gap) {
    for (const list of [this.list, this.panes]) for (const o of list) {
      if (o.a !== a && o.b !== a && o.a !== b && o.b !== b) continue;
      const l = dist(p0, p1), far = dist(o.at, p);
      if (far > (l + o.w) / 2 + gap) continue;
      if (far < Math.max(l, o.w) / 2 + gap) return true;
      for (const q of [p0, p, p1]) for (const u of [o.p0, o.at, o.p1]) if (dist(q, u) < gap) return true;
    }
    return false;
  }
  // Cut an opening, unless in some tight corner it would run into another one.
  cut(run, s0, s1, o) {
    const cut = cutOpening(run, s0, s1, o);
    if (!cut) return null;
    const mine = stretches(cut);
    for (const list of [this.list, this.panes, this.ways]) for (const q of list) {
      if (q.a !== cut.a && q.b !== cut.a && (!cut.b || (q.a !== cut.b && q.b !== cut.b))) continue;
      for (const u of mine) for (const v of stretches(q)) if (u.p === v.p && u.loop === v.loop && (within(u, v.from) || within(u, v.to) || within(v, u.from) || within(v, u.to))) return null;
    }
    return cut;
  }
  // Is there floor to step onto on both sides? A wall can run past a sliver of a room.
  footing(run, s, a, b) {
    const u = onRun(run, s - 14), v = onRun(run, s + 14), l = dist(u, v) || 1, nx = ((v[1] - u[1]) / l) * 30, ny = ((u[0] - v[0]) / l) * 30;
    const on = (q, k) => [u, v].every((e) => { let hit = false; for (const c of q.clear) if (inLoop(c, e[0] + k * nx, e[1] + k * ny)) hit = !hit; return hit; });
    return (on(a, 1) && on(b, -1)) || (on(a, -1) && on(b, 1));
  }
  // Free places for a door of width w along the walls between a and b.
  places(a, b, w, { edge = WALL + 6, gap = 26, only = null } = {}) {
    const out = [];
    for (const run of a.links.get(b) || []) {
      if (only && run !== only) continue;
      const lo = edge + w / 2, hi = run.length - edge - w / 2;
      if (hi < lo) continue;
      const n = Math.max(1, Math.min(9, Math.floor((hi - lo) / 22) + 1));
      for (let i = 0; i < n; i++) {
        const s = n === 1 ? (lo + hi) / 2 : lo + ((hi - lo) * i) / (n - 1);
        const p = onRun(run, s);
        if (bow(run, s - w / 2, s + w / 2) > 4) continue;
        if (this.crowded(a, b, onRun(run, s - w / 2), p, onRun(run, s + w / 2), gap) || !this.footing(run, s, a, b)) continue;
        out.push({ run, s, p, off: Math.min(s - lo, hi - s), n });
      }
    }
    return out;
  }
  add(a, b, { w = DOOR_WIDTH, kind = 'swing', lock = null, far = null, middle = 0, leaf = true, glass = false, only = null, gate = false } = {}) {
    const spots = this.places(a, b, w, { only });
    if (!spots.length) return null;
    const score = (o) => this.r() * 30 + (far ? Math.min(600, dist(o.p, far)) * 0.4 : 0) - middle * Math.abs(o.s - o.run.length / 2) * 0.5;
    const ranked = spots.map((o) => [score(o), o]).sort((p, q) => q[0] - p[0]);
    for (const [, o] of ranked) {
      const cut = this.cut(o.run, o.s - w / 2, o.s + w / 2);
      if (cut) return this.keep({ ...cut, at: o.p, w, kind, lock, leaf, glass, gate });
    }
    return null;
  }
  // Knock the wall out between two spaces that flow into each other.
  open(a, b, most = 1e9, glass = false, only = null) {
    const runs = (only ? [only] : a.links.get(b) || []).slice().sort((p, q) => q.length - p.length);
    for (const run of runs) {
      const slack = this.r() - 0.5;
      for (const [m0, m1] of [[WALL + 3, WALL + 3], [SHELL + 2, WALL + 2], [WALL + 2, SHELL + 2], [SHELL + 3, SHELL + 3]]) {
        const room = run.length - m0 - m1;
        let w = Math.min(room, most);
        if (w < DOOR_WIDTH) continue;
        while (glass && w > 96 && bow(run, m0 + (room - w) / 2, m0 + (room + w) / 2) > 9) w *= 0.8; // a pane is flat, the wall may not be
        const mid = m0 + room / 2 + (room - w) * slack, at = onRun(run, mid);
        if (this.crowded(a, b, onRun(run, mid - w / 2), at, onRun(run, mid + w / 2), 20)) continue;
        const cut = this.cut(run, mid - w / 2, mid + w / 2);
        if (!cut) continue;
        const o = { ...cut, at, w, kind: glass ? 'glass' : 'open', lock: null, leaf: false };
        if (glass) { this.panes.push(o); return o; }
        return this.keep(o);
      }
    }
    return null;
  }
  // A balustrade between posts, all along an edge: you see across but cannot cross.
  rail(a, b) {
    for (const run of a.links.get(b) || []) {
      const n = Math.max(1, Math.round((run.length - 20) / 96)), l = run.length / n;
      for (let i = 0; i < n; i++) { const s0 = i * l + 12, s1 = (i + 1) * l - 12, cut = s1 - s0 > 30 && this.cut(run, s0, s1); if (cut) this.panes.push({ ...cut, at: onRun(run, (s0 + s1) / 2), w: s1 - s0, kind: 'glass', lock: null, leaf: false }); }
    }
  }
  // A doorway in the outer wall.
  exit(a, kind, near = null, taken = []) {
    let best = null, bs = -Infinity;
    for (const run of a.outer) {
      const w = 52, lo = SHELL + 8 + w / 2, hi = run.length - lo;
      if (hi < lo) continue;
      for (let i = 0; i <= 8; i++) {
        const s = lo + ((hi - lo) * i) / 8, p = onRun(run, s);
        if (bow(run, s - w / 2, s + w / 2) > 5 || taken.some((q) => dist(q, p) < 120)) continue;
        const v = this.r() * 20 - (near ? dist(near, p) : Math.abs(s - run.length / 2)) * 0.5;
        if (v > bs) { bs = v; best = { run, s, p }; }
      }
    }
    if (!best) return null;
    const cut = this.cut(best.run, best.s - 26, best.s + 26, { depth: 9 }), way = cut && { ...cut, at: best.p, w: 52, kind, exit: true };
    if (way) this.ways.push(way);
    return way;
  }
  keep(o) { this.list.push(o); o.a.doors.push(o); o.b.doors.push(o); return o; }
  drop(o) { for (const l of [this.list, o.a.doors, o.b.doors]) { const i = l.indexOf(o); if (i >= 0) l.splice(i, 1); } }
}

// Where along the outlines of its two rooms an opening lies.
const place = (h) => h.edge * 1e6 + h.t;
const stretches = (o) => [{ p: o.a, loop: o.a0.loop, from: place(o.a0), to: place(o.a1) }, ...(o.b ? [{ p: o.b, loop: o.b0.loop, from: place(o.b1), to: place(o.b0) }] : [])];
const within = (u, x) => (u.from <= u.to ? x >= u.from && x <= u.to : x >= u.from || x <= u.to);

// -------------------------------------------------------------------- routes
// Rooms are nodes and doors are edges. How many ways are there from a to b
// that never use the same door twice?
export function routes(doors, a, b, most = 3, shut = null, side = null) {
  if (a === b) return most;
  const flow = new Map();
  let n = 0;
  for (; n < most; n++) {
    const from = new Map([[a, null]]), q = [a];
    for (let i = 0; i < q.length && !from.has(b); i++) for (const o of q[i].doors) {
      if (shut && shut(o)) continue;
      const v = o.a === q[i] ? o.b : o.a, dir = o.a === q[i] ? 1 : -1;
      if (from.has(v) || (flow.get(o) || 0) * dir >= (o.kind === 'open' && o.w >= 100 ? 2 : 1)) continue; // a wide archway is no bottleneck
      from.set(v, [q[i], o, dir]); q.push(v);
    }
    if (!from.has(b)) { if (side) for (const v of from.keys()) side.add(v); break; }
    for (let v = b; v !== a;) { const [u, o, dir] = from.get(v); flow.set(o, (flow.get(o) || 0) + dir); v = u; }
  }
  return n;
}
export function reached(a, shut = null) {
  const seen = new Set([a]);
  for (const v of seen) for (const o of v.doors) if (!shut || !shut(o)) seen.add(o.a === v ? o.b : o.a);
  return seen;
}
// Walking distance through doors, room centre to door to door.
export function walk(a) {
  const best = new Map([[a, 0]]), at = new Map([[a, a.hub]]), open = [a];
  while (open.length) {
    open.sort((p, q) => best.get(p) - best.get(q));
    const v = open.shift();
    for (const o of v.doors) {
      const u = o.a === v ? o.b : o.a, l = best.get(v) + dist(at.get(v), o.at) + (u.role === 'hall' ? 0 : dist(o.at, u.hub) * 0.5);
      if (l < (best.get(u) ?? Infinity) - 1e-6) { best.set(u, l); at.set(u, u.role === 'hall' ? o.at : u.hub); if (!open.includes(u)) open.push(u); }
    }
  }
  return best;
}
export { block, offset };

// ------------------------------------------------------- drafting shorthands
// Gently curved centre line of length L that turns by `bend` radians in all.
export function spine(L, bend = 0, Path) {
  if (Math.abs(bend) < 0.05) return new Path([[-L / 2, 0], [L / 2, 0]]);
  const R = L / Math.abs(bend), c = [0, Math.sign(bend) * R], a = -Math.sign(bend) * (Math.PI / 2), h = bend / 2;
  return Path.arc(c, R, a - h, a + h);
}
// Rooms all the way round the inside of an outline. Corners fall in the middle
// of a corner room, never on a party wall.
export function perimeterRooms(plan, ring, depth, most, make, { corner = depth + 34, jitter = 0.3, from = 0, over = 30 } = {}) {
  const { r } = plan, cuts = [], long = [];
  for (let i = 1; i < ring.s.length; i++) if (ring.s[i] - ring.s[i - 1] > 130) long.push([ring.s[i - 1], ring.s[i]]);
  if (long.length > 2) for (const [a, b] of long) {
    const lo = a + corner * 0.75, hi = b - corner * 0.75;
    if (hi < lo) { cuts.push((a + b) / 2); continue; }
    const n = Math.max(1, Math.round((hi - lo) / most));
    for (let i = 0; i <= n; i++) cuts.push(lo + ((hi - lo) * i) / n + (i && i < n ? (r() - 0.5) * jitter * most : 0));
  } else {
    const n = Math.max(3, Math.round(ring.length / most)), step = ring.length / n;
    for (let i = 0; i < n; i++) cuts.push(from + step * i + (r() - 0.5) * jitter * step);
  }
  cuts.sort((a, b) => a - b);
  return cuts.map((a, i) => {
    const b = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + ring.length;
    return plan.room([...ring.line(-over, a, b), ring.at(b, depth), ring.at(a, depth)], make((a + b) / 2, i, cuts.length));
  });
}
