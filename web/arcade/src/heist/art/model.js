// Furniture and machines are little solid models (boxes, drums, balls, strokes)
// seen from above and in front: a point at height z is drawn z pixels up. They
// are rasterised once per angle, so a desk at 23 degrees is as crisp as one at 0.
import { ramp } from './color.js';

const kept = new Map(), R = (s) => { let r = kept.get(s); if (!r) kept.set(s, r = ramp(s)); return r; };
export const GLOW = 8; // a painter returns tone | GLOW for a pixel that shines by itself

export class Model {
  constructor() { this.parts = []; }
  // u, v: centre on the floor plan; w, d: size; z0..z1: height span.
  box(u, v, w, d, z0, z1, r, paint) { this.parts.push({ t: 0, u, v, hw: w / 2, hd: d / 2, z0, z1, r: R(r), paint }); return this; }
  drum(u, v, rad, z0, z1, r, paint, rad1 = rad) { this.parts.push({ t: 1, u, v, rad, rad1, z0, z1, r: R(r), paint }); return this; }
  ball(u, v, z, rad, r, sq = 1, glow = 0) { this.parts.push({ t: 2, u, v, z, rad, r: R(r), sq, glow }); return this; }
  // A stroke through 3D points [u, v, z]: stems, leaves, cables, legs.
  line(pts, wide, r, tone = 2, glow = 0) { this.parts.push({ t: 3, pts, wide, r: R(r), tone, glow }); return this; }

