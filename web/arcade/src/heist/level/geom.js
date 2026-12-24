// Vector drafting for buildings. A plan is a stack of painted shapes: later
// paint covers earlier paint, exactly like cutting coloured paper. resolve()
// turns the stack into rooms with exact shared walls at any angle, so nothing
// here ever touches a grid.
import { inLoop } from '../contract.js';
import { Exact } from './exact.js';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
const CHORD = 0.7; // a curve may stray this far from its true line, in art pixels

export const dist = (a, b) => Exact.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const polar = (c, r, a) => [c[0] + Exact.cos(a) * r, c[1] + Exact.sin(a) * r];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrapAngle = (a) => a - TAU * Math.round(a / TAU);

export function area(loop) {
  let s = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) s += loop[j][0] * loop[i][1] - loop[i][0] * loop[j][1];
  return s / 2;
}
export function perimeter(loop) {
  let s = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) s += dist(loop[i], loop[j]);
  return s;
}
export function centroid(loop) {
  let s = 0, x = 0, y = 0;
  const [ox, oy] = loop[0];
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const ax = loop[j][0] - ox, ay = loop[j][1] - oy, bx = loop[i][0] - ox, by = loop[i][1] - oy, c = ax * by - bx * ay;
    s += c; x += (ax + bx) * c; y += (ay + by) * c;
  }
  return Math.abs(s) < 1e-6 ? loop[0].slice() : [ox + x / (3 * s), oy + y / (3 * s)];
}
export function bounds(points) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}

// -------------------------------------------------------------------- shapes
const steps = (r, sweep) => Math.max(2, Math.ceil(Math.abs(sweep) / clamp(Math.sqrt((8 * CHORD) / Math.max(1, r)), 0.06, 0.4)));
export const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
export const span = (x0, y0, x1, y1) => rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
export const spin = (loop, a, c = [0, 0]) => {
  const k = Exact.cos(a), s = Exact.sin(a);
  return loop.map(([x, y]) => [c[0] + (x - c[0]) * k - (y - c[1]) * s, c[1] + (x - c[0]) * s + (y - c[1]) * k]);
};
export const slide = (loop, dx, dy) => loop.map(([x, y]) => [x + dx, y + dy]);
export const block = (cx, cy, w, h, a = 0) => spin(rect(cx - w / 2, cy - h / 2, w, h), a, [cx, cy]);
export function arcPoints(c, rx, a0, a1, ry = rx, tilt = 0) {
  const n = steps(Math.max(rx, ry), a1 - a0), out = [], k = Exact.cos(tilt), s = Exact.sin(tilt);
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, x = Exact.cos(a) * rx, y = Exact.sin(a) * ry;
    out.push([c[0] + x * k - y * s, c[1] + x * s + y * k]);
  }
  return out;
}
export const ellipse = (cx, cy, rx, ry = rx, tilt = 0) => arcPoints([cx, cy], rx, 0, TAU, ry, tilt).slice(0, -1);
export const ngon = (cx, cy, r, n, turn = 0) => Array.from({ length: n }, (_, i) => polar([cx, cy], r, turn + (i * TAU) / n));
export const sector = (c, r0, r1, a0, a1) => [...arcPoints(c, r1, a0, a1), ...(r0 > 0 ? arcPoints(c, r0, a1, a0) : [c])];
// Any corner list with its corners rounded; `r` is one radius or one per corner.
export function soften(loop, r) {
  const out = [], n = loop.length;
  for (let i = 0; i < n; i++) {
    const p = loop[(i + n - 1) % n], q = loop[i], s = loop[(i + 1) % n], want = Array.isArray(r) ? r[i % r.length] : r;
    out.push(...fillet(p, q, s, want));
  }
  return out;
}
function fillet(p, q, s, r) {
  const a = Exact.atan2(p[1] - q[1], p[0] - q[0]), b = Exact.atan2(s[1] - q[1], s[0] - q[0]);
  const turn = wrapAngle(b - a), half = Math.abs(turn) / 2;
  if (r < 1 || half < 0.02 || half > Math.PI / 2 - 0.02) return [q];
  const cut = Math.min(r / Exact.tan(half), dist(p, q) * 0.499, dist(q, s) * 0.499), rr = cut * Exact.tan(half);
  const c = polar(q, rr / Exact.sin(half), a + turn / 2), from = polar(q, cut, a), a0 = Exact.atan2(from[1] - c[1], from[0] - c[0]);
  return arcPoints(c, rr, a0, a0 - Math.sign(turn) * (Math.PI - 2 * half));
}
// Uniform push along the inward normal (positive d shrinks a positive-area loop).
export function offset(loop, d) {
  const ring = area(loop) < 0 ? loop.slice().reverse() : loop;
  return insetLoop(ring, ring.map(() => d)).map((p) => p.slice(0, 2));
}

