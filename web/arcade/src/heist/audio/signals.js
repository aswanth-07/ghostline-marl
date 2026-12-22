// The stealth language. Each state has its own gesture, register and texture, so
// notice, suspicion, spotted, lost and calm are told apart in a tenth of a second
// and by ear alone. People are warm and wooden, machines are glassy and exact.
// All are tuned to the theme's root (`key`, a MIDI note) so they sit in the music.
import { hit, mtof, smooth, swell } from './dsp.js';

const R = {};
const def = (name, seconds, loud, make, o = {}) => { R[name] = { seconds, loud, make: (c, v, key) => make(c, key, v), variants: 1, tonal: true, ...o }; };

// Mallets: the shared "voice of thought" instrument.
export function mallet(c, at, midi, { gain = 0.4, t60 = 0.9, kind = 'wood', pan = 0 } = {}) {
  const f = mtof(midi), B = { wood: [[1, 1, 1], [3.93, 0.3, 0.32], [9.2, 0.1, 0.12]], vibe: [[1, 1, 1], [1.002, 0.4, 0.9], [4, 0.22, 0.45], [10.1, 0.07, 0.12]], glass: [[1, 1, 1], [2.76, 0.34, 0.6], [5.4, 0.18, 0.36], [8.93, 0.08, 0.2]], bell: [[0.5, 0.35, 1.2], [1, 1, 1], [1.19, 0.4, 0.8], [2, 0.5, 0.6], [2.74, 0.3, 0.45], [4.07, 0.14, 0.3]] }[kind];
  return c.modal(at, B.map(([k, g, d]) => [f * k, g, t60 * d]), { gain, contact: kind === 'wood' ? 0.0009 : 0.0005, noise: kind === 'wood' ? 0.05 : 0.02, pan });
}
// Bowed cluster: strings that lean in rather than stab.
function bow(c, at, dur, notes, { gain = 0.2, attack = 0.05, bright = 1800, close = 500, shiver = 0, glide = 0 } = {}) {
  const w = swell(attack, dur * 0.2, dur * 0.8 - attack);
  notes.forEach((n, i) => c.tone(at, dur, { type: 'saw', freq: (t) => mtof(n + glide * smooth(t / dur)) * (1 + 0.004 * Math.sin(t * 33 + i)), voices: 2, detune: 11, width: 0.5, pan: (i / Math.max(1, notes.length - 1) - 0.5) * 0.8, lp: (t) => close + (bright - close) * Math.exp((-3 * t) / dur) * Math.min(1, t / attack + 0.3), amp: (t) => (gain / Math.sqrt(notes.length)) * w(t) * (1 - shiver * 0.5 * (1 + Math.sin(t * 82 + i * 2))) }));
}
const breath = (c, at, dur, up, g) => c.noise(at, dur, { band: (t) => { const x = t / dur; return up ? [500 + 900 * x, 1600 + 2600 * x] : [1300 - 900 * x, 3800 - 2600 * x]; }, amp: swell(dur * (up ? 0.6 : 0.15), 0, dur * (up ? 0.4 : 0.85), g) });

