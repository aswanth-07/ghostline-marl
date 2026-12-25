// The runner's scarf: a short rope that remembers where it has been. It trails,
// settles and whips by itself, so no two seconds of running look alike.
import { ramp } from '../art/color.js';

export const SCARF = { hidden: ramp('0b3d50 12867f 2fcfa6 93fad0 effff6'), seen: ramp('5a2a10 b8641c f4a83c ffd884 fff8dc'), hunted: ramp('4a0c2c a01c40 f0445c ff9c8c fff0e0') };
const N = 11, REST = 2.5;

export class Ribbon {
  constructor() { this.p = null; this.t = 0; }
  reset(x, y, z, a, b) { this.p = Array.from({ length: N }, (_, i) => { const q = { x: x - i * a, y: y - i * b, z: z - i * 0.6 }; return { ...q, ox: q.x, oy: q.y, oz: q.z }; }); }
  // x, y on the floor plan, z height; vx, vy is how the wearer moves, and `low` how far down it may hang.
  update(dt, x, y, z, vx, vy, low = 1.5) {
    if (!this.p || Math.hypot(this.p[0].x - x, this.p[0].y - y) > 60) { const v = Math.hypot(vx, vy); this.reset(x, y, z, v ? 2 * vx / v : 1, v ? 2 * vy / v : 0); }
    this.t += dt; const p = this.p, fast = Math.min(1, Math.hypot(vx, vy) / 190), k = Math.min(1, dt * 60);
    for (let i = 1; i < N; i++) {
      const q = p[i], f = i / N, gx = Math.sin(this.t * (3 + fast * 13) - i * 0.85) * (0.05 + fast * 0.26) * f, side = -vy, up = vx, l = Math.hypot(side, up) || 1;
      const dx = (q.x - q.ox) * 0.86, dy = (q.y - q.oy) * 0.86, dz = (q.z - q.oz) * (low < 0 ? 0.45 : 0.84); q.ox = q.x; q.oy = q.y; q.oz = q.z;
      q.x += dx + (gx * side / l - vx * 0.0011) * k; q.y += dy + (gx * up / l - vy * 0.0011) * k; q.z += dz + (-0.17 + fast * 0.13 + Math.sin(this.t * 9 - i) * fast * 0.09) * k;
    }
    p[0].x = x; p[0].y = y; p[0].z = z;
    for (let r = 0; r < 5; r++) for (let i = 1; i < N; i++) { const a = p[i - 1], b = p[i], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1, e = (d - REST) / d; b.x -= dx * e; b.y -= dy * e; b.z -= dz * e; if (b.z < low) b.z = low; }
  }
  // Whether it falls in front of the wearer or behind, by where its middle hangs.
  get front() { return this.over ?? this.p?.[5].y > this.p?.[0].y + 0.5; }
  draw(g, ox, oy, colors) {
    if (!this.p) return; const at = (f) => { const v = f * (N - 1), i = Math.min(N - 2, Math.floor(v)), t = v - i, a = this.p[i], b = this.p[i + 1]; return [a.x + (b.x - a.x) * t - ox, a.y + (b.y - a.y) * t - (a.z + (b.z - a.z) * t) - oy]; };
    const css = (this.css ||= new Map()); let c = css.get(colors); if (!c) css.set(colors, c = [...colors].map((v) => `rgb(${v & 255},${(v >> 8) & 255},${(v >> 16) & 255})`));
    const pts = []; for (let i = 0; i <= 34; i++) { const [x, y] = at(i / 34); pts.push([Math.round(x), Math.round(y), i / 34]); }
    const wide = (f) => (f > 0.9 ? 2 : f > 0.2 ? 4 : 3);
    g.fillStyle = c[0]; for (const [x, y, f] of pts) { const w = wide(f); g.fillRect(x - 1, y - 1, w + 1, w + 2 > 5 ? 5 : w + 1); }
    for (const [x, y, f] of pts) { const w = wide(f) - 1; g.fillStyle = c[Math.sin(f * 9 - this.t * 4) > 0.45 ? 3 : 2]; g.fillRect(x, y, w, w); if (w > 1) { g.fillStyle = c[1]; g.fillRect(x, y + w - 1, w, 1); } }
  }
}
