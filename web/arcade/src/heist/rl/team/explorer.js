// A plain explorer who plays by the same senses as the trained runner: the
// yardstick for it. It counts its own steps, sketches what it has looked at on
// squared paper and walks to the nearest edge of the sketch until it has seen
// what it needs. It knows nothing the trained runner is not shown as well.
//
// With `make` it is also careful (see shade.js): make(sketch) gives a function that
// writes down, at every decision, how plainly somebody would see it on each square
// of the sketch, and says how much of that it may take on one walk. It goes round
// where it can, and says `blocked` where every way would cost more.
import { Exact } from '../../level/exact.js';
import { rng } from '../../contract.js';
import { MOVES, RAY, SENSES, STRIDE, VIEW, senseSlot } from './sense.js';

const F = Object.fromEntries(SENSES.map((l) => [l.name, l])), CELL = 10, SIDE = 400, HALF = SIDE / 2, FINE = 4;
const S = { sx: senseSlot('self', 'steps taken x'), hidden: senseSlot('self', 'hidden'), down: senseSlot('hands', 'button still down'), haul: senseSlot('self', 'dragging someone'), duct: senseSlot('self', 'crawling through a duct'), vx: senseSlot('self', 'velocity x'), reel: senseSlot('self', 'reeling from a hit'), dash: senseSlot('self', 'can dash'),
  take: senseSlot('hands', 'interact would: take'), vault: senseSlot('hands', 'interact would: vault'), pick: senseSlot('hands', 'interact would: pick lock'), door: senseSlot('hands', 'interact would: door'), prize: senseSlot('night', 'the prize is in my bag'), keys: senseSlot('night', 'keys in my pocket /4'), danger: F.danger.at, blow: F.blows.at };
const UNSEEN = 0, FLOOR = 1, SOLID = 2;
const KEEP = 0.82; // it keeps its heading for as long as that is less than 35 degrees off
const toward = (x, y) => { let best = 0, bd = -Infinity; for (let m = 1; m < 9; m++) { const d = MOVES[m][0] * x + MOVES[m][1] * y; if (d > bd) { bd = d; best = m; } } return best; };

