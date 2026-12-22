// A trained agent in the browser or Node: the small network that
// src/ghostline/heist/net.py exports, run on the same observation.
import { HeistEnv, MASK_SIZE, OBS_SIZE } from './env.js';

const half = (h) => { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; return s * (e === 0 ? f * 2 ** -24 : (1024 + f) * 2 ** (e - 25)); };
function decode(text, size) { const b = typeof Buffer !== 'undefined' ? Buffer.from(text, 'base64') : Uint8Array.from(atob(text), (c) => c.charCodeAt(0)), out = new Float32Array(size); for (let i = 0; i < size; i++) out[i] = half(b[2 * i] | (b[2 * i + 1] << 8)); return out; }

export class Policy {
  constructor(file) {
    if (file.ghostline !== 'heist-policy' || file.obs !== OBS_SIZE) throw new Error(`this agent expects ${file.obs} numbers, the game gives ${OBS_SIZE}`);
    this.heads = file.heads; this.meta = file; this.layers = []; this.logits = null;
    for (let i = 0; i < file.layers.length; i += 2) { const [a, b] = file.layers[i].shape; this.layers.push({ a, b, w: decode(file.layers[i].f16, a * b), bias: decode(file.layers[i + 1].f16, b), out: new Float32Array(b) }); }
    this.probs = file.heads.map((n) => new Float32Array(n)); this.obs = new Float32Array(OBS_SIZE); this.mask = new Uint8Array(MASK_SIZE);
  }
  forward(x, mask) {
    this.layers.forEach((l, i) => { const { a, b, w, bias, out } = l; out.set(bias); for (let j = 0; j < a; j++) { const v = x[j]; if (v === 0) continue; const row = j * b; for (let k = 0; k < b; k++) out[k] += v * w[row + k]; } if (i < this.layers.length - 1) for (let k = 0; k < b; k++) out[k] = Math.tanh(out[k]); x = out; });
    let at = 0; for (const p of this.probs) { let top = -Infinity, sum = 0; for (let k = 0; k < p.length; k++) if (mask[at + k] && x[at + k] > top) top = x[at + k]; for (let k = 0; k < p.length; k++) sum += p[k] = mask[at + k] ? Math.exp(x[at + k] - top) : 0; for (let k = 0; k < p.length; k++) p[k] /= sum; at += p.length; }
    return this.probs;
  }
  // [move, pace, act] for a HeistEnv; random is a 0..1 source, or null for the likeliest choice
  act(env, random = null) {
    env.observe(this.obs); env.mask(this.mask);
    return this.forward(this.obs, this.mask).map((p) => { if (!random) { let b = 0; for (let k = 1; k < p.length; k++) if (p[k] > p[b]) b = k; return b; } let u = random(); for (let k = 0; k < p.length; k++) { u -= p[k]; if (u < 0) return k; } return p.length - 1; });
  }
}
export { HeistEnv };
