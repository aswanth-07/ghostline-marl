// Doors, cameras, keys, loot, exits and glass: the parts of a room that change.
import { GLOW, Model } from './model.js';

const { abs, min, floor, PI } = Math;
const RED = '3c0818 8c1430 ff4058 ffa0a0 fff0e8', AMBER = '3c2008 9c5410 ffb038 ffe08c fffbe0', GREEN = '08302c 128060 3cf0a4 b4ffd8 f8fffc';
export const SIGNAL = { red: RED, amber: AMBER, green: GREEN, off: '120e20 1c1830 2a2440 3a3454 5a5274' };
const on = () => 3 | GLOW;

// A doorway: posts and a lintel with its lamp, and leaves that slide, swing or roll.
export function doorModel(door, wide, open, T, lamp) {
  const P = T.prop, m = new Model(), W = wide, shut = 1 - open, vault = door.kind === 'vault', w = vault ? 8 : 5;
  if (door.kind === 'slide') for (const k of [-1, 1]) { const l = (W / 2) * shut; if (l > 1) m.box(k * (W / 2 - l / 2), 0, l, 3, 0, 37, P.metal, (f, a, b, A, H, t) => (f === 'front' || f === 'back' || f === 'side' ? (b > 7 && b < 21 && a > 3 && a < A - 3 ? ((floor(a + b) % 9 < 2 ? 4 : 3)) : b > 27 && b < 29 ? 4 : t) : t)); }
  if (vault && shut > 0.02) { const l = W * shut; m.box(-W / 2 + l / 2, 0, l, 8, 0, 41, P.metal, (f, a, b, A, H, t) => { if (f === 'top') return t; const x = a + (f === 'back' ? A - W * 0 - A : 0) - W / 2, y = b - 20, q = Math.hypot(x, y); if (q < 14 && q > 12) return 4; if (q < 12) { const s = (Math.atan2(y, x) + open * 7) / PI * 3; return q < 3 ? 4 : abs(s - Math.round(s)) * q < 0.7 && q < 10 ? 4 : 1; } return a % 10 < 2 && (b < 4 || b > 36) ? 4 : t; }); }
  for (const k of [-1, 1]) m.box(k * (W / 2 + 2), 0, 5, w + 3, 0, 46, P.trim, (f, a, b, A, H, t) => (f !== 'top' && b > H - 5 ? 1 : t));
  m.box(0, 0, W + 9, w + 3, 42, 47, P.trim); m.box(0, w / 2 + 1.6, 9, 0.8, 43, 46, SIGNAL[lamp] || GREEN, on); return m;
}
// A hinged leaf, drawn about its hinge so it can swing through any angle.
export const leafModel = (wide, T) => new Model().box(wide / 2, 0, wide, 3, 0, 37, T.prop.wood, (f, a, b, A, H, t) => { if (f === 'top') return t; const x = min(a, A - a); return x < 3 || b < 3 || b > H - 3 || abs(b - 18) < 1.5 ? 3 : x < 4 || b < 4 ? 1 : t; }).ball(wide - 6, 2, 17, 1.7, T.prop.trim).ball(wide - 6, -2, 17, 1.7, T.prop.trim);
export const paneModel = (wide, T, broken) => { const P = T.prop, m = new Model(); if (!broken) m.box(0, 0, wide, 2, 0, 40, P.screen, (f, a, b, A, H) => { if (a < 1 || b < 1 || a > A - 1) return 4; if (f === 'top') return 3; const s = (a + b) % 27; return s < 2 || (s > 4 && s < 5) ? 4 : (floor(a) + floor(b) * 2) % 5 < 1 ? 3 : -1; }); else for (let i = 0; i < wide / 5; i++) m.box(-wide / 2 + i * 5 + 2, 0, 3, 1.4, 0, 2 + ((i * 7) % 5) * 1.6, P.screen); return m.box(0, 0, wide + 2, 4, 0, 3, P.metal); };
export const cameraModel = (T, lamp) => new Model().box(-5, 0, 3, 5, 33, 42, T.prop.metal).box(-1, 0, 6, 2, 36, 38, T.prop.metal).box(4, 0, 12, 7, 34, 41, T.prop.white).box(10.4, 0, 1.4, 5, 35, 40, SIGNAL[lamp], on).box(1, 2, 2, 1, 41, 43, SIGNAL[lamp], on);
export const THINGS = {
  key: (T) => new Model().box(0, 0, 11, 1.8, 8, 16, T.prop.trim, (f, a, b, W, H, t) => (f === 'top' ? 4 : b > 2 && b < 4 ? 0 : a > 2 && a < 5 && b > 4 && b < 7 ? 4 | GLOW : (t + 1) | GLOW)).box(0, 0, 3, 1.4, 16, 18, T.prop.metal),
  vault: (T) => new Model().drum(0, 0, 1, 7, 14, GREEN, (f, a, b, W, H) => ((floor(a * 0.55) % 2 ? 2 : 3) | GLOW), 7).drum(0, 0, 7, 14, 25, GREEN, (f, a, b) => ((f === 'top' ? 4 : floor(a * 0.55) % 2 ? 3 : 2 + (b < 3 ? 2 : 0)) | GLOW), 2.4),
  loot0: (T) => new Model().drum(0, 0, 4, 4, 6, T.prop.trim).drum(0, 0, 1.6, 6, 10, T.prop.trim).drum(0, 0, 2.4, 10, 17, T.prop.trim, (f, a, b, W, H, t) => (f === 'top' ? 1 : (t + (b < 2 ? 1 : 0)) | GLOW), 5),
  loot1: () => new Model().drum(0, 0, 0.6, 5, 11, RED, (f, a) => ((floor(a * 0.7) % 2 ? 2 : 3) | GLOW), 6).drum(0, 0, 6, 11, 14, RED, (f, a) => (f === 'top' ? 4 : 3) | GLOW, 3.4),
  loot2: (T) => new Model().box(0, 0, 13, 2.4, 4, 20, T.prop.trim, (f, a, b, W, H, t) => (f !== 'front' ? t : a < 2 || b < 2 || a > W - 2 || b > H - 2 ? t + 1 : [b > 9 ? T.prop.leaf : T.prop.cloth, (a + b * 2) % 7 < 2 ? 4 : 3])),
};
