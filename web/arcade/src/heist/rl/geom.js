// Fast geometry for perception and routing: exact ray casts against the level's
// real wall segments (any angle), with a bucket grid so each ray only tests the
// walls it passes. No game rule lives here.
import { Exact } from '../level/exact.js';
import { ACTOR_RADIUS } from '../contract.js';

const B = 64; // bucket size in units
const sq = (v) => v * v;
export const FAR = 65535; // no way there
export const HIT = Object.freeze({ NONE: 0, WALL: 1, GLASS: 2, PROP: 3, DOOR: 4, HIDE: 5, LOW: 6 });

export class Geometry {
  constructor(level) {
    this.level = level;
    this.w = level.width; this.h = level.height;
    this.bw = Math.ceil(this.w / B) + 1; this.bh = Math.ceil(this.h / B) + 1;
    const segs = [];
    const add = (a, b, kind, sight, walk, door = -1) => segs.push([a[0], a[1], b[0], b[1], kind, sight, walk, door]);
    for (const loop of level.floor) for (let i = 0; i < loop.length; i++) add(loop[i], loop[(i + 1) % loop.length], HIT.WALL, 1, 1);
    this.firstGlass = segs.length;
    for (const g of level.glass || []) add(g.a, g.b, HIT.GLASS, 0, 1);
    this.lastGlass = segs.length;
    for (const p of level.props) if (p.solid) {
      const c = Exact.cos(p.angle), s = Exact.sin(p.angle), hw = p.w / 2, hh = p.h / 2;
      const q = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [p.x + u * c - v * s, p.y + u * s + v * c]);
      for (let i = 0; i < 4; i++) add(q[i], q[(i + 1) % 4], p.hide ? HIT.HIDE : p.tall ? HIT.PROP : HIT.LOW, p.tall ? 1 : 0, 1);
    }
    this.n = segs.length; // everything that never moves; doors come after
    level.doors.forEach((d, i) => add(d.a, d.b, HIT.DOOR, 1, 1, i));
    const n = segs.length;
    this.ax = new Float64Array(n); this.ay = new Float64Array(n); this.ex = new Float64Array(n); this.ey = new Float64Array(n);
    this.kind = new Uint8Array(n); this.sight = new Uint8Array(n); this.walk = new Uint8Array(n); this.door = new Int16Array(n);
    this.stamp = new Int32Array(n); this.tick = 0;
    const lists = Array.from({ length: this.bw * this.bh }, () => []);
    segs.forEach((g, i) => {
      this.ax[i] = g[0]; this.ay[i] = g[1]; this.ex[i] = g[2] - g[0]; this.ey[i] = g[3] - g[1];
      this.kind[i] = g[4]; this.sight[i] = g[5]; this.walk[i] = g[6]; this.door[i] = g[7];
      this._cover(g[0], g[1], g[2], g[3], (c) => lists[c].push(i));
    });
    this.start = new Int32Array(lists.length + 1);
    let total = 0; lists.forEach((l, i) => { this.start[i] = total; total += l.length; }); this.start[lists.length] = total;
    this.items = new Int32Array(total); let k = 0; for (const l of lists) for (const i of l) this.items[k++] = i;
    this.dn = level.doors.length; this.shut = new Uint8Array(this.dn).fill(1); // an open door is skipped
    this.hitKind = 0; this.hitDoor = -1;
    this.glassGone = new Uint8Array(n);
  }
  // Same walls, separate door and glass state: many games can share one building.
  // The marks for already-tested walls go with the counter that numbers them, so
  // each copy needs its own or one game's rays would skip another's walls.
  fork() {
    const g = Object.assign(Object.create(Geometry.prototype), this);
    g.stamp = new Int32Array(this.stamp.length); g.tick = 0;
    g.shut = new Uint8Array(this.dn).fill(1); g.glassGone = new Uint8Array(this.n);
    return g;
  }

  _cover(ax, ay, bx, by, f) {
    // every bucket the segment's thin box touches (segments are short, so this is tight enough)
    const x0 = this._bx(Math.min(ax, bx) - 1), x1 = this._bx(Math.max(ax, bx) + 1), y0 = this._by(Math.min(ay, by) - 1), y1 = this._by(Math.max(ay, by) + 1);
    const dx = bx - ax, dy = by - ay, l = Exact.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const cx = (x + 0.5) * B - ax, cy = (y + 0.5) * B - ay;
      if (Math.abs(cx * nx + cy * ny) <= (Math.abs(nx) + Math.abs(ny)) * (B / 2) + 1) f(y * this.bw + x);
    }
  }
  _bx(x) { return Math.max(0, Math.min(this.bw - 1, Math.floor(x / B))); }
  _by(y) { return Math.max(0, Math.min(this.bh - 1, Math.floor(y / B))); }

  // Distance to the first thing in the way along a unit direction. `walk` true
  // tests what stops the body, false what stops the eye. One pass finds both
  // (everything that stops the eye stops the body), so `eye` holds the other one.
  ray(x, y, dx, dy, max, walk = false) {
    const { ax, ay, ex, ey, stamp, start, items, walk: W, sight: S, kind: K, glassGone: G, door: D, shut, bw, bh } = this, t = ++this.tick;
    let body = max, eye = max, kind = 0, door = -1;
    let cx = this._bx(x), cy = this._by(y);
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, ox = dx > 0 ? dx : -dx, oy = dy > 0 ? dy : -dy;
    const ix = ox > 0 ? B / ox : Infinity, iy = oy > 0 ? B / oy : Infinity;
    let tx = ox > 0 ? (dx > 0 ? (cx + 1) * B - x : x - cx * B) / ox : Infinity;
    let ty = oy > 0 ? (dy > 0 ? (cy + 1) * B - y : y - cy * B) / oy : Infinity;
    for (;;) {
      const c = cy * bw + cx;
      for (let k = start[c], e = start[c + 1]; k < e; k++) {
        const i = items[k]; if (stamp[i] === t) continue; stamp[i] = t;
        const s = S[i], o = D[i]; if (o >= 0 ? !shut[o] : !s && (!walk || !W[i] || G[i])) continue;
        const ux = ex[i], uy = ey[i], den = dx * uy - dy * ux; if (den > -1e-9 && den < 1e-9) continue;
        const wx = ax[i] - x, wy = ay[i] - y, q = (wx * uy - wy * ux) / den; if (q < 0 || q >= (s ? eye : body)) continue;
        const r = (wx * dy - wy * dx) / den;
        if (r >= -1e-9 && r <= 1 + 1e-9) { if (s) eye = q; if (q < body) { body = q; kind = K[i]; door = o; } }
      }
      const next = tx < ty ? tx : ty; if (next >= eye) break;
      if (tx < ty) { cx += sx; tx += ix; if (cx < 0 || cx >= bw) break; } else { cy += sy; ty += iy; if (cy < 0 || cy >= bh) break; }
    }
    this.eye = eye; this.hitKind = kind; this.hitDoor = door;
    return walk ? body : eye;
  }
  clear(x0, y0, x1, y1, walk = false) {
    const dx = x1 - x0, dy = y1 - y0, d = Exact.hypot(dx, dy);
    return d < 1e-6 || this.ray(x0, y0, dx / d, dy / d, d, walk) >= d - 1e-6;
  }
  // Can a body of radius r walk the straight line? Its two edges must be clear.
  swept(x0, y0, x1, y1, r = ACTOR_RADIUS) {
    const dx = x1 - x0, dy = y1 - y0, d = Exact.hypot(dx, dy) || 1, nx = (-dy / d) * r, ny = (dx / d) * r;
    return this.clear(x0 + nx, y0 + ny, x1 + nx, y1 + ny, true) && this.clear(x0 - nx, y0 - ny, x1 - nx, y1 - ny, true);
  }
}

