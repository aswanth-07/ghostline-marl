// The still parts of a building, indexed for speed: walls to slide along, lines
// of sight, a routing grid, which room a point is in, and how light falls.
// One World is shared by every simulation of the same level.
import { ACTOR_RADIUS, inLoop } from '../contract.js';

export const CELL = 32;      // spatial index
export const NAV = 8;        // routing grid; nobody is ever snapped to it
export const LIGHT = 16;     // light grid
const REACH = 14;            // the widest body we resolve against the index
const WALL = 0, GLASS = 1, DOOR = 2;

// Working memory for the searches, shared by every World: only their answers are kept.
const S = { size: 0, stamp: 0 };
function scratch(n) {
  if (n <= S.size) return S;
  S.size = n; S.g = new Float32Array(n); S.from = new Int32Array(n); S.mark = new Uint32Array(n); S.stamp = 0;
  S.heapN = new Int32Array(n * 2 + 8); S.heapF = new Float32Array(n * 2 + 8); S.trail = new Int32Array(n); S.queue = new Int32Array(n);
  S.cell = new Int32Array(n * 6); S.next = new Int32Array(n * 6); S.head = new Int32Array(32);
  return S;
}
const FIELDS = 96; // walking maps kept per building; the oldest goes first

const cache = new WeakMap();
export function worldOf(level) {
  let w = cache.get(level);
  if (!w) cache.set(level, (w = new World(level)));
  return w;
}

// Lists of item ids per cell, packed as offsets + items.
class CellIndex {
  constructor(cols, rows) { this.cols = cols; this.rows = rows; this.lists = Array.from({ length: cols * rows }, () => []); }
  put(cx, cy, id) { if (cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows) this.lists[cy * this.cols + cx].push(id); }
  pack() {
    const n = this.lists.length, off = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) off[i + 1] = off[i] + this.lists[i].length;
    const items = new Int32Array(off[n]);
    for (let i = 0; i < n; i++) items.set(this.lists[i], off[i]);
    this.lists = null; this.off = off; this.items = items;
    return this;
  }
}

function segCellDistance(ax, ay, bx, by, x0, y0, x1, y1) {
  // Distance from a segment to a cell, exact enough for a conservative index:
  // clip against the cell, then fall back to corner and end distances.
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay; let hit = true;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) { hit = false; break; } } else { const r = q / p; if (p < 0) { if (r > t1) { hit = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { hit = false; break; } if (r < t1) t1 = r; } }
  }
  if (hit) return 0;
  const box = (x, y) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
  let best = Math.min(box(ax, ay), box(bx, by)); const l = dx * dx + dy * dy || 1;
  for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
    const t = Math.min(1, Math.max(0, ((cx - ax) * dx + (cy - ay) * dy) / l));
    best = Math.min(best, Math.hypot(cx - ax - dx * t, cy - ay - dy * t));
  }
  return best;
}

export class World {
  constructor(level) {
    this.level = level; this.width = level.width; this.height = level.height;
    this.cols = Math.ceil(level.width / CELL) + 1; this.rows = Math.ceil(level.height / CELL) + 1;
    this.buildWalls(); this.buildProps(); this.buildNav(); this.buildRooms(); this.buildLight(); this.buildDoors();
  }

  // ---------------------------------------------------------------- geometry
  buildWalls() {
    const s = [], kind = [], ref = [];
    const add = (a, b, k, r) => { if (a[0] !== b[0] || a[1] !== b[1]) { s.push(a[0], a[1], b[0], b[1]); kind.push(k); ref.push(r); } };
    for (const loop of this.level.floor) for (let i = 0; i < loop.length; i++) add(loop[i], loop[(i + 1) % loop.length], WALL, 0);
    this.level.glass.forEach((g, i) => add(g.a, g.b, GLASS, i));
    this.level.doors.forEach((d, i) => add(d.a, d.b, DOOR, i));
    this.seg = Float64Array.from(s); this.segKind = Uint8Array.from(kind); this.segRef = Int32Array.from(ref);
    const walk = new CellIndex(this.cols, this.rows);
    for (let i = 0; i < kind.length; i++) this.eachCell(this.seg, i, REACH, (cx, cy) => walk.put(cx, cy, i));
    this.walk = walk.pack();
  }

