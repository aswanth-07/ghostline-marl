// People, heard rather than understood. A small throat (a glottal pulse through
// four moving resonances, with breath, hums and stops) murmurs syllables that
// belong to no language. Tone carries the meaning: a question climbs, a shout
// jumps, a shrug falls. Nothing here is modelled on a real voice.
import { TAU, clamp, lerp, mtof, smooth, swell } from './dsp.js';

// [F1, F2, F3] of the open sounds, and where the lips and tongue start from for each stop or glide.
const V = { a: [720, 1150, 2450], e: [510, 1800, 2500], i: [310, 2200, 2900], o: [500, 880, 2400], u: [330, 950, 2250], A: [620, 1200, 2400], x: [480, 1420, 2450], m: [260, 1050, 2200] };
const FROM = { b: [220, 800, 2200], d: [240, 1750, 2650], g: [230, 1900, 2300], m: [260, 950, 2150], n: [260, 1500, 2500], l: [330, 1150, 2650], w: [300, 640, 2200], j: [270, 2150, 2950], h: null, s: [300, 1700, 2600], r: [340, 1100, 1650], '': null };
const VOICES = { // pitch Hz, throat length, breath, tilt (bigger is duller), rasp, speed
  low: [98, 0.96, 0.05, 0.62, 0.05, 1], mid: [122, 1, 0.06, 0.55, 0.03, 1.08], gruff: [88, 0.93, 0.09, 0.5, 0.16, 0.92], high: [196, 1.15, 0.08, 0.55, 0.02, 1.1], warm: [172, 1.12, 0.1, 0.66, 0.02, 1], boss: [108, 0.98, 0.04, 0.42, 0.05, 0.94],
};
export const VOICE_NAMES = Object.keys(VOICES);