// "Hm?" Two soft wooden notes leaning up a half step, and a held breath.
def('sig/notice', 0.95, -22, (c, k) => { const m = k + 31; mallet(c, 0.004, m, { gain: 0.5, t60: 0.4 }); mallet(c, 0.15, m + 1, { gain: 0.62, t60: 0.75 }); mallet(c, 0.15, m - 11, { gain: 0.3, t60: 0.9 }); breath(c, 0.02, 0.34, true, 0.05); });
// Growing doubt: the same half step, now three notes and lower, over a bowed drone.
def('sig/wary', 1.3, -21, (c, k) => { const m = k + 12; [[0.004, 19], [0.15, 20], [0.32, 18]].forEach(([t, n], i) => mallet(c, t, m + n, { gain: 0.5 + i * 0.05, t60: 0.7 })); bow(c, 0, 1.25, [m - 5, m + 1], { gain: 0.2, attack: 0.3, bright: 1500, close: 420 }); });
// Spotted. A string snaps, the floor drops, a cluster swells: unmistakable, but its energy sits under 2 kHz.
def('sig/spot', 1.6, -13, (c, k) => {
  c.thump(0.003, 170, 46, 0.55, 1.15); c.pluck(0.003, 0.9, { freq: mtof(k - 5), bright: 0.95, decay: 0.7, gain: 0.6, pick: 0.12 }); c.noise(0.003, 0.05, { band: [700, 4200], amp: hit(0.0005, 0.04, 0.5) });
  bow(c, 0.004, 1.5, [k + 12, k + 13, k + 18, k + 23], { gain: 0.5, attack: 0.018, bright: 3600, close: 420, shiver: 0.35 }); bow(c, 0.05, 1.1, [k + 30, k + 31], { gain: 0.1, attack: 0.03, bright: 4200, close: 1200, shiver: 0.6 }); c.drive(1.5);
}, { stereo: true, peak: 0.95 });
// Lost you: the cluster sags, loses its brightness and lets go of its breath.
def('sig/lost', 1.5, -21, (c, k) => { bow(c, 0, 1.4, [k + 12, k + 18], { gain: 0.36, attack: 0.05, bright: 2300, close: 300, glide: -3 }); breath(c, 0.1, 0.8, false, 0.12); mallet(c, 0.02, k + 30, { gain: 0.26, t60: 0.6 }); mallet(c, 0.28, k + 27, { gain: 0.24, t60: 0.8 }); }, { stereo: true });
// Searching: a hollow double tick, somebody thinking on their feet.
def('sig/search', 0.7, -24, (c, k) => { for (const [t, g] of [[0.004, 0.6], [0.21, 0.42]]) c.modal(t, [[mtof(k + 24), g, 0.07], [mtof(k + 24) * 2.42, g * 0.5, 0.04], [mtof(k + 12), g * 0.6, 0.09]], { contact: 0.0006, noise: 0.1 }); bow(c, 0, 0.6, [k + 6], { gain: 0.1, attack: 0.2, bright: 700, close: 300 }); });
// All clear: the half step resolves downward onto the root, warm and short.
def('sig/calm', 1.7, -24, (c, k) => { [[0.004, 32], [0.16, 31], [0.36, 27], [0.36, 12]].forEach(([t, n], i) => mallet(c, t, k + n, { gain: 0.42 - i * 0.06, t60: 1.2, kind: 'vibe' })); breath(c, 0.05, 0.6, false, 0.03); });
def('sig/near', 0.9, -20, (c, k) => { c.noise(0, 0.4, { band: (t) => { const x = Math.sin(Math.min(1, t / 0.36) * 3.1); return [180 + 700 * x, 700 + 2600 * x]; }, amp: swell(0.14, 0, 0.24, 0.5) }); c.thump(0.36, 76, 44, 0.2, 0.8); c.thump(0.52, 70, 40, 0.24, 0.55); mallet(c, 0.02, k + 25, { gain: 0.08, t60: 0.5, kind: 'glass' }); }, { variants: 2 });

// Machines. Glassy, equal, unhurried: never mistaken for a person.
def('cam/notice', 0.7, -23, (c, k) => { const m = k + 36; c.tone(0, 0.34, { type: 'saw', freq: (t) => 150 + 90 * smooth(t / 0.2), lp: 1300, q: 1.5, amp: swell(0.05, 0.12, 0.16, 0.12) }); for (const [t, n] of [[0.2, 0], [0.32, 7]]) c.tone(t, 0.09, { freq: mtof(m + n), amp: swell(0.004, 0.05, 0.03, 0.14), phase: 0, fm: 0.5, ratio: 2 }); });
def('cam/lock', 0.95, -17, (c, k) => { const m = k + 36; for (let i = 0; i < 4; i++) c.tone(0.002 + i * 0.105, 0.07, { type: 'square', freq: mtof(m + (i % 2 ? 6 : 1)), lp: 3200, amp: swell(0.003, 0.045, 0.02, 0.22), phase: 0 }); c.modal(0.43, [[1900, 0.4, 0.02], [3100, 0.3, 0.015]], { contact: 0.0002, noise: 0.4 }); c.tone(0.43, 0.45, { type: 'square', freq: mtof(m - 11), lp: (t) => 2600 - 3600 * t, amp: hit(0.003, 0.5, 0.2), phase: 0 }); });
def('hack/tick', 0.22, -25, (c, k, v) => { const n = [0, 3, 5, 7, 10, 12, 15, 17, 19][v]; c.tone(0, 0.09, { freq: mtof(k + 24 + n), amp: hit(0.002, 0.09, 0.3), phase: 0, fm: (t) => 1.1 * Math.exp(-t * 60), ratio: 3 }); c.modal(0.001, [[2300 + v * 130, 0.3, 0.014]], { contact: 0.0002, noise: 0.3 }); }, { variants: 9 });
def('hack/done', 1.3, -19, (c, k) => { c.thump(0.003, 160, 70, 0.12, 0.6); c.modal(0.003, [[640, 0.5, 0.09], [1180, 0.4, 0.06], [2300, 0.3, 0.04]], { contact: 0.0004, noise: 0.4 }); [[0.05, 24], [0.12, 31], [0.19, 34], [0.27, 38]].forEach(([t, n]) => mallet(c, t, k + n, { gain: 0.3, t60: 1, kind: 'glass' })); });

