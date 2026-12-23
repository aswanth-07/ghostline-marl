// Light as pixel art: pools and beams fall off in dithered steps, land only on
// what they can reach, and climb the wall behind. Everything here is made once
// and kept; drawing a lamp is one picture.
import { bayer } from '../art/color.js';
import { PAD } from './bake.js';

const rgb = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const steps = (v, n, x, y) => Math.max(0, Math.min(1, Math.floor(v * n + (bayer(x, y) - 0.5) * 0.9 + 0.5) / n));
const picture = (make, w, h, fn) => { const c = make(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data; for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const v = fn(x, y); if (v > 0) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = v * 255; } } g.putImageData(im, 0, 0); return c; };
const tint = (make, c, color) => { const o = make(c.width, c.height), g = o.getContext('2d'); g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, o.width, o.height); return o; };

export class Lights {
  constructor(make) { this.make = make; this.kept = new Map(); }
  once(key, fn) { let v = this.kept.get(key); if (!v) this.kept.set(key, v = fn()); return v; }
  // A round falloff in steps. soft: how quickly it dies away.
  disc(R, color, bands = 5, soft = 1.4) { R = Math.round(R); const k = `${R}|${bands}|${soft}`; return this.once(`${k}|${color}`, () => tint(this.make, this.once(k, () => picture(this.make, R * 2, R * 2, (x, y) => { const d = Math.hypot(x + 0.5 - R, y + 0.5 - R) / R; return d >= 1 ? 0 : steps((1 - d * d) ** soft, bands, x, y); })), color)); }
  // A torch: dark at the hand, brightest a few steps out, gone at R.
  torch(R, color) { R = Math.round(R); return this.once(`t${R}|${color}`, () => tint(this.make, this.once(`t${R}`, () => picture(this.make, R * 2, R * 2, (x, y) => { const d = Math.hypot(x + 0.5 - R, y + 0.5 - R), k = d / R; return k >= 1 ? 0 : steps(Math.min(1, Math.max(0, (d - 6) / 22)) * (1 - k * k) ** 0.9, 7, x, y); })), color)); }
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
