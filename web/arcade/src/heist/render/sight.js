// What can be seen or lit from a point: a polar depth buffer over the walls,
// shut doors and tall furniture. The same answer lights lamps, shapes torch
// beams and lifts the dark around the runner.
const N = 1024, TAU = Math.PI * 2, STEP = TAU / N, COS = new Float64Array(N), SIN = new Float64Array(N);
for (let i = 0; i < N; i++) { COS[i] = Math.cos(i * STEP); SIN[i] = Math.sin(i * STEP); }
const depth = new Float32Array(N), who = new Int32Array(N);

export class Sight {
  // rise: how tall the wall above each floor edge is drawn; blocks: tall props
  constructor(level, rise, blocks) {
    this.walls = []; let n = 0;
    for (const loop of level.floor) for (let i = 0; i < loop.length; i++) { const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length]; this.walls.push({ ax, ay, bx, by, h: rise[n] ? rise[n] + 9 : 0, back: false }); n++; }
    for (const p of blocks) { const c = Math.cos(p.angle), s = Math.sin(p.angle), P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [p.x + (a * p.w * c - b * p.h * s) / 2, p.y + (a * p.w * s + b * p.h * c) / 2]); for (let i = 0; i < 4; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % 4]; this.walls.push({ ax, ay, bx, by, h: p.tallness || 40, back: true }); } }
    this.doors = [];
  }
  setDoors(list) { this.doors = list; }
  // The nearest wall along every direction in [from, from + count) rays.
  scan(x, y, R, from = 0, count = N) {
    for (let k = 0; k < count; k++) { const i = (from + k) & (N - 1); depth[i] = R; who[i] = -1; } this.list = [];
    const all = count >= N;
    for (const set of [this.walls, this.doors]) for (const s of set) {
      const ax = s.ax - x, ay = s.ay - y, bx = s.bx - x, by = s.by - y; if ((ax > R && bx > R) || (ax < -R && bx < -R) || (ay > R && by > R) || (ay < -R && by < -R)) continue;
      const ex = bx - ax, ey = by - ay, cr = ax * ey - ay * ex; if (s.back && cr <= 0) continue; if (Math.abs(cr) < 1e-6) continue;
      let a = Math.atan2(ay, ax), b = Math.atan2(by, bx), d = b - a; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; if (d < 0) { a = b; d = -d; } if (a < 0) a += TAU;
      const id = this.list.length; let used = false;
      for (let q = Math.ceil(a / STEP), e = Math.floor((a + d) / STEP); q <= e; q++) { const i = q & (N - 1); if (!all && ((i - from) & (N - 1)) >= count) continue; const den = COS[i] * ey - SIN[i] * ex, t = cr / den; if (t > 0 && t < depth[i]) { depth[i] = t; who[i] = id; used = true; } }
      if (used) this.list.push(s);  else if (id < this.list.length) this.list.pop();
    }
  }
  kept() { return depth.slice(); }
  reach(dx, dy, depths = depth) { let a = Math.atan2(dy, dx); if (a < 0) a += TAU; const f = a / STEP, i = Math.floor(f) & (N - 1), j = (i + 1) & (N - 1); return Math.max(depths[i], depths[j]); }
  // Trace the lit area into a path: the floor, plus every wall face that rises from it.
  trace(g, x, y, R, facing, half, ox, oy) {
    const full = facing === undefined, from = full ? 0 : Math.floor((facing - half) / STEP) & (N - 1), count = full ? N : Math.min(N, Math.ceil((half * 2) / STEP) + 1); this.scan(x, y, R, from, count);
    const hit = (s, a) => { if (!s) return [x + Math.cos(a) * R, y + Math.sin(a) * R]; const c = Math.cos(a), q = Math.sin(a), ex = s.bx - s.ax, ey = s.by - s.ay, den = c * ey - q * ex, t = Math.min(R, Math.max(0, ((s.ax - x) * ey - (s.ay - y) * ex) / (den || 1e-9))); return [x + c * t, y + q * t]; };
    const edge = (s, a0) => { if (s) for (const [px, py] of [[s.ax, s.ay], [s.bx, s.by]]) { let d = Math.atan2(py - y, px - x) - a0; d -= Math.round(d / TAU) * TAU; if (d > 0 && d < STEP) return a0 + d; } return null; };
    const pts = [], quads = []; let k = 0; if (!full) pts.push([x, y]);
    while (k < count) {
      const i = (from + k) & (N - 1), id = who[i]; let e = k; while (e + 1 < count && who[(from + e + 1) & (N - 1)] === id) e++;
      const s = id < 0 ? null : this.list[id], a = (from + k) * STEP, b = (from + e) * STEP, before = k || full ? who[(from + k - 1) & (N - 1)] : -2, after = e < count - 1 || full ? who[(from + e + 1) & (N - 1)] : -2;
      const A = before === -2 ? a : edge(s, a - STEP) ?? edge(before < 0 ? null : this.list[before], a - STEP) ?? a - STEP / 2, B = after === -2 ? b : edge(s, b) ?? edge(after < 0 ? null : this.list[after], b) ?? b + STEP / 2;
      const p = hit(s, A), q = hit(s, B); pts.push(p); if (!s) for (let v = k + 12; v < e; v += 12) pts.push(hit(null, (from + v) * STEP)); pts.push(q);
      if (s && s.h && (s.back || (p[1] <= y + 2 || q[1] <= y + 2))) quads.push([p, q, s.h]); k = e + 1;
    }
    pts.forEach(([px, py], i) => (i ? g.lineTo(px - ox, py - oy) : g.moveTo(px - ox, py - oy))); g.closePath();
    let sum = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) sum += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]); // match the winding, so overlaps add up
    for (const [p, q, h] of quads) { const a = (q[0] - p[0]) * sum < 0 ? [p, q] : [q, p]; g.moveTo(a[0][0] - ox, a[0][1] - oy + 1); g.lineTo(a[0][0] - ox, a[0][1] - oy - h); g.lineTo(a[1][0] - ox, a[1][1] - oy - h); g.lineTo(a[1][0] - ox, a[1][1] - oy + 1); g.closePath(); }
    return pts;
  }
  sees(x, y, tx, ty) { for (const set of [this.walls, this.doors]) for (const s of set) { if (s.back === true && ((s.ax - x) * (s.by - s.ay) - (s.ay - y) * (s.bx - s.ax)) <= 0) continue; const d1 = (tx - x) * (s.ay - y) - (ty - y) * (s.ax - x), d2 = (tx - x) * (s.by - y) - (ty - y) * (s.bx - x); if (d1 * d2 >= 0) continue; const d3 = (s.bx - s.ax) * (y - s.ay) - (s.by - s.ay) * (x - s.ax), d4 = (s.bx - s.ax) * (ty - s.ay) - (s.by - s.ay) * (tx - s.ax); if (d3 * d4 < 0) return false; } return true; }
}