// Rewards share the ghost motif: up a third, down to the seventh, up to the fourth, hanging on the second.
def('gain/key', 1.7, -19, (c, k) => { const m = k + 24; for (let i = 0; i < 7; i++) { const f = c.rand.range(3200, 6400); c.modal(0.003 + i * 0.021, [[f, 0.2, 0.16], [f * 1.5, 0.14, 0.1], [f * 2.3, 0.06, 0.07]], { contact: 0.0001 }); } [[0.03, 0], [0.13, 3], [0.23, -2], [0.35, 5], [0.49, 2]].forEach(([t, n], i) => mallet(c, t, m + n, { gain: 0.34 + i * 0.02, t60: i === 4 ? 1.6 : 0.8, kind: 'glass' })); mallet(c, 0.49, m - 12, { gain: 0.24, t60: 1.2, kind: 'vibe' }); });
def('gain/loot', 0.9, -21, (c, k, v) => { const m = k + 24 + [0, 3, 5][v]; [[0.004, 0], [0.07, 7]].forEach(([t, n]) => mallet(c, t, m + n, { gain: 0.34, t60: 0.7, kind: 'glass' })); }, { variants: 3 });
def('gain/exit', 1.8, -18, (c, k) => { [[0.004, 12], [0.14, 19], [0.28, 26], [0.44, 31]].forEach(([t, n], i) => mallet(c, t, k + n, { gain: 0.4, t60: 1.5, kind: i % 2 ? 'glass' : 'vibe' })); c.thump(0.004, 120, 60, 0.3, 0.5); });

// Alarm steps climb by register and weight, not by sheer level.
def('alarm/1', 1.6, -20, (c, k) => { c.thump(0.003, 90, 55, 0.4, 0.8); for (const [t, n] of [[0.004, 13], [0.34, 12]]) mallet(c, t, k + n, { gain: 0.5, t60: 1.2, kind: 'bell' }); });
function horn(c, at, dur, midi, g) { for (const [n, p] of [[0, -0.4], [6, 0.4]]) c.tone(at, dur, { type: 'saw', freq: mtof(midi + n), voices: 3, detune: 13, pan: p, width: 0.3, lp: (t) => 500 + 1900 * smooth(t / 0.09) * Math.exp(-t * 1.4), q: 1.3, amp: swell(0.02, dur * 0.5, dur * 0.45, g) }); }
def('alarm/2', 1.8, -16, (c, k) => { c.thump(0.003, 130, 45, 0.6, 1); horn(c, 0.004, 0.42, k + 7, 0.5); horn(c, 0.5, 0.95, k + 6, 0.55); c.drive(1.4); }, { stereo: true });
def('alarm/3', 2.6, -14, (c, k) => { c.thump(0.003, 150, 38, 0.9, 1.2); for (let i = 0; i < 3; i++) { horn(c, 0.004 + i * 0.62, 0.3, k + 7, 0.5); horn(c, 0.31 + i * 0.62, 0.3, k + 13, 0.45); } c.drive(1.5); }, { stereo: true });
def('alarm/down', 2.2, -23, (c, k) => { [[0.004, 24], [0.2, 19], [0.44, 15], [0.44, 7]].forEach(([t, n]) => mallet(c, t, k + n, { gain: 0.34, t60: 1.8, kind: 'vibe' })); });
def('siren', 5, -24, (c, k) => { c.tone(0, 5, { type: 'tri', freq: (t) => mtof(k + 19 + 5 * smooth(0.5 - 0.5 * Math.cos((t * Math.PI * 2 * 3) / 4.5))), lp: 1500, amp: 0.5, voices: 2, detune: 6, width: 0.6 }); c.loop(0.5); }, { stereo: true });
def('radio/on', 0.2, -25, (c) => { c.modal(0.002, [[1700, 0.4, 0.012]], { contact: 0.0003 }); c.noise(0.002, 0.15, { band: [700, 3300], amp: hit(0.003, 0.14, 0.4) }); }, { variants: 3, tonal: false });
def('radio/off', 0.26, -25, (c, k) => { c.tone(0.004, 0.07, { freq: mtof(k + 40), amp: swell(0.004, 0.04, 0.02, 0.2), phase: 0 }); c.noise(0.07, 0.15, { band: [900, 3600], amp: hit(0.002, 0.12, 0.42) }); });