// --------------------------------------------------------------------- paths
// A line people could walk: straight runs and arcs, with a sideways direction
// at every point. Rooms along a path are strips between two sideways offsets,
// so a curved wing gets curved rooms whose walls stay square to it.
export class Path {
  constructor(points, { closed = false, bend = 0 } = {}) {
    let pts = points;
    if (bend) {
      const n = points.length;
      pts = [];
      points.forEach((q, i) => {
        if (!closed && (i === 0 || i === n - 1)) pts.push(q);
        else pts.push(...fillet(points[(i + n - 1) % n], q, points[(i + 1) % n], Array.isArray(bend) ? bend[i % bend.length] : bend));
      });
    }
    this.closed = closed;
    this.p = pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 0.5);
    if (closed && dist(this.p[0], this.p.at(-1)) < 0.5) this.p.pop();
    if (closed) this.p.push(this.p[0].slice());
    const n = this.p.length;
    this.s = [0];
    for (let i = 1; i < n; i++) this.s.push(this.s[i - 1] + dist(this.p[i - 1], this.p[i]));
    this.length = this.s[n - 1];
    const dir = (i) => { const a = this.p[i], b = this.p[i + 1], l = dist(a, b); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    this.m = this.p.map((_, i) => { // miter: offsets of both neighbours meet here
      const a = i > 0 ? dir(i - 1) : closed ? dir(n - 2) : dir(0), b = i < n - 1 ? dir(i) : closed ? dir(0) : dir(n - 2);
      const nx = -(a[1] + b[1]), ny = a[0] + b[0], k = 2 / Math.max(0.3, nx * nx + ny * ny);
      return [nx * k, ny * k];
    });
  }
  static arc(c, r, a0, a1) { return new Path(arcPoints(c, r, a0, a1)); }
  static ring(loop, bend = 0) { return new Path(loop, { closed: true, bend }); }
  // The same line with straight ends added.
  extend(d0, d1 = d0) { const n = this.p.length - 1, a = this.angle(0), b = this.angle(this.length); return new Path([polar(this.p[0], -d0, a), ...this.p, polar(this.p[n], d1, b)]); }
  find(s) {
    const x = this.closed ? ((s % this.length) + this.length) % this.length : clamp(s, 0, this.length);
    let i = 0;
    while (i < this.s.length - 2 && this.s[i + 1] <= x) i++;
    return [i, (x - this.s[i]) / (this.s[i + 1] - this.s[i])];
  }
  at(s, v = 0) {
    const [i, t] = this.find(s);
    return mix(this.side(i, v), this.side(i + 1, v), t);
  }
  side(i, v) { return [this.p[i][0] + this.m[i][0] * v, this.p[i][1] + this.m[i][1] * v]; }
  angle(s) { const [i] = this.find(s), a = this.p[i], b = this.p[i + 1]; return Exact.atan2(b[1] - a[1], b[0] - a[0]); }
  // The polyline from s0 to s1 at sideways offset v.
  line(v, s0 = 0, s1 = this.length) {
    const out = [this.at(s0, v)];
    const [i0] = this.find(s0), laps = this.closed && s1 > this.length ? 1 : 0;
    for (let lap = 0; lap <= laps; lap++) for (let i = lap ? 1 : i0 + 1; i < this.s.length; i++) {
      const s = this.s[i] + lap * this.length;
      if (s > s0 + 1e-6 && s < s1 - 1e-6) out.push(this.side(i, v));
    }
    out.push(this.closed && Math.abs(s1 - this.length) < 1e-6 ? this.side(0, v) : this.at(s1, v));
    return out;
  }
  band(v0, v1, s0 = 0, s1 = this.length) { return [...this.line(v0, s0, s1), ...this.line(v1, s0, s1).reverse()]; }
}

// --------------------------------------------------------------- the drafting
const MERGE = 1.6; // corners closer than this are the same corner

