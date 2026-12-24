// The mixing desk: clip voices with position, buses that duck, two reverbs, a
// gentle glue compressor and a look-ahead limiter. Works in blocks of 128 frames
// and allocates nothing while it runs.
import { TAU, clamp, dB, random } from './dsp.js';

export const BLOCK = 128;
const MAX = 96;
const pole = (hz, sr) => 1 - Math.exp((-TAU * Math.min(hz, sr * 0.45)) / sr);

class Voice {
  constructor() { this.on = false; this.zl = 0; this.zr = 0; this.yl = 0; this.yr = 0; }
  // Glide to a new level, side and brightness; the next block ramps there.
  aim(gain, pan, bright, send, itd) {
    const a = (clamp(pan, -1, 1) + 1) * Math.PI * 0.25; this.tl = gain * Math.cos(a) * 1.414; this.tr = gain * Math.sin(a) * 1.414; this.tb = bright; this.ts = send;
    if (itd !== undefined) { this.dl = itd > 0 ? itd : 0; this.dr = itd < 0 ? -itd : 0; }
  }
  stop(seconds = 0.03, sr = 48000) { this.fade = 1 / Math.max(1, (seconds * sr) / BLOCK); }
}

// Eight delay lines feeding each other. decay and damp move freely, so walking from marble into carpet just changes the air.
class Reverb {
  constructor(sr, scale = 1, seed = 1) {
    const base = [1031, 1327, 1523, 1801, 2053, 2311, 2711, 3109], r = random(seed);
    this.sr = sr; this.n = base.map((v) => Math.round((v * scale * sr) / 48000)); this.buf = this.n.map((n) => new Float32Array(n)); this.i = new Int32Array(8); this.z = new Float64Array(8); this.g = new Float64Array(8); this.o = new Float64Array(8);
    this.pre = new Float32Array(Math.ceil(sr * 0.13)); this.p = 0; this.taps = []; for (let i = 0; i < 6; i++) this.taps.push([r.range(0.35, 1) * (i + 1), r.s(), 0.8 ** i]);
    this.early = new Int32Array(6); this.want = new Int32Array(6); this.blend = 1; this.wet = 1; this.near = 0.5; this.h = 0; this.thin = pole(260, sr); this.set(1, 5000, 0.4);
  }
  set(decay, damp, size) { // seconds, Hz, 0 closet to 1 hall
    for (let i = 0; i < 8; i++) this.g[i] = 10 ** ((-3 * this.n[i]) / this.sr / decay);
    this.d = pole(damp, this.sr); const next = this.taps.map(([k]) => Math.round(this.sr * (0.003 + 0.017 * size * k))); this.off = Math.round(this.sr * (0.004 + 0.022 * size));
    if (next.some((v, i) => v !== this.want[i])) { this.early.set(this.want); this.want.set(next); this.blend = 0; }
  }
  run(x, L, R) {
    const { buf, n, i: at, z, g, o, pre, taps, early, want } = this, N = pre.length, d = this.d, wet = this.wet, near = this.near, step = 1 / (this.sr * 0.12);
    for (let s = 0; s < BLOCK; s++) {
      const p = this.p; this.h += (x[s] - this.h) * this.thin; pre[p] = x[s] - this.h * 0.92 + 1e-20; this.p = p + 1 === N ? 0 : p + 1; let el = 0, er = 0; if (this.blend < 1) this.blend = Math.min(1, this.blend + step); const b = this.blend;
      for (let k = 0; k < 6; k++) { let a = p - want[k]; if (a < 0) a += N; let v = pre[a] * b; if (b < 1) { a = p - early[k]; if (a < 0) a += N; v += pre[a] * (1 - b); } v *= taps[k][2]; const q = taps[k][1]; el += v * (1 - q); er += v * (1 + q); }
      let a = p - this.off; if (a < 0) a += N; const input = pre[a] * 0.35; let sum = 0;
      for (let k = 0; k < 8; k++) { const v = buf[k][at[k]]; z[k] += (v - z[k]) * d; o[k] = z[k] * g[k]; sum += o[k]; } sum *= 0.25;
      for (let k = 0; k < 8; k++) { buf[k][at[k]] = o[k] - sum + (k & 1 ? -input : input); if (++at[k] >= n[k]) at[k] = 0; }
      L[s] += wet * (el * near * 0.3 + o[0] - o[2] + o[4] - o[6]); R[s] += wet * (er * near * 0.3 + o[1] - o[3] + o[5] - o[7]);
    }
  }
}

