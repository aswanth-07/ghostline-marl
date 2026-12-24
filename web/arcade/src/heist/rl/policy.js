// A trained agent in the browser or Node: the small network that
// src/ghostline/heist/net.py exports, run on the same observation.
import { exp, tanh } from './curves.js';
import { MASK_SIZE } from './env.js';
import { OBS_SIZE } from './observe.js';

const half = (h) => { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; return s * (e === 0 ? f / 16777216 : (1024 + f) * (e < 25 ? 1 / (1 << (25 - e)) : 1 << (e - 25))); };
const SIX = new Uint8Array(128); for (let i = 0; i < 64; i++) SIX['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.charCodeAt(i)] = i;
/** Base64 to bytes, the same in Node, in a page and in a worker. */
function bytes(text) {
  const out = new Uint8Array(Math.floor(text.replace(/=+$/, '').length * 3 / 4)), at = (i) => SIX[text.charCodeAt(i) & 127];
  for (let i = 0, n = 0; n < out.length; i += 4) { const v = (at(i) << 18) | (at(i + 1) << 12) | (at(i + 2) << 6) | at(i + 3); out[n++] = v >> 16; out[n++] = v >> 8; out[n++] = v; }
  return out;
}
// Weights are one signed byte each with a scale for every input, or half precision; biases are half precision.
export function read({ shape: [a, b = 1], f16, i8, scale }) {
  const out = new Float32Array(a * b), d = bytes(i8 || f16); if (!i8) { for (let i = 0; i < out.length; i++) out[i] = half(d[2 * i] | (d[2 * i + 1] << 8)); return out; }
  const by = new DataView(bytes(scale).buffer); for (let i = 0; i < out.length; i++) out[i] = ((d[i] << 24) >> 24) * by.getFloat32(4 * ((i / b) | 0), true); return out;
}

// What a person would never do and practice did not quite unlearn, as a nudge on the choices it is torn between: the urge to leave a hiding place
// grows with every second inside, it is slow to climb straight back into the one it left, and it does not stand pushing at a bare wall. The numbers
// come with the agent's file and net.py does the same sums, so an agent practises with the habits it is watched with.
function habits(h, seen, x) {
  const t = 10 / (1 - Math.min(0.9999, seen[h.inside])) - 10; if (t > h.after) x[h.use] += h.rate * (t - h.after);
  if (seen[h.beside]) x[h.use] -= h.back * seen[h.left];
  if (Math.abs(seen[h.speed]) + Math.abs(seen[h.speed + 1]) > 0.01) return;
  const at = (k) => h.walls + k * h.step, bare = (k) => seen[at(k)] < h.touch && !seen[at(k) + 1]; // k: a quarter turn is 8 rays, and moves 1 to 8 are 4 rays apart
  for (let m = 0; m < 8; m++) if (m & 1 ? bare(4 * m - 4) && bare((4 * m + 4) % 32) : bare(4 * m)) x[m + 1] -= h.wall;
}

export class Policy {
  constructor(file) {
    if (file.ghostline !== 'heist-policy' || file.obs !== OBS_SIZE) throw new Error(`this agent expects ${file.obs} numbers, the game gives ${OBS_SIZE}`);
    this.heads = file.heads; this.meta = file; this.layers = []; this.logits = null;
    for (let i = 0; i < file.layers.length; i += 2) { const [a, b] = file.layers[i].shape; this.layers.push({ a, b, w: read(file.layers[i]), bias: read(file.layers[i + 1]), out: new Float32Array(b) }); }
    this.probs = file.heads.map((n) => new Float32Array(n)); this.obs = new Float32Array(OBS_SIZE); this.mask = new Uint8Array(MASK_SIZE);
  }
  forward(x, mask) {
    const seen = x;
    this.layers.forEach((l, i) => { const { a, b, w, bias, out } = l; out.set(bias); for (let j = 0; j < a; j++) { const v = x[j]; if (v === 0) continue; const row = j * b; for (let k = 0; k < b; k++) out[k] += v * w[row + k]; } if (i < this.layers.length - 1) for (let k = 0; k < b; k++) out[k] = tanh(out[k]); x = out; });
    if (this.meta.habits) habits(this.meta.habits, seen, x);
    let at = 0; for (const p of this.probs) { let top = -Infinity, sum = 0; for (let k = 0; k < p.length; k++) if (mask[at + k] && x[at + k] > top) top = x[at + k]; for (let k = 0; k < p.length; k++) sum += p[k] = mask[at + k] ? exp(x[at + k] - top) : 0; for (let k = 0; k < p.length; k++) p[k] /= sum; at += p.length; }
    return this.probs;
  }
  // [move, pace, act] for a HeistEnv; random is a 0..1 source, or null for the likeliest choice
  act(env, random = null) {
    env.observe(this.obs); env.mask(this.mask);
    return this.forward(this.obs, this.mask).map((p) => { if (!random) { let b = 0; for (let k = 1; k < p.length; k++) if (p[k] > p[b]) b = k; return b; } let u = random(); for (let k = 0; k < p.length; k++) { u -= p[k]; if (u < 0) return k; } return p.length - 1; });
  }
}