// parts: [{ c: onset, v: vowel, to: gliding to, d: seconds, f: pitch factor (or [from, to]), g: level, h: breathiness 0..1, gap }]
function speak(c, at, who, parts, { effort = 0.45, close = 0, end = 0.05 } = {}) {
  const [f0, len, breath, tilt, rasp] = VOICES[who], { sr, rand: r } = c, total = parts.reduce((t, p) => t + p.d + (p.gap || 0), 0) + end, N = Math.min(c.length - Math.round(at * sr), Math.ceil(total * sr)), STEP = 32, K = Math.ceil(N / STEP) + 2;
  const F = [0, 1, 2].map(() => new Float32Array(K)), P = new Float32Array(K), A = new Float32Array(K), H = new Float32Array(K), S = new Float32Array(K), Q = new Float32Array(K); let t0 = 0, last = V.x;
  for (const p of parts) {
    const v = V[p.v] || V.x, w = V[p.to] || v, from = FROM[p.c || ''], stop = 'bdg'.includes(p.c) && p.c, nasal = p.c === 'm' || p.c === 'n', onset = stop ? 0.045 : nasal ? 0.06 : p.c === 's' ? 0.085 : p.c === 'h' ? 0.05 : 0.02; t0 += p.gap || 0; const [fa, fb] = Array.isArray(p.f) ? p.f : [p.f ?? 1, p.f ?? 1], g = p.g ?? 1;
    for (let k = Math.floor((t0 * sr) / STEP); k < K && (k * STEP) / sr < t0 + p.d + (p === parts[parts.length - 1] ? end : 0); k++) {
      const t = (k * STEP) / sr - t0, u = clamp(t / p.d), open = smooth((t - onset * 0.5) / 0.055), glide = smooth((u - 0.35) / 0.65);
      for (let i = 0; i < 3; i++) { const target = lerp(v[i], w[i], glide); F[i][k] = (from ? lerp(from[i], target, open) : lerp(last[i], target, smooth(t / 0.05))) * len * (i === 0 ? 1 - close * 0.35 : 1); }
      P[k] = lerp(fa, fb, smooth(u)); Q[k] = nasal && t < onset || p.v === 'm' ? 1 : 0; const tail = smooth((p.d - t) / Math.min(0.07, p.d * 0.4)), dip = stop ? smooth((t - onset * 0.7) / 0.018) : p.c === 's' ? smooth((t - onset * 0.7) / 0.03) : nasal ? 0.5 + 0.5 * open : p.c === 'h' ? smooth((t - 0.03) / 0.05) : 0.35 + 0.65 * smooth(t / 0.03);
      const joined = parts.indexOf(p) < parts.length - 1 ? Math.max(tail, 0.3) : smooth((p.d + end - t) / (0.07 + end)); A[k] = g * dip * joined * (1 - (p.h || 0) * 0.85); H[k] = g * (breath + (p.h || 0) * 0.9 + (p.c === 'h' && t < 0.08 ? 0.8 : 0)) * joined * (p.c === 'h' || dip > 0.2 ? 1 : 0); S[k] = (p.c === 's' ? 0.3 * swell(0.025, 0.035, 0.04)(t) : stop && t > onset * 0.55 && t < onset * 0.55 + 0.012 ? 0.35 : 0) * g;
    }
    t0 += p.d; last = w;
  }
  // Source and resonances.
  const res = [0, 1, 2, 3, 4, 5].map(() => ({ y1: 0, y2: 0, a: 0, b: 0, c: 0 })), tune = (q, f, bw) => { const R = -Math.exp((-TAU * bw) / sr), B = 2 * Math.exp((-Math.PI * bw) / sr) * Math.cos((TAU * Math.min(f, sr * 0.45)) / sr); q.c = R; q.b = B; q.a = 1 - B - R; };
  let p = 0, tl = 0, shim = 1, jit = 0, drift = 0, nz = 0, sz = 0, sz2 = 0; const oq = 0.72 - effort * 0.24, dull = clamp(1 - tilt + effort * 0.55, 0.12, 0.95), seed = r() * 9;
  c.paint(at, N / sr, 0, (t, i) => {
    const k = (i / STEP) | 0, u = (i % STEP) / STEP, k1 = Math.min(K - 1, k + 1), mix = (x) => x[k] + (x[k1] - x[k]) * u;
    if (i % STEP === 0) { const n = Q[k], bw = 1 + H[k] * 0.7; tune(res[0], F[0][k] || 480, (62 + n * 60) * bw); tune(res[1], F[1][k] || 1400, (85 + n * 220) * bw); tune(res[2], F[2][k] || 2450, (130 + n * 260) * bw); tune(res[3], 3450 * len, 230); tune(res[4], 4500 * len, 320); tune(res[5], 5700 * len, 480); }
    drift += (r.s() - drift) * 0.0004; const hz = f0 * mix(P) * (1 + 0.012 * Math.sin(t * 31 + seed) + jit + drift * 0.9); p += hz / sr; if (p >= 1) { p -= 1; shim = 1 + r.s() * rasp * 1.4; jit = r.s() * (0.006 + rasp * 0.12); }
    let s = p < oq ? Math.sin((Math.PI * p) / oq) ** 2 * (p / oq) : 0; s = s * 2.6 - 0.62; // flow; its slope is what the mouth hears
    const d = s - tl; tl += d * dull; const wind = r.s(); nz += (wind - nz) * 0.6; let x = d * 3.2 * mix(A) * shim + nz * 0.16 * mix(H) * (0.5 + 0.5 * (p < oq ? 1 : 0.35)); for (const q of res) { const y = q.a * x + q.b * q.y1 + q.c * q.y2; q.y2 = q.y1; q.y1 = y; x = y; }
    sz += (wind - sz) * 0.75; sz2 += (sz - sz2) * 0.3; return x + (sz - sz2) * mix(S) * 0.5;
  });
  c.high(f0 * 0.8, 0.6);
  return at + total;
}

