// The runner who finds its own way, in the browser or Node: the network of
// src/ghostline/heist/team/recall.py with its memory, one night at a time, from
// the file that export.py writes. It gets the row of senses (sense.js) and which
// buttons do something now, nothing else:
//
//   const net = new Recall(file);  net.clear();                 // a new night: nothing is remembered
//   each tenth of a second:  const [move, pace, act] = net.step(obs, mask);
//
// step() presses the likeliest buttons, or draws them when given a source of chance.
import { exp, tanh } from '../curves.js';
import { read } from '../policy.js';
import { ACTION_SIZES, MASK_SIZE } from './hands.js';
import { SENSES, SENSE_SIZE, STRIDE, senseSlot } from './sense.js';

const PATCH = 64, PAGES = 160, TIES = 12, MOVES = ACTION_SIZES[0], NO = -1e9, HALF = Math.SQRT1_2;
const COS = [1, HALF, 0, -HALF, -1, -HALF, 0, HALF], SIN = [0, HALF, 1, HALF, 0, -HALF, -1, -HALF]; // the eight ways to walk
const PAIRS = [['dx', 'dy'], ['velocity x', 'velocity y'], ['looking cos', 'looking sin'], ['direction cos', 'direction sin'], ['flying cos', 'flying sin']];
const FIELDS = ['things', 'people', 'cameras', 'sounds', 'doors', 'hides', 'gadgets', 'darts', 'arms', 'clouds', 'puddles'], BANDS = [0, 90, 200, 400, 1e9];
const part = (name) => SENSES.find((l) => l.name === name), sigmoid = (x) => 1 / (1 + exp(-x));
const swish = (x) => { for (let i = 0; i < x.length; i++) x[i] *= sigmoid(x[i]); return x; };
/** What the senses are called, so that a network is never fed the numbers of another game. */
export const LAYOUT = SENSES.map((l) => `${l.name} ${l.rows}: ${l.columns.join(', ')}`);

const PAGE = (() => { // what is worth writing down: what stands still
  const all = []; for (const f of ['things', 'doors', 'hides', 'gadgets', 'arms', 'sight']) { const p = part(f); for (let i = 0; i < p.rows * p.cols; i++) all.push(p.at + i); }
  for (let r = 0; r < part('walls').rows; r++) all.push(senseSlot('walls', 'free distance to walk', r));
  part('night').columns.forEach((c, i) => { if (c.startsWith('standing in a room') || c.startsWith('keys in my pocket')) all.push(part('night').at + i); }); return Uint16Array.from(all);
})();
const TELLING = (() => { const all = []; for (let r = 0; r < part('things').rows; r++) for (const k of ['is key', 'is vault', 'is exit']) all.push(senseSlot('things', k, r)); for (let r = 0; r < part('doors').rows; r++) all.push(senseSlot('doors', 'has a keyhole', r)); return Uint16Array.from(all); })();
const STEPS = senseSlot('self', 'steps taken x'), OWN = ['velocity x', 'steps taken x', 'facing cos'].map((c) => senseSlot('self', c));

// Weights turned round, so that a sense that is 0, as most are, costs nothing.
class Linear {
  constructor(w, bias) { [this.b, this.a] = w.shape; const v = read(w), { a, b } = this; this.w = new Float32Array(a * b); for (let i = 0; i < b; i++) for (let j = 0; j < a; j++) this.w[j * b + i] = v[i * a + j]; this.bias = bias ? read(bias) : new Float32Array(b); this.out = new Float32Array(b); }
  add(x, at, n, from, out) { const { b, w } = this; for (let j = 0; j < n; j++) { const v = x[at + j]; if (v === 0) continue; const r = (from + j) * b; for (let k = 0; k < b; k++) out[k] += v * w[r + k]; } return out; }
  // several rows of numbers one after another, as if they were one
  run(...parts) { const { out } = this; out.set(this.bias); let from = 0; for (const x of parts) { this.add(x, 0, x.length, from, out); from += x.length; } return out; }
}
class Level {
  constructor(w, bias) { this.w = read(w); this.bias = read(bias); }
  run(x) { const n = x.length; let m = 0, s = 0; for (let i = 0; i < n; i++) m += x[i]; m /= n; for (let i = 0; i < n; i++) s += (x[i] - m) * (x[i] - m); s = Math.sqrt(s / n + 1e-5); for (let i = 0; i < n; i++) x[i] = ((x[i] - m) / s) * this.w[i] + this.bias[i]; return x; }
}

