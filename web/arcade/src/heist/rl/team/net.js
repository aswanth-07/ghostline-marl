// A trained team in the browser or Node: the small network that
// src/ghostline/heist/team/export.py writes, on the same numbers a guard is shown.
// Everybody shares it, but every guard has a memory of their own for the night,
// which hangs on them in know.js and so is kept and put back with everything else.
// It scores the choices on offer and takes the best one, or draws one when given
// a source of chance.
import { exp, tanh } from '../curves.js';
import { read } from '../policy.js';
import { CTX, ROW, ROWS } from './mind.js';
import { CTX_NAMES, ROW_NAMES } from './observe.js';

const KEYS = ['moment', 'more', 'choice', 'both', 'mix', 'score', 'heard', 'kept', 'tell'], sigmoid = (x) => 1 / (1 + exp(-x));
const same = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

export class TeamNet {
  constructor(file, random = null) {
    if (file.ghostline !== 'heist-team') throw new Error('this is not a trained team');
    if (!same(file.ctx, CTX_NAMES) || !same(file.row, ROW_NAMES)) throw new Error('this team was trained on another set of numbers');
    this.random = random; this.meta = file; this.scores = new Float32Array(ROWS); this.odds = new Float64Array(ROWS); this.net = {};
    KEYS.forEach((k, i) => { const w = file.layers[2 * i]; if (!w) return; const [a, b] = w.shape; this.net[k] = { a, b, w: read(w), bias: read(file.layers[2 * i + 1]), out: new Float32Array(b) }; });
  }
  // One question later: what is remembered now, from the moment and what this guard did last. (A gated recurrent unit.)
  remember(ctx, at, mind) {
    const { heard, kept } = this.net, m = kept.a, h = mind?.h || new Float32Array(m), next = new Float32Array(m), a = heard.out, b = kept.out;
    a.set(heard.bias); this._add(heard, ctx, at * CTX, CTX, 0, a); if (mind) this._add(heard, mind.last, 0, ROW, CTX, a); b.set(kept.bias); this._add(kept, h, 0, m, 0, b);
    for (let k = 0; k < m; k++) { const r = sigmoid(a[k] + b[k]), z = sigmoid(a[m + k] + b[m + k]), n = tanh(a[2 * m + k] + r * b[2 * m + k]); next[k] = (1 - z) * n + z * h[k]; }
    return next;
  }
  _add({ b, w }, x, at, n, from, out) { for (let j = 0; j < n; j++) { const v = x[at + j]; if (v === 0) continue; const r = (from + j) * b; for (let k = 0; k < b; k++) out[k] += v * w[r + k]; } }
  _run(l, x, at, out, relu) { const { a, b, w } = l; for (let j = 0; j < a; j++) { const v = x[at + j]; if (v === 0) continue; const r = j * b; for (let k = 0; k < b; k++) out[k] += v * w[r + k]; } if (relu) for (let k = 0; k < b; k++) if (out[k] < 0) out[k] = 0; }
  // What each choice looks like. What a guard is doing already (2 in the mask) is no choice: it adds to carrying on.
  score(ctx, rows, mask, at = 0, h = null) {
    const { scores } = this, { moment, more, choice, both, mix, score, tell } = this.net; moment.out.set(moment.bias); this._run(moment, ctx, at * CTX, moment.out, true); more.out.set(more.bias); if (h) { for (let k = 0; k < more.b; k++) more.out[k] += tell.bias[k]; this._add(tell, h, 0, h.length, 0, more.out); } this._run(more, moment.out, 0, more.out, true);
    both.out.set(both.bias); this._run(both, more.out, 0, both.out, false);
    for (let i = 0; i < ROWS; i++) {
      scores[i] = -Infinity; if (!mask[at * ROWS + i]) continue;
      for (let k = 0; k < choice.b; k++) choice.out[k] = choice.bias[k] + both.out[k]; this._run(choice, rows, (at * ROWS + i) * ROW, choice.out, true);
      mix.out.set(mix.bias); this._run(mix, choice.out, 0, mix.out, true); let s = i === 0 ? this.meta.habit + score.bias[0] : 0; for (let k = 0; k < mix.b; k++) s += mix.out[k] * score.w[k]; scores[i] = s;
    }
    return scores;
  }
  choose(ctx, rows, mask, team, id) {
    const head = team?.know.byId[id], h = this.net.heard ? this.remember(ctx, 0, head?.mind) : null, s = this.score(ctx, rows, mask, 0, h), row = this._pick(s, mask);
    if (head && h) head.mind = { h, last: rows.slice(row * ROW, (row + 1) * ROW) }; return row;
  }
  _pick(s, mask) {
    let top = -Infinity; for (let i = 0; i < ROWS; i++) if (mask[i] && s[i] > top) top = s[i];
    const { odds } = this; let best = 0, sum = 0; odds[0] = 0; for (let i = 0; i < ROWS; i++) { if (i) odds[i] = 0; if (mask[i]) odds[mask[i] === 2 ? 0 : i] += exp(s[i] - top); }
    for (let i = 0; i < ROWS; i++) { sum += odds[i]; if (odds[i] > odds[best]) best = i; } if (!this.random) return best;
    let u = this.random() * sum; for (let i = 0; i < ROWS; i++) if (odds[i]) { u -= odds[i]; if (u < 0) return i; } return best;
  }
}