const VOW = ['a', 'e', 'o', 'u', 'A', 'x', 'x', 'i'], CON = ['b', 'd', 'g', 'm', 'n', 'l', 'w', 'j', 'h', 's', 'r', '', ''];
function murmur(r, n, who, { from = 1.1, to = 0.86, lift = 0, speed = 1, close = 0 } = {}) {
  const out = [], rate = VOICES[who][5] * speed; let c = '', v = '';
  for (let i = 0; i < n; i++) {
    const u = n > 1 ? i / (n - 1) : 1; let k = r.pick(CON), w = close && r() < close ? 'x' : r.pick(VOW); if (k === c) k = r.pick(CON); if (w === v) w = r.pick(VOW); c = k; v = w; const stress = i === 0 || r() < 0.34, base = lerp(from, to, u) * r.vary(1, 0.05) * (stress ? 1.1 : 0.98);
    out.push({ c: k, v: w, to: r() < 0.25 ? r.pick(VOW) : undefined, d: ((stress ? 0.19 : 0.12) * r.vary(1, 0.2)) / rate, f: i === n - 1 && lift ? [base, base * (1 + lift)] : [base * 1.03, base * 0.97], g: (stress ? 1 : 0.72) * (1 - u * 0.2), gap: i && r() < 0.1 ? 0.09 : 0 });
  }
  out[n - 1].d *= 1.5; return out;
}

const R = {}, HALF = { half: true };
const def = (name, seconds, loud, variants, make, o = {}) => { for (const who of VOICE_NAMES) R[`vox/${who}/${name}`] = { seconds, loud, variants, make: (c, v, key) => make(c, who, v, key), ...HALF, ...o }; };

