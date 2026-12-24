// Telling buildings apart. A signature is the building seen from far away: what
// kind of space lies where, on rings round its middle. Two are compared turned
// every way, and mirrored, because a turned or mirrored copy plays the same.
import { inLoop, rng } from '../contract.js';
import { Exact } from './exact.js';

const RINGS = 12, SPOKES = 48;
const KIND = { public: 1, staff: 2, secure: 3 };

export function signature(level) {
  let x = 0, y = 0, sum = 0, far = 0;
  for (const r of level.rooms) { // the middle of the whole floor
    let a = 0, u = 0, v = 0;
    r.polygon.forEach(([x1, y1], i) => { const [x0, y0] = r.polygon[(i || r.polygon.length) - 1], c = x0 * y1 - x1 * y0; a += c; u += (x0 + x1) * c; v += (y0 + y1) * c; });
    x += u * Math.sign(a) / 3; y += v * Math.sign(a) / 3; sum += Math.abs(a);
  }
  x /= sum; y /= sum;
  const rooms = level.rooms.map((r) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [u, v] of r.polygon) { x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v); far = Math.max(far, Exact.hypot(u - x, v - y)); }
    const vault = r.kind === 'vault', hall = r.kind === 'hall' || r.kind === 'street' || r.kind === 'cavern', open = ['void', 'court', 'terrace', 'garden', 'yard'].includes(r.kind);
    return { polygon: r.polygon, x0, y0, x1, y1, v: vault ? 6 : open ? 5 : hall ? 4 : KIND[r.access] };
  });
  let out = '';
  for (let i = 0; i < RINGS; i++) for (let k = 0; k < SPOKES; k++) {
    const a = (k / SPOKES) * 2 * Math.PI, q = ((i + 0.5) / RINGS) * far, u = x + Exact.cos(a) * q, v = y + Exact.sin(a) * q;
    out += rooms.find((r) => u > r.x0 && u < r.x1 && v > r.y0 && v < r.y1 && inLoop(r.polygon, u, v))?.v ?? 0;
  }
  return out;
}
// 0: nothing in common. 1: the same building. Half of it is the shape you see
// (rooms, halls, gardens, sky), half is what the rooms are (public to vault).
const SHAPE = [0, 1, 1, 1, 2, 3, 1];
export function likeness(a, b) {
  const pull = (g) => Uint8Array.from(g, Number), A = pull(a), B = pull(b);
  let top = 0;
  for (const way of [1, -1]) for (let turn = 0; turn < SPOKES; turn++) {
    let same = 0, all = 0;
    for (let i = 0; i < RINGS; i++) for (let k = 0; k < SPOKES; k++) {
      const p = A[i * SPOKES + k], q = B[i * SPOKES + ((way * k + turn + SPOKES) % SPOKES)], w = i + 0.5; // outer rings stand for more floor
      if (p || q) { all += w; same += w * ((SHAPE[p] === SHAPE[q] ? 0.5 : 0) + (p === q ? 0.5 : 0)); }
    }
    if (all && same / all > top) top = same / all;
  }
  return top;
}

// One item per turn, in a new order every round. With three or more to choose
// from, never the same one twice running.
export function bag(items, turn, label) {
  const order = (k) => { const r = rng(k * 7919 + 17).fork(label), list = items.slice(); for (let i = list.length - 1; i > 0; i--) { const j = r.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const n = items.length, k = Math.floor(turn / n), list = order(k);
  if (n > 2 && k > 0) { const last = order(k - 1); if (list[0] === last[n - 1]) [list[0], list[1]] = [list[1], list[0]]; }
  return list[turn - k * n];
}
// Two word lists whose lengths share no factor, so every pair comes round once
// before any comes back, and neither word is ever heard twice running.
export function title([first, second], turn, label) {
  const a = first.length, b = second.length, r = rng(4801).fork(label), k = Math.abs(turn) % (a * b);
  return `${first[(k * step(a) + r.int(a)) % a]} ${second[(k * step(b) + r.int(b)) % b]}`;
}
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function step(n) { let s = Math.max(1, Math.round(n * 0.382)); while (gcd(s, n) !== 1) s++; return s; }
