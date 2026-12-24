// Sample-level synthesis: everything the game plays starts as numbers computed
// here. No WebAudio, no DOM, no clock, no unseeded dice: the same seed gives the
// same samples in a browser worker and in Node, so a clip can be measured.

export const TAU = Math.PI * 2;
// A volume slider: 0.8 plays things as they were mixed, 1 is 4 dB more, 0 is silence.
export const taper = (v) => (v / 0.8) ** 2;
export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dB = (v) => 10 ** (v / 20);
export const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
export const smooth = (t) => { const x = clamp(t); return x * x * (3 - 2 * x); };

export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
// Small fast stream: r() in 0..1, r.s() in -1..1, r.range(lo, hi), r.pick(list), r.vary(v, amount).
export function random(seed) {
  let a = (seed ^ 0x9e3779b9) >>> 0 || 1;
  const r = () => { a ^= a << 13; a >>>= 0; a ^= a >>> 17; a ^= a << 5; a >>>= 0; return a / 4294967296; };
  for (let i = 0; i < 6; i++) r();
  r.s = () => r() * 2 - 1;
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.pick = (list) => list[Math.floor(r() * list.length)];
  r.vary = (v, k) => v * (1 + (r() * 2 - 1) * k);
  return r;
}

// Envelopes are functions of seconds. `hit`: attack then an exponential fall that is 60 dB down after d.
export const hit = (a, d, g = 1) => (t) => (t < 0 ? 0 : t < a ? (g * t) / a : g * Math.exp((-6.9 * (t - a)) / d));
export const swell = (a, hold, r, g = 1) => (t) => g * (t < a ? smooth(t / a) : t < a + hold ? 1 : 1 - smooth((t - a - hold) / r));

// Topology-preserving state variable filter: safe to sweep while it rings.
export class Svf {
  constructor(sr) { this.sr = sr; this.a = 0; this.b = 0; this.low = 0; this.band = 0; this.high = 0; this.set(1000, 0.7); }
  set(f, q = 0.7) {
    const g = Math.tan((Math.PI * clamp(f, 10, this.sr * 0.46)) / this.sr);
    this.k = 1 / q; this.g = g; this.h = 1 / (1 + g * (g + this.k));
  }
  run(x) {
    const hp = (x - this.a * (this.g + this.k) - this.b) * this.h, bp = hp * this.g + this.a, lp = bp * this.g + this.b;
    this.a = hp * this.g + bp; this.b = bp * this.g + lp;
    this.low = lp; this.band = bp; this.high = hp;
    return lp;
  }
}

const num = (v) => (typeof v === 'function' ? v : () => v);
function blep(p, d) {
  if (p < d) { const x = p / d; return x + x - x * x - 1; }
  if (p > 1 - d) { const x = (p - 1) / d; return x * x + x + x + 1; }
  return 0;
}

