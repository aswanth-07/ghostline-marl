// Light as pixel art: pools and beams fall off in dithered steps, land only on
// what they can reach, and climb the wall behind. Everything here is made once
// and kept; drawing a lamp is one picture.
import { bayer } from '../art/color.js';
import { PAD } from './bake.js';

const rgb = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const steps = (v, n, x, y) => Math.max(0, Math.min(1, Math.floor(v * n + (bayer(x, y) - 0.5) * 0.9 + 0.5) / n));
// A picture that is the same all round: its strength comes from a table by distance, so a new torch costs a moment, not a stall.
const round = (make, R, color, bands, fall) => {
  const w = R * 2, c = make(w, w), g = c.getContext('2d'), im = g.createImageData(w, w), d = new Uint32Array(im.data.buffer), [r, gr, b] = rgb(color), base = (b << 16) | (gr << 8) | r, tone = []; for (let i = 1; i <= bands; i++) tone.push(((Math.round((i / bands) * 255) << 24) | base) >>> 0);
  const T = new Float32Array(((R * R) >> 2) + 2); for (let i = 0; i < T.length; i++) T[i] = fall(Math.min(R, Math.sqrt(i * 4 + 2))) * bands + 0.5;
  for (let y = 0; y < w; y++) { const v = y + 0.5 - R, u = Math.min(R, Math.ceil(Math.sqrt(R * R - v * v))); for (let x = R - u; x < R + u; x++) { const q = x + 0.5 - R, k = Math.floor(T[Math.min(T.length - 1, (q * q + v * v) >> 2)] + (bayer(x, y) - 0.5) * 0.9); if (k > 0) d[y * w + x] = tone[Math.min(bands, k) - 1]; } }
  g.putImageData(im, 0, 0); return c;
};

export class Lights {
  constructor(make) { this.make = make; this.kept = new Map(); }
  once(key, fn) { let v = this.kept.get(key); if (!v) this.kept.set(key, v = fn()); return v; }
  // A round falloff in steps. soft: how quickly it dies away.
  disc(R, color, bands = 5, soft = 1.4) { R = Math.round(R); return this.once(`${R}|${bands}|${soft}|${color}`, () => round(this.make, R, color, bands, (d) => (1 - (d / R) ** 2) ** soft)); }
  // A torch: dark at the hand, brightest a few steps out, gone at R.
  torch(R, color) { R = Math.round(R); return this.once(`t${R}|${color}`, () => round(this.make, R, color, 7, (d) => Math.min(1, Math.max(0, (d - 6) / 22)) * (1 - (d / R) ** 2) ** 0.9)); }
  // One lamp in its own room: shadows of walls and tall furniture included.
  lamp(b, sight, l, bright) { const work = this.cast(b, sight, l, bright); let r = work.next(); while (!r.done) r = work.next(); return r.value; }
  // The same, a few rows at a time, so a door can swing without a hitch.
  *cast(b, sight, l, bright) {
    const R = Math.round(l.radius), x0 = Math.floor(l.x) - R, y0 = Math.floor(l.y) - R - 46, w = R * 2, h = R * 2 + 46, [r, g, bl] = rgb(l.color); sight.scan(l.x, l.y, R * 1.05); const far = sight.kept();
    const c = this.make(w, h), q = c.getContext('2d'), im = q.createImageData(w, h), d = im.data;
    for (let y = 0, i = 0; y < h; y++) { if (y % 24 === 23) yield; for (let x = 0; x < w; x++, i += 4) {
      const X = x0 + x, Y = y0 + y; if (X < -PAD || Y < -PAD || X >= b.w - PAD || Y >= b.h - PAD) continue;
      const k = (Y + PAD) * b.w + X + PAD; if (b.pit?.[k]) continue; let gy = Y, z = 0; if (!b.mask[k]) { if (b.face[k] < 0) { if (!b.built[k] || b.dCov[k] > 45) continue; const n = Math.hypot(X - l.x, Y - l.y); if (n > R) continue; const v = steps(((1 - (n / R) ** 2) ** 1.5) * 0.4 * bright, 5, X, Y); d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = v * 255; continue; } gy = b.face[k] - PAD; z = gy - Y; }
      const dx = X + 0.5 - l.x, dy = gy + 0.5 - l.y, n = Math.hypot(dx, dy); if (n > R || n > sight.reach(dx, dy, far) + 3) continue;
      const e = Math.hypot(n, z ? (z - 26) * 0.7 : 0) / R; if (e >= 1) continue; const v = steps(((1 - e * e) ** 1.35) * bright, 6, X, Y); if (v > 0) { d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = v * 255; }
    } }
    q.putImageData(im, 0, 0); return { c, x: x0, y: y0, w, h };
  }
}
