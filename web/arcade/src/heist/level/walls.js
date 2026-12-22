// From rooms on paper to walls you can bump into: every room outline is pulled
// in by half a wall, openings are cut through the gap between two rooms, and
// the cut outlines are stitched into the closed loops of Level.floor.
import { area, bounds, dist, insetLoop, mix } from './geom.js';

export const WALL = 8; // half an inner wall
export const SHELL = 15; // an outer wall, or a wall against solid mass

// Clear outline of a room, and the stretches of wall it shares with each neighbour.
export function build(piece) {
  piece.clear = piece.loops.map(({ v, other }) => insetLoop(v, other.map((o) => (o && !o.solid ? WALL : SHELL)))).filter((l) => l.length > 2);
  piece.runs = [];
  piece.loops.forEach(({ v, other }, li) => {
    const n = v.length;
    let start = 0;
    while (start < n && other[(start + n - 1) % n] === other[start]) start++;
    for (let i = 0; i < n;) {
      const first = (start + i) % n, from = i, o = other[first], line = [v[first]];
      while (i < n && other[(start + i) % n] === o) { line.push(v[(start + i + 1) % n]); i++; }
      const s = [0];
      for (let k = 1; k < line.length; k++) s.push(s[k - 1] + dist(line[k - 1], line[k]));
      piece.runs.push({ from: piece, to: o, line, s, length: s.at(-1), loop: li, first, count: i - from });
    }
  });
}
export function onRun(run, s) {
  let i = 0;
  while (i < run.s.length - 2 && run.s[i + 1] <= s) i++;
  return mix(run.line[i], run.line[i + 1], (s - run.s[i]) / (run.s[i + 1] - run.s[i] || 1));
}
export function runLine(run, s0, s1) {
  const out = [onRun(run, s0)];
  for (let i = 1; i < run.s.length - 1; i++) if (run.s[i] > s0 + 0.5 && run.s[i] < s1 - 0.5) out.push(run.line[i]);
  out.push(onRun(run, s1));
  return out;
}
// How far the wall bows away from a straight line between s0 and s1.
export function bow(run, s0, s1) {
  const a = onRun(run, s0), b = onRun(run, s1), l = dist(a, b) || 1;
  let far = 0;
  for (let i = 1; i < run.s.length - 1; i++) if (run.s[i] > s0 && run.s[i] < s1) far = Math.max(far, Math.abs((b[0] - a[0]) * (a[1] - run.line[i][1]) - (a[0] - run.line[i][0]) * (b[1] - a[1])) / l);
  return far;
}

function hit(piece, p, nx, ny, reach) {
  let best = null, bd = reach;
  piece.clear.forEach((loop, li) => {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length], dx = b[0] - a[0], dy = b[1] - a[1], d = nx * dy - ny * dx;
      if (Math.abs(d) < 1e-9) continue;
      const cx = a[0] - p[0], cy = a[1] - p[1], r = (cx * dy - cy * dx) / d, t = (cx * ny - cy * nx) / d;
      if (r > -1 && r < bd && t >= 0 && t <= 1) { bd = r; best = { loop: li, edge: i, t, p: [p[0] + nx * r, p[1] + ny * r] }; }
    }
  });
  return best;
}

// Cut an opening from s0 to s1 along a run. Returns null when the wall there
// is too crooked to take one. `depth` makes a doorway in an outer wall.
export function cutOpening(run, s0, s1, { depth = 0 } = {}) {
  const A = run.from, B = run.to && !run.to.solid ? run.to : null, p0 = onRun(run, s0), p1 = onRun(run, s1);
  const side = (s, p) => { // square to the wall right here, or to the chord for a door
    const wide = s1 - s0 > 70, q0 = wide ? onRun(run, Math.max(0, s - 8)) : p0, q1 = wide ? onRun(run, Math.min(run.length, s + 8)) : p1, l = dist(q0, q1) || 1;
    return [-(q1[1] - q0[1]) / l, (q1[0] - q0[0]) / l];
  };
  const n0 = side(s0, p0), n1 = side(s1, p1), reach = 34;
  const a0 = hit(A, p0, n0[0], n0[1], reach), a1 = hit(A, p1, n1[0], n1[1], reach);
  if (!a0 || !a1 || a0.loop !== a1.loop) return null;
  const o = { a: A, b: B, run, s0, s1, p0, p1, a0, a1, n: [(n0[0] + n1[0]) / 2, (n0[1] + n1[1]) / 2] };
  if (B) {
    o.b0 = hit(B, p0, -n0[0], -n0[1], reach); o.b1 = hit(B, p1, -n1[0], -n1[1], reach);
    if (!o.b0 || !o.b1 || o.b0.loop !== o.b1.loop) return null;
    if (dist(o.b0.p, o.b1.p) < (s1 - s0) * 0.6) return null;
  } else {
    if (!depth) return null;
    o.e0 = [p0[0] - n0[0] * depth, p0[1] - n0[1] * depth]; o.e1 = [p1[0] - n1[0] * depth, p1[1] - n1[1] * depth];
  }
  if (dist(a0.p, a1.p) < (s1 - s0) * 0.6) return null;
  return o;
}

