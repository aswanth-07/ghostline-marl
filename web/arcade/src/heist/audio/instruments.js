// The orchestra: one note per clip, "name@midi", drawn every few semitones and
// bent to fit in between. Struck and plucked things ring out; `held` things loop
// and are released by the player (score.js). Each building owns a small band.
import { TAU, hit, mtof, smooth, swell } from './dsp.js';
import { mallet } from './signals.js';

const R = {};
// tuned: gap = semitones between drawn notes. Drums have no pitch and several takes.
const note = (name, gap, seconds, loud, make, o = {}) => { R[name] = { seconds, loud, variants: 1, half: true, gap, make: (c, v, m) => make(c, mtof(m), m, v), ...o }; };
const held = (name, gap, seconds, loud, make, o = {}) => note(name, gap, seconds + 0.7, loud, (c, f, m) => { make(c, seconds + 0.7, f, m); c.loop(0.7); }, { held: true, ...o });
const drum = (name, variants, seconds, loud, make, o = {}) => { R[name] = { seconds, loud, variants, make: (c, v) => make(c, v, c.rand), ...o }; };
const vib = (rate, depth, wait = 0) => (t) => 1 + depth * Math.min(1, Math.max(0, t - wait) * 3) * Math.sin(TAU * rate * t);
const close = (lo, hi, d) => (t) => lo + (hi - lo) * Math.exp(-t / d); // a filter shutting

// ---- low
note('upright', 3, 1.7, -19, (c, f) => { c.pluck(0.003, 1.65, { freq: f, bright: 0.38, decay: 1.5, gain: 0.8, pick: 0.17 }); c.modal(0.003, [[96, 0.16, 0.16], [204, 0.1, 0.1], [410, 0.05, 0.05]], { contact: 0.003, noise: 0.3 }); c.noise(0.001, 0.03, { band: [700, 2600], amp: hit(0.0006, 0.02, 0.1) }); c.low(2600); c.drive(1.5); });
note('synbass', 3, 0.9, -19, (c, f) => { c.tone(0, 0.88, { type: 'saw', freq: f, voices: 2, detune: 7, lp: close(170, 1700, 0.09), q: 1.6, amp: hit(0.004, 1.5, 0.5) }); c.tone(0, 0.88, { type: 'square', freq: f, lp: close(300, 2600, 0.07), q: 1.2, amp: hit(0.004, 1.1, 0.24) }); c.drive(2); });
note('marimba', 3, 1.4, -20, (c, f, m) => { mallet(c, 0.003, m, { gain: 0.8, t60: 1.2 }); c.thump(0.002, f * 1.02, f, 0.3, 0.3); c.noise(0, 0.02, { band: [300, 1500], amp: hit(0.001, 0.014, 0.1) }); });
note('subpulse', 3, 1.6, -20, (c, f) => { c.tone(0, 1.55, { freq: (t) => f * (1 + 0.5 * Math.exp(-t * 60)), amp: hit(0.012, 1.7, 0.6), fm: (t) => 1.7 * Math.exp(-t * 4) + 0.3, ratio: 2, phase: 0 }); c.tone(0, 1.2, { freq: f * 3, amp: hit(0.02, 0.8, 0.14), fm: 0.6, ratio: 1 }); c.drive(2.4); });
note('prepiano', 3, 1.5, -18, (c, f) => { c.pluck(0.002, 1.4, { freq: f, bright: 0.72, decay: 1.1, gain: 0.7, pick: 0.09 }); c.modal(0.002, [[f * 2.71, 0.3, 0.16], [f * 5.17, 0.24, 0.1], [1130, 0.1, 0.06]], { contact: 0.0007, noise: 0.4 }); for (let i = 1; i < 6; i++) c.modal(0.002 + i * 0.031, [[1900 + i * 130, 0.1 / i, 0.03]], { contact: 0.0004 }); c.drive(2); });
note('fmbass', 3, 0.8, -19, (c, f) => { c.tone(0, 0.78, { freq: f, amp: hit(0.003, 1.3, 0.6), fm: (t) => 4.2 * Math.exp(-t * 9) + 0.9, ratio: 1, phase: 0 }); c.tone(0, 0.78, { type: 'square', freq: f, lp: close(260, 2600, 0.07), q: 2.4, amp: hit(0.003, 1.1, 0.3) }); c.drive(1.9); });