// A clip being painted. Every layer adds into it at a time in seconds.
export class Clip {
  constructor(sr, seconds, rand, stereo = false) {
    this.sr = sr; this.rand = rand; this.length = Math.ceil(seconds * sr);
    this.L = new Float32Array(this.length); this.R = stereo ? new Float32Array(this.length) : null;
  }
  pan(p = 0) { const a = (clamp(p, -1, 1) + 1) * Math.PI * 0.25; return this.R ? [Math.cos(a) * 1.414, Math.sin(a) * 1.414] : [1, 0]; }
  // Paint fn(t, i) for dur seconds from `at`.
  paint(at, dur, pan, fn) {
    const { L, R, sr } = this, [gl, gr] = this.pan(pan), s = Math.max(0, Math.round(at * sr)), n = Math.min(this.length - s, Math.ceil(dur * sr)), d = 1 / sr;
    if (R) for (let i = 0; i < n; i++) { const v = fn(i * d, i); L[s + i] += v * gl; R[s + i] += v * gr; }
    else for (let i = 0; i < n; i++) L[s + i] += fn(i * d, i);
    return this;
  }
  // Struck body: damped modes [hz, level, t60] driven by a contact pulse (shorter = harder) and a puff of noise.
  modal(at, modes, { gain = 1, contact = 0.001, noise = 0, grain = 0.004, pan = 0 } = {}) {
    const { sr, rand } = this, pulse = Math.max(2, Math.round(contact * sr)), puff = noise ? Math.round(grain * 6 * sr) : 0, m = Math.max(pulse, puff), e = new Float32Array(m);
    let sum = 0; for (let i = 0; i < pulse; i++) sum += Math.sin((Math.PI * (i + 0.5)) / pulse);
    for (let i = 0; i < pulse; i++) e[i] = Math.sin((Math.PI * (i + 0.5)) / pulse) / sum;
    const ng = noise / Math.sqrt(grain * sr); for (let i = 0; i < puff; i++) e[i] += rand.s() * ng * Math.exp(-i / (grain * sr));
    for (const [f, g, t60, p] of modes) {
      if (f > sr * 0.45) continue;
      const w = (TAU * f) / sr, r = Math.exp(-6.9 / (t60 * sr)), c = 2 * r * Math.cos(w), d = r * r, b = Math.sin(w) * g * gain; let y1 = 0, y2 = 0;
      this.paint(at, t60 * 1.35 + m / sr, p === undefined ? pan : p, (t, i) => { const y = (i < m ? e[i] * b : 0) + c * y1 - d * y2; y2 = y1; y1 = y; return y; });
    }
    return this;
  }
  // Band of noise. band = [lo, hi] in Hz or a function of time returning it.
  noise(at, dur, { band = [200, 4000], amp = 1, q = 0.7, pan = 0 } = {}) {
    const hp = new Svf(this.sr), lp = new Svf(this.sr), moving = typeof band === 'function', a = num(amp), { rand } = this;
    if (!moving) { hp.set(band[0], q); lp.set(band[1], q); }
    return this.paint(at, dur, pan, (t, i) => {
      if (moving && (i & 31) === 0) { const [lo, hi] = band(t); hp.set(lo, q); lp.set(hi, q); }
      hp.run(rand.s()); return lp.run(hp.high) * a(t);
    });
  }
  // Scattered tiny knocks: cloth, grit, coins, rain, crackle. rate per second (or a function of t).
  grains(at, dur, { rate = 200, band = [1500, 7000], decay = [0.001, 0.004], amp = 1, pan = 0, spread = 0 } = {}) {
    const { rand } = this, r = num(rate), a = num(amp); let t = 0;
    while (t < dur) {
      t += -Math.log(1 - rand() * 0.9999) / Math.max(0.5, r(t)); if (t >= dur) break;
      const f = band[0] * (band[1] / band[0]) ** rand(), d = rand.range(decay[0], decay[1]), g = a(t) * (0.25 + 0.75 * rand() ** 2);
      if (g > 1e-4) this.modal(at + t, [[f, g, d * 6.9]], { contact: 0.6 / f, pan: pan + spread * rand.s() });
    }
    return this;
  }
  // Oscillator with movable pitch, level and filter. voices detunes copies by `detune` cents.
  tone(at, dur, { freq = 440, type = 'sine', amp = 1, lp = 0, q = 0.7, voices = 1, detune = 8, fm = 0, ratio = 1, pan = 0, width = 0, phase = null } = {}) {
    const { sr, rand } = this, f = num(freq), a = num(amp), cut = lp ? num(lp) : null, index = fm ? num(fm) : null;
    for (let v = 0; v < voices; v++) {
      const u = voices > 1 ? (v / (voices - 1)) * 2 - 1 : 0, k = 2 ** ((u * detune) / 1200), flt = new Svf(sr);
      let p = phase === null ? rand() : phase, m = 0, hz = f(0) * k, tri = 0;
      this.paint(at, dur, pan + u * width, (t, i) => {
        if ((i & 7) === 0) hz = f(t) * k; if (cut && (i & 31) === 0) flt.set(cut(t), q);
        const d = hz / sr; let y;
        if (type === 'sine') { if (index) { m += d * ratio; if (m > 1) m -= 1; y = Math.sin(TAU * p + index(t) * Math.sin(TAU * m)); } else y = Math.sin(TAU * p); }
        else if (type === 'saw') y = 2 * p - 1 - blep(p, d);
        else { const s = p + 0.5 >= 1 ? p - 0.5 : p + 0.5; y = (p < 0.5 ? 1 : -1) + blep(p, d) - blep(s, d); if (type === 'tri') { tri = tri * 0.9995 + y * d * 4; y = tri; } }
        p += d; if (p >= 1) p -= 1;
        if (cut) y = flt.run(y);
        return (y * a(t)) / Math.sqrt(voices);
      });
    }
    return this;
  }
  // Falling sine: the weight under a hit.
  thump(at, f0, f1, dur, gain = 1, pan = 0) {
    let p = 0; const { sr } = this;
    return this.paint(at, dur, pan, (t) => { p += (f1 + (f0 - f1) * Math.exp((-9 * t) / dur)) / sr; return Math.sin(TAU * p) * gain * Math.min(1, t / 0.0015) * Math.exp((-6 * t) / dur) * Math.min(1, (dur - t) / 0.01); });
  }
  // Plucked string: a short noise loop that dulls as it circulates.
  pluck(at, dur, { freq = 110, bright = 0.5, decay = 2, gain = 1, pick = 0.2, pan = 0 } = {}) {
    const { sr, rand } = this, total = sr / freq - (1 - bright) / 2, size = Math.floor(total - 0.1), frac = total - size, n = size - 1;
    const buf = new Float32Array(n + 1), skip = Math.max(1, Math.round(n * pick)); let s = 0;
    for (let i = 0; i <= n; i++) { s += (rand.s() - s) * (0.12 + bright * 0.75); buf[i] = s; }
    const comb = buf.slice(); for (let i = 0; i <= n; i++) buf[i] = comb[i] - comb[(i + skip) % (n + 1)];
    let mean = 0; for (let i = 0; i <= n; i++) mean += buf[i]; mean /= n + 1; let peak = 1e-6; for (let i = 0; i <= n; i++) { buf[i] -= mean; peak = Math.max(peak, Math.abs(buf[i])); }
    const g = gain / peak, loss = 10 ** (-3 / (freq * decay)), ap = (1 - frac) / (1 + frac); let w = 0, last = 0, x1 = 0, y1 = 0;
    return this.paint(at, dur, pan, (t) => {
      const x = buf[w], avg = (x * (1 + bright) + last * (1 - bright)) * 0.5; last = x;
      const y = ap * avg + x1 - ap * y1; x1 = avg; y1 = y; buf[w] = y * loss; if (++w > n) w = 0;
      return x * g * Math.min(1, (dur - t) / 0.03);
    });
  }
  // Rubbing: irregular stick and slip pulses ringing a body. Creaks, groans, squeaks.
  rub(at, dur, { rate = 60, rough = 0.2, amp = 1, modes = [[400, 1, 0.03]], contact = 0.0006, pan = 0 } = {}) {
    const { rand } = this, r = num(rate), a = num(amp); let t = 0;
    while (t < dur) { const g = a(t); if (g > 1e-4) this.modal(at + t, modes.map(([f, l, d]) => [rand.vary(f, 0.004), l, d]), { gain: g * rand.range(1 - rough, 1), contact, pan }); t += rand.vary(1 / Math.max(1, r(t)), rough); }
    return this;
  }
  each(fn) { for (const ch of [this.L, this.R]) if (ch) fn(ch); return this; }
  low(f, q = 0.7) { return this.each((x) => { const s = new Svf(this.sr); s.set(f, q); for (let i = 0; i < x.length; i++) x[i] = s.run(x[i]); }); }
  high(f, q = 0.7) { return this.each((x) => { const s = new Svf(this.sr); s.set(f, q); for (let i = 0; i < x.length; i++) { s.run(x[i]); x[i] = s.high; } }); }
  bell(f, gainDb, q = 1) { const k = dB(gainDb) - 1; return this.each((x) => { const s = new Svf(this.sr); s.set(f, q); for (let i = 0; i < x.length; i++) { s.run(x[i]); x[i] += s.band * s.k * k; } }); }
  // Soft saturation; also what makes a low thud readable on laptop speakers.
  drive(k) { const n = 1 / Math.tanh(k); return this.each((x) => { let p = 1e-6; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); for (let i = 0; i < x.length; i++) x[i] = Math.tanh((x[i] / p) * k) * n * p; }); }
  mul(fn) { const f = num(fn); return this.each((x) => { for (let i = 0; i < x.length; i++) x[i] *= f(i / this.sr); }); }
  // Turn the tail into a seamless loop: the last `fade` seconds are folded over the start.
  loop(fade) {
    const f = Math.round(fade * this.sr), n = this.length - f;
    const fold = (x) => { for (let i = 0; i < f; i++) { const u = i / f; x[i] = x[i] * Math.sqrt(u) + x[n + i] * Math.sqrt(1 - u); } return x.slice(0, n); };
    this.L = fold(this.L); if (this.R) this.R = fold(this.R); this.length = n; this.looped = true;
    return this;
  }
  // Drop the silence after the last thing heard.
  trim() { if (this.looped) return this; let n = this.length, top = 0; for (const x of [this.L, this.R]) if (x) for (let i = 0; i < x.length; i++) top = Math.max(top, Math.abs(x[i])); const quiet = top * 0.0008; while (n > 64 && Math.abs(this.L[n - 1]) < quiet && (!this.R || Math.abs(this.R[n - 1]) < quiet)) n--; if (n < this.length - 200) { this.L = this.L.slice(0, n); if (this.R) this.R = this.R.slice(0, n); this.length = n; } return this; }
  // Loudest 40 ms, weighted roughly the way ears weigh it, set to `target` dBFS; peaks held under `peak`.
  fit(target = -20, peak = 0.9) {
    const { sr } = this, win = Math.round(sr * 0.04), hop = win >> 1; let best = 1e-9, top = 1e-9;
    const chans = this.R ? [this.L, this.R] : [this.L], sums = new Float64Array(Math.ceil(this.length / hop) + 2);
    for (const x of chans) {
      const hp = new Svf(sr), sh = new Svf(sr); hp.set(130, 0.6); sh.set(1700, 0.7);
      for (let i = 0; i < x.length; i++) { const v = x[i]; if (v > top) top = v; else if (-v > top) top = -v; hp.run(v); sh.run(hp.high); const w = hp.high + sh.high * 0.55; sums[(i / hop) | 0] += w * w; }
    }
    for (let i = 0; i + 1 < sums.length; i++) best = Math.max(best, (sums[i] + sums[i + 1]) / win / chans.length);
    const g = Math.min(dB(target) / Math.sqrt(best), peak / top);
    return this.mul(g);
  }
  // Remove DC, soften both ends so nothing clicks.
  seal(fadeOut = 0.012, fadeIn = 0.0004) {
    if (this.looped) return this;
    const { sr } = this, a = Math.max(1, Math.round(fadeIn * sr)), z = Math.min(this.length, Math.round(fadeOut * sr));
    return this.each((x) => {
      let y = 0, p = 0; const r = 1 - (TAU * 18) / sr;
      for (let i = 0; i < x.length; i++) { const v = x[i]; y = v - p + r * y; p = v; x[i] = y; }
      for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a; for (let i = 0; i < z; i++) x[x.length - 1 - i] *= smooth(i / z);
    });
  }
}