// Beginnings and endings. Four or five seconds, then quiet.
def('end/start', 2.6, -19, (c, k) => { c.thump(0.003, 80, 40, 0.8, 0.9); [[0.02, 12], [0.02, 19], [0.34, 15], [0.62, 10], [0.96, 17], [1.3, 14]].forEach(([t, n], i) => mallet(c, t, k + n + (i > 1 ? 12 : 0), { gain: 0.3, t60: 1.5, kind: i > 1 ? 'vibe' : 'wood', pan: (i % 2) * 0.5 - 0.25 })); }, { stereo: true });
def('end/escape', 5.2, -14, (c, k) => {
  c.thump(0.003, 110, 41, 0.7, 1); [[0, 0], [0.16, 4], [0.32, -2], [0.5, 5], [0.78, 7], [1.1, 12]].forEach(([t, n], i) => { mallet(c, t + 0.004, k + 24 + n, { gain: 0.34, t60: 1.6, kind: 'glass', pan: i * 0.16 - 0.4 }); mallet(c, t + 0.004, k + 12 + n, { gain: 0.3, t60: 1.6, kind: 'vibe', pan: 0.4 - i * 0.16 }); });
  c.thump(1.1, 98, 44, 1, 1.1); for (const [i, n] of [0, 7, 12, 16, 19, 26].entries()) c.tone(1.1, 4, { type: 'saw', freq: mtof(k + n), voices: 3, detune: 9, width: 0.7, pan: (i / 5 - 0.5) * 0.7, lp: (t) => 500 + 2700 * smooth(t / 0.5) * Math.exp(-0.7 * t), amp: swell(0.05, 0.9, 2.9, 0.16) });
}, { stereo: true, peak: 0.95 });
def('end/caught', 4.2, -16, (c, k) => { c.thump(0.003, 130, 36, 1, 1.2); bow(c, 0.003, 3, [k, k + 6, k + 13], { gain: 0.45, attack: 0.02, bright: 2300, close: 200, glide: -2, shiver: 0.15 }); [[0.5, 14], [0.86, 17], [1.26, 10], [1.7, 13], [2.3, 0]].forEach(([t, n]) => mallet(c, t, k + n, { gain: 0.34, t60: 1.6 })); }, { stereo: true });
def('end/timeout', 3.6, -18, (c, k) => { [0, 0.5, 1].forEach((t, i) => mallet(c, t + 0.004, k + 13 - i, { gain: 0.5, t60: 1.7, kind: 'bell' })); c.thump(1, 100, 38, 1, 1); bow(c, 1, 2.4, [k, k + 1], { gain: 0.3, attack: 0.2, bright: 900, close: 160, glide: -1 }); }, { stereo: true });
def('tick', 0.12, -23, (c, k) => { c.modal(0.002, [[mtof(k + 31), 0.4, 0.05], [mtof(k + 31) * 2.4, 0.2, 0.03]], { contact: 0.0004 }); });

// Interface: small, dry, woody.
def('ui/move', 0.08, -30, (c, k) => mallet(c, 0.001, k + 36, { gain: 0.3, t60: 0.08 }));
def('ui/select', 0.4, -25, (c, k) => { mallet(c, 0.001, k + 31, { gain: 0.3, t60: 0.2 }); mallet(c, 0.05, k + 36, { gain: 0.34, t60: 0.4, kind: 'glass' }); });
def('ui/back', 0.3, -27, (c, k) => { mallet(c, 0.001, k + 31, { gain: 0.3, t60: 0.15 }); mallet(c, 0.05, k + 24, { gain: 0.3, t60: 0.25 }); });

export const SIGNALS = R;