// ---- keys
note('rhodes', 4, 1.8, -22, (c, f) => { c.tone(0, 1.75, { freq: f, amp: hit(0.004, 2.1, 0.5), fm: (t) => 1.1 * Math.exp(-t * 3.2), ratio: 1, phase: 0 }); c.tone(0, 0.6, { freq: f * 7.02, amp: hit(0.001, 0.5, 0.05), phase: 0 }); c.mul((t) => 1 - 0.12 * Math.sin(TAU * 4.6 * t)); });
note('synpluck', 4, 0.8, -22, (c, f) => { c.tone(0, 0.78, { type: 'saw', freq: f, voices: 3, detune: 9, lp: close(420, 3600, 0.07), q: 1.8, amp: hit(0.002, 0.9, 0.5) }); });
note('kalimba', 4, 1.5, -22, (c, f) => { c.modal(0.002, [[f, 1, 1.5], [f * 5.43, 0.2, 0.22], [f * 11.2, 0.06, 0.09], [f * 2, 0.05, 0.5]], { contact: 0.0011, noise: 0.05, gain: 0.8 }); c.grains(0.004, 0.16, { rate: 120, band: [2600, 6000], decay: [0.0004, 0.001], amp: 0.05 }); });
note('celesta', 4, 1.9, -24, (c, f, m) => { mallet(c, 0.002, m, { gain: 0.6, t60: 1.7, kind: 'glass' }); mallet(c, 0.002, m + 12, { gain: 0.16, t60: 0.8 }); });
note('muted', 4, 0.6, -21, (c, f) => { c.pluck(0.002, 0.5, { freq: f, bright: 0.55, decay: 0.28, gain: 0.7, pick: 0.13 }); c.modal(0.002, [[f * 3.02, 0.2, 0.07], [740, 0.16, 0.03]], { contact: 0.0009, noise: 0.2 }); });
note('blip', 4, 0.45, -23, (c, f) => { c.tone(0, 0.44, { freq: f, amp: hit(0.0015, 0.5, 0.5), fm: (t) => 2.2 * Math.exp(-t * 22), ratio: 3, phase: 0 }); });

// ---- voices that carry the tune
note('fmbell', 4, 2.4, -23, (c, f) => { c.tone(0, 2.35, { freq: f, amp: hit(0.002, 2.8, 0.5), fm: (t) => 1.9 * Math.exp(-t * 2.6), ratio: 1.41, phase: 0 }); c.tone(0, 2.35, { freq: f * 1.003, amp: hit(0.002, 3, 0.3), phase: 0 }); });
note('vibes', 4, 3, -22, (c, f, m) => { mallet(c, 0.002, m, { gain: 0.6, t60: 3.4, kind: 'vibe' }); c.mul((t) => 1 - 0.2 * (0.5 + 0.5 * Math.sin(TAU * 5.1 * t))); });
held('horn', 4, 2.6, -20, (c, d, f) => { const v = vib(5.3, 0.006); c.tone(0, d, { type: 'saw', freq: (t) => f * v(t), voices: 2, detune: 5, lp: 1500, amp: 0.4 }); c.noise(0, d, { band: [900, 3000], amp: 0.012 }); c.bell(1150, 5, 1.5); });
held('lead80', 4, 2.4, -21, (c, d, f) => { const v = vib(5.6, 0.007); c.tone(0, d, { type: 'square', freq: (t) => f * v(t), voices: 2, detune: 9, lp: 2300, q: 1.1, amp: 0.3 }); c.tone(0, d, { type: 'saw', freq: (t) => f * 1.003 * v(t), lp: 2700, amp: 0.2 }); });
held('flute', 4, 2.6, -21, (c, d, f) => { const v = vib(4.7, 0.006); for (const [k, g] of [[1, 0.5], [2, 0.13], [3, 0.05], [4, 0.015]]) c.tone(0, d, { freq: (t) => f * k * v(t), amp: (t) => g * (1 + 0.12 * Math.sin(TAU * 4.7 * t)) }); c.noise(0, d, { band: [f * 0.9, f * 2.4], q: 1.5, amp: 0.07 }); c.noise(0, d, { band: [2200, 6000], amp: 0.012 }); });
held('glass', 4, 3.1, -22, (c, d, f) => { for (const [k, g, r] of [[1, 0.5, 0.31], [1.003, 0.3, 0.47], [2, 0.09, 0.73], [3.01, 0.05, 0.9]]) c.tone(0, d, { freq: f * k, amp: (t) => g * (0.8 + 0.2 * Math.sin(TAU * r * t)) }); c.noise(0, d, { band: [f * 1.8, f * 3.4], q: 1.6, amp: 0.012 }); });
held('cello', 4, 2.6, -20, (c, d, f) => { const v = vib(5, 0.007); c.tone(0, d, { type: 'saw', freq: (t) => f * v(t), voices: 2, detune: 6, lp: 1700, amp: 0.4 }); c.noise(0, d, { band: [500, 3200], amp: 0.025 }); c.bell(300, 4, 1.2); c.bell(900, 4, 1.5); c.drive(1.3); });
held('choir', 4, 3.2, -21, (c, d, f) => { for (let i = 0; i < 4; i++) { const v = vib(4.4 + i * 0.5, 0.005); c.tone(0, d, { type: 'saw', freq: (t) => f * (1 + (i - 1.5) * 0.004) * v(t + i), amp: 0.2, pan: (i - 1.5) * 0.4, lp: 2600 }); } c.each((x) => { const y = x.slice(); x.fill(0); const F = [[430, 1, 0.13], [820, 0.55, 0.12], [2500, 0.1, 0.1]]; for (const [hz, g, w] of F) { const q = 1 / w, a = (TAU * hz) / c.sr, al = Math.sin(a) / (2 * q), b0 = al / (1 + al), a1 = (-2 * Math.cos(a)) / (1 + al), a2 = (1 - al) / (1 + al); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const o = b0 * (y[i] - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = y[i]; y2 = y1; y1 = o; x[i] += o * g; } } }); }, { stereo: true });

