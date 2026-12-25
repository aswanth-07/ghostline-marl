// The agent's own view, drawn from the numbers it is given and nothing else: what
// is not in them stays dark. The shell hands over the list and what each number
// means (opts.senses), so this file never has to know how an agent is built.
import { hex } from '../art/color.js';
import { arrow, icon } from '../art/icons.js';

const { PI, abs, atan2, ceil, cos, exp, floor, hypot, max, min, round, sin, sqrt } = Math;
const TAU = PI * 2, STEPS = 1024, REACH = 470, SIZE = REACH * 2 + 1;
const MINT = '#4ff0b8', GOLD = '#ffd070', RED = '#ff4a5c', BLUE = '#7cb8ff', VIOLET = '#c9a0ff', SOFT = '#8d88bc';
const GOAL = { key: 'key', vault: 'gem', exit: 'door', loot: 'star', marker: 'drop' }, SOUND = { steps: 'steps', voice: 'voice', door: 'door', alarm: 'bolt', other: 'ear' };
// A plain figure for someone who is only remembered.
const FIGURE = '...####...|..######..|..######..|..######..|...####...|.########.|##########|##########|##########|##.####.##|##.####.##|...####...|..##..##..|..##..##..|..##..##..|..##..##..'.split('|');
let turns = null, far = null; // for each spot around the runner: which way, and how far

function tables() {
  if (turns) return; turns = new Uint16Array(SIZE * SIZE); far = new Uint16Array(SIZE * SIZE);
  for (let y = 0, i = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, i++) { const a = atan2(y - REACH, x - REACH); turns[i] = round(((a < 0 ? a + TAU : a) / TAU) * STEPS) & (STEPS - 1); far[i] = min(65535, round(hypot(x - REACH, y - REACH) * 8)); }
}

export class Senses {
  constructor(make) { this.make = make; this.k = 0; this.q = null; this.edge = new Float32Array(STEPS); this.goal = new Float32Array(STEPS); this.kind = new Uint8Array(STEPS); this.t = 0; }
  // Columns by name, looked up once.
  read(layout) {
    if (this.layout === layout) return; this.layout = layout; const F = (this.F = {}); for (const l of layout) { const c = {}; l.columns.forEach((n, i) => { c[n] = i; }); F[l.name] = { at: l.at, rows: l.rows, cols: l.cols, c }; }
  }
  // A runner that is only told of people in plain sight has no column for it: all it knows of are in view now.
  get(field, row, column) { const f = this.F[field]; return !f ? 0 : f.c[column] !== undefined ? this.q.data[f.at + row * f.cols + f.c[column]] : column === 'in view now' ? this.get(field, row, 'present') : 0; }
  // Which of a set of "is ..." columns is on.
  which(field, row, names, pre = 'is') { for (const n of names) if (this.get(field, row, `${pre} ${n}`)) return n; return null; }

  update(q, dt, still) {
    if (q) { this.read(q.layout); this.q = q; } const fresh = !this.k; this.k = max(0, min(1, this.k + (q ? dt * 2.6 : -dt * 5))); if (still) this.k = q ? 1 : 0; this.t += dt; if (!q || !this.k) return; tables();
    // The edge of what it sees: a straight wall stays straight between two feelers
    // when the inverse of the distance is blended; a corner is a clean step.
    const { view } = q, W = this.F.walls, n = W.rows, S = this.F.sight, r = [], kind = [];
    for (let i = 0; i < n; i++) { const walk = this.get('walls', i, 'free distance to walk') * view, s = S ? S.rows / n : 0, look = S ? (Number.isInteger(i * s) ? this.q.data[S.at + i * s] : min(this.q.data[S.at + floor(i * s)], this.q.data[S.at + (ceil(i * s) % S.rows)])) * view : walk; r.push(max(12, walk, this.get('walls', i, 'low furniture') || this.get('walls', i, 'glass') ? look : 0)); kind.push(this.get('walls', i, 'closed door') ? 2 : this.get('walls', i, 'hiding place') ? 3 : this.get('walls', i, 'glass') ? 4 : 1); }
    const jump = fresh || hypot(q.x - (this.x ?? q.x), q.y - (this.y ?? q.y)) > 80, ease = jump || still ? 1 : 1 - exp(-dt * 16); this.x = jump ? q.x : this.x + (q.x - this.x) * ease; this.y = jump ? q.y : this.y + (q.y - this.y) * ease;
    for (let a = 0; a < STEPS; a++) { const u = (a / STEPS) * n, i = floor(u) % n, j = (i + 1) % n, f = u - floor(u), A = r[i], B = r[j], to = max(A, B) / min(A, B) < 1.7 ? 1 / ((1 - f) / A + f / B) : f < 0.5 ? A : B; this.edge[a] = jump ? to : this.edge[a] + (to - this.edge[a]) * ease; this.kind[a] = kind[f < 0.5 ? i : j]; }
  }