// zones: [{ loop, cell }] bottom to top; `cell` is any object, or null to cut a
// hole back to the outside. Zones painted with the same object fuse. Returns
// [{ cell, loops: [{ v:[x,y][], other:piece[] }], area }], one per connected piece.
// Paint outside every `clip` outline is ignored, so plans can paint past the edge.
// `crumb(piece)` picks pieces too small to be a room: each joins the neighbour it
// shares the most wall with.
export function resolve(zones, clip = null, crumb = null) {
  const X = [], Y = [], bucket = new Map();
  const vertex = (x, y) => {
    const gx = Math.floor(x / 4), gy = Math.floor(y / 4);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const list = bucket.get((gx + i) * 65536 + gy + j);
      if (list) for (const k of list) if (Exact.hypot(X[k] - x, Y[k] - y) < MERGE) return k;
    }
    const k = X.length, key = gx * 65536 + gy;
    X.push(x); Y.push(y);
    if (bucket.has(key)) bucket.get(key).push(k); else bucket.set(key, [k]);
    return k;
  };
  let edges = new Map();
  const N = 1 << 16, link = (map, a, b) => { if (a !== b) map.set(a < b ? a * N + b : b * N + a, a < b ? [a, b] : [b, a]); };
  const drawn = new Set([...zones.flatMap((z) => (z.mask ? [z.loop, z.mask] : [z.loop])), ...(clip || [])]);
  for (const loop of drawn) {
    const ids = loop.map(([x, y]) => vertex(x, y));
    for (let i = 0, j = ids.length - 1; i < ids.length; j = i++) link(edges, ids[j], ids[i]);
  }
  // Split every edge wherever another crosses or touches it.
  for (let round = 0; round < 5; round++) {
    const list = [...edges.values()].map(([a, b]) => ({ a, b, x0: Math.min(X[a], X[b]), x1: Math.max(X[a], X[b]), y0: Math.min(Y[a], Y[b]), y1: Math.max(Y[a], Y[b]), cuts: null }));
    list.sort((p, q) => p.x0 - q.x0 || p.a - q.a || p.b - q.b);
    let split = false;
    const cut = (e, k) => { if (k !== e.a && k !== e.b && !(e.cuts && e.cuts.includes(k))) { (e.cuts ||= []).push(k); split = true; } };
    const touch = (e, k) => {
      if (k === e.a || k === e.b) return true;
      const dx = X[e.b] - X[e.a], dy = Y[e.b] - Y[e.a], l = dx * dx + dy * dy, t = ((X[k] - X[e.a]) * dx + (Y[k] - Y[e.a]) * dy) / l;
      if (t <= 0 || t >= 1 || Exact.hypot(X[k] - X[e.a] - dx * t, Y[k] - Y[e.a] - dy * t) >= MERGE * 0.75) return false;
      cut(e, k); return true;
    };
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      for (let j = i + 1; j < list.length && list[j].x0 <= e.x1 + MERGE; j++) {
        const f = list[j];
        if (f.y0 > e.y1 + MERGE || f.y1 < e.y0 - MERGE) continue;
        const t1 = touch(e, f.a), t2 = touch(e, f.b), t3 = touch(f, e.a), t4 = touch(f, e.b);
        if (t1 || t2 || t3 || t4) continue;
        const ax = X[e.b] - X[e.a], ay = Y[e.b] - Y[e.a], bx = X[f.b] - X[f.a], by = Y[f.b] - Y[f.a], d = ax * by - ay * bx;
        if (Math.abs(d) < 1e-9) continue;
        const cx = X[f.a] - X[e.a], cy = Y[f.a] - Y[e.a], t = (cx * by - cy * bx) / d, u = (cx * ay - cy * ax) / d;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
        const k = vertex(X[e.a] + ax * t, Y[e.a] + ay * t);
        cut(e, k); cut(f, k);
      }
    }
    if (!split) break;
    const next = new Map();
    for (const e of list) {
      if (!e.cuts) { link(next, e.a, e.b); continue; }
      const dx = X[e.b] - X[e.a], dy = Y[e.b] - Y[e.a], along = (k) => (X[k] - X[e.a]) * dx + (Y[k] - Y[e.a]) * dy;
      const order = [e.a, ...e.cuts.sort((p, q) => along(p) - along(q)), e.b];
      for (let i = 1; i < order.length; i++) link(next, order[i - 1], order[i]);
    }
    edges = next;
  }
  // Half-edges, sorted around each corner. h ^ 1 is the other side of a wall.
  const from = [], to = [], fan = new Map();
  for (const [a, b] of edges.values()) {
    for (const [p, q] of [[a, b], [b, a]]) { const h = from.length; from.push(p); to.push(q); if (fan.has(p)) fan.get(p).push(h); else fan.set(p, [h]); }
  }
  const slot = new Int32Array(from.length);
  for (const list of fan.values()) {
    const ang = new Map(list.map((h) => [h, Exact.atan2(Y[to[h]] - Y[from[h]], X[to[h]] - X[from[h]])]));
    list.sort((p, q) => ang.get(p) - ang.get(q) || p - q);
    list.forEach((h, i) => { slot[h] = i; });
  }
  const clockwise = (h) => { const list = fan.get(from[h]); return list[(slot[h] + list.length - 1) % list.length]; };
  // Walk every face once and ask the paint stack what covers it.
  const boxes = zones.map((z) => bounds(z.loop));
  const topmost = (x, y) => {
    if (clip && !clip.some((c) => inLoop(c, x, y))) return null;
    for (let i = zones.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inLoop(zones[i].loop, x, y) && (!zones[i].mask || inLoop(zones[i].mask, x, y))) return zones[i].cell;
    }
    return null;
  };
  const face = new Int32Array(from.length).fill(-1), faces = [];
  for (let s = 0; s < from.length; s++) {
    if (face[s] >= 0) continue;
    const f = faces.length, walk = [];
    let h = s, a = 0, l = 0;
    do {
      face[h] = f; walk.push(h);
      a += X[from[h]] * Y[to[h]] - X[to[h]] * Y[from[h]]; l += Exact.hypot(X[to[h]] - X[from[h]], Y[to[h]] - Y[from[h]]);
      h = clockwise(h ^ 1);
    } while (h !== s);
    faces.push({ walk, area: a / 2, length: l, cell: undefined, sliver: a > 0 && (a < 90 || a / l < 1.6) });
  }
  const longest = (f, n) => f.walk.map((h) => [Exact.hypot(X[to[h]] - X[from[h]], Y[to[h]] - Y[from[h]]), h]).sort((p, q) => q[0] - p[0] || p[1] - q[1]).slice(0, n);
  for (const f of faces) {
    if (f.sliver) continue;
    const votes = new Map();
    for (const [len, h] of longest(f, 3)) {
      const dx = (X[to[h]] - X[from[h]]) / len, dy = (Y[to[h]] - Y[from[h]]) / len, d = 1.9;
      const cell = topmost((X[from[h]] + X[to[h]]) / 2 - dy * d, (Y[from[h]] + Y[to[h]]) / 2 + dx * d);
      votes.set(cell, (votes.get(cell) || 0) + len);
    }
    let best = -1;
    for (const [cell, w] of votes) if (w > best) { best = w; f.cell = cell; }
  }
  for (let round = 0; round < 3; round++) for (const f of faces) if (f.cell === undefined) for (const [, h] of longest(f, 9)) { const c = faces[face[h ^ 1]].cell; if (c !== undefined) { f.cell = c; break; } }
  const label = (h) => faces[face[h]].cell ?? null;
  const joinCrumbs = (pieces, owner) => {
    let moved = false;
    for (const p of pieces.slice().sort((q, u) => q.area - u.area)) {
      if (!crumb(p)) continue;
      const wall = new Map();
      for (const l of p.loops) for (const h of l.hs) { const q = owner.get(h ^ 1); if (q && !q.cell.solid && q.cell.role === 'room' && !q.cell.whole) wall.set(q, (wall.get(q) || 0) + Exact.hypot(X[to[h]] - X[from[h]], Y[to[h]] - Y[from[h]])); }
      let best = null, bl = 60;
      for (const [q, l] of wall) if (l > bl) { bl = l; best = q; }
      if (!best) continue;
      const open = [...new Set(p.loops.flatMap((l) => l.hs.map((h) => face[h])))], seen = new Set(open);
      for (const f of open) for (const h of faces[f].walk) { const g = face[h ^ 1]; if (!seen.has(g) && faces[g].cell === p.cell) { seen.add(g); open.push(g); } }
      for (const f of open) faces[f].cell = best.cell;
      moved = true;
    }
    return moved;
  };
  for (let round = 0; ; round++) {
    const { pieces, owner } = trace();
    if (crumb && round < 2 && joinCrumbs(pieces, owner)) continue;
    for (const p of pieces) p.loops = p.loops.map((l) => tidy(l.v, l.hs.map((h) => owner.get(h ^ 1) || null)));
    return pieces;
  }

  // Chain the edges where the paint changes into room outlines.
  function trace() {
  const used = new Uint8Array(from.length), loops = [];
  for (let s = 0; s < from.length; s++) {
    if (used[s] || !label(s) || label(s) === label(s ^ 1)) continue;
    const cell = label(s), hs = [];
    let h = s;
    do {
      used[h] = 1; hs.push(h);
      let g = clockwise(h ^ 1);
      while (label(g ^ 1) === cell && g !== (h ^ 1)) g = clockwise(g);
      h = g;
      if (hs.length > 20000) throw new Error('open outline');
    } while (h !== s);
    const v = hs.map((g) => [X[from[g]], Y[from[g]]]);
    loops.push({ cell, hs, v, area: area(v) });
  }
  const pieces = [], owner = new Map();
  for (const l of loops) if (l.area > 0) pieces.push({ cell: l.cell, area: l.area, loops: [l] });
  for (const l of loops) if (l.area <= 0) {
    let best = null;
    const [x, y] = l.v[0], [u, w] = l.v[1], px = (x + u) / 2, py = (y + w) / 2;
    for (const p of pieces) if (p.cell === l.cell && (!best || p.loops[0].area < best.loops[0].area) && inLoop(p.loops[0].v, px, py)) best = p;
    if (best) { best.loops.push(l); best.area += l.area; }
  }
  for (const p of pieces) for (const l of p.loops) for (const h of l.hs) owner.set(h, p);
  return { pieces, owner };
  }
}
// Drop corners that only exist because something else once touched the wall.
function tidy(v, other) {
  const n = v.length, keep = [];
  for (let i = 0; i < n; i++) {
    const p = v[(i + n - 1) % n], q = v[i], s = v[(i + 1) % n];
    const l = dist(p, s), off = l ? Math.abs((s[0] - p[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (s[1] - p[1])) / l : 9;
    const ahead = (q[0] - p[0]) * (s[0] - q[0]) + (q[1] - p[1]) * (s[1] - q[1]) > 0;
    if (!(ahead && off < 0.12 && other[(i + n - 1) % n] === other[i])) keep.push(i);
  }
  return { v: keep.map((i) => v[i]), other: keep.map((i) => other[i]) };
}

// Push each edge of a loop to its left by t[i]; edge i runs from v[i] to v[i+1].
// Edges that vanish are dropped. Points come back as [x, y, edge index].
export function insetLoop(v, t) {
  let e = v.map((p, i) => ({ i, p, q: v[(i + 1) % v.length], t: t[i] })).filter((o) => dist(o.p, o.q) > 0.05);
  for (const o of e) { const l = dist(o.p, o.q); o.dx = (o.q[0] - o.p[0]) / l; o.dy = (o.q[1] - o.p[1]) / l; o.x = o.p[0] - o.dy * o.t; o.y = o.p[1] + o.dx * o.t; o.l = l; }
  for (let guard = v.length; guard > 0 && e.length > 2; guard--) {
    const out = [];
    let worst = null, low = -0.01;
    const start = e.map((b, i) => corner(e[(i + e.length - 1) % e.length], b));
    for (let i = 0; i < e.length; i++) {
      const a = start[i].at(-1), b = start[(i + 1) % e.length][0], run = (b[0] - a[0]) * e[i].dx + (b[1] - a[1]) * e[i].dy;
      if (run < low) { low = run; worst = i; }
      for (const p of start[i]) out.push([p[0], p[1], e[i].i]);
    }
    if (worst === null) return out;
    e = e.filter((_, i) => i !== worst);
  }
  return [];
}
function corner(a, b) {
  const cross = a.dx * b.dy - a.dy * b.dx, along = a.dx * b.dx + a.dy * b.dy;
  const foot = (o, p) => [p[0] - o.dy * o.t, p[1] + o.dx * o.t];
  if (Math.abs(cross) < 0.03) {
    if (Math.abs(a.t - b.t) < 0.01 && along > 0) return [foot(b, b.p)];
    return [foot(a, a.q), foot(b, b.p)];
  }
  const s = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / cross, p = [a.x + a.dx * s, a.y + a.dy * s];
  if (cross < 0 && dist(p, b.p) > 2.6 * Math.max(a.t, b.t)) return [foot(a, a.q), foot(b, b.p)];
  return [p];
}