// ---- beds of harmony
const pad = (name, loud, make) => held(name, 4, 3.4, loud, make, { stereo: true });
pad('strings', -23, (c, d, f) => { c.tone(0, d, { type: 'saw', freq: f, voices: 5, detune: 13, width: 0.9, lp: 1050, amp: 0.4 }); c.noise(0, d, { band: [900, 2600], amp: 0.008 }); });
pad('analog', -23, (c, d, f) => { c.tone(0, d, { type: 'saw', freq: f, voices: 4, detune: 17, width: 1, lp: (t) => 900 + 260 * Math.sin((TAU * t) / (d - 0.7)), q: 1.1, amp: 0.4 }); c.tone(0, d, { type: 'square', freq: f * 1.002, lp: 700, amp: 0.1 }); });
pad('reeds', -23, (c, d, f) => { for (const [k, g, p] of [[1, 0.35, -0.5], [1.004, 0.35, 0.5], [2, 0.14, 0.2], [3, 0.07, -0.3], [4, 0.04, 0.4]]) c.tone(0, d, { freq: f * k, amp: g, pan: p }); for (const p of [-0.7, 0.7]) c.noise(0, d, { band: [f, f * 3], q: 1.2, amp: 0.05, pan: p }); });
pad('ice', -24, (c, d, f) => { for (const [k, g, p, r] of [[1, 0.35, -0.4, 1], [1.0025, 0.35, 0.4, 2], [2.004, 0.12, 0.7, 3], [3, 0.07, -0.7, 2], [5.02, 0.025, 0.2, 3]]) c.tone(0, d, { freq: f * k, amp: (t) => g * (0.75 + 0.25 * Math.sin((TAU * r * t) / (d - 0.7))), pan: p }); for (const p of [-0.8, 0.8]) c.noise(0, d, { band: [2600, 6000], amp: 0.006, pan: p }); });
pad('brass', -22, (c, d, f) => { c.tone(0, d, { type: 'saw', freq: f, voices: 4, detune: 8, width: 0.8, lp: 620, q: 0.9, amp: 0.45 }); c.tone(0, d, { type: 'saw', freq: f / 2, lp: 380, amp: 0.16 }); });

