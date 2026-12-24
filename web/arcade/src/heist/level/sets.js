// Furniture that belongs together: a desk with its chair, a table laid for four,
// sofas round a rug. Given as [kind, u, v, turn, spot, size] about a middle point.
import { dial } from '../contract.js';
import { Exact } from './exact.js';
import { PROPS } from './catalog.js';

export const PI = Math.PI;
export const Q = PI / 2;
export const chair = (u, v, turn, spot = 'desk') => ['chair', u, v, turn, spot];
export const DESK = [chair(0, 26, PI)];

// ---------------------------------------------------------------- set pieces
export const seating = (f) => f.r.pick([
  [['rug', 0, 0], ['low_table', 0, 0], ['sofa', 0, -38, 0, 'bench'], ['sofa', 0, 38, PI, 'bench'], ['armchair', -48, 0, -Q, 'bench']],
  [['rug', 0, 0], ['low_table', 0, 0], ['sofa', 0, -38, 0, 'bench'], ['armchair', -20, 39, PI, 'bench'], ['armchair', 20, 39, PI, 'bench']],
  [['rug', 0, 0], ['low_table', 0, 0], ['sofa', 0, -38, 0, 'bench'], ['sofa', -47, 8, -Q, 'bench'], ['plant', -50, -44]],
]);
export const nook = [['low_table', 0, 0], ['armchair', -48, 0, -Q, 'bench'], ['armchair', 48, 0, Q, 'chat']];
export const cafeTable = [['table', 0, 0], chair(-32, 0, -Q, 'eat'), chair(32, 0, Q, 'chat')];
export const cafeFour = [...cafeTable, chair(0, -32, 0, 'eat'), chair(0, 32, PI, 'eat')];
export const longTable = [['long_table', 0, 0], ...[-36, 0, 36].flatMap((u) => [chair(u, -28, 0, 'eat'), chair(u, 28, PI, u ? null : 'eat')])];
export const pod = [['desk', -31, -16, PI], ['desk', 31, -16, PI], ['desk', -31, 16], ['desk', 31, 16], chair(-31, -42, 0), chair(31, -42, 0, null), chair(-31, 42, PI, null), chair(31, 42, PI)];
export const pair = [['desk', 0, -16, PI], ['desk', 0, 16], chair(0, -42, 0), chair(0, 42, PI)];
export const meeting = [['meeting_table', 0, 0], ...[-42, 0, 42].flatMap((u) => [chair(u, -34, 0, 'meet'), chair(u, 34, PI, u ? 'meet' : null)]), chair(-76, 0, -Q, 'meet')];
export const meetSmall = [['long_table', 0, 0], ...[-34, 0, 34].flatMap((u) => [chair(u, -28, 0, u ? 'meet' : null), chair(u, 28, PI, 'meet')])];
export const boardTable = (n) => [...Array.from({ length: n }, (_, i) => ['meeting_table', (i - (n - 1) / 2) * 130, 0]), ...Array.from({ length: n * 3 }, (_, i) => (i - (n * 3 - 1) / 2) * 42).flatMap((u, i) => [chair(u, -34, 0, i % 2 ? 'meet' : null), chair(u, 34, PI, i % 2 ? null : 'meet')]), chair(-(n * 65 + 13), 0, -Q, 'meet')];
export const consoles = [['console', 0, 0], chair(-22, 25, PI, 'console'), chair(22, 25, PI, 'console')];
export const director = [['lead_desk', 0, 0], chair(0, 27, PI), chair(-18, -28, 0, null), chair(18, -28, 0, 'chat')];
export const shelfRow = (kind, n) => Array.from({ length: n }, (_, i) => [kind, (i - (n - 1) / 2) * PROPS[kind].w, 0, 0, i === n >> 1 ? 'shelf' : null]);

export const windows = (f, n, gap = 130) => {
  const spots = [];
  for (const w of f.walls) if (w.day) for (let s = 34; s < w.length - 30; s += 42) spots.push([w, s]);
  for (let k = 0; k < n && spots.length; k++) {
    const [w, s] = spots.splice(f.r.int(spots.length), 1)[0], [x, y, nx, ny] = w.normal(s);
    if (f.spots.some((o) => Exact.hypot(o.x - x, o.y - y) < gap * 0.6)) { k--; continue; }
    f.spot('window', x + nx * 15, y + ny * 15, Exact.atan2(-ny, -nx));
  }
};
export const chat = (f, n = 1) => { // two people, face to face, where they will not block a door
  for (let k = 0, tries = 0; k < n && tries < 30; tries++) {
    const [x, y] = f.field.at(f.p.cells[f.r.int(f.p.cells.length)]), a = f.r() * PI * 2, u = Exact.cos(a) * 17, v = Exact.sin(a) * 17;
    if (f.field.clear(x, y) < 32 || f.keep.some((q) => Exact.hypot(q.x - x, q.y - y) < 48) || f.solids.some((q) => Exact.hypot(q.x - x, q.y - y) < Exact.hypot(q.w, q.h) / 2 + 30)) continue;
    f.spot('chat', x - u, y - v, a); f.spot('chat', x + u, y + v, a + PI); k++;
  }
};
export const post = (f, n = 1) => { // beside a door, watching the room
  for (const k of f.keep.slice(0, n)) for (const side of [1, -1]) {
    const u = side * (k.door.w / 2 + 20), x = k.x - k.n[0] * 8 - k.n[1] * u, y = k.y - k.n[1] * 8 + k.n[0] * u;
    if (f.field.in(x, y) === f.id && f.field.clear(x, y) > 10) { f.spot('post', x, y, Exact.atan2(k.n[1], k.n[0])); break; }
  }
};
export const hiding = (f, kind, other) => (f.odds(dial(f.d, [1, 0.95, 0.85, 0.72, 0.6, 0.5])) ? kind : other);
export const greenery = (f, n, kind = 'plant') => f.wall(kind, { n, at: 'corner', apart: 90 });