class Bus {
  constructor(sr, room, hall) { this.sr = sr; this.L = new Float32Array(BLOCK); this.R = new Float32Array(BLOCK); this.gain = 1; this.level = 1; this.trim = 1; this.want = 1; this.duck = 1; this.depth = 1; this.hold = 0; this.back = 0.5; this.room = room; this.hall = hall; this.cut = 1; this.wantCut = 1; this.zl = 0; this.zr = 0; this.yl = 0; this.yr = 0; }
}

export class Mixer {
  constructor(sr, seed = 1) {
    this.sr = sr; this.rand = random(seed); this.voices = Array.from({ length: MAX }, () => new Voice()); this.active = 0; this.frame = 0;
    this.buses = { sfx: new Bus(sr, 1, 0), amb: new Bus(sr, 0.4, 0), voice: new Bus(sr, 1, 0), ui: new Bus(sr, 0, 0.2), pad: new Bus(sr, 0, 0.5), low: new Bus(sr, 0, 0.08), keys: new Bus(sr, 0, 0.45), lead: new Bus(sr, 0, 0.6), drums: new Bus(sr, 0, 0.18), tense: new Bus(sr, 0, 0.5) };
    this.list = Object.values(this.buses); this.room = new Reverb(sr, 1, 3); this.hall = new Reverb(sr, 1.37, 7); this.hall.set(2.6, 3800, 0.8); this.hall.near = 0.15; this.hall.wet = 0.55;
    this.ra = new Float32Array(BLOCK); this.rb = new Float32Array(BLOCK); this.master = 1; this.wantMaster = 1; this.env = 0; this.hp = new Float64Array(8); this.hpk = Math.exp((-TAU * 30) / sr); this.glue = 1;
    const n = (this.look = Math.round(sr * 0.0022)); this.dl = new Float32Array(n); this.dr = new Float32Array(n); this.di = 0; this.gs = new Float64Array(n).fill(1); this.gsum = n; this.gi = 0; this.qv = new Float64Array(n + 2); this.qt = new Float64Array(n + 2); this.qh = 0; this.qn = 0; this.t = 0; this.ceiling = dB(-1.2);
  }
  // clip {L, R, loop}. gain is linear; delay in seconds; prio 0..3 (3 always gets a voice).
  play(clip, { gain = 1, pan = 0, bright = 1, send = 0.2, itd = 0, rate = 1, bus = 'sfx', delay = 0, prio = 1, offset = 0, attack = 0, tag = null } = {}) {
    if (!clip) return null; let v = null, weak = null, low = Infinity;
    for (const c of this.voices) { if (!c.on) { v = c; break; } const w = c.prio * 10 + (c.loop ? 5 : 0) + (c.gl + c.gr); if (w < low) { low = w; weak = c; } }
    if (!v) { if (prio * 10 + 5 < low) return null; v = weak; }
    v.on = true; v.L = clip.L; v.R = clip.R || null; v.n = clip.L.length; v.loop = clip.loop; v.pos = offset * v.n; v.rate = (rate * (clip.sr || this.sr)) / this.sr; v.bus = this.buses[bus]; v.wait = Math.round(delay * this.sr); v.prio = prio; v.zl = v.zr = v.yl = v.yr = 0; v.f = 1; v.fade = 0; v.tag = tag; v.life = (v.life || 0) + 1;
    v.aim(gain, pan, bright, send, itd); v.b = v.tb; v.s = v.ts; if (attack) { v.gl = v.gr = 0; v.ease = clamp(BLOCK / (attack * this.sr), 0, 1); } else { v.gl = v.tl; v.gr = v.tr; v.ease = 1; }
    return v;
  }
  duck(names, depth, hold = 0.2, back = 0.6) { for (const n of names) { const b = this.buses[n], d = dB(-depth); if (b.duck > d || b.hold < hold) { b.depth = Math.min(d, b.hold > 0 ? b.depth : 1); b.hold = Math.max(b.hold, hold); b.back = back; } } }
  render(v) {
    const { L: A, n } = v, S = v.R, bl = v.bus.L, br = v.bus.R, ra = this.ra, rb = this.rb, room = v.bus.room * v.bus.gain, hall = v.bus.hall * v.bus.gain; let from = 0;
    if (v.wait > 0) { if (v.wait >= BLOCK) { v.wait -= BLOCK; return; } from = v.wait; v.wait = 0; }
    let f1 = v.f; if (v.fade) { f1 = Math.max(0, v.f - v.fade); }
    const e = v.ease, gl1 = v.gl + (v.tl - v.gl) * e, gr1 = v.gr + (v.tr - v.gr) * e, s1 = v.s + (v.ts - v.s) * 0.3, b = (v.b += (v.tb - v.b) * 0.25), k = 1 / BLOCK;
    let gl = v.gl * v.f, gr = v.gr * v.f, s = v.s; const dgl = (gl1 * f1 - gl) * k, dgr = (gr1 * f1 - gr) * k, ds = (s1 - s) * k; let { pos, zl, zr, yl, yr } = v; const { rate, loop, dl, dr } = v, open = b > 0.98, mono = !S && dl === dr;
    for (let i = from; i < BLOCK; i++) {
      if (pos >= n - 1) { if (loop) pos -= n - 1; else { v.on = false; break; } }
      let x, y; let p = pos - dl; if (p < 0) p = loop ? p + n - 1 : -1; if (p < 0) x = 0; else { const j = p | 0, u = p - j, a = A[j], c = A[j + 1], m = j > 0 ? A[j - 1] : a, w = j + 2 < n ? A[j + 2] : c, q = a - c; if (u === 0) x = a; else { const c1 = (c - m) * 0.5, c3 = (w - m) * 0.5 + 1.5 * q, c2 = m - 2.5 * a + 2 * c - 0.5 * w; x = ((c3 * u + c2) * u + c1) * u + a; } }
      if (mono) y = x; else { const B = S || A; p = pos - dr; if (p < 0) p = loop ? p + n - 1 : -1; if (p < 0) y = 0; else { const j = p | 0, u = p - j, a = B[j], c = B[j + 1], m = j > 0 ? B[j - 1] : a, w = j + 2 < n ? B[j + 2] : c, q = a - c, c1 = (c - m) * 0.5, c3 = (w - m) * 0.5 + 1.5 * q, c2 = m - 2.5 * a + 2 * c - 0.5 * w; y = ((c3 * u + c2) * u + c1) * u + a; } }
      if (!open) { zl += (x - zl) * b; yl += (zl - yl) * b; x = yl; if (mono) y = x; else { zr += (y - zr) * b; yr += (zr - yr) * b; y = yr; } }
      const w = (x + y) * 0.5 * s; x *= gl; y *= gr; bl[i] += x; br[i] += y; const m = w * (gl + gr) * 0.5; ra[i] += m * room; rb[i] += m * hall; gl += dgl; gr += dgr; s += ds; pos += rate;
    }
    v.pos = pos; v.zl = zl; v.zr = zr; v.yl = yl; v.yr = yr; v.gl = gl1; v.gr = gr1; v.s = s1; v.f = f1; if (f1 <= 0) v.on = false;
  }
  // Add one block into L, R from `at`.
  process(L, R, at = 0) {
    const { list, ra, rb, sr } = this, dt = BLOCK / sr; ra.fill(0); rb.fill(0); for (const b of list) { b.L.fill(0); b.R.fill(0); }
    this.active = 0; for (const v of this.voices) if (v.on) { this.render(v); this.active++; }
    const ml = this.ml || (this.ml = new Float32Array(BLOCK)), mr = this.mr || (this.mr = new Float32Array(BLOCK)); ml.fill(0); mr.fill(0); if (this.extra) this.extra(ra, rb);
    for (const b of list) {
      if (b.hold > 0) { b.hold -= dt; b.duck += (b.depth - b.duck) * (1 - Math.exp(-dt / 0.02)); } else { b.depth = 1; b.duck += (1 - b.duck) * (1 - Math.exp(-dt / b.back)); }
      b.level += (b.want - b.level) * (1 - Math.exp(-dt / 0.35)); b.cut += (b.wantCut - b.cut) * 0.02;
      const g1 = b.level * b.duck * b.trim, d = (g1 - b.gain) / BLOCK, bl = b.L, br = b.R; let g = b.gain; if (g < 1e-5 && g1 < 1e-5) { b.gain = g1; continue; }
      if (b.cut > 0.97) for (let i = 0; i < BLOCK; i++) { ml[i] += bl[i] * g; mr[i] += br[i] * g; g += d; }
      else { const c = b.cut; let { zl, zr, yl, yr } = b; for (let i = 0; i < BLOCK; i++) { zl += (bl[i] - zl) * c; yl += (zl - yl) * c; zr += (br[i] - zr) * c; yr += (zr - yr) * c; ml[i] += yl * g; mr[i] += yr * g; g += d; } b.zl = zl; b.zr = zr; b.yl = yl; b.yr = yr; }
      b.gain = g1;
    }
    this.room.run(ra, ml, mr); this.hall.run(rb, ml, mr); this.finish(ml, mr, L, R, at); this.frame += BLOCK;
  }
  finish(ml, mr, L, R, at) {
    const { sr, hp, hpk, dl, dr, gs, look, ceiling, qv, qt } = this, cap = look + 2; let p = 0; for (let i = 0; i < BLOCK; i++) { p += ml[i] * ml[i] + mr[i] * mr[i]; } p /= BLOCK * 2;
    this.env += (p - this.env) * (p > this.env ? 0.09 : 0.011); const over = 10 * Math.log10(this.env + 1e-12) + 19, want = over > 0 ? dB(-over * 0.42) : 1; const g1 = this.glue + (want - this.glue) * 0.2, dg = (g1 - this.glue) / BLOCK; let g = this.glue; const m1 = this.master + (this.wantMaster - this.master) * 0.06, dm = (m1 - this.master) / BLOCK; let m = this.master;
    for (let i = 0; i < BLOCK; i++) {
      let x = ml[i] * g * m, y = mr[i] * g * m; g += dg; m += dm;
      let t = x - hp[0] + hpk * hp[1]; hp[0] = x; hp[1] = t; x = t; t = y - hp[2] + hpk * hp[3]; hp[2] = y; hp[3] = t; y = t;
      // Peak limiter: the smallest gain any sample in the window needs, averaged over the same window, so it is already down when the peak arrives.
      const a = Math.max(Math.abs(x), Math.abs(y)), need = a > ceiling ? ceiling / a : 1; this.t++;
      while (this.qn && qv[(this.qh + this.qn - 1) % cap] >= need) this.qn--; const tail = (this.qh + this.qn) % cap; qv[tail] = need; qt[tail] = this.t; this.qn++; if (qt[this.qh] < this.t - look) { this.qh = (this.qh + 1) % cap; this.qn--; }
      const low = qv[this.qh], rel = (this.lim ?? 1), held = low < rel ? low : rel + (low - rel) * 0.00035; this.lim = held; this.gsum += held - gs[this.gi]; gs[this.gi] = held; if (++this.gi >= look) this.gi = 0; const q = this.gsum / look, j = this.di;
      L[at + i] = dl[j] * q; R[at + i] = dr[j] * q; dl[j] = x; dr[j] = y; if (++this.di >= look) this.di = 0;
    }
    this.glue = g1; this.master = m1;
  }
  brightness(hz) { return hz >= 16000 ? 1 : pole(hz, this.sr); }
  tag(name) { return this.voices.filter((v) => v.on && v.tag === name); }
}