// A close look at everybody in sight, one by one: the same senses, with what lies near magnified.
class Close {
  constructor(L) { this.who = L('close.who'); this.turned = L('close.turned'); this.next = L('close.next'); this.out = L('close.out'); this.f = part('people'); const c = (n) => this.f.columns.indexOf(n); this.pairs = PAIRS.filter(([a]) => c(a) >= 0).map((p) => p.map(c)); this.soon = c('seconds until the blow'); this.me = part('hands').at + part('hands').cols; this.ahead = new Float32Array(this.turned.a); }
  meet(obs) { // what is the same whichever way it walks
    const { f, me } = this; this.people = []; for (let r = 0; r < f.rows; r++) { const at = f.at + r * f.cols; if (!obs[at]) continue; const [a, b] = this.pairs[0], x = obs[at + a], y = obs[at + b], far = Math.sqrt(x * x + y * y), k = 8 / Math.max(1, far * 2), soon = obs[at + this.soon];
      this.people.push({ at, x: x * k, y: y * k, plain: Float32Array.from(this.who.run(obs.subarray(at, at + f.cols), obs.subarray(0, me), [far, Math.min(4, far * 8), Math.min(4, soon * 4), Math.min(4, soon * 10)])) }); }
  }
  run(obs, c, s) { // for one way to walk
    const n = this.next.b, both = new Float32Array(2 * n).fill(-1, n), { ahead } = this;
    for (const p of this.people) {
      const turn = (x, y, k) => { ahead[k] = x * c + y * s; ahead[k + 1] = y * c - x * s; }; this.pairs.forEach(([a, b], q) => turn(obs[p.at + a], obs[p.at + b], 2 * q)); turn(p.x, p.y, 2 * this.pairs.length);
      const h = this.turned.run(ahead); for (let i = 0; i < h.length; i++) h[i] += p.plain[i]; const e = swish(this.next.run(swish(h))); for (let i = 0; i < n; i++) { both[i] += e[i] / 2; if (e[i] > both[n + i]) both[n + i] = e[i]; }
    }
    return this.out.run(both);
  }
}

export class Recall {
  constructor(file, random = null) {
    if (file.ghostline !== 'heist-runner') throw new Error('this is not a trained runner');
    if (file.senses.length !== LAYOUT.length || file.senses.some((l, i) => l !== LAYOUT[i])) throw new Error('this runner was trained on other senses');
    if (file.actions.some((n, i) => n !== ACTION_SIZES[i])) throw new Error('this runner was trained with other buttons');
    this.random = random; this.meta = file; const t = file.tensors, L = (n) => new Linear(t[`${n}.weight`], t[`${n}.bias`]), N = (n) => new Level(t[`${n}.weight`], t[`${n}.bias`]), { heads, counts, page, mood } = file.shape;
    this.H = heads; this.N = heads + counts; this.V = page / 2; this.K = 16;
    this.look = [L('look.0'), N('look.1'), L('look.3'), N('look.4')]; this.gruX = new Linear(t['gru.weight_ih_l0'], t['gru.bias_ih_l0']); this.gruH = new Linear(t['gru.weight_hh_l0'], t['gru.bias_hh_l0']);
    this.note = [L('write.0'), L('write.2'), N('write.3')]; this.asks = [L('asks.0'), L('asks.1')]; this.keys = [L('keys.0'), L('keys.1')]; this.says = [L('says.0'), L('says.1')]; this.mix = [L('mix.0'), N('mix.1')]; this.act = L('act');
    this.first = L('eight.first'); this.also = L('eight.also'); this.second = L('eight.second'); this.level = N('eight.level'); this.turned = FIELDS.map((_, i) => L(`eight.turned.${i}`)); this.plain = FIELDS.map((_, i) => L(`eight.plain.${i}`)); this.each = this.plain[0].b;
    this.close = t['close.out.weight'] ? new Close(L) : null; // a runner from before it looked closely at people has none
    this.go = L('step'); this.then = L('then'); this.stay = read(t.keep);
    this.fields = FIELDS.map((f) => { const p = part(f); return { ...p, pairs: PAIRS.filter(([a]) => p.columns.includes(a)).map(([a, b]) => [p.columns.indexOf(a), p.columns.indexOf(b)]) }; });
    this.mood = new Float32Array(mood); this.before = new Float32Array(MASK_SIZE); this.found = [0, 1].map(() => new Float32Array(heads * (this.V + TIES) + counts * (1 + TIES))); this.where = [0, 1].map(() => new Float32Array(this.N * TIES));
    this.ways = Array.from({ length: 8 }, () => new Float32Array(this.second.b)); this.probs = ACTION_SIZES.map((n) => new Float32Array(n)); this.lies = new Float32Array(PAGES * TIES); this.clear();
  }
  // A new night: everything is forgotten.
  clear() { this.mood.fill(0); this.before.fill(0); this.x = this.y = 0; this.clock = -1; this.score = -1; this.pages = []; this.now = null; this.hx = this.hy = 0; return this; }

