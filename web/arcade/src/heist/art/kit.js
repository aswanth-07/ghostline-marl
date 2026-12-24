// Surfaces and small parts that furniture is made of. A surface is a painter:
// (face, a across, b down from the top, width, height, tone) -> tone.
import { hash2 } from './color.js';
import { GLOW } from './model.js';

const { floor, abs, min, max, round, sin, cos, PI } = Math;
export const mod = (v, m) => ((v % m) + m) % m;
export const SOIL = '1c1018 2c1a20 4a2c28 6a4432 8c6040';
// ---- surfaces: (face, a across, b down, w, h, tone) -> tone
export const drawers = (rows, cols = 1) => (f, a, b, w, h, t) => { if (f === 'top') return; const r = h / rows, c = w / cols, y = b % r, x = a % c; if (y < 1 || x < 1) return 0; return abs(x - c / 2) < 2 && abs(y - r / 2) < 1 ? 4 : t; };
export const doors = (cols) => (f, a, b, w, h, t) => { if (f !== 'front') return; const c = w / cols, x = a % c; if (x < 1 || b < 1 || b > h - 2) return 0; if (x < 2 || b < 2) return 3; return abs(b - h * 0.45) < 2 && x > c - 4 && x < c - 2 ? 4 : t; };
export const planks = (step = 6) => (f, a, b, w, h, t) => (mod(f === 'top' ? b : a, step) < 1 ? max(0, t - 1) : undefined);
export const spines = (seed, P) => (f, a, b, w, h, t) => { if (f !== 'front' && f !== 'back') return; const r = 9, y = b % r, k = floor(b / r), x = floor(a / 2.4), id = hash2(x, k, seed); if (a < 1 || a > w - 1 || y < 1) return 1; if (y < 2 + id * 3) return 0; return [[P.cloth, P.trim, P.leaf, P.wood, P.white][floor(hash2(x >> 2, k, seed + 5) * 5)], id > 0.82 ? 4 : id > 0.5 ? 3 : 2]; };
export const lamps = (seed, dense = 0.5) => (f, a, b, w, h, t) => { if (f === 'top') return; if (b % 5 < 1) return 0; const id = hash2(floor(a / 2), floor(b / 5), seed); return b % 5 > 1 && b % 5 < 3 && a > 2 && a < w - 2 && id > dense ? (id > 0.86 ? 4 : 3) | GLOW : t === 4 ? 2 : 1; };
export const page = (seed) => (f, a, b, w, h) => { if (a < 1 || b < 1 || a > w - 1 || b > h - 1) return 0; const l = hash2(floor(b / 2), seed) * w * 0.8; return (b % 2 < 1 && a < 2 + l ? 4 : 2) | GLOW; };
export const wave = (seed) => (f, a, b, w, h) => { if (a < 1 || b < 1 || a > w - 1 || b > h - 1) return 0; return (abs(b - h / 2 - sin(a * 0.5 + seed) * h * 0.28) < 1 ? 4 : b % 4 < 1 ? 1 : 2) | GLOW; };
export const glassy = (f, a, b, w, h, t) => { if (a < 1 || b < 1 || a > w - 1 || b > h - 1) return 4; const s = mod(a + b, 13); return s < 2 ? 4 : f === 'top' ? -1 : (floor(a) + floor(b)) % 4 < 1 ? 3 : -1; };
export const cushion = (n) => (f, a, b, w, h, t) => { const c = w / n, x = a % c; return x < 1 ? 1 : f === 'top' && (x < 2 || b < 1) ? 4 : undefined; };

export const screenOn = (m, P, u, v, z, w = 14, h = 9, art = page(1)) => m.box(u, v, 4, 3, z, z + 2, P.metal).box(u, v, w + 2, 2, z + 2, z + h + 4, P.metal, (f, a, b, W, H, t) => (f === 'front' && a > 1 && b > 1 && a < W - 1 && b < H - 1 ? undefined : t)).box(u, v + 1.2, w, 0.6, z + 3, z + h + 3, P.screen, (f, a, b, W, H) => (f === 'front' ? art(f, a, b, W, H) : 1));
export const leaves = (m, P, u, v, z, n, long, drop, seed, wide = 2) => { for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2 + hash2(i, seed) * 0.9, l = long * (0.7 + hash2(i, seed, 2) * 0.5), up = 3 + hash2(i, seed, 3) * long * 0.7, c = cos(a), s = sin(a) * 0.8; m.line([[u, v, z], [u + c * l * 0.45, v + s * l * 0.45, z + up], [u + c * l * 0.85, v + s * l * 0.85, z + up * 0.9], [u + c * l, v + s * l, z + up * 0.9 - drop]], wide, P.leaf, (t) => (t > 0.8 ? 4 : t > 0.45 ? 3 : t > 0.2 ? 2 : 1) - (s < -0.3 ? 1 : 0)); } return m; };
export const bush = (m, P, u, v, z, r, seed, ramp = P.leaf) => { for (let i = 0; i < 6; i++) { const a = i * 1.05 + hash2(i, seed); m.ball(u + cos(a) * r * 0.55, v + sin(a) * r * 0.45, z + r * (0.3 + hash2(i, seed, 4) * 0.7), r * (0.5 + hash2(i, seed, 5) * 0.2), ramp); } return m.ball(u, v, z + r * 1.05, r * 0.62, ramp); };
export const pot = (m, ramp, u, v, r, h) => m.drum(u, v, r * 0.72, 0, h, ramp, undefined, r).drum(u, v, r - 1, h, h + 0.6, SOIL);
export const legs = (m, r, w, d, z) => { for (const a of [-1, 1]) for (const b of [-1, 1]) m.box(a * (w / 2 - 2), b * (d / 2 - 2), 2, 2, 0, z, r); return m; };
export const clutter = (m, P, w, d, z, seed, n = 3) => { // what people leave lying about
  for (let i = 0; i < n; i++) {
    const u = (hash2(i, seed, 7) - 0.5) * (w - 10), v = (hash2(i, seed, 8) - 0.3) * (d - 10), k = floor(hash2(i, seed, 9) * 5);
    if (k === 0) m.box(u, v, 7, 5, z, z + 1, P.white, (f, a, b, W, H, t) => (f === 'top' && b % 2 < 1 && a > 1 && a < 6 ? 2 : t)); else if (k === 1) m.drum(u, v, 2, z, z + 4, P.cloth); else if (k === 2) m.box(u, v, 6, 4, z, z + 2, P.cloth).box(u + 1, v, 6, 4, z + 2, z + 4, P.trim); else if (k === 3) m.drum(u, v, 1.6, z, z + 3, P.leaf).ball(u, v, z + 5, 2.6, P.leaf); else m.box(u, v, 5, 7, z, z + 0.6, P.trim);
  }
  return m;
};