  eachCell(seg, i, pad, fn) {
    const ax = seg[i * 4], ay = seg[i * 4 + 1], bx = seg[i * 4 + 2], by = seg[i * 4 + 3];
    const x0 = Math.floor((Math.min(ax, bx) - pad) / CELL), x1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
    const y0 = Math.floor((Math.min(ay, by) - pad) / CELL), y1 = Math.floor((Math.max(ay, by) + pad) / CELL);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (segCellDistance(ax, ay, bx, by, x * CELL, y * CELL, (x + 1) * CELL, (y + 1) * CELL) <= pad + 0.01) fn(x, y);
    }
  }

  buildProps() {
    const props = this.level.props, solid = props.filter((p) => p.solid);
    this.boxId = Int32Array.from(solid, (p) => p.id);
    this.box = new Float64Array(solid.length * 6); // x y cos sin halfW halfH
    solid.forEach((p, i) => this.box.set([p.x, p.y, Math.cos(p.angle), Math.sin(p.angle), p.w / 2, p.h / 2], i * 6));
    const near = new CellIndex(this.cols, this.rows);
    solid.forEach((p, i) => {
      const c = Math.abs(Math.cos(p.angle)), s = Math.abs(Math.sin(p.angle)), ex = (p.w * c + p.h * s) / 2 + REACH, ey = (p.w * s + p.h * c) / 2 + REACH;
      for (let y = Math.floor((p.y - ey) / CELL); y <= Math.floor((p.y + ey) / CELL); y++) for (let x = Math.floor((p.x - ex) / CELL); x <= Math.floor((p.x + ex) / CELL); x++) near.put(x, y, i);
    });
    this.boxes = near.pack();
    // Sight: walls, shut doors and tall things. Low solid things only hide a crouched runner.
    const s = [], kind = [], ref = [], low = [];
    for (let i = 0; i < this.segKind.length; i++) if (this.segKind[i] !== GLASS) { s.push(this.seg[i * 4], this.seg[i * 4 + 1], this.seg[i * 4 + 2], this.seg[i * 4 + 3]); kind.push(this.segKind[i]); ref.push(this.segRef[i]); }
    const edges = (p, out, inset) => {
      const c = Math.cos(p.angle), q = Math.sin(p.angle), w = Math.max(1, p.w / 2 - inset), h = Math.max(1, p.h / 2 - inset);
      const at = (u, v) => [p.x + u * c - v * q, p.y + u * q + v * c], k = [at(-w, -h), at(w, -h), at(w, h), at(-w, h)];
      for (let i = 0; i < 4; i++) out.push(k[i][0], k[i][1], k[(i + 1) % 4][0], k[(i + 1) % 4][1]);
    };
    for (const p of props) if (p.tall) { const n = s.length; edges(p, s, 1); for (let i = n; i < s.length; i += 4) { kind.push(WALL); ref.push(0); } } else if (p.solid) edges(p, low, 1);
    this.sightSeg = Float64Array.from(s); this.sightKind = Uint8Array.from(kind); this.sightRef = Int32Array.from(ref);
    this.lowSeg = Float64Array.from(low);
    const sight = new CellIndex(this.cols, this.rows), lows = new CellIndex(this.cols, this.rows);
    for (let i = 0; i < kind.length; i++) this.eachCell(this.sightSeg, i, 0.5, (x, y) => sight.put(x, y, i));
    for (let i = 0; i < low.length / 4; i++) this.eachCell(this.lowSeg, i, 0.5, (x, y) => lows.put(x, y, i));
    this.sight = sight.pack(); this.lows = lows.pack();
  }

  // Push a circle out of everything it overlaps, deepest first, so a body
  // slides along joined walls and round corners without catching. Writes px, py
  // and the last contact normal nx, ny; returns true when it touched anything.
  resolve(x, y, r, shut, pane) {
    const { seg, segKind, segRef, walk, box, boxes } = this; let touched = false;
    this.nx = 0; this.ny = 0; this.touchDoor = -1;
    for (let pass = 0; pass < 5; pass++) {
      const cx = (x / CELL) | 0, cy = (y / CELL) | 0;
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) break;
      const cell = cy * this.cols + cx; let depth = 0.001, nx = 0, ny = 0, door = -1;
      for (let k = walk.off[cell], end = walk.off[cell + 1]; k < end; k++) {
        const i = walk.items[k], kind = segKind[i];
        if (kind !== WALL && (kind === DOOR ? !shut[segRef[i]] : !pane[segRef[i]])) continue;
        const j = i * 4, ax = seg[j], ay = seg[j + 1], dx = seg[j + 2] - ax, dy = seg[j + 3] - ay;
        let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy); t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ux = x - ax - dx * t, uy = y - ay - dy * t, d2 = ux * ux + uy * uy;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (r - d > depth) { depth = r - d; if (d > 1e-6) { nx = ux / d; ny = uy / d; } else { const l = Math.hypot(dx, dy); nx = -dy / l; ny = dx / l; } door = kind === DOOR ? segRef[i] : -1; }
      }
      for (let k = boxes.off[cell], end = boxes.off[cell + 1]; k < end; k++) {
        const j = boxes.items[k] * 6, c = box[j + 2], s = box[j + 3], hw = box[j + 4], hh = box[j + 5], ox = x - box[j], oy = y - box[j + 1];
        const u = ox * c + oy * s, v = oy * c - ox * s, qu = u < -hw ? -hw : u > hw ? hw : u, qv = v < -hh ? -hh : v > hh ? hh : v;
        let du = u - qu, dv = v - qv, gap;
        if (du === 0 && dv === 0) { // centre inside: leave by the nearest side
          const pu = hw - Math.abs(u), pv = hh - Math.abs(v);
          if (pu < pv) { du = u < 0 ? -1 : 1; gap = r + pu; } else { dv = v < 0 ? -1 : 1; gap = r + pv; }
        } else { const d2 = du * du + dv * dv; if (d2 >= r * r) continue; const d = Math.sqrt(d2); du /= d; dv /= d; gap = r - d; }
        if (gap > depth) { depth = gap; nx = du * c - dv * s; ny = du * s + dv * c; door = -1; }
      }
      if (nx === 0 && ny === 0) break;
      x += nx * depth; y += ny * depth; this.nx = nx; this.ny = ny; touched = true; if (door >= 0) this.touchDoor = door;
    }
    this.px = x; this.py = y;
    return touched;
  }

  // Can a crossing segment be found in `index` between two points? Walks the
  // cells the line passes through and stops at the first hit.
  crosses(x0, y0, x1, y1, index, seg, kind, ref, shut) {
    const dx = x1 - x0, dy = y1 - y0; let cx = Math.floor(x0 / CELL), cy = Math.floor(y0 / CELL);
    const ex = Math.floor(x1 / CELL), ey = Math.floor(y1 / CELL), sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const ix = dx !== 0 ? Math.abs(CELL / dx) : Infinity, iy = dy !== 0 ? Math.abs(CELL / dy) : Infinity;
    let tx = dx !== 0 ? ((dx > 0 ? (cx + 1) * CELL - x0 : x0 - cx * CELL) / Math.abs(dx)) : Infinity;
    let ty = dy !== 0 ? ((dy > 0 ? (cy + 1) * CELL - y0 : y0 - cy * CELL) / Math.abs(dy)) : Infinity;
    for (let guard = 0; guard < 400; guard++) {
      if (cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows) {
        const cell = cy * this.cols + cx;
        for (let k = index.off[cell], end = index.off[cell + 1]; k < end; k++) {
          const i = index.items[k];
          if (kind !== null && kind[i] === DOOR && !shut[ref[i]]) continue;
          const j = i * 4, ax = seg[j], ay = seg[j + 1], bx = seg[j + 2], by = seg[j + 3];
          const d1 = dx * (ay - y0) - dy * (ax - x0), d2 = dx * (by - y0) - dy * (bx - x0);
          if ((d1 > 0) === (d2 > 0)) continue;
          const ux = bx - ax, uy = by - ay, d3 = ux * (y0 - ay) - uy * (x0 - ax), d4 = ux * (y1 - ay) - uy * (x1 - ax);
          if ((d3 > 0) !== (d4 > 0)) return true;
        }
      }
      if (cx === ex && cy === ey) return false;
      if (tx < ty) { if (tx > 1) return false; tx += ix; cx += sx; } else { if (ty > 1) return false; ty += iy; cy += sy; }
    }
    return false;
  }
  clear(x0, y0, x1, y1, shut) { return !this.crosses(x0, y0, x1, y1, this.sight, this.sightSeg, this.sightKind, this.sightRef, shut); }
  // Something waist-high between them: hides a crouched runner who is close to it.
  covered(x0, y0, x1, y1) {
    const dx = x0 - x1, dy = y0 - y1, d = Math.hypot(dx, dy); if (d < 30) return false;
    const k = Math.min(1, 46 / d);
    return this.crosses(x1, y1, x1 + dx * k, y1 + dy * k, this.lows, this.lowSeg, null, null, null);
  }

  // ----------------------------------------------------------------- routing
  buildNav() {
    const w = (this.nw = Math.ceil(this.width / NAV)), h = (this.nh = Math.ceil(this.height / NAV)), open = (this.open = new Uint8Array(w * h));
    // Even-odd scanlines fill the floor much faster than a point test per cell.
    const xs = [];
    for (let y = 0; y < h; y++) {
      const py = (y + 0.5) * NAV; xs.length = 0;
      for (const loop of this.level.floor) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const [xi, yi] = loop[i], [xj, yj] = loop[j];
        if ((yi > py) !== (yj > py)) xs.push(((xj - xi) * (py - yi)) / (yj - yi) + xi);
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] / NAV - 0.5)); x < w && (x + 0.5) * NAV < xs[k + 1]; x++) open[y * w + x] = 1;
    }
    this.floorCells = Uint8Array.from(open);
    const R = ACTOR_RADIUS;
    const block = (ax, ay, bx, by, out) => {
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - R) / NAV)), x1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + R) / NAV));
      const y0 = Math.max(0, Math.floor((Math.min(ay, by) - R) / NAV)), y1 = Math.min(h - 1, Math.floor((Math.max(ay, by) + R) / NAV));
      const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) * NAV - ax, py = (y + 0.5) * NAV - ay; let t = (px * dx + py * dy) / l; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ux = px - dx * t, uy = py - dy * t;
        if (ux * ux + uy * uy < R * R) { if (out) out.push(y * w + x); else open[y * w + x] = 0; }
      }
    };
    for (let i = 0; i < this.segKind.length; i++) if (this.segKind[i] !== DOOR) block(this.seg[i * 4], this.seg[i * 4 + 1], this.seg[i * 4 + 2], this.seg[i * 4 + 3]);
    for (let i = 0; i < this.boxId.length; i++) {
      const j = i * 6, bx = this.box[j], by = this.box[j + 1], c = this.box[j + 2], s = this.box[j + 3], hw = this.box[j + 4] + R, hh = this.box[j + 5] + R, r = Math.hypot(hw, hh);
      for (let y = Math.max(0, Math.floor((by - r) / NAV)); y <= Math.min(h - 1, Math.floor((by + r) / NAV)); y++) for (let x = Math.max(0, Math.floor((bx - r) / NAV)); x <= Math.min(w - 1, Math.floor((bx + r) / NAV)); x++) {
        const px = (x + 0.5) * NAV - bx, py = (y + 0.5) * NAV - by;
        if (Math.abs(px * c + py * s) <= hw && Math.abs(py * c - px * s) <= hh) open[y * w + x] = 0;
      }
    }
    // A corner boxed in by furniture is no floor at all: nobody stands there, is sent there or crawls out there.
    const s = this.level.spawn, far = s && this.field(open, s.x, s.y); if (s) { let all = 0, mine = 0; for (let c = 0; c < open.length; c++) if (open[c]) { all++; if (far[c] !== 65535) mine++; } if (mine * 2 > all) for (let c = 0; c < open.length; c++) if (far[c] === 65535) open[c] = 0; }
    this.doorCells = this.level.doors.map((d) => { const out = []; block(d.a[0], d.a[1], d.b[0], d.b[1], out); return Int32Array.from(out.filter((c) => open[c])); });
    // Steps next to a wall cost more, so people walk down the middle of a hall.
    const near = (this.hug = new Uint8Array(w * h));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (open[y * w + x]) {
      let d = 3;
      for (let j = -2; j <= 2 && d > 1; j++) for (let i = -2; i <= 2; i++) { const u = x + i, v = y + j; if (u < 0 || v < 0 || u >= w || v >= h || !open[v * w + u]) d = Math.min(d, Math.max(Math.abs(i), Math.abs(j))); }
      near[y * w + x] = d === 1 ? 14 : d === 2 ? 5 : 0;
    }
    this.fields = new Map();
  }

  cellOf(x, y) {
    const cx = (x / NAV) | 0, cy = (y / NAV) | 0;
    return cx < 0 || cy < 0 || cx >= this.nw || cy >= this.nh ? -1 : cy * this.nw + cx;
  }
  nearOpen(open, x, y, reach = 5) {
    const c = this.cellOf(x, y); if (c >= 0 && open[c]) return c;
    const cx = Math.floor(x / NAV), cy = Math.floor(y / NAV); let best = -1, bd = Infinity;
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const u = cx + i, v = cy + j; if (u < 0 || v < 0 || u >= this.nw || v >= this.nh || !open[v * this.nw + u]) continue;
      const dx = (u + 0.5) * NAV - x, dy = (v + 0.5) * NAV - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = v * this.nw + u; }
    }
    return best;
  }
  // Straight walk between two points over open cells.
  strideClear(open, x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, n = Math.ceil(Math.hypot(dx, dy) / 5), w = this.nw;
    for (let i = 0; i <= n; i++) { const t = n ? i / n : 0, c = (((y0 + dy * t) / NAV) | 0) * w + (((x0 + dx * t) / NAV) | 0); if (!open[c]) return false; }
    return true;
  }
  // Weighted A* with pulled strings. Writes corner points to `out`
  // (x, y pairs) and returns how many, or -1 when there is no way.
  route(open, x0, y0, x1, y1, out) {
    if (this.strideClear(open, x0, y0, x1, y1)) { out[0] = x1; out[1] = y1; return 1; }
    const s = this.nearOpen(open, x0, y0), e = this.nearOpen(open, x1, y1); if (s < 0 || e < 0) return -1;
    const { nw: w, hug } = this, { g, from, mark, heapN, heapF, trail } = scratch(open.length), stamp = ++S.stamp, ex = e % w, ey = (e / w) | 0;
    let size = 0;
    const push = (n, f) => { let i = size++; while (i > 0) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heapF[i] = heapF[p]; heapN[i] = heapN[p]; i = p; } heapF[i] = f; heapN[i] = n; };
    const h = (c) => { const dx = Math.abs((c % w) - ex), dy = Math.abs(((c / w) | 0) - ey); return (dx > dy ? 10 * dx + 4 * dy : 10 * dy + 4 * dx) * 1.35; };
    g[s] = 0; from[s] = -1; mark[s] = stamp; push(s, h(s)); let found = s === e;
    while (size && !found) {
      const n = heapN[0], f = heapF[0]; size--;
      if (size) { const lf = heapF[size], ln = heapN[size]; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= size) break; if (c + 1 < size && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= lf) break; heapF[i] = heapF[c]; heapN[i] = heapN[c]; i = c; } heapF[i] = lf; heapN[i] = ln; }
      if (f > g[n] + h(n) + 0.01) continue;
      const cx = n % w, gn = g[n];
      for (let k = 0; k < 8; k++) {
        const ox = k === 0 || k === 4 || k === 5 ? 1 : k === 1 || k === 6 || k === 7 ? -1 : 0, oy = k === 2 || k === 4 || k === 6 ? 1 : k === 3 || k === 5 || k === 7 ? -1 : 0;
        const u = cx + ox; if (u < 0 || u >= w) continue; const m = n + ox + oy * w;
        if (m < 0 || m >= open.length || !open[m] || (k > 3 && (!open[n + ox] || !open[n + oy * w]))) continue;
        const cost = gn + (k > 3 ? 14 : 10) + hug[m];
        if (mark[m] === stamp && g[m] <= cost) continue;
        mark[m] = stamp; g[m] = cost; from[m] = n;
        if (m === e) { found = true; break; }
        push(m, cost + h(m));
      }
    }
    if (!found) return -1;
    let n = 0; for (let c = e; c >= 0; c = from[c]) trail[n++] = c;
    return this.pull(open, trail, n, x0, y0, x1, y1, out);
  }
  // Pull the string: from a trail of cells (goal first) keep only the corners.
  pull(open, trail, n, x0, y0, x1, y1, out) {
    const w = this.nw, max = out.length >> 1;
    let count = 0, ax = x0, ay = y0, i = n - 1, last = trail[n - 1];
    if (!this.strideClear(open, ax, ay, (last % w + 0.5) * NAV, (((last / w) | 0) + 0.5) * NAV)) { ax = (last % w + 0.5) * NAV; ay = (((last / w) | 0) + 0.5) * NAV; out[count * 2] = ax; out[count * 2 + 1] = ay; count++; }
    while (i > 0 && count < max - 1) {
      let far = i - 1, step = 1; // gallop ahead, then back off
      while (far - step >= 0 && this.strideClear(open, ax, ay, (trail[far - step] % w + 0.5) * NAV, (((trail[far - step] / w) | 0) + 0.5) * NAV)) { far -= step; step = Math.min(step * 2, 32); }
      while (step > 1) { step >>= 1; if (far - step >= 0 && this.strideClear(open, ax, ay, (trail[far - step] % w + 0.5) * NAV, (((trail[far - step] / w) | 0) + 0.5) * NAV)) far -= step; }
      i = far; ax = (trail[i] % w + 0.5) * NAV; ay = (((trail[i] / w) | 0) + 0.5) * NAV; out[count * 2] = ax; out[count * 2 + 1] = ay; count++;
    }
    if (count) { const px = out[count * 2 - 2], py = out[count * 2 - 1]; if (this.strideClear(open, px, py, x1, y1) && Math.hypot(px - x1, py - y1) < NAV * 2) { out[count * 2 - 2] = x1; out[count * 2 - 1] = y1; } }
    return count;
  }
  // The same for a place people keep going to (a desk, a door, a kettle): one
  // map of the whole building per place, then every walk there is almost free.
  // `key` says which locked doors `open` leaves out.
  follow(open, key, x0, y0, x1, y1, out) {
    if (this.strideClear(open, x0, y0, x1, y1)) { out[0] = x1; out[1] = y1; return 1; }
    const s = this.nearOpen(open, x0, y0), e = this.nearOpen(open, x1, y1); if (s < 0 || e < 0) return -1;
    const id = key * open.length + e; let cost = this.fields.get(id);
    if (!cost) { if (this.fields.size >= FIELDS) this.fields.delete(this.fields.keys().next().value); this.fields.set(id, (cost = this.costs(open, e))); }
    if (cost[s] === 65535) return -1;
    const { queue: walk, trail } = scratch(open.length), w = this.nw; let n = 0, c = s;
    while (c !== e && n < walk.length) {
      walk[n++] = c; let best = c, bc = cost[c]; const cx = c % w;
      for (let k = 0; k < 8; k++) {
        const ox = k === 0 || k === 4 || k === 5 ? 1 : k === 1 || k === 6 || k === 7 ? -1 : 0, oy = k === 2 || k === 4 || k === 6 ? 1 : k === 3 || k === 5 || k === 7 ? -1 : 0;
        const u = cx + ox; if (u < 0 || u >= w) continue; const m = c + ox + oy * w;
        if (m < 0 || m >= open.length || !open[m] || (k > 3 && (!open[c + ox] || !open[c + oy * w]))) continue;
        if (cost[m] < bc) { bc = cost[m]; best = m; }
      }
      if (best === c) return -1; c = best;
    }
    walk[n++] = e; for (let i = 0; i < n; i++) trail[i] = walk[n - 1 - i];
    return this.pull(open, trail, n, x0, y0, x1, y1, out);
  }
  costs(open, e) {
    const out = new Uint16Array(open.length).fill(65535), { cell, next, head } = scratch(open.length), w = this.nw, hug = this.hug; head.fill(-1);
    let free = 0, left = 1, at = 0; cell[free] = e; next[free] = -1; head[0] = free++; out[e] = 0;
    while (left > 0) {
      const slot = at & 31, i = head[slot]; if (i < 0) { at++; continue; }
      head[slot] = next[i]; left--; const n = cell[i]; if (out[n] !== at) continue;
      const cx = n % w, pay = hug[n];
      for (let k = 0; k < 8; k++) {
        const ox = k === 0 || k === 4 || k === 5 ? 1 : k === 1 || k === 6 || k === 7 ? -1 : 0, oy = k === 2 || k === 4 || k === 6 ? 1 : k === 3 || k === 5 || k === 7 ? -1 : 0;
        const u = cx + ox; if (u < 0 || u >= w) continue; const m = n + ox + oy * w;
        if (m < 0 || m >= open.length || !open[m] || (k > 3 && (!open[n + ox] || !open[n + oy * w]))) continue;
        const c = at + (k > 3 ? 14 : 10) + pay; if (c >= out[m] || c > 65000 || free >= cell.length) continue;
        out[m] = c; cell[free] = m; next[free] = head[c & 31]; head[c & 31] = free++; left++;
      }
    }
    return out;
  }
  // Walking distance from a point to every cell, in units (65535 = no way).
  field(open, x, y, out = new Uint16Array(this.nw * this.nh)) {
    out.fill(65535); const s = this.nearOpen(open, x, y); if (s < 0) return out;
    const q = scratch(open.length).queue, w = this.nw, size = open.length; let head = 0, tail = 0; q[tail++] = s; out[s] = 0;
    while (head < tail) {
      const c = q[head++], d = out[c] + NAV, x_ = c % w;
      if (x_ + 1 < w && open[c + 1] && out[c + 1] === 65535) { out[c + 1] = d; q[tail++] = c + 1; }
      if (x_ > 0 && open[c - 1] && out[c - 1] === 65535) { out[c - 1] = d; q[tail++] = c - 1; }
      if (c + w < size && open[c + w] && out[c + w] === 65535) { out[c + w] = d; q[tail++] = c + w; }
      if (c - w >= 0 && open[c - w] && out[c - w] === 65535) { out[c - w] = d; q[tail++] = c - w; }
    }
    return out;
  }

  // ------------------------------------------------------------------- rooms
  buildRooms() {
    const w = this.nw, h = this.nh, room = (this.roomGrid = new Int16Array(w * h).fill(-1)), rooms = this.level.rooms;
    rooms.forEach((r, i) => {
      let x0 = Infinity, y0 = Infinity, x1 = 0, y1 = 0; for (const [x, y] of r.polygon) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (let y = Math.max(0, Math.floor(y0 / NAV)); y <= Math.min(h - 1, Math.floor(y1 / NAV)); y++) for (let x = Math.max(0, Math.floor(x0 / NAV)); x <= Math.min(w - 1, Math.floor(x1 / NAV)); x++) {
        const c = y * w + x; if (this.floorCells[c] && inLoop(r.polygon, (x + 0.5) * NAV, (y + 0.5) * NAV)) room[c] = i;
      }
    });
    // Middle of each room on open floor, for people sent to "check the kitchen".
    this.heart = rooms.map((r, i) => {
      let sx = 0, sy = 0, n = 0; for (let c = 0; c < room.length; c++) if (room[c] === i && this.open[c]) { sx += (c % w + 0.5) * NAV; sy += (((c / w) | 0) + 0.5) * NAV; n++; }
      if (!n) return null;
      const c = this.nearOpen(this.open, sx / n, sy / n, 24); return c < 0 || room[c] !== i ? this.firstOpen(i) : { x: (c % w + 0.5) * NAV, y: (((c / w) | 0) + 0.5) * NAV };
    });
    this.toRoom = this.heart.map((p) => (p ? this.field(this.open, p.x, p.y) : null));
    // Rooms you could slip into next from each room.
    const walk = (i, j) => (this.toRoom[i] && this.heart[j] ? this.toRoom[i][this.cellOf(this.heart[j].x, this.heart[j].y)] : 65535);
    this.next = rooms.map((_, i) => { const near = rooms.map((_, j) => j).filter((j) => j !== i && walk(i, j) < 65535).sort((p, q) => walk(i, p) - walk(i, q) || p - q); const doors = this.level.doors.filter((d) => d.rooms.includes(i)).map((d) => d.rooms[0] === i ? d.rooms[1] : d.rooms[0]); return [...new Set([...near.slice(0, 3), ...doors.filter((j) => near.includes(j))])]; });
    let n = 0; for (let c = 0; c < this.open.length; c++) n += this.open[c]; this.area = n * NAV * NAV;
  }
  firstOpen(i) { for (let c = 0; c < this.roomGrid.length; c++) if (this.roomGrid[c] === i && this.open[c]) return { x: (c % this.nw + 0.5) * NAV, y: (((c / this.nw) | 0) + 0.5) * NAV }; return null; }
  roomAt(x, y) { const c = this.cellOf(x, y); return c < 0 ? -1 : this.roomGrid[c]; }

  // ------------------------------------------------------------------- light
  buildLight() {
    const w = (this.lw = Math.ceil(this.width / LIGHT)), h = (this.lh = Math.ceil(this.height / LIGHT)), shut = new Uint8Array(this.level.doors.length);
    this.lamp = this.level.lights.map((l) => {
      const cells = [], glow = [], r = l.radius * 1.15;
      for (let y = Math.max(0, Math.floor((l.y - r) / LIGHT)); y <= Math.min(h - 1, Math.floor((l.y + r) / LIGHT)); y++) for (let x = Math.max(0, Math.floor((l.x - r) / LIGHT)); x <= Math.min(w - 1, Math.floor((l.x + r) / LIGHT)); x++) {
        const px = (x + 0.5) * LIGHT, py = (y + 0.5) * LIGHT, d = Math.hypot(px - l.x, py - l.y) / r; if (d >= 1) continue;
        if (d * r > 20 && !this.clear(l.x, l.y, px, py, shut)) continue;
        cells.push(y * w + x); glow.push(0.72 * (1 - d * d));
      }
      return { cells: Int32Array.from(cells), glow: Float32Array.from(glow) };
    });
    this.roomOfLamp = this.level.lights.map((l) => this.roomAt(l.x, l.y));
    // Every light cell's room, for the general glow of a lit room.
    this.lightRoom = new Int16Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.lightRoom[y * w + x] = this.roomAt((x + 0.5) * LIGHT, (y + 0.5) * LIGHT);
  }

  // ------------------------------------------------------------------- doors
  buildDoors() {
    // Which door, if any, a body at this spot is about to use.
    const w = (this.dw = Math.ceil(this.width / LIGHT)), h = Math.ceil(this.height / LIGHT), near = (this.doorNear = new Int16Array(w * h).fill(-1)), best = new Float32Array(w * h).fill(Infinity);
    this.door = this.level.doors.map((d, i) => {
      const [ax, ay] = d.a, [bx, by] = d.b, dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, x = (ax + bx) / 2, y = (ay + by) / 2, R = l / 2 + 34;
      for (let cy = Math.max(0, Math.floor((y - R) / LIGHT)); cy <= Math.min(h - 1, Math.floor((y + R) / LIGHT)); cy++) for (let cx = Math.max(0, Math.floor((x - R) / LIGHT)); cx <= Math.min(w - 1, Math.floor((x + R) / LIGHT)); cx++) {
        const px = (cx + 0.5) * LIGHT, py = (cy + 0.5) * LIGHT, t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (l * l))), q = Math.hypot(px - ax - dx * t, py - ay - dy * t);
        if (q < 42 && q < best[cy * w + cx]) { best[cy * w + cx] = q; near[cy * w + cx] = i; }
      }
      return { x, y, nx: -dy / l, ny: dx / l, ax, ay, dx, dy, l };
    });
  }
  doorAt(x, y) { const cx = (x / LIGHT) | 0, cy = (y / LIGHT) | 0; return cx < 0 || cy < 0 || cx >= this.dw ? -1 : this.doorNear[cy * this.dw + cx] ?? -1; }
}