  // ------------------------------------------------------------ the notebook
  // Count the steps, and write up the patch of floor just left.
  sense(obs) {
    this.clock++; this.x = Math.fround(this.x + obs[STEPS] * STRIDE); this.y = Math.fround(this.y + obs[STEPS + 1] * STRIDE); const px = Math.floor(this.x / PATCH), py = Math.floor(this.y / PATCH);
    if (this.score < 0) { this.hx = px; this.hy = py; } else if (px !== this.hx || py !== this.hy) { this.file(); this.hx = px; this.hy = py; this.score = -1; }
    let n = 0; for (const k of TELLING) n += obs[k]; if (n < this.score) return; this.score = n; this.now = { x: this.x, y: this.y, t: this.clock, raw: Float32Array.from(PAGE, (k) => obs[k]) };
  }
  file() { // over the old page of this patch, else into an empty place, else over the oldest
    const { pages, hx, hy, now } = this; let at = pages.findIndex((p) => p.px === hx && p.py === hy); const visits = at < 0 ? 1 : pages[at].visits + 1;
    if (at < 0) { at = pages.length; if (at >= PAGES) { at = 0; for (let i = 1; i < PAGES; i++) if (pages[i].t < pages[at].t) at = i; } }
    const [a, b, level] = this.note, words = level.run(b.run(swish(a.run(now.raw)))); pages[at] = { px: hx, py: hy, x: now.x, y: now.y, t: now.t, visits, keys: this.keys.map((k) => Float32Array.from(k.run(words))), says: this.says.map((k) => Float32Array.from(k.run(words))) };
  }
  // Where every page lies: seen from here, how long ago, how often stood on.
  ties() {
    const { pages, lies } = this; pages.forEach((p, i) => {
      const x = p.x - this.x, y = p.y - this.y, age = Math.max(0, this.clock - p.t), d = Math.sqrt(x * x + y * y + 1), near = exp(-d / 90);
      lies.set([x / 440, y / 440, x / d, y / d, near, exp(-d / 250), d / 1000, (near * x) / 64, (near * y) / 64, exp(-age / 60), exp(-age / 600), p.visits / 4], i * TIES);
    });
  }
  leaf(hop, ask) {
    const { pages, lies, H, N, V, K } = this, found = this.found[hop].fill(0), where = this.where[hop].fill(0), n = pages.length, size = K + TIES + 1, fit = new Float32Array(n);
    for (let h = 0; h < N; h++) {
      const q = h * size; let top = 0, sum = 0;
      for (let p = 0; p < n; p++) { const { keys } = pages[p]; let s = 0; for (let k = 0; k < K; k++) s += ask[q + k] * keys[hop][h * K + k]; s /= 4; for (let k = 0; k < TIES; k++) s += ask[q + K + k] * lies[p * TIES + k]; fit[p] = s + ask[q + K + TIES]; if (fit[p] > top) top = fit[p]; }
      if (h < H) { sum = exp(-top); for (let p = 0; p < n; p++) sum += fit[p] = exp(fit[p] - top); for (let p = 0; p < n; p++) fit[p] /= sum; } else for (let p = 0; p < n; p++) fit[p] = sigmoid(fit[p]) / 8; // one empty page is always there
      let all = 0; for (let p = 0; p < n; p++) { const w = fit[p]; all += w; for (let k = 0; k < TIES; k++) where[h * TIES + k] += w * lies[p * TIES + k]; if (h < H) { const says = pages[p].says[hop]; for (let k = 0; k < V; k++) found[h * V + k] += w * says[h * V + k]; } }
      if (h >= H) found[H * V + N * TIES + h - H] = all;
    }
    found.set(where, H * V); return found;
  }