def('chat', 2, -23, 7, (c, w, v) => { speak(c, 0.01, w, murmur(c.rand, 4 + (v % 4), w), { effort: 0.4 }); });
def('ask', 1.2, -23, 4, (c, w, v) => { speak(c, 0.01, w, murmur(c.rand, 2 + (v % 3), w, { from: 1.02, to: 1.14, lift: 0.42 }), { effort: 0.42 }); });
def('hm', 0.62, -23, 3, (c, w, v) => { speak(c, 0.01, w, [{ c: 'h', v: v === 1 ? 'x' : 'm', d: 0.3 + 0.05 * v, f: [0.95, 1.5] }], { effort: 0.3 }); });
def('mumble', 1.7, -25, 4, (c, w, v) => { speak(c, 0.01, w, murmur(c.rand, 4 + (v % 3), w, { from: 0.98, to: 0.76, speed: 1.05, close: 0.7 }), { effort: 0.22, close: 0.8 }); });
def('shout', 0.8, -14, 3, (c, w, v) => { const r = c.rand; speak(c, 0.005, w, v === 1 ? [{ c: 'h', v: 'a', to: 'e', d: 0.36, f: [1.95, 1.5] }] : [{ c: r.pick(['b', 'd', 'g']), v: 'o', d: 0.12, f: [1.5, 1.8] }, { c: 'l', v: 'a', to: v ? 'o' : 'A', d: 0.32, f: [2.05, 1.5], g: 1.1 }], { effort: 1 }); c.drive(1.7); }, { peak: 0.9 });
def('order', 1.4, -18, 4, (c, w, v) => { speak(c, 0.005, w, murmur(c.rand, 3 + (v % 3), w, { from: 1.55, to: 1.2, speed: 1.12 }), { effort: 0.85 }); c.drive(1.4); });
def('sigh', 1.1, -27, 2, (c, w) => { speak(c, 0.01, w, [{ c: 'h', v: 'A', to: 'u', d: 0.8, f: [1.12, 0.7], h: 0.62 }], { effort: 0.12, end: 0.12 }); });
def('laugh', 1.2, -22, 3, (c, w, v) => { const n = 4 + v; speak(c, 0.01, w, Array.from({ length: n }, (_, i) => ({ c: 'h', v: v === 1 ? 'e' : 'A', d: 0.13 + 0.008 * i, f: [1.5 - i * 0.09, 1.34 - i * 0.09], g: 1 - i * 0.12, h: 0.2 })), { effort: 0.5 }); });
def('gasp', 0.6, -21, 2, (c, w, v) => { speak(c, 0.005, w, [{ c: 'h', v: 'x', to: 'a', d: 0.24, f: [1.7, 2.1], h: 0.96, g: 1.2 }, { c: '', v: 'a', d: 0.16 + v * 0.06, f: [2.1, 1.7], h: 0.35, gap: 0.03 }], { effort: 0.6 }); });
def('yawn', 2, -25, 1, (c, w) => { speak(c, 0.01, w, [{ c: 'h', v: 'x', to: 'a', d: 0.75, f: [0.95, 1.5], h: 0.6 }, { c: '', v: 'a', to: 'o', d: 0.65, f: [1.5, 0.85], h: 0.35 }, { c: '', v: 'u', d: 0.25, f: [0.85, 0.7], h: 0.6 }], { effort: 0.25, end: 0.15 }); });
def('snore', 2.2, -29, 2, (c, w, v) => { speak(c, 0.01, w, [{ c: 'g', v: 'A', to: 'o', d: 0.8 + 0.1 * v, f: [0.52, 0.62], h: 0.78 }, { c: 'h', v: 'u', d: 0.75, f: [0.7, 0.6], h: 0.96, gap: 0.22, g: 0.55 }], { effort: 0.12, end: 0.12 }); });
def('whee', 1.4, -20, 1, (c, w) => { speak(c, 0.01, w, [{ c: 'w', v: 'i', d: 1.15, f: [2.3, 0.95], h: 0.2 }], { effort: 0.55, end: 0.4 }); });
def('cough', 0.7, -23, 2, (c, w) => { speak(c, 0.005, w, [{ c: 'g', v: 'A', d: 0.13, f: [1.2, 0.9], h: 0.72 }, { c: 'g', v: 'x', d: 0.14, f: [1.1, 0.8], h: 0.75, gap: 0.12, g: 0.8 }], { effort: 0.7 }); });
def('ow', 0.6, -19, 2, (c, w, v) => { speak(c, 0.005, w, [{ c: v ? 'g' : '', v: 'A', to: 'u', d: 0.3, f: [1.6, 0.9], h: 0.3 }], { effort: 0.7 }); });
// A tune hummed on the job, in the key of the building's own music: the ghost motif, bent a different way each time.
const TUNES = [[[0, 2], [3, 1], [-2, 1], [5, 2], [2, 3]], [[7, 1], [5, 1], [3, 2], [2, 1], [3, 1], [0, 3]], [[0, 1], [3, 1], [5, 1], [7, 2], [5, 1], [2, 3]]];
def('hum', 5, -28, 3, (c, w, v, key) => { const f = VOICES[w][0]; let base = key; while (mtof(base) < f * 0.92) base += 12; const q = 0.31 + v * 0.03; speak(c, 0.02, w, TUNES[v].map(([n, d], i) => { const m = mtof(base + n) / f; return { c: i % 2 ? 'm' : '', v: 'm', to: 'm', d: d * q, f: [m * (i ? 0.985 : 0.93), m], g: 0.8 + 0.2 * (i % 2), gap: i === 3 ? 0.08 : 0 }; }), { effort: 0.25, end: 0.2 }); }, { tonal: true });
R.whistle = { seconds: 5.2, loud: -28, variants: 3, tonal: true, half: true, make: (c, v, key) => { let base = key + 36; const q = 0.3 + 0.03 * v; let t = 0.02, was = null; for (const [n, d] of TUNES[(v + 1) % 3]) { const f = mtof(base + n), g = was || f * 0.94, len = d * q; c.tone(t, len + 0.05, { freq: (s) => lerp(g, f, smooth(s / 0.07)) * (1 + 0.007 * smooth((s - 0.12) / 0.2) * Math.sin(s * 34)), amp: swell(0.03, len - 0.04, 0.06, 0.4), phase: 0 }); c.noise(t, len, { band: [f * 0.92, f * 1.1], amp: swell(0.04, len - 0.09, 0.05, 0.16), q: 3 }); was = f; t += len + 0.015; } } };
// The same murmurs squeezed through a belt radio.
R['radio/talk'] = { seconds: 1.5, loud: -23, variants: 6, half: true, make: (c, v) => { const w = VOICE_NAMES[v % 6]; speak(c, 0.05, w, murmur(c.rand, 4 + (v % 3), w, { from: 1.15, to: 0.95, speed: 1.15 }), { effort: 0.6 }); c.high(480, 0.8).high(420, 0.7).low(2600, 0.9).drive(4); c.noise(0, 1.45, { band: [700, 3000], amp: swell(0.01, 1.3, 0.1, 0.035) }); } };

export const VOICE = R;