// ------------------------------------------------------------------ routing
// A clearance grid over the floor plan plus distance fields to goals. Used for
// the route hint, for shaping and by the scripted players. Nobody moves on it.
// A finer grid is used only in the few buildings with a gap the usual one misses.
export function routesFor(level, geo) {
  for (const cell of [10, 7, 5]) { const r = new Routes(level, geo, cell); if (cell === 5 || r.complete()) return r; }
}
export class Routes {
  constructor(level, geo, cell = 10) {
    const w = (this.w = Math.ceil(level.width / cell)), h = (this.h = Math.ceil(level.height / cell));
    this.cell = cell; this.geo = geo; this.level = level; this.walls = geo.fork(); this.walls.shut.fill(0);
    const open = (this.open = new Uint8Array(w * h));
    // even-odd scanline fill of the floor loops
    const xs = [];
    for (let y = 0; y < h; y++) {
      const py = (y + 0.5) * cell; xs.length = 0;
      for (const loop of level.floor) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const yi = loop[i][1], yj = loop[j][1];
        if ((yi > py) !== (yj > py)) xs.push(((loop[j][0] - loop[i][0]) * (py - yi)) / (yj - yi) + loop[i][0]);
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil(xs[k] / cell - 0.5)), b = Math.min(w - 1, Math.floor(xs[k + 1] / cell - 0.5));
        for (let x = a; x <= b; x++) open[y * w + x] = 1;
      }
    }
    // clearance around everything that stops a body, doors excepted
    const R = ACTOR_RADIUS + 0.5;
    const carve = (ax, ay, bx, by, r, value) => {
      const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1;
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - r) / cell)), x1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + r) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(ay, by) - r) / cell)), y1 = Math.min(h - 1, Math.floor((Math.max(ay, by) + r) / cell));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) * cell - ax, py = (y + 0.5) * cell - ay, t = Math.max(0, Math.min(1, (px * dx + py * dy) / l));
        if (sq(px - dx * t) + sq(py - dy * t) < r * r) value(y * w + x);
      }
    };
    for (let i = 0; i < geo.n; i++) if (geo.walk[i]) carve(geo.ax[i], geo.ay[i], geo.ax[i] + geo.ex[i], geo.ay[i] + geo.ey[i], R, (c) => { open[c] = 0; });
    for (const p of level.props) if (p.solid) {
      const c = Exact.cos(p.angle), s = Exact.sin(p.angle), r = Exact.hypot(p.w, p.h) / 2;
      for (let y = Math.max(0, Math.floor((p.y - r) / cell)); y <= Math.min(h - 1, Math.floor((p.y + r) / cell)); y++)
        for (let x = Math.max(0, Math.floor((p.x - r) / cell)); x <= Math.min(w - 1, Math.floor((p.x + r) / cell)); x++) {
          const u = (x + 0.5) * cell - p.x, v = (y + 0.5) * cell - p.y;
          if (Math.abs(u * c + v * s) <= p.w / 2 && Math.abs(v * c - u * s) <= p.h / 2) open[y * w + x] = 0;
        }
    }
    // cells a locked door closes off, so a route to the key never runs through the vault
    this.lockCells = new Int16Array(w * h).fill(-1);
    level.doors.forEach((d, i) => { if (d.lock) carve(d.a[0], d.a[1], d.b[0], d.b[1], cell * 0.8, (c) => { this.lockCells[c] = i; }); });
    this.fields = new Map();
  }
  // Where the eye stops, on the same grid: tall things, and each door on its own.
  tall() {
    if (this.blind) return this; const { w, h, cell, geo } = this, blind = (this.blind = new Uint8Array(w * h)); this.blindDoor = new Int16Array(w * h).fill(-1);
    for (let i = 0; i < geo.n + geo.dn; i++) if (geo.sight[i]) {
      const n = Math.max(1, Math.ceil(Exact.hypot(geo.ex[i], geo.ey[i]) / (cell * 0.4)));
      for (let j = 0; j <= n; j++) { const c = this.index(geo.ax[i] + (geo.ex[i] * j) / n, geo.ay[i] + (geo.ey[i] * j) / n); if (geo.door[i] >= 0) this.blindDoor[c] = geo.door[i]; else blind[c] = 1; }
    }
    return this;
  }
  // Which of the 8 moves can be walked from each cell, one bit each, no corner cutting. Locks are not in it.
  steps() {
    if (this.stepMask) return this.stepMask; const { w, h, open } = this, mask = (this.stepMask = new Uint8Array(w * h));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = y * w + x; if (!open[c]) continue; const l = x > 0 && open[c - 1], r = x < w - 1 && open[c + 1], u = y > 0 && open[c - w], o = y < h - 1 && open[c + w];
      mask[c] = (r ? 1 : 0) | (r && o && open[c + w + 1] ? 2 : 0) | (o ? 4 : 0) | (l && o && open[c + w - 1] ? 8 : 0) | (l ? 16 : 0) | (l && u && open[c - w - 1] ? 32 : 0) | (u ? 64 : 0) | (r && u && open[c - w + 1] ? 128 : 0);
    }
    return mask;
  }
  // Is there a way from the start to every goal, without a key where none is needed yet?
  complete() {
    const { level } = this, locks = level.doors.map((d, i) => (d.lock === 'key' ? i : -1)).filter((i) => i >= 0), s = level.spawn;
    const free = this.field(s.x, s.y), held = locks.length ? this.field(s.x, s.y, locks) : free;
    return level.exits.every((e) => free[this.nearest(e.x, e.y, true)] !== FAR) && level.objectives.every((o) => (o.kind === 'key' ? held : free)[this.nearest(o.x, o.y, true)] !== FAR);
  }
  index(x, y) { return Math.max(0, Math.min(this.h - 1, Math.floor(y / this.cell))) * this.w + Math.max(0, Math.min(this.w - 1, Math.floor(x / this.cell))); }
  // The nearest free cell to a spot, best one with nothing between them. `sees`
  // tests the eye with doors shut (what a hand can reach), otherwise the body with
  // doors open. With a distance map, only cells that map has a way to.
  nearest(x, y, sees = false, field = null, reach = 6) {
    const { cell, w, h, open } = this, cx = Math.floor(x / cell), cy = Math.floor(y / cell); let best = -1, bd = Infinity, any = -1, ad = Infinity;
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const u = cx + i, v = cy + j, c = v * w + u;
      if (u < 0 || v < 0 || u >= w || v >= h || !open[c] || (field && field[c] === FAR)) continue;
      const px = (u + 0.5) * cell, py = (v + 0.5) * cell, d = sq(px - x) + sq(py - y);
      if (d < ad) { ad = d; any = c; }
      if (d < bd && (sees ? this.geo.clear(px, py, x, y) : this.walls.clear(px, py, x, y, true))) { bd = d; best = c; }
    }
    return best < 0 ? any : best;
  }
  // Walking distance in units from every cell to (x, y); FAR where unreachable.
  // Bucketed Dijkstra with 5/7 octile steps and no corner cutting. A building keeps
  // its latest maps only, because a few hundred buildings are kept at once.
  field(x, y, locked = null) {
    const key = `${Math.round(x)},${Math.round(y)},${locked ? locked.join('.') : ''}`, hit = this.fields.get(key);
    if (hit) return hit;
    const { w, h, open, lockCells, cell } = this, n = w * h, dist = new Uint16Array(n).fill(FAR), s = this.nearest(x, y, true);
    if (s >= 0) {
      const buckets = Array.from({ length: 8 }, () => []); let pending = 1;
      dist[s] = 0; buckets[0].push(s);
      for (let d = 0; pending > 0; d++) {
        const b = buckets[d & 7];
        while (b.length) {
          const c = b.pop(); pending--;
          if (dist[c] !== d) continue;
          const cx = c % w, cy = (c / w) | 0, W = cx > 0, E = cx < w - 1, N = cy > 0, S = cy < h - 1;
          const ok = (m) => open[m] && !(locked && lockCells[m] >= 0 && locked.includes(lockCells[m]));
          const go = (m, k) => { if (d + k < dist[m]) { dist[m] = d + k; buckets[(d + k) & 7].push(m); pending++; } };
          const l = W && ok(c - 1), r = E && ok(c + 1), u = N && ok(c - w), o = S && ok(c + w);
          if (l) go(c - 1, 5); if (r) go(c + 1, 5); if (u) go(c - w, 5); if (o) go(c + w, 5);
          if (l && u && ok(c - w - 1)) go(c - w - 1, 7); if (r && u && ok(c - w + 1)) go(c - w + 1, 7);
          if (l && o && ok(c + w - 1)) go(c + w - 1, 7); if (r && o && ok(c + w + 1)) go(c + w + 1, 7);
        }
      }
      const k = cell / 5; for (let i = 0; i < n; i++) if (dist[i] !== FAR) dist[i] = Math.min(FAR - 1, dist[i] * k);
    }
    this.fields.set(key, dist); if (this.fields.size > 24) this.fields.delete(this.fields.keys().next().value);
    return dist;
  }
  at(field, x, y) {
    let d = field[this.index(x, y)];
    if (d === FAR) { const c = this.nearest(x, y, false, field); d = c < 0 ? FAR : field[c]; }
    return d;
  }
  // The farthest point down the field that can be walked to in a straight line.
  waypoint(field, x, y, out, look = 22) {
    const { w, h, cell } = this; let c = this.index(x, y); if (field[c] === FAR) c = this.nearest(x, y, false, field);
    out[0] = x; out[1] = y;
    if (c < 0) return false;
    const path = (this.path ||= new Int32Array(256)); let n = 0; path[n++] = c;
    while (n < look && field[c] > 0) {
      let best = c, bd = field[c]; const cx = c % w, cy = (c / w) | 0;
      for (let v = cy > 0 ? cy - 1 : 0; v <= cy + 1 && v < h; v++) for (let u = cx > 0 ? cx - 1 : 0; u <= cx + 1 && u < w; u++) { const m = v * w + u, f = field[m] + (u !== cx && v !== cy ? cell * 0.4 : 0); if (f < bd) { bd = f; best = m; } }
      if (best === c) break; path[n++] = c = best;
    }
    // halve the gap between the last point known to be clear and the first known not to be
    let lo = Math.min(1, n - 1), hi = n;
    const px = (i) => (path[i] % w + 0.5) * cell, py = (i) => (((path[i] / w) | 0) + 0.5) * cell;
    for (let i = n - 1; lo < i; i = (lo + hi) >> 1) { if (this.geo.swept(x, y, px(i), py(i), ACTOR_RADIUS - 1.5)) lo = i; else hi = i; if (hi - lo <= 1) break; }
    out[0] = px(lo); out[1] = py(lo);
    return true;
  }
}