  // ------------------------------------------------------------ thinking
  recur(x) {
    const { mood } = this, m = mood.length, a = this.gruX.run(x, this.before), b = this.gruH.run(mood);
    for (let i = 0; i < m; i++) { const r = sigmoid(a[i] + b[i]), z = sigmoid(a[m + i] + b[m + i]), n = tanh(a[2 * m + i] + r * b[2 * m + i]); mood[i] = (1 - z) * n + z * mood[i]; } return mood;
  }
  // The same yardstick for each of the eight ways, turned so that this way is always "ahead".
  eight(obs, z) {
    const { before, pages, lies, where, first, each, close } = this, walls = part('walls'), sight = part('sight').at, danger = part('danger').at, blows = part('blows').at, also = this.also.run(z), n = walls.rows, x = new Float32Array(first.a), ahead = new Float32Array(10), of = this.fields.map((f, i) => { // what does not turn is worked out once
      const rows = []; for (let r = 0; r < f.rows; r++) rows.push(obs[f.at + r * f.cols] ? Float32Array.from(this.plain[i].run(obs.subarray(f.at + r * f.cols, f.at + (r + 1) * f.cols))) : null); return rows; });
    close?.meet(obs);
    for (let w = 0; w < 8; w++) {
      const c = COS[w], s = SIN[w], turn = (a, b, k) => { x[k] = a * c + b * s; x[k + 1] = b * c - a * s; }; let k = 0; x.fill(0);
      for (let j = -4; j <= 4; j++) { const r = walls.at + ((w * (n / 8) + j + n) % n) * walls.cols; for (let q = 0; q < walls.cols; q++) x[k++] = obs[r + q]; } for (let j = -4; j <= 4; j++) x[k++] = obs[sight + ((w * (n / 8) + j + n) % n)];
      x[k++] = obs[danger + 1 + w]; x[k++] = obs[blows + 1 + w]; for (const at of OWN) { turn(obs[at], obs[at + 1], k); k += 2; } for (let j = 0; j < 8; j++) x[k++] = before[1 + ((w + j) % 8)];
      this.fields.forEach((f, i) => { of[i].forEach((plain, r) => { if (!plain) return; const at = f.at + r * f.cols, there = obs[at]; f.pairs.forEach(([a, b], q) => { const u = obs[at + a], v = obs[at + b]; ahead[2 * q] = u * c + v * s; ahead[2 * q + 1] = v * c - u * s; }); const o = this.turned[i].out.set(plain) || this.turned[i].add(ahead, 0, 2 * f.pairs.length, 0, this.turned[i].out); for (let j = 0; j < each; j++) x[k + j] += o[j] * sigmoid(o[j]) * there; }); k += each; });
      for (const at of where) for (let h = 0; h < this.N; h++) for (const q of [0, 2, 7]) { turn(at[h * TIES + q], at[h * TIES + q + 1], k); k += 2; }
      for (let p = 0; p < pages.length; p++) { // how much of the notebook lies that way, near and far, lately and long ago
        const o = p * TIES, cos = lies[o + 2] * c + lies[o + 3] * s, d = lies[o + 6] * 1000; let band = 0; while (band < 3 && d >= BANDS[band + 1]) band++;
        for (let q = 0; q < 2; q++) { const near = exp((q ? 20 : 4) * (cos - 1)) / 4, at = k + q * 12 + band * 3; x[at] += near; x[at + 1] += near * lies[o + 9]; x[at + 2] += near * lies[o + 11]; }
      }
      const a = first.run(x), near = close?.run(obs, c, s); for (let i = 0; i < a.length; i++) a[i] += also[i] + (near ? near[i] : 0); this.ways[w].set(swish(this.level.run(this.second.run(swish(a)))));
    }
    return this.ways;
  }
  // Chances of every button in one group, and the one pressed.
  press(g, logits, at, can) {
    const p = this.probs[g], n = p.length; let top = NO, sum = 0, best = 0; for (let i = 0; i < n; i++) if (can[at + i] && logits[i] > top) { top = logits[i]; best = i; } for (let i = 0; i < n; i++) sum += p[i] = can[at + i] ? exp(logits[i] - top) : 0; for (let i = 0; i < n; i++) p[i] /= sum;
    if (!this.random) return best; let u = this.random(); for (let i = 0; i < n; i++) { u -= p[i]; if (u < 0) return i; } return best;
  }
  step(obs, can) {
    this.sense(obs); this.ties(); const [l1, n1, l2, n2] = this.look, x = swish(n2.run(l2.run(swish(n1.run(l1.run(obs)))))), h = this.recur(x), one = this.leaf(0, this.asks[0].run(x, h)), two = this.leaf(1, this.asks[1].run(x, h, one)), [mix, level] = this.mix, z = swish(level.run(mix.run(x, h, one, two)));
    const { before, stay } = this, ways = this.eight(obs, z), all = this.act.run(z), chosen = []; let at = 0; ACTION_SIZES.forEach((n, g) => { for (let i = 0; i < n; i++) all[at + i] += before[at + i] * stay[g]; at += n; });
    const go = this.go; for (let m = 1; m < MOVES; m++) all[m] += go.run(ways[m - 1])[0]; const move = this.press(0, all, 0, can); chosen.push(move); const then = this.then.out; if (move) this.then.run(ways[move - 1]); else then.set(this.then.bias);
    at = MOVES; for (let g = 1; g < ACTION_SIZES.length; g++) { const part = all.subarray(at, at + ACTION_SIZES[g]); for (let i = 0; i < part.length; i++) part[i] += then[at - MOVES + i]; chosen.push(this.press(g, part, at, can)); at += part.length; }
    before.fill(0); at = 0; ACTION_SIZES.forEach((n, g) => { before[at + chosen[g]] = 1; at += n; }); return chosen;
  }
}