// Join the room outlines through their openings.
export function stitch(pieces, openings) {
  const cuts = new Map();
  const add = (piece, h, node) => {
    const key = h.loop;
    if (!cuts.has(piece)) cuts.set(piece, new Map());
    const m = cuts.get(piece);
    if (!m.has(key)) m.set(key, []);
    m.get(key).push({ edge: h.edge, t: h.t, node });
  };
  const node = (p, o) => ({ p, next: null, jump: null, dead: false, seen: false, o });
  for (const o of openings) {
    const a0 = node(o.a0.p, o), a1 = node(o.a1.p, o);
    add(o.a, o.a0, a0); add(o.a, o.a1, a1);
    a0.shut = a1; // the outline of A runs from a0 to a1 along the cut wall
    if (o.b) {
      const b0 = node(o.b0.p, o), b1 = node(o.b1.p, o);
      add(o.b, o.b0, b0); add(o.b, o.b1, b1);
      b1.shut = b0; a0.jump = b0; b1.jump = a1;
    } else { const e0 = node(o.e0, o), e1 = node(o.e1, o); a0.jump = e0; e0.next = e1; e1.next = a1; }
  }
  const all = [];
  for (const piece of pieces) piece.clear.forEach((loop, li) => {
    const list = (cuts.get(piece)?.get(li) || []).sort((p, q) => p.edge - q.edge || p.t - q.t), ring = [];
    let k = 0;
    for (let i = 0; i < loop.length; i++) {
      ring.push(node([loop[i][0], loop[i][1]]));
      while (k < list.length && list[k].edge === i) ring.push(list[k++].node);
    }
    ring.forEach((o, i) => { o.next = ring[(i + 1) % ring.length]; });
    all.push(...ring);
  });
  for (const o of all) if (o.shut) {
    let guard = 0;
    for (let q = o.next; q !== o.shut; q = q.next) { if (q.jump || q.shut || ++guard > 4000) return null; q.dead = true; }
  }
  const loops = [];
  for (const s of all) {
    if (s.dead || s.seen) continue;
    const loop = [];
    let q = s, guard = 0;
    do { q.seen = true; loop.push(q.p); q = q.jump || q.next; if (!q || q.dead || ++guard > 20000) return null; } while (q !== s);
    const slim = straighten(loop);
    if (slim.length > 2 && Math.abs(area(slim)) > 30) loops.push(slim);
  }
  return loops;
}
function straighten(loop) {
  const out = [];
  for (const p of loop) if (!out.length || dist(out.at(-1), p) > 0.3) out.push(p);
  while (out.length > 2 && dist(out[0], out.at(-1)) <= 0.3) out.pop();
  for (let i = 0; i < out.length && out.length > 3;) {
    const p = out[(i + out.length - 1) % out.length], q = out[i], s = out[(i + 1) % out.length], l = dist(p, s);
    const off = l ? Math.abs((s[0] - p[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (s[1] - p[1])) / l : 9;
    if (off < 0.15 && (q[0] - p[0]) * (s[0] - q[0]) + (q[1] - p[1]) * (s[1] - q[1]) > 0) out.splice(i, 1); else i++;
  }
  return out;
}

// One closed outline for a room with islands in it: a hair-thin slit joins each
// island to the edge, so any polygon fill or inside test simply works.
export function keyhole(loops) {
  let [ring, ...holes] = loops.map((l) => l.v.map((p) => p.slice(0, 2)));
  holes.sort((p, q) => bounds(p)[0] - bounds(q)[0]);
  for (const hole of holes) {
    let bi = 0, bj = 0, bd = Infinity;
    for (let i = 0; i < ring.length; i++) for (let j = 0; j < hole.length; j++) { const d = (ring[i][0] - hole[j][0]) ** 2 + (ring[i][1] - hole[j][1]) ** 2; if (d < bd) { bd = d; bi = i; bj = j; } }
    ring = [...ring.slice(0, bi + 1), ...hole.slice(bj), ...hole.slice(0, bj + 1), ...ring.slice(bi)];
  }
  return ring;
}