// ---- tension
note('spic', 4, 0.34, -21, (c, f, m, v) => { c.tone(0, 0.33, { type: 'saw', freq: f, voices: 3, detune: 10, lp: close(700, 2700, 0.07), amp: hit(0.007, 0.36, 0.45) }); c.noise(0, 0.05, { band: [1100, 4200], amp: hit(0.002, 0.03, 0.09) }); }, { variants: 2 });
note('stab', 4, 0.8, -18, (c, f) => { c.tone(0, 0.78, { type: 'saw', freq: f, voices: 4, detune: 12, width: 0.7, lp: close(400, 3300, 0.14), q: 0.9, amp: hit(0.008, 0.8, 0.5) }); c.drive(1.4); }, { stereo: true });
held('tremolo', 4, 2.2, -25, (c, d, f) => { c.tone(0, d, { type: 'saw', freq: (t) => f * (1 + 0.004 * Math.sin(t * 31)), voices: 3, detune: 11, width: 0.8, lp: 2300, amp: (t) => 0.4 * (0.55 + 0.45 * Math.sin(TAU * 11.5 * t)) }); c.high(200); }, { stereo: true });
drum('rise', 1, 1.5, -20, (c) => { c.noise(0, 1.45, { band: (t) => [220 + 900 * (t / 1.45) ** 2, 900 + 5200 * (t / 1.45) ** 2], amp: (t) => 0.5 * (t / 1.45) ** 2.4 * Math.min(1, (1.45 - t) / 0.04) }); }, { stereo: true, half: true });
drum('drop', 1, 1.8, -16, (c) => { c.thump(0.002, 118, 36, 1.5, 1); c.noise(0.002, 0.7, { band: [70, 700], amp: hit(0.002, 0.6, 0.3) }); c.noise(0.002, 0.03, { band: [900, 4000], amp: hit(0.0005, 0.02, 0.3) }); c.drive(1.7); }, { half: true });

// ---- drums. Office: brushes. Neon: machines. Greenhouse: hands. Cryo: ice. Foundry: iron. Core: data.
drum('kick/felt', 2, 0.4, -20, (c, v, r) => { c.thump(0.001, r.range(96, 104), 48, 0.3, 1); c.noise(0, 0.02, { band: [200, 1400], amp: hit(0.001, 0.014, 0.16) }); c.drive(1.4); });
drum('brush/swish', 3, 0.42, -23, (c, v, r) => { c.noise(0, 0.4, { band: (t) => [1300 + 900 * t, 7200], amp: swell(r.range(0.12, 0.18), 0.02, 0.22, 0.4) }); });
drum('brush/tap', 3, 0.26, -20, (c, v, r) => { c.noise(0.001, 0.2, { band: [1200, 7600], amp: hit(0.001, 0.13, 0.5) }); c.modal(0.001, [[r.range(178, 192), 0.6, 0.1], [331, 0.3, 0.06]], { contact: 0.0012 }); });
drum('ride', 5, 1.1, -22, (c, v, r) => { // a crowd of partials, new for every stroke, so that no single one sings on through the song
  const many = []; for (let i = 0; i < 26; i++) { const f = 1900 * 1.066 ** (i + r()); many.push([f, 0.16 * r.range(0.5, 1) * (f < 5200 ? 1 : 0.6), (900 / f) ** 0.5 * r.range(0.7, 1.5)]); }
  c.modal(0.001, many, { contact: 0.0002, noise: 0.25 }); c.noise(0.001, 0.9, { band: [4200, 10500], amp: hit(0.002, 0.5, 0.12) }); c.modal(0.001, [[r.vary(2650, 0.12), 0.3, 0.04]], { contact: 0.0002 }); c.high(1500); });