  render(angle = 0, { ink = true } = {}) {
    const c = Math.cos(angle), s = Math.sin(angle), W = (u, v) => [u * c - v * s, u * s + v * c];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const p of this.parts) {
      if (p.t === 0) for (const a of [-1, 1]) for (const b of [-1, 1]) { const [x, y] = W(p.u + a * p.hw, p.v + b * p.hd); grow(x, y - p.z0); grow(x, y - p.z1); }
      else if (p.t < 3) { const [x, y] = W(p.u, p.v), R = Math.max(p.rad, p.rad1 || 0); grow(x - R, y - R - (p.z1 ?? p.z)); grow(x + R, y + R - (p.z0 ?? p.z)); }
      else for (const [u, v, z] of p.pts) { const [x, y] = W(u, v); grow(x - p.wide, y - z - p.wide); grow(x + p.wide, y - z + p.wide); }
    }
    const ox = Math.floor(x0) - 2, oy = Math.floor(y0) - 2, w = Math.ceil(x1) + 3 - ox, h = Math.ceil(y1) + 3 - oy;
    const px = new Uint32Array(w * h), glow = new Uint32Array(w * h), z = new Float32Array(w * h).fill(-1e9), id = new Uint8Array(w * h), dark = new Uint32Array(w * h); let any = false;
    const set = (i, d, n, r, t) => { z[i] = d; id[i] = n; const k = Math.max(0, Math.min(4, t & 7)); px[i] = r[k]; dark[i] = r[0]; if (t & GLOW) { glow[i] = 0xffffffff; any = true; } else glow[i] = 0; };
    this.parts.forEach((p, n) => {
      n++;
      if (p.t === 3) {
        for (let k = 1; k < p.pts.length; k++) {
          const a = p.pts[k - 1], b = p.pts[k], [ax, ay] = W(a[0], a[1]), [bx, by] = W(b[0], b[1]), q = Math.ceil(Math.hypot(bx - ax, by - ay, b[2] - a[2]) * 1.6) + 1;
          for (let i = 0; i <= q; i++) {
            const f = i / q, X = ax + (bx - ax) * f, Y = ay + (by - ay) * f, Z = a[2] + (b[2] - a[2]) * f, m = p.wide / 2;
            for (let yy = Math.round(Y - Z - m); yy < Math.round(Y - Z + m); yy++) for (let xx = Math.round(X - m); xx < Math.round(X + m); xx++) { const j = (yy - oy) * w + xx - ox; if (Y + Z >= z[j]) set(j, Y + Z, n, p.r, (typeof p.tone === 'function' ? p.tone((k - 1 + f) / (p.pts.length - 1)) : p.tone) | (p.glow ? GLOW : 0)); }
          }
        }
        return;
      }
      if (p.t === 2) {
        const [cx, cy] = W(p.u, p.v), R = p.rad;
        for (let y = Math.floor(cy - p.z - R); y <= cy - p.z + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
          const dx = (x + 0.5 - cx) / R, dy = (y + 0.5 - cy + p.z) / (R * p.sq), q = dx * dx + dy * dy; if (q > 1) continue;
          const nz = Math.sqrt(1 - q), l = -dx * 0.5 - dy * 0.66 + nz * 0.5, j = (y - oy) * w + x - ox, d = cy + p.z + nz * R; if (d < z[j]) continue;
          set(j, d, n, p.r, (l > 0.92 ? 4 : l > 0.5 ? 3 : l > -0.1 ? 2 : 1) | (p.glow ? GLOW : 0));
        }
        return;
      }
      for (let y = oy; y < oy + h; y++) for (let x = ox; x < ox + w; x++) {
        const sx = x + 0.5, sy = y + 0.5; let hit = -1e9, t = 0;
        if (p.t === 0) {
          // along the view ray the point at height k sits at (sx, sy + k)
          const U = sx * c + sy * s - p.u, V = sy * c - sx * s - p.v; let lo = p.z0, hi = p.z1, face = 0; // 0 top, 1 +u, 2 -u, 3 +v, 4 -v
          if (Math.abs(s) > 1e-6) { const a = (-p.hw - U) / s, b = (p.hw - U) / s; lo = Math.max(lo, Math.min(a, b)); if (Math.max(a, b) < hi) { hi = Math.max(a, b); face = s > 0 ? 1 : 2; } } else if (Math.abs(U) > p.hw) continue;
          if (Math.abs(c) > 1e-6) { const a = (-p.hd - V) / c, b = (p.hd - V) / c; lo = Math.max(lo, Math.min(a, b)); if (Math.max(a, b) < hi) { hi = Math.max(a, b); face = c > 0 ? 3 : 4; } } else if (Math.abs(V) > p.hd) continue;
          if (lo > hi) continue; hit = hi;
          const u = U + hi * s, v = V + hi * c, zz = hi - p.z0, H = p.z1 - p.z0;
          if (!face) { const e = Math.min(p.hw - Math.abs(u), p.hd - Math.abs(v)); t = e < 1 ? 4 : 3; if (p.paint) t = p.paint('top', u + p.hw, v + p.hd, p.hw * 2, p.hd * 2, t) ?? t; }
          else {
            const nx = face === 1 ? c : face === 2 ? -c : face === 3 ? -s : s, long = face < 3 ? p.hd : p.hw, along = face === 1 ? -v : face === 2 ? v : face === 3 ? u : -u;
            t = nx > 0.6 ? 1 : 2; if (p.paint) t = p.paint(face === 3 ? 'front' : face === 4 ? 'back' : 'side', along + long, H - zz, long * 2, H, t) ?? t;
          }
        } else {
          const [cx, cy] = W(p.u, p.v), dx = sx - cx, R1 = p.rad1, R0 = p.rad; if (Math.abs(dx) > Math.max(R0, R1)) continue;
          const ty = sy + p.z1 - cy, top = dx * dx + ty * ty;
          if (top <= R1 * R1) { hit = p.z1; const e = R1 - Math.sqrt(top); t = e < 1.2 ? 4 : 3; if (p.paint) t = p.paint('top', dx + R1, ty + R1, R1 * 2, R1 * 2, t) ?? t; }
          else {
            for (let k = Math.floor(p.z1); k >= p.z0; k--) { const R = R0 + ((R1 - R0) * (k - p.z0)) / (p.z1 - p.z0 || 1), yy = sy + k - cy; if (dx * dx + yy * yy <= R * R && yy >= 0) { hit = k; const nx = dx / R; t = nx < -0.45 ? 3 : nx < 0.42 ? 2 : 1; if (p.paint) t = p.paint('side', (Math.asin(Math.max(-1, Math.min(1, nx))) / Math.PI + 0.5) * Math.PI * R, p.z1 - k, Math.PI * R, p.z1 - p.z0, t) ?? t; break; } }
          }
        }
        let r = p.r; if (Array.isArray(t)) { r = R(t[0]); t = t[1]; } if (hit < -1e8 || t < 0) continue; // a painter may answer -1 to leave a hole
        const j = (y - oy) * w + x - ox, d = sy + hit * 2; if (d < z[j] - 0.01) continue;
        set(j, d, n, r, t);
      }
    });
    if (ink) { // the outline, in each part's own darkest tone
      const src = id.slice();
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (src[i]) continue; for (const j of [i - w, i - 1, i + 1, i + w]) if (src[j]) { px[i] = dark[j]; break; } }
    }
    return { w, h, ox, oy, px, glow: any ? glow : null };
  }
}