export function explorer(bold = false, make = null) {
  return (seed, o) => {
    const R = rng((seed ^ 0xe791) >>> 0), paper = new Uint8Array(SIDE * SIDE), tries = new Uint8Array(SIDE * SIDE), from = new Int32Array(SIDE * SIDE), queue = new Int32Array(SIDE * SIDE), things = [], risk = new Uint8Array(make ? SIDE * SIDE : 0), cost = new Int32Array(risk.length), airy = new Uint8Array(risk.length), rows = Array.from({ length: make ? 64 : 0 }, () => []);
    let x = 0, y = 0, goal = -1, path = [], again = 0, push = 0, slip = 0, way = 0, wait = 0, found = 0, gate = null, dare = -1;
    const at = (u, v) => { const i = Math.floor(u / CELL) + HALF, j = Math.floor(v / CELL) + HALF; return i < 1 || j < 1 || i >= SIDE - 1 || j >= SIDE - 1 ? -1 : j * SIDE + i; };
    const mark = (u, v, what) => { const c = at(u, v); if (c >= 0 && (what !== FLOOR || paper[c] !== SOLID)) paper[c] = what; };
    const sketch = () => {
      const w = F.walls.at, k = F.walls.cols, far = (i) => o[w + (i % RAY.n) * k] * VIEW;
      for (let i = 0; i < RAY.n; i++) {
        const a = far(i), b = far(i + 1), door = o[w + i * k + 1];
        for (let f = 0; f < FINE; f++) { const t = f / FINE, d = f ? Math.min(a, b) : a, j = (i + 1) % RAY.n, cx = RAY.cos[i] * (1 - t) + RAY.cos[j] * t, cy = RAY.sin[i] * (1 - t) + RAY.sin[j] * t; for (let r = 0; r < d - 2; r += CELL * 0.7) mark(x + cx * r, y + cy * r, FLOOR); }
        if (make) for (let f = 0; f < FINE; f++) { const t = f / FINE, j = (i + 1) % RAY.n, d = f ? Math.min(o[F.sight.at + i], o[F.sight.at + j]) : o[F.sight.at + i], cx = RAY.cos[i] * (1 - t) + RAY.cos[j] * t, cy = RAY.sin[i] * (1 - t) + RAY.sin[j] * t; for (let r = 0; r < d * VIEW - 4; r += CELL * 0.7) { const c = at(x + cx * r, y + cy * r); if (c >= 0) airy[c] = 1; } } // a desk or a pane is in the way of the feet, not of the eyes
        if (a < VIEW - 1) { const u = x + RAY.cos[i] * (a + 4), v = y + RAY.sin[i] * (a + 4); if (door) { const c = at(u, v); if (c >= 0) paper[c] = FLOOR; } else mark(u, v, SOLID); }
      }
      // shut doors are ways on, drawn as floor; the vault's is a wall for as long as it wants more keys
      for (let i = 0, d = F.doors.at; i < F.doors.rows; i++, d += F.doors.cols) if (o[d]) {
        const u = x + o[d + 1] * VIEW, v = y + o[d + 2] * VIEW, closed = o[d + 5] && o[d + 6] && o[d + 7] > 0; if (o[d + 6]) gate = closed ? { x: u, y: v, wants: Math.round(o[d + 7] * 4) + Math.round(o[S.keys] * 4) } : null;
        for (let q = -2; q < 3; q++) for (let p = -2; p < 3; p++) { const c = at(u + p * CELL, v + q * CELL); if (c >= 0 && closed) paper[c] = SOLID; else if (c >= 0 && paper[c] === UNSEEN && Math.abs(p) < 2 && Math.abs(q) < 2) paper[c] = FLOOR; }
      }
      for (let i = 0, t = F.things.at; i < F.things.rows; i++, t += F.things.cols) if (o[t]) {
        const kind = o[t + 1] ? 0 : o[t + 2] ? 1 : o[t + 3] ? 2 : 3, u = x + o[t + 5] * VIEW, v = y + o[t + 6] * VIEW; let same = things.find((q) => q.kind === kind && Exact.hypot(q.x - u, q.y - v) < 40);
        if (!same) things.push(same = { kind, x: u, y: v, tries: 0 }); same.x = u; same.y = v; same.open = o[t + 10] > 0; same.shut = Math.round(o[t + 11] * 4); same.now = true;
      }
      // a key that is not where it was is in the pocket
      for (let i = things.length - 1; i >= 0; i--) { const q = things[i]; if (!q.now && (q.kind === 0 || q.door) && Exact.hypot(q.x - x, q.y - y) < 26) things.splice(i, 1); q.now = false; }
    };
    const beside = (c) => paper[c - 1] === SOLID || paper[c + 1] === SOLID || paper[c - SIDE] === SOLID || paper[c + SIDE] === SOLID;
    const next = (c, n, tight, first) => { if (n < 0 || n >= SIDE * SIDE || paper[n] !== FLOOR || tries[n] > 1 || (!tight && !first && beside(n))) return false; const dx = Math.abs(n % SIDE - c % SIDE), dy = Math.abs(((n / SIDE) | 0) - ((c / SIDE) | 0)); return !(dx && dy && (paper[c + (n % SIDE - c % SIDE)] === SOLID || paper[n - (n % SIDE - c % SIDE)] === SOLID)); };
    const back = (start, c) => { const steps = []; while (c !== start) { steps.push(c); c = from[c]; } return steps.reverse(); };
    // the cheapest way over the sketch: a square costs one step, and more where somebody would see it
    const sneak = (good, tight) => {
      const start = at(x, y); if (start < 0) return null; from.fill(-1); from[start] = start; cost[start] = 0; for (const q of rows) q.length = 0; rows[0].push(start); let left = 1, n = 0;
      for (let d = 0; left; d++) for (const q = rows[d & 63]; q.length;) {
        const c = q.pop(); left--; if (cost[c] !== d) continue; if (good(c)) return back(start, c); n++;
        for (const m of [c - 1, c + 1, c - SIDE, c + SIDE, c - SIDE - 1, c - SIDE + 1, c + SIDE - 1, c + SIDE + 1]) { const e = d + 1 + Math.min(60, risk[m]); if ((from[m] >= 0 && cost[m] <= e) || !next(c, m, tight, n < 7)) continue; from[m] = c; cost[m] = e; rows[e & 63].push(m); left++; }
      }
      return null;
    };
    // breadth first over the sketch, to the first square that `good` likes
    const search = (good, tight) => {
      if (dare >= 0) return sneak(good, tight); const start = at(x, y); if (start < 0) return null; from.fill(-1); from[start] = start; let head = 0, tail = 0; queue[tail++] = start;
      while (head < tail) {
        const c = queue[head++]; if (good(c)) return back(start, c);
        for (const n of [c - 1, c + 1, c - SIDE, c + SIDE, c - SIDE - 1, c - SIDE + 1, c + SIDE - 1, c + SIDE + 1]) if (!(from[n] >= 0) && next(c, n, tight, head < 7)) { from[n] = c; queue[tail++] = n; }
      }
      return null;
    };
    const edge = (c) => { let open = 0; for (const n of [c - 1, c + 1, c - SIDE, c + SIDE]) if (paper[n] === UNSEEN) open++; if (!open) return false; let u = 0; for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) if (paper[c + j * SIDE + i] === UNSEEN) u++; return u >= 8 && c !== at(x, y); };
    // may it walk straight from here for so far that way? with elbow room on both sides
    const clear = (dx, dy, far) => {
      for (let r = 6; r <= far; r += 5) for (const side of [-6, 0, 6]) { const c = at(x + dx * r - dy * side, y + dy * r + dx * side); if (c < 0 || paper[c] === SOLID || tries[c] > 1 || (!side && paper[c] !== FLOOR) || (dare >= 0 && risk[c] > 2 + risk[at(x, y)])) return false; }
      return true;
    };
    const plan = () => {
      const prize = o[S.prize] > 0, want = things.filter((q) => (prize ? q.kind === 2 : q.kind === 0 || (q.kind === 1 && !q.shut)));
      const close = new Set(); for (const q of want) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const c = at(q.x + i * CELL, q.y + j * CELL); if (c >= 0) close.add(c); }
      found = things.length; if (close.size) { const steps = search((c) => close.has(c)) || search((c) => close.has(c), true); if (steps) return steps; }
      const near = search(edge) || search(edge, true); if (!near) return null;
      // it does not turn round for something new that is hardly nearer than where it was going
      if (goal >= 0 && near[near.length - 1] !== goal && edge(goal)) { const on = search((c) => c === goal); if (on && on.length < near.length * 1.5 + 8) return on; }
      goal = near[near.length - 1]; return near;
    };
    // `did`: the move that was really made since the last call, for when it only says what it would do and somebody else plays
    // `hurry`: no waiting for a watcher to look away, for when they are after it already
    const plain = (steps) => { let n = 0; for (let i = 0; i < Math.min(45, steps.length); i++) n += risk[steps[i]]; return n; }; // how much they would see of it on the way there
    const eyes = make && make({ paper, airy, risk, at, sneak, spot: (c) => [((c % SIDE) - HALF + 0.5) * CELL, (((c / SIDE) | 0) - HALF + 0.5) * CELL], CELL, SIDE, FLOOR, SOLID });
    const act = (did = way, hurry = bold) => {
      way = did; x += o[S.sx] * STRIDE; y += o[S.sx + 1] * STRIDE;
      if (o[S.hidden] || o[S.haul]) return [0, 0, o[S.down] ? 0 : 1];
      if (o[S.duct]) return [0, 0, 0];
      sketch(); act.blocked = false; dare = eyes ? eyes(x, y, hurry) : -1; const pocket = Math.round(o[S.keys] * 4);
      if (gate && pocket >= gate.wants) { for (let q = -3; q < 4; q++) for (let p = -3; p < 4; p++) { const c = at(gate.x + p * CELL, gate.y + q * CELL); if (c >= 0) paper[c] = FLOOR; } things.push({ kind: 1, x: gate.x, y: gate.y, shut: 0, tries: 0, door: true }); gate = null; }
      if (o[S.take] || o[S.pick]) return [0, 0, 1];
      if (o[S.vault] && things.some((q) => q.kind === 1 && Exact.hypot(q.x - x, q.y - y) < 60 && q.shut === 0)) return [0, 0, 1];
      const still = Exact.hypot(o[S.vx], o[S.vx + 1]) < 0.04 && !o[S.reel]; push = still && way ? push + 1 : 0;
      if (push > 5) { push = 0; slip = 4 + R.int(4); const d = MOVES[way], c = at(x + d[0] * 14, y + d[1] * 14); if (c >= 0) tries[c]++; if (path.length) tries[path[0]]++; way = 1 + R.int(8); again = 0; }
      if (slip > 0) { slip--; return [way, 0, 0]; }
      if (again-- <= 0 || !path.length || things.length !== found || paper[path[0]] === SOLID || paper[path[Math.min(3, path.length - 1)]] === SOLID || (dare >= 0 && plain(path) > 0)) { path = plan() || []; again = 30; }
      if (dare >= 0 && path.length && plain(path) > dare) { act.blocked = true; way = 0; again = 0; return [0, 0, 0]; }
      if (!path.length) { way = 1 + R.int(8); slip = 5; tries.fill(0); return [way, 0, 0]; }
      // aim for a square a little way down the path
      const here = at(x, y); let i = path.indexOf(here); if (i >= 0) path.splice(0, i + 1); if (!path.length) { path = plan() || []; again = 30; if (!path.length) { way = 0; return [0, 0, 0]; } }
      // straight on to the furthest square of the path it can walk to in one line, and no new heading before it needs one
      let u = 0, v = 0; for (let k = Math.min(14, path.length - 1); k >= 0; k -= k > 4 ? 3 : 1) { u = ((path[k] % SIDE) - HALF + 0.5) * CELL - x; v = (((path[k] / SIDE) | 0) - HALF + 0.5) * CELL - y; const d = Exact.hypot(u, v) || 1; if (k <= Math.min(2, path.length - 1) || clear(u / d, v / d, d)) break; }
      const d = Exact.hypot(u, v) || 1, m = MOVES[way]; if (!way || (m[0] * u + m[1] * v) / d < KEEP || !clear(m[0], m[1], Math.min(d, 26))) way = toward(u, v);
      if (!hurry && o[S.danger + way] > 0.25 && wait < 40) { wait++; way = 0; return [0, 0, 0]; } wait = Math.max(0, wait - 0.25);
      return [way, bold && o[S.dash] ? 2 : 0, 0];
    };
    // Where it is on its way to, from here: a key, the vault or a way out it has seen, or else the nearest edge of its sketch.
    // [is it on its way, dx / 440, dy / 440, the walk over its own sketch as d / (d + 500)]
    act.heading = () => { if (!path.length || slip > 0) return [0, 0, 0, 0]; const c = path[path.length - 1], d = path.length * CELL; return [1, (((c % SIDE) - HALF + 0.5) * CELL - x) / VIEW, ((((c / SIDE) | 0) - HALF + 0.5) * CELL - y) / VIEW, d / (d + 500)]; };
    act.blocked = false; return act;
  };
}
