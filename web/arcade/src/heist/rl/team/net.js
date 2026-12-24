// A trained team in the browser or Node: the small network that
// src/ghostline/heist/team/export.py writes, on the same numbers a guard is shown.
// Everybody shares it. It scores the choices on offer and takes the best one, or
// draws one when given a source of chance.
import { exp } from '../curves.js';
import { read } from '../policy.js';
import { CTX, ROW, ROWS } from './mind.js';
import { CTX_NAMES, ROW_NAMES } from './observe.js';

const KEYS = ['moment', 'more', 'choice', 'both', 'mix', 'score'];
const same = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

export class TeamNet {
  constructor(file, random = null) {
    if (file.ghostline !== 'heist-team') throw new Error('this is not a trained team');
    if (!same(file.ctx, CTX_NAMES) || !same(file.row, ROW_NAMES)) throw new Error('this team was trained on another set of numbers');
    this.random = random; this.meta = file; this.scores = new Float32Array(ROWS); this.net = {};
    KEYS.forEach((k, i) => { const w = file.layers[2 * i], [a, b] = w.shape; this.net[k] = { a, b, w: read(w), bias: read(file.layers[2 * i + 1]), out: new Float32Array(b) }; });
  }
  _run(l, x, at, out, relu) { const { a, b, w } = l; for (let j = 0; j < a; j++) { const v = x[at + j]; if (v === 0) continue; const r = j * b; for (let k = 0; k < b; k++) out[k] += v * w[r + k]; } if (relu) for (let k = 0; k < b; k++) if (out[k] < 0) out[k] = 0; }
  score(ctx, rows, mask, at = 0) {
    const { scores } = this, { moment, more, choice, both, mix, score } = this.net; moment.out.set(moment.bias); this._run(moment, ctx, at * CTX, moment.out, true); more.out.set(more.bias); this._run(more, moment.out, 0, more.out, true);
    both.out.set(both.bias); this._run(both, more.out, 0, both.out, false);
    for (let i = 0; i < ROWS; i++) {
      scores[i] = -Infinity; if (!mask[at * ROWS + i]) continue;
      for (let k = 0; k < choice.b; k++) choice.out[k] = choice.bias[k] + both.out[k]; this._run(choice, rows, (at * ROWS + i) * ROW, choice.out, true);
      mix.out.set(mix.bias); this._run(mix, choice.out, 0, mix.out, true); let s = i === 0 ? this.meta.habit + score.bias[0] : 0; for (let k = 0; k < mix.b; k++) s += mix.out[k] * score.w[k]; scores[i] = s;
    }
    return scores;
  }
  choose(ctx, rows, mask) {
    const s = this.score(ctx, rows, mask); let best = 0; for (let i = 1; i < ROWS; i++) if (s[i] > s[best]) best = i; if (!this.random) return best;
    let sum = 0; for (let i = 0; i < ROWS; i++) if (mask[i]) sum += exp(s[i] - s[best]); let u = this.random() * sum; for (let i = 0; i < ROWS; i++) if (mask[i]) { u -= exp(s[i] - s[best]); if (u < 0) return i; } return best;
  }
}
