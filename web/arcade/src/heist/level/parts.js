// Pieces of building that more than one style uses.
import { Exact } from './exact.js';
import { Path, block, bounds, centroid, offset, polar } from './geom.js';
import { perimeterRooms } from './plan.js';

export const H = 84; // a corridor, wall centre to wall centre
export const LOBBY = { use: 'lobby', access: 0 };
export const VAULT = { use: 'vault', access: 2 };

export const middle = (loop) => { const [x0, y0, x1, y1] = bounds(loop); return [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0]; };
// Everything on one side of a line through c, seen in direction a.
export const beyond = (c, a, far = 4000) => { const m = polar(c, far / 2, a); return block(m[0], m[1], far, far * 2, a); };
export const poly = (n, R, turn, stretch = 1, uneven = 0, r = Math.random) => Array.from({ length: n }, (_, i) => { const a = turn + (i * 2 * Math.PI) / n, k = R * (1 + (r() * 2 - 1) * uneven); return [Exact.cos(a) * k * stretch, Exact.sin(a) * k]; });

// What stands in the middle of a ring corridor.
export function heart(p, loop, kind, hall, access = 1) {
  if (!loop || loop.length < 3) return null;
  const c = centroid(loop), [, , w, h] = middle(loop), a = (w > h ? 0 : Math.PI / 2) + p.r.range(-0.35, 0.35), big = Math.max(w, h) * 1.5;
  if (kind === 'vault') return p.room(loop, VAULT);
  if (kind === 'court') return p.room(loop, { use: 'court', access: Math.min(1, access) });
  if (kind === 'void') return p.room(loop, { role: 'void', use: 'void', access });
  if (kind === 'lifts') { const m = p.mass(loop), l = p.room(null, { use: 'liftlobby', access }); p.paintIn(loop, l, block(c[0], c[1], big, 118, a)); if (hall) p.join(l, hall, 'open'); return m; }
  // Rooms back to back, with a lane between them when there is space for one.
  const cells = [p.room(loop, { access })];
  cells.push(p.paintIn(loop, p.room(null, { access }), beyond(c, a)));
  if (Math.min(w, h) > 330) cells.push(p.paintIn(loop, p.room(null, { access }), beyond(polar(c, 1, a + Math.PI / 2), a + Math.PI / 2)));
  if (kind === 'lane') p.paintIn(loop, hall, block(c[0], c[1], H, big, a));
  return cells;
}
// Rooms at the windows, a corridor all round, and something in the middle.
export function tower(p, loop, { depth = 150, most = 220, access = 1, inside = 'lifts', make = () => ({}), hall = null } = {}) {
  const rooms = depth ? perimeterRooms(p, Path.ring(loop), depth, most, make) : [], ring = p.paint(hall || p.hall(null, { access }), offset(loop, depth)), inner = offset(loop, depth + H);
  return { rooms, hall: ring, inner, heart: heart(p, inner, inside, ring, access) };
}
export { offset, block, polar };
