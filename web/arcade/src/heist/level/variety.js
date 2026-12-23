// Telling buildings apart. A signature is the building seen from far away:
// what kind of space lies where, in 18 by 18 squares. Turned or mirrored copies
// count as the same building, because that is how they feel to play.
import { rng } from '../contract.js';

export const SIDE = 18;
const KIND = { public: 1, staff: 2, secure: 3 };

export function signature(level) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of level.rooms) for (const [x, y] of r.polygon) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cell = Math.max(x1 - x0, y1 - y0) / SIDE, ox = (x0 + x1) / 2 - (cell * SIDE) / 2, oy = (y0 + y1) / 2 - (cell * SIDE) / 2, out = new Uint8Array(SIDE * SIDE);
  for (const r of level.rooms) {
    const v = r.kind === 'void' ? 5 : r.kind === 'hall' || r.kind === 'street' ? 4 : KIND[r.access];
    for (let j = 0; j < SIDE; j++) {
      const y = oy + (j + 0.5) * cell, xs = [];
      for (let i = 0, k = r.polygon.length - 1; i < r.polygon.length; k = i++) { const [ax, ay] = r.polygon[k], [bx, by] = r.polygon[i]; if ((ay > y) !== (by > y)) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay)); }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let u = Math.max(0, Math.ceil((xs[i] - ox) / cell - 0.5)); u < SIDE && ox + (u + 0.5) * cell < xs[i + 1]; u++) out[j * SIDE + u] = v;
    }
  }
  return Array.from(out).join('');
}

const turns = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => Array.from({ length: SIDE * SIDE }, (_, i) => {
  let x = i % SIDE, y = Math.floor(i / SIDE);
  if (k & 4) x = SIDE - 1 - x;
  for (let q = 0; q < (k & 3); q++) [x, y] = [SIDE - 1 - y, x];
  return y * SIDE + x;
}));
// 0: nothing in common. 1: the same building.
export function likeness(a, b) {
  let top = 0;
  for (const t of turns) {
    let same = 0, all = 0;
    for (let i = 0; i < t.length; i++) { const p = a[i], q = b[t[i]]; if (p === '0' && q === '0') continue; all++; if (p === q) same++; else if (p !== '0' && q !== '0') same += p === '4' || q === '4' ? 0.1 : 0.35; }
    top = Math.max(top, all ? same / all : 0);
  }
  return top;
}

// One item per turn, in a new order every round and never the same twice running.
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
