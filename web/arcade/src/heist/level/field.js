// A fine raster of a finished floor: which room each cell is in and how far the
// nearest wall is. Only for choosing places and checking them; nothing in the
// building is lined up to it. Its cells are the ones contract.walkable() uses.
import { Exact, segDistance } from './exact.js';

const NEAR = 21; // distances this close to a wall are exact

export class Field {
  constructor(floor, panes, rooms, width, height, cell = 8) {
    const w = this.w = Math.ceil(width / cell), h = this.h = Math.ceil(height / cell), n = w * h;
    this.cell = cell;
    this.room = new Int16Array(n).fill(-1);
    this.wall = new Float32Array(n);
    fill(floor, w, h, cell, (y, a, b) => this.wall.fill(1e4, y * w + a, y * w + b));
    for (const p of rooms) fill(p.clear, w, h, cell, (y, a, b) => this.room.fill(p.id, y * w + a, y * w + b));
    for (const loop of floor) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) this.edge(loop[j], loop[i]);
    for (const g of panes) this.edge(g.a, g.b);
    const D = this.wall, s = cell, t = cell * Math.SQRT2;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (D[i] > NEAR) D[i] = Math.min(D[i], D[i - 1] + s, D[i - w] + s, D[i - w - 1] + t, D[i - w + 1] + t); }
    for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (D[i] > NEAR) D[i] = Math.min(D[i], D[i + 1] + s, D[i + w] + s, D[i + w + 1] + t, D[i + w - 1] + t); }
    for (const p of rooms) p.cells = [];
    for (let i = 0; i < n; i++) if (this.room[i] >= 0) rooms[this.room[i]].cells.push(i);
    this.mark = new Int32Array(n); this.stamp = 0;
  }
  edge(a, b) {
    const n = Math.max(1, Math.ceil(Exact.hypot(b[0] - a[0], b[1] - a[1]) / 48)), { w, h, cell, wall } = this;
    for (let k = 0; k < n; k++) {
      const x0 = a[0] + ((b[0] - a[0]) * k) / n, y0 = a[1] + ((b[1] - a[1]) * k) / n, x1 = a[0] + ((b[0] - a[0]) * (k + 1)) / n, y1 = a[1] + ((b[1] - a[1]) * (k + 1)) / n;
      const u0 = Math.max(0, Math.floor((Math.min(x0, x1) - NEAR) / cell)), u1 = Math.min(w - 1, Math.floor((Math.max(x0, x1) + NEAR) / cell));
      const v0 = Math.max(0, Math.floor((Math.min(y0, y1) - NEAR) / cell)), v1 = Math.min(h - 1, Math.floor((Math.max(y0, y1) + NEAR) / cell));
      for (let v = v0; v <= v1; v++) for (let u = u0, i = v * w + u0; u <= u1; u++, i++) if (wall[i]) {
        const d = segDistance(x0, y0, x1, y1, (u + 0.5) * cell, (v + 0.5) * cell);
        if (d < wall[i] && d < NEAR) wall[i] = d;
      }
    }
  }
  index(x, y) { const u = Math.floor(x / this.cell), v = Math.floor(y / this.cell); return u < 0 || v < 0 || u >= this.w || v >= this.h ? -1 : v * this.w + u; }
  at(i) { return [((i % this.w) + 0.5) * this.cell, (Math.floor(i / this.w) + 0.5) * this.cell]; }
  clear(x, y) { const i = this.index(x, y); return i < 0 ? 0 : this.wall[i]; }
  in(x, y) { const i = this.index(x, y); return i < 0 ? -1 : this.room[i]; }
  // The open cell nearest to a point, within a few steps.
  nearest(x, y, ok, reach = 4) {
    const u = Math.floor(x / this.cell), v = Math.floor(y / this.cell);
    let best = -1, bd = Infinity;
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      if (u + i < 0 || v + j < 0 || u + i >= this.w || v + j >= this.h) continue;
      const k = (v + j) * this.w + u + i, d = i * i + j * j;
      if (d < bd && ok(k)) { bd = d; best = k; }
    }
    return best;
  }
  // Is a room one place, with a comfortable way through all of it? A throat that
  // two people cannot pass in is a leftover of the drawing, not a corridor.
  roomy(p, least = 15, big = 36) {
    const { mark, wall, room } = this, seen = ++this.stamp;
    let parts = 0;
    for (const s of p.cells) if (mark[s] !== seen && wall[s] >= least) {
      const queue = [s];
      mark[s] = seen;
      for (let k = 0; k < queue.length; k++) { const i = queue[k]; for (const n of [i + 1, i - 1, i + this.w, i - this.w]) if (mark[n] !== seen && room[n] === p.id && wall[n] >= least) { mark[n] = seen; queue.push(n); } }
      if (queue.length >= big && ++parts > 1) return false;
    }
    return true;
  }
  // Places spread evenly down the middle of a room.
  spread(p, gap, least = 0) {
    const cells = p.cells.filter((i) => this.wall[i] >= least);
    if (!cells.length) return [];
    let top = 0;
    for (const i of cells) top = Math.max(top, this.wall[i]);
    const mid = cells.filter((i) => this.wall[i] >= Math.min(top, 60) * 0.62 && this.wall[i] >= this.ridge(i));
    const list = mid.length ? mid : cells, far = new Float32Array(list.length).fill(1e9), out = [];
    let k = 0;
    for (let i = 0; i < list.length; i++) if (this.wall[list[i]] > this.wall[list[k]]) k = i;
    while (out.length < 60) {
      const q = this.at(list[k]);
      out.push(q);
      let next = -1, nd = gap;
      for (let i = 0; i < list.length; i++) {
        const [x, y] = this.at(list[i]), d = Exact.hypot(x - q[0], y - q[1]);
        if (d < far[i]) far[i] = d;
        const s = Math.min(far[i], gap * 1.6);
        if (s > nd) { nd = s; next = i; }
      }
      if (next < 0) break;
      k = next;
    }
    return out;
  }
  // Everywhere a person of size R can walk to from a point, furniture in place.
  // Asked twice: cell by cell as contract.walkable() does, and with enough to
  // spare that the step between two cells is clear as well.
  roam(x, y, solids, R) {
    const { mark } = this, loose = this.flood(x, y, solids, R, this.mark9 ||= new Int32Array(mark.length)), sure = this.flood(x, y, solids, Exact.hypot(R, this.cell / 2), mark), seen = this.stamp, w = this.w;
    if (!loose || !sure) return Object.assign(() => false, { room: () => 0 });
    const can = (o) => loose(o) && sure(o);
    // How many cells of a room somebody could stand on within `far` of a point.
    can.room = (px, py, far, id) => {
      const k = Math.ceil(far / this.cell), u = Math.floor(px / this.cell), v = Math.floor(py / this.cell);
      let n = 0;
      for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { const c = (v + j) * w + u + i; if (mark[c] === seen && this.room[c] === id && Exact.hypot((u + i + 0.5) * this.cell - px, (v + j + 0.5) * this.cell - py) <= far) n++; }
      return n;
    };
    return can;
  }
  flood(x, y, solids, R, mark) {
    const { wall, w } = this, blocked = ++this.stamp, seen = ++this.stamp;
    for (const q of solids) this.block(q, R, blocked, mark);
    const open = (i) => wall[i] >= R && mark[i] !== blocked, start = this.nearest(x, y, open, 3), queue = [start];
    if (start < 0) return null;
    mark[start] = seen;
    for (let k = 0; k < queue.length; k++) { const i = queue[k]; for (const n of [i + 1, i - 1, i + w, i - w]) if (mark[n] !== seen && open(n)) { mark[n] = seen; queue.push(n); } }
    return (o) => { const i = this.nearest(o.x, o.y, open, 3); return i >= 0 && mark[i] === seen; };
  }
  block(q, R, stamp, mark = this.mark) {
    const { cell, w, h } = this, r = Exact.hypot(q.w, q.h) / 2 + R, x0 = Math.max(0, Math.floor((q.x - r) / cell)), x1 = Math.min(w - 1, Math.floor((q.x + r) / cell)), y0 = Math.max(0, Math.floor((q.y - r) / cell)), y1 = Math.min(h - 1, Math.floor((q.y + r) / cell));
    for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) {
      const dx = (u + 0.5) * cell - q.x, dy = (v + 0.5) * cell - q.y;
      if (Math.abs(dx * q.c + dy * q.s) <= q.w / 2 + R && Math.abs(dy * q.c - dx * q.s) <= q.h / 2 + R) mark[v * w + u] = stamp;
    }
  }
  ridge(i) { const D = this.wall, w = this.w; return Math.max(Math.min(D[i - 1], D[i + 1]), Math.min(D[i - w], D[i + w])) - 0.5; }
}
function fill(loops, w, h, cell, row) {
  const cross = Array.from({ length: h }, () => null);
  for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[j], [bx, by] = loop[i];
    if (ay === by) continue;
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by) / cell - 0.5)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) / cell - 0.5) - 1);
    for (let y = y0; y <= y1; y++) (cross[y] ||= []).push(ax + ((bx - ax) * ((y + 0.5) * cell - ay)) / (by - ay));
  }
  for (let y = 0; y < h; y++) if (cross[y]) {
    const xs = cross[y].sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) { const a = Math.max(0, Math.ceil(xs[i] / cell - 0.5)), b = Math.min(w, Math.ceil(xs[i + 1] / cell - 0.5)); if (b > a) row(y, a, b); }
  }
}
