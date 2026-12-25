// Characters are small jointed puppets, posed in code and drawn as pixels: every
// part is a solid shape shaded in five flat tones from one light, then outlined.
// That gives every pose in every direction from a few kilobytes and no images.
//
// Local space: s = the puppet's own right, f = forward, z = up, all in art
// pixels. The camera looks down from the south at about 35 degrees.
import { ramp } from './color.js';

export const BOX = 72;
export const AX = 36;
export const AY = 58; // sprite size and where the feet stand
const N = BOX * BOX;
const LX = -0.52, LY = -0.66, LZ = 0.54; // the light: high, left, a little to the front

const tone = new Int8Array(N), mat = new Uint8Array(N), part = new Uint8Array(N), depth = new Float32Array(N);

export class Stage {
  constructor(theta) {
    this.c = Math.cos(theta); this.s = Math.sin(theta);
    this.mats = []; this.names = new Map(); this.n = 1; this.dots = []; this.anchors = {}; this.lift = 0; this.eye = [0.55, 0.84, 0.5]; this.dim = 0; /* how the camera sees depth; lower down, a body is seen more from above */ this.turn = this.swing = (q) => q;
    tone.fill(-1); part.fill(0); depth.fill(-1e9);
  }
  mat(r) {
    let i = this.names.get(r);
    if (i === undefined) { i = this.mats.push(typeof r === 'string' ? ramp(r) : r) - 1; this.names.set(r, i); }
    return i;
  }
  // Tip the whole puppet over backwards, from standing (0) to flat on its back
  // (1): it lies with `mid`, half its height, over the spot it stood on.
  topple(k, mid, thick) {
    if (!k) return; const c = Math.cos((k * Math.PI) / 2), s = Math.sin((k * Math.PI) / 2);
    this.swing = ([a, b, z]) => [a, b * c - z * s, (z || 0) * c + b * s]; this.turn = (p) => { const q = this.swing(p); return [q[0], q[1] + mid * s, q[2] + thick * s]; };
  }
  // Head over heels: turned forward by `k` whole turns about a point `high` above the floor.
  tumble(k, high) {
    if (!k) return; const c = Math.cos(k * Math.PI * 2), s = -Math.sin(k * Math.PI * 2);
    this.swing = ([a, b, z]) => [a, b * c - z * s, (z || 0) * c + b * s]; this.turn = (p) => { const q = this.swing([p[0], p[1], p[2] - high]); return [q[0], q[1], q[2] + high]; };
  }
  // local point -> [screen x, screen y, toward the viewer]
  view(q) {
    const p = this.turn(q);
    const wx = p[1] * this.c - p[0] * this.s, wy = p[1] * this.s + p[0] * this.c;
    return [AX + wx, AY + wy * this.eye[0] - p[2] - this.lift, wy * this.eye[1] + p[2] * this.eye[2]];
  }
  group() { return ++this.n; }
  put(x, y, d, nx, ny, nz, m, g, bias) {
    if (x < 1 || y < 1 || x >= BOX - 1 || y >= BOX - 1) return;
    const i = y * BOX + x; if (d <= depth[i]) return;
    const l = nx * LX + ny * LY + nz * LZ + bias - this.dim;
    depth[i] = d; mat[i] = m; part[i] = g;
    tone[i] = l > 0.93 ? 4 : l > 0.52 ? 3 : l > -0.08 ? 2 : 1;
  }
  // A rounded limb from a to b, thickness ra to rb.
  limb(a, b, ra, rb, r, g = this.group(), bias = 0) {
    const A = this.view(a), B = this.view(b), m = this.mat(r), dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy || 1e-6, R = Math.max(ra, rb) + 1;
    const x1 = Math.ceil(Math.max(A[0], B[0]) + R), y1 = Math.ceil(Math.max(A[1], B[1]) + R);
    for (let y = Math.floor(Math.min(A[1], B[1]) - R); y <= y1; y++) for (let x = Math.floor(Math.min(A[0], B[0]) - R); x <= x1; x++) {
      const px = x + 0.5 - A[0], py = y + 0.5 - A[1], t = Math.min(1, Math.max(0, (px * dx + py * dy) / l2)), q = ra + (rb - ra) * t;
      const ex = px - dx * t, ey = py - dy * t, d2 = ex * ex + ey * ey; if (d2 > q * q) continue;
      const h = Math.sqrt(q * q - d2);
      this.put(x, y, A[2] + (B[2] - A[2]) * t + h, ex / q, ey / q, h / q, m, g, bias);
    }
    return g;
  }
  ball(p, r, rampOf, g, bias = 0, sx = 1, sy = 1) {
    const [cx, cy, cd] = this.view(p), m = this.mat(rampOf); g ??= this.group();
    for (let y = Math.floor(cy - r * sy); y <= cy + r * sy; y++) for (let x = Math.floor(cx - r * sx); x <= cx + r * sx; x++) {
      const ex = (x + 0.5 - cx) / (r * sx), ey = (y + 0.5 - cy) / (r * sy), d2 = ex * ex + ey * ey; if (d2 > 1) continue;
      const h = Math.sqrt(1 - d2); this.put(x, y, cd + h * r, ex, ey, h, m, g, bias);
    }
    return g;
  }
  // Cloth and torsos: a skin stretched over rings [s, f, z, halfWidth, halfDepth].
  // skip(angle, t) leaves holes, puff(angle, t) pushes the cloth in and out.
  loft(rings, r, { g = this.group(), bias = 0, skip, puff, a0 = 0, a1 = Math.PI * 2 } = {}) {
    const m = this.mat(r), n = rings.length - 1, turn = 64;
    for (let k = 0; k < n; k++) {
      const A = rings[k], B = rings[k + 1], steps = Math.max(2, Math.ceil(Math.hypot(B[2] - A[2], B[1] - A[1], B[0] - A[0], B[3] - A[3]) * 1.7));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, T = (k + t) / n, L = (q) => A[q] + (B[q] - A[q]) * t, rs = L(3), rf = L(4), slope = (A[3] - B[3]) / (Math.abs(A[2] - B[2]) + 0.5) * Math.sign(B[2] - A[2] || 1);
        for (let j = 0; j < turn; j++) {
          const a = a0 + ((a1 - a0) * j) / turn; if (skip && skip(a, T)) continue;
          const ca = Math.cos(a), sa = Math.sin(a), p = puff ? 1 + puff(a, T) : 1;
          const ns = ca / (rs + 0.1), nf = sa / (rf + 0.1), nl = Math.hypot(ns, nf) || 1, us = ns / nl, uf = nf / nl;
          const v = this.view([L(0) + ca * rs * p, L(1) + sa * rf * p, L(2)]);
          const up = slope * 0.7, q = Math.hypot(1, up), o = this.swing([us, uf, up]), wy = o[1] * this.s + o[0] * this.c, wx = o[1] * this.c - o[0] * this.s;
          const nx = wx / q, ny = (wy * this.eye[2] - o[2] * this.eye[1]) / q, nz = (wy * this.eye[1] + o[2] * this.eye[2]) / q;
          if (nz < -0.25 && !skip) continue;
          this.put(Math.floor(v[0]), Math.floor(v[1]), v[2], nx, ny, nz < 0 ? -nz * 0.2 : nz, m, g, (nz < 0 ? -0.9 : 0) + bias + (p - 1) * 1.6);
        }
      }
    }
    return g;
  }
  // A hand-placed pixel mark on the surface: eyes, badges, buttons. `n` is the
  // way it faces (local); it shows only when that side is toward the viewer.
  dot(p, n, color, w = 1, h = 1, slack = 2.6) { this.dots.push([p, n, color, w, h, slack]); }
  anchor(name, p) { const v = this.view(p); this.anchors[name] = [v[0] - AX, v[1] - AY]; }

  // Ink and resolve into a packed RGBA array.
  finish(out, { ink = true } = {}) {
    out.fill(0);
    const { mats } = this;
    for (let y = 1; y < BOX - 1; y++) for (let x = 1; x < BOX - 1; x++) {
      const i = y * BOX + x; let t = tone[i];
      if (t < 0) {
        if (!ink) continue;
        for (const j of [i + BOX, i - 1, i + 1, i - BOX]) if (tone[j] >= 0) { out[i] = mats[mat[j]][0]; break; }
        continue;
      }
      // a line where one part passes in front of another
      let cut = false;
      for (const j of [i - 1, i + 1, i - BOX, i + BOX]) if (tone[j] >= 0 && part[j] !== part[i] && depth[j] > depth[i] + 1.1) { cut = true; break; }
      if (cut) t = t > 2 ? 1 : 0;
      else if (t > 0) { // no lone specks: a pixel unlike all four neighbours joins them
        let same = 0, other = t;
        for (const j of [i - 1, i + 1, i - BOX, i + BOX]) if (part[j] === part[i]) { if (tone[j] === t) same++; else other = tone[j]; }
        if (!same && other > 0) t = other;
      }
      out[i] = mats[mat[i]][t];
    }
    for (const [p, n, color, w, h, slack] of this.dots) {
      const v = this.view(p), o = this.swing(n), wy = o[1] * this.s + o[0] * this.c, toward = wy * this.eye[1] + (o[2] || 0) * this.eye[2]; if (toward < 0.12) continue;
      const x0 = Math.round(v[0] - w / 2), y0 = Math.round(v[1] - h / 2);
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x > 0 && y > 0 && x < BOX && y < BOX) { const i = y * BOX + x; if (tone[i] >= 0 && v[2] + slack >= depth[i]) out[i] = color; }
    }
    return out;
  }
}