drum('rim', 2, 0.12, -22, (c) => { c.modal(0.001, [[1720, 0.6, 0.03], [820, 0.5, 0.04], [2900, 0.2, 0.02]], { contact: 0.0004, noise: 0.1 }); });
drum('kick/808', 1, 0.5, -19, (c) => { c.thump(0.001, 190, 47, 0.42, 1); c.noise(0, 0.006, { band: [1200, 5000], amp: hit(0.0003, 0.005, 0.4) }); c.drive(1.9); });
drum('snare/gate', 2, 0.32, -17, (c) => { c.thump(0.001, 260, 176, 0.14, 0.6); c.noise(0.001, 0.26, { band: [900, 6800], amp: (t) => 0.45 * (t < 0.17 ? Math.exp(-t * 4) : Math.exp(-0.68 - (t - 0.17) * 60)) }); c.drive(1.4); });
drum('hat', 3, 0.09, -23, (c, v, r) => { c.noise(0.0005, 0.08, { band: [6200, 11500], amp: hit(0.0005, r.range(0.035, 0.05), 0.5) }); });
drum('hat/open', 1, 0.34, -23, (c) => { c.noise(0.0005, 0.33, { band: [5600, 11000], amp: hit(0.001, 0.32, 0.4) }); });
drum('udu', 3, 0.5, -21, (c, v) => { const f = [92, 118, 150][v]; c.tone(0.001, 0.45, { freq: (t) => f * (1 + 0.35 * Math.exp(-t * 18)), amp: hit(0.003, 0.42, 0.9), phase: 0 }); c.modal(0.001, [[410 + v * 70, 0.2, 0.05]], { contact: 0.0015, noise: 0.1 }); });
drum('bongo', 3, 0.28, -20, (c, v) => { const f = [290, 352, 410][v]; c.modal(0.001, [[f, 0.9, 0.18], [f * 1.59, 0.35, 0.1], [f * 2.3, 0.15, 0.06]], { contact: 0.0012, noise: 0.25 }); });
drum('shaker', 3, 0.14, -23, (c, v, r) => { c.noise(0, 0.13, { band: [3800, 9500], amp: swell(r.range(0.02, 0.035), 0.01, 0.07, 0.4) }); });
drum('frame', 2, 0.7, -21, (c) => { c.thump(0.001, 120, 66, 0.6, 1); c.noise(0.001, 0.2, { band: [180, 1500], amp: hit(0.002, 0.15, 0.25) }); c.drive(1.3); });
drum('kick/deep', 1, 0.8, -21, (c) => { c.thump(0.002, 88, 40, 0.7, 1); c.noise(0, 0.03, { band: [120, 900], amp: hit(0.002, 0.024, 0.25) }); c.drive(1.7); });
drum('chip', 4, 0.3, -23, (c, v, r) => { const f = r.range(2300, 4300); c.modal(0.001, [[f, 0.5, 0.2], [f * 1.63, 0.3, 0.12], [f * 2.41, 0.15, 0.07]], { contact: 0.0002, noise: 0.15 }); });
drum('frost', 3, 0.12, -24, (c, v, r) => { c.grains(0, 0.1, { rate: 700, band: [3500, 9000], decay: [0.0003, 0.0009], amp: hit(0.002, r.range(0.05, 0.09), 0.9) }); });
drum('crack', 2, 0.7, -19, (c, v, r) => { c.modal(0.001, [[r.range(480, 560), 0.6, 0.3], [1240, 0.4, 0.2], [2680, 0.25, 0.12]], { contact: 0.0003, noise: 0.4 }); c.noise(0.001, 0.4, { band: [1500, 7000], amp: hit(0.0006, 0.16, 0.3) }); });
drum('taiko', 2, 0.9, -19, (c, v, r) => { c.thump(0.001, r.range(118, 126), 58, 0.75, 1); c.modal(0.001, [[176, 0.4, 0.26], [262, 0.2, 0.16]], { contact: 0.003 }); c.noise(0, 0.04, { band: [260, 2200], amp: hit(0.001, 0.03, 0.35) }); c.drive(1.6); });
drum('anvil', 3, 1, -23, (c, v, r) => { const k = r.range(0.97, 1.03); c.modal(0.001, [[1030 * k, 0.5, 0.5], [2260 * k, 0.4, 0.45], [3410 * k, 0.3, 0.3], [5120 * k, 0.16, 0.18]], { contact: 0.0003, noise: 0.15 }); });
drum('plate', 2, 0.6, -20, (c) => { c.modal(0.001, [[233, 0.6, 0.22], [377, 0.5, 0.2], [611, 0.4, 0.17], [1140, 0.25, 0.12]], { contact: 0.0008, noise: 0.6 }); c.noise(0.001, 0.25, { band: [500, 4200], amp: hit(0.001, 0.16, 0.25) }); c.drive(1.7); });
drum('valve', 3, 0.16, -25, (c, v, r) => { c.noise(0.0005, 0.15, { band: [2400, 8800], amp: hit(0.003, r.range(0.05, 0.11), 0.5) }); });
drum('kick/tight', 1, 0.3, -19.5, (c) => { c.thump(0.001, 220, 52, 0.26, 1); c.noise(0, 0.004, { band: [2000, 7000], amp: hit(0.0002, 0.004, 0.5) }); c.drive(2.2); });
drum('snare/bit', 3, 0.22, -18, (c, v, r) => { c.noise(0.0005, 0.16, { band: [700 + v * 300, 7800], amp: (t) => 0.5 * Math.exp(-t * 26) * (Math.sin(TAU * (70 + v * 26) * t) > -0.2 ? 1 : 0.15) }); c.tone(0.0005, 0.09, { type: 'square', freq: (t) => 330 * Math.exp(-t * 9), lp: 2600, amp: hit(0.0008, 0.07, 0.3) }); });
drum('tick/bit', 4, 0.05, -23, (c, v, r) => { c.tone(0.0005, 0.04, { type: 'square', freq: r.range(1800, 5200), lp: 9000, amp: hit(0.0003, r.range(0.008, 0.03), 0.4) }); });

export const INSTRUMENTS = R;