  draw(g, marks, sim, items, X, Y, w, h, still) {
    if (!this.k || !this.q) return; const k = this.k, cx = round(this.x) - X, cy = round(this.y) - Y, t = this.t;
    this.dark(g, cx, cy, w, h, k, still ? -99 : (t * 190) % 620); g.globalAlpha = k; const seen = this.known(sim), over = (it) => { g.globalAlpha = k * (it.scarf ? it.show : 1); g.drawImage(it.s.c, it.dx, it.dy); g.globalAlpha = k; };
    for (const it of items) if (it.actor && seen.has(it.actor)) over(it); const stamp = (name, color, x, y, o) => marks.stamp(g, icon(name, color, o), x, y);
    // the way it means to go
    const near = this.get('route', 0, 'next turn distance') * this.q.view, rx = this.get('route', 0, 'next turn cos'), ry = this.get('route', 0, 'next turn sin');
    if (this.get('route', 0, 'on')) { const R = max(54, min(230, near)); for (let d = 52 + (still ? 0 : (t * 26) % 9); d < R; d += 9) { const x = round(cx + rx * d), y = round(cy + ry * d); g.fillStyle = '#120e2a'; g.fillRect(x - 2, y - 2, 5, 5); g.fillStyle = GOLD; g.fillRect(x - 1, y - 1, 3, 3); } }
    this.goals(g, marks, stamp, cx, cy, w, h); this.things(g, cx, cy, stamp); this.steps(g, marks, cx, cy, still); for (const it of items) if (it.scarf) over(it); this.sounds(g, stamp, cx, cy, still); this.people(g, seen, cx, cy, X, Y, still); g.globalAlpha = 1;
  }
  // Night over all it cannot see, a bright line where its sight ends, and a slow ring as it looks again.
  dark(g, cx, cy, w, h, k, ring) {
    if (!this.c || this.c.width !== w || this.c.height !== h) { this.c = this.make(w, h); this.cg = this.c.getContext('2d'); this.im = this.cg.createImageData(w, h); this.d = new Uint32Array(this.im.data.buffer); }
    const { d, edge, kind } = this, open = (k < 1 ? k * k * 620 : 9999) * 8, night = (hex('#070720') & 0xffffff) >>> 0, A = (v) => (round(v * 255 * min(1, k * 2)) << 24) >>> 0, deep = (night | A(0.8)) >>> 0, line = (night | A(0.9)) >>> 0, INK = [0, MINT, GOLD, '#38c890', '#a8e4ff'].map((c) => (c ? ((hex(c) & 0xffffff) | A(0.95)) >>> 0 : 0)), glow = INK.map((c) => ((c & 0xffffff) | A(0.26)) >>> 0), wave = ((hex(MINT) & 0xffffff) | A(0.13)) >>> 0, wash = ((hex(MINT) & 0xffffff) | A(0.035)) >>> 0, at = ring * 8;
    for (let y = 0, i = 0; y < h; y++) {
      const v = y - cy + REACH, scan = y % 3 === 0 ? line : deep; if (v < 0 || v >= SIZE) { d.fill(scan, i, i + w); i += w; continue; }
      for (let x = 0; x < w; x++, i++) { const u = x - cx + REACH; if (u < 0 || u >= SIZE) { d[i] = scan; continue; } const o = v * SIZE + u, f = far[o], a = turns[o], e = min(edge[a] * 8, open); if (f > e + 20) d[i] = scan; else if (f > e + 4) d[i] = INK[kind[a]]; else if (f > e - 44) d[i] = (x + y) & 1 ? glow[kind[a]] : wash; else d[i] = f < at && f > at - 90 && (f > at - 26 || (x + y) & 1) ? wave : wash; }
    }
    this.cg.putImageData(this.im, 0, 0); g.drawImage(this.c, 0, 0);
  }
  // The people it sees right now, matched to the ones standing there.
  known(sim) {
    const out = new Map(), V = this.q.view; for (let i = 0; i < (this.F.people?.rows || 0); i++) { if (!this.get('people', i, 'present') || !this.get('people', i, 'in view now')) continue; const x = this.q.x + this.get('people', i, 'dx') * V, y = this.q.y + this.get('people', i, 'dy') * V; let best = 30, who = null; for (const a of sim.actors || []) { const d = hypot(a.x - x, a.y - y); if (d < best && !out.has(a)) { best = d; who = a; } } if (who) out.set(who, i); } return out;
  }
  goals(g, marks, stamp, cx, cy, w, h) {
    for (let i = (this.F.goals?.rows || 0) - 1; i >= 0; i--) {
      if (!this.get('goals', i, 'present')) continue; const v = min(0.96, this.get('goals', i, 'straight distance')), d = (400 * v) / (1 - v), kind = this.which('goals', i, Object.keys(GOAL)) || 'marker', gx = cx + this.get('goals', i, 'direction cos') * d, gy = cy + this.get('goals', i, 'direction sin') * d, ready = this.get('goals', i, 'available now'), color = ready ? GOLD : SOFT, x = round(max(22, min(w - 22, gx))), y = round(max(30, min(h - 22, gy)));
      if (x !== round(gx) || y !== round(gy)) { const a = atan2(gy - y, gx - x); if (ready) g.drawImage(marks.pic(arrow((round((a / PI) * 8) + 16) % 16, color)), round(x + cos(a) * 9) - 8, round(y + sin(a) * 9) - 13); stamp(GOAL[kind], color, x - cos(a) * 5, y - sin(a) * 5); continue; } g.fillStyle = '#120e2a'; g.fillRect(x - 1, y - 12, 3, 12); g.fillStyle = color; g.fillRect(x, y - 12, 1, 11); stamp(GOAL[kind], color, x, y - 11);
    }
  }
  // Doors, hiding places and things to use: a small lozenge each.
  things(g, cx, cy, stamp) {
    const V = this.q.view, dot = (x, y, color, full) => { x = round(x); y = round(y); g.fillStyle = '#120e2a'; for (let i = -4; i <= 4; i++) g.fillRect(x - (4 - abs(i)), y + i, (4 - abs(i)) * 2 + 1, 1); g.fillStyle = color; for (let i = -3; i <= 3; i++) { const n = 3 - abs(i); if (full) g.fillRect(x - n, y + i, n * 2 + 1, 1); else { g.fillRect(x - n, y + i, 1, 1); g.fillRect(x + n, y + i, 1, 1); } } };
    for (let i = (this.F.things?.rows || 0) - 1; i >= 0; i--) if (this.get('things', i, 'present')) stamp(GOAL[this.which('things', i, Object.keys(GOAL))] || 'drop', this.get('things', i, 'open to me now') ? GOLD : SOFT, cx + this.get('things', i, 'dx') * V, cy + this.get('things', i, 'dy') * V - 12); // what it needs, once it has it in sight
    for (const [f, color, on] of [['hides', '#38c890'], ['gadgets', BLUE, 'on or ready'], ['doors', GOLD, 'shut']]) for (let i = 0; i < (this.F[f]?.rows || 0); i++) if (this.get(f, i, 'present')) dot(cx + this.get(f, i, 'dx') * V, cy + this.get(f, i, 'dy') * V, f === 'doors' && this.get(f, i, 'locked') ? RED : color, !on || this.get(f, i, on));
  }
  // Eight ways to step: red where a watcher would see it, bright for the one it takes.
  steps(g, marks, cx, cy, still) {
    const D = this.F.danger, { choice = [], odds } = this.q; for (let m = 1; m < 9; m++) {
      const a = ((m - 1) * PI) / 4, mine = choice[0] === m, risk = D ? this.q.data[D.at + m] : 0, p = odds ? sqrt(odds[m]) : mine ? 1 : 0, R = 30 + p * 9 + (mine && !still ? sin(this.t * 9) * 1.5 : 0), color = mine ? (risk > 0.05 ? '#ffb43c' : MINT) : risk > 0.05 ? RED : SOFT; g.globalAlpha = this.k * (mine ? 1 : risk > 0.05 ? 0.55 + risk * 0.45 : 0.35 + p * 0.5); g.drawImage(marks.pic(arrow((m - 1) * 2, color)), round(cx + cos(a) * R) - 8, round(cy + sin(a) * R) - 8);
    } g.globalAlpha = this.k;
  }
  sounds(g, stamp, cx, cy, still) {
    for (let i = 0; i < (this.F.sounds?.rows || 0); i++) {
      if (!this.get('sounds', i, 'present')) continue; const a = atan2(this.get('sounds', i, 'direction sin'), this.get('sounds', i, 'direction cos')), loud = this.get('sounds', i, 'loudness here'), age = this.get('sounds', i, 'seconds ago'); g.globalAlpha = this.k * (1 - age) * min(1, 0.45 + loud); g.fillStyle = VIOLET;
      for (let n = 0; n < 3; n++) { const R = 58 + n * 6 + (still ? 0 : (1 - (this.t * 2) % 1) * 5), arc = 0.2 + loud * 0.16 + n * 0.03; for (let b = -arc; b <= arc; b += 1.2 / R) g.fillRect(round(cx + cos(a + b) * R), round(cy + sin(a + b) * R), 2, 2); }
      stamp(SOUND[this.which('sounds', i, Object.keys(SOUND))] || 'ear', VIOLET, cx + cos(a) * 88, cy + sin(a) * 88 + 5);
    } g.globalAlpha = this.k;
  }
  people(g, seen, cx, cy, X, Y, still) {
    const V = this.q.view, who = new Map([...seen].map(([a, i]) => [i, a]));
    for (let i = (this.F.people?.rows || 0) - 1; i >= 0; i--) {
      const G = (c) => this.get('people', i, c); if (!G('present') || abs(G('dx')) >= 1 || abs(G('dy')) >= 1) continue; let x = this.q.x + G('dx') * V, y = this.q.y + G('dy') * V; const now = G('in view now'), aware = G('awareness of me'), hot = G('sees me') || G('mood hunting') || G('about to strike') || aware > 0.35, color = now ? (hot ? RED : BLUE) : VIOLET;
      const near = who.get(i); if (near) { x = near.x; y = near.y; } const sx = round(x) - X, sy = round(y) - Y, low = G('is hound') || G('is drone'), H = low ? 26 : 44, W = low ? 30 : 26, fade = now ? 1 : max(0.25, 1 - G('seconds since seen'));
      g.globalAlpha = this.k * fade; if (!now) { g.fillStyle = color; const top = sy - 33; FIGURE.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (row[c] === '#' && (r + c) & 1) g.fillRect(sx - 10 + c * 2, top + r * 2, 2, 2); }); }
      // the four corners of a frame around them
      const l = sx - W / 2, r = sx + W / 2, u = sy - H, b = sy + 4, n = still || !G('about to strike') ? 0 : round(abs(sin(this.t * 16)) * 3); for (const [c, o] of [['#120e2a', 1], [color, 0]]) { g.fillStyle = c; for (const [px, dx] of [[l - n, 1], [r + n, -1]]) for (const [py, dy] of [[u - n, 1], [b + n, -1]]) { g.fillRect(min(px, px + dx * 6) - o, py - o, 7 + o * 2, 1 + o * 2); g.fillRect(px - o, min(py, py + dy * 6) - o, 1 + o * 2, 7 + o * 2); } }
      // which way they look, how sure of the runner they are, or how old the memory is
      const lx = G('looking cos'), ly = G('looking sin'); g.fillStyle = color; for (let d = 12; d < 24; d += 4) g.fillRect(round(sx + lx * d) - 1, round(sy + ly * d) - 1, 2, 2);
      const full = now ? aware : 1 - G('seconds since seen'); if (full > 0.02) { g.fillStyle = '#120e2a'; g.fillRect(l - 1, u - 7, W + 2, 5); g.fillStyle = '#4a4870'; g.fillRect(l, u - 6, W, 3); g.fillStyle = now ? (aware > 0.66 ? RED : aware > 0.33 ? '#ffb43c' : '#fff2b8') : VIOLET; g.fillRect(l, u - 6, max(1, round(W * full)), 3); }
    } g.globalAlpha = this.k;
    for (let i = 0; i < (this.F.cameras?.rows || 0); i++) { const G = (c) => this.get('cameras', i, c); if (!G('present') || abs(G('dx')) >= 1 || abs(G('dy')) >= 1) continue; const x = round(cx + G('dx') * V), y = round(cy + G('dy') * V), color = G('switched off') ? SOFT : G('sees me') ? RED : BLUE; for (const [c, o] of [['#120e2a', 1], [color, 0]]) { g.fillStyle = c; g.fillRect(x - 8 - o, y - 34 - o, 17 + o * 2, 1 + o * 2); g.fillRect(x - 8 - o, y - 34 - o, 1 + o * 2, 5 + o * 2); g.fillRect(x + 8 - o, y - 34 - o, 1 + o * 2, 5 + o * 2); } if (!G('switched off')) for (let d = 14; d < 60; d += 6) g.fillRect(round(x + G('looking cos') * d) - 1, round(y + G('looking sin') * d) - 1, 2, 2); }
  }
}
