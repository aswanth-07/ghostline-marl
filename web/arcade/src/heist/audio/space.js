// How sound travels through the building. A coarse field of walking distance is
// flooded out from the listener a little at a time; a sound round two corners is
// quieter, duller, wetter, and comes from the doorway it leaks through.
import { inLoop, segDistance } from '../contract.js';
import { clamp, dB } from './dsp.js';
import { floorKind } from './foley.js';

const CELL = 16, FAR = 1e9;
const LIVE = { marble: 1, checker: 0.9, concrete: 0.8, parquet: 0.62, wood: 0.55, carpet: 0.26, grate: 0.72, brass: 0.95, glass: 0.95, rubber: 0.4, soil: 0.2, gravel: 0.35, frost: 0.7, water: 1.1 };

export class Space {
  constructor(level) {
    this.level = level; const w = (this.w = Math.ceil(level.width / CELL)), h = (this.h = Math.ceil(level.height / CELL)), n = w * h;
    this.open = new Uint8Array(n); this.door = new Int16Array(n).fill(-1); this.dist = [new Float64Array(n).fill(FAR), new Float64Array(n).fill(FAR)]; this.back = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)]; this.shut = [new Uint8Array(n), new Uint8Array(n)];
    this.now = 0; this.queue = new Int32Array(n + 1); this.inq = new Uint8Array(n); this.head = this.tail = this.count = 0; this.busy = false; this.from = -1; this.x = level.spawn.x; this.y = level.spawn.y; this.closed = new Uint8Array(level.doors.length).fill(1); this.stale = true;
    // Rows of the floor by crossing count: the same even-odd rule as onFloor, once per row instead of once per cell.
    for (let y = 0; y < h; y++) {
      const py = (y + 0.5) * CELL, cross = [];
      for (const loop of level.floor) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [xi, yi] = loop[i], [xj, yj] = loop[j]; if (yi > py !== yj > py) cross.push(((xj - xi) * (py - yi)) / (yj - yi) + xi); }
      cross.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cross.length; k += 2) for (let x = Math.max(0, Math.ceil(cross[k] / CELL - 0.5)); x < w && (x + 0.5) * CELL < cross[k + 1]; x++) this.open[y * w + x] = 1;
    }
    const mark = (a, b, pad, fn) => { for (let y = Math.max(0, Math.floor((Math.min(a[1], b[1]) - pad) / CELL)); y <= Math.min(h - 1, Math.floor((Math.max(a[1], b[1]) + pad) / CELL)); y++) for (let x = Math.max(0, Math.floor((Math.min(a[0], b[0]) - pad) / CELL)); x <= Math.min(w - 1, Math.floor((Math.max(a[0], b[0]) + pad) / CELL)); x++) if (segDistance(a[0], a[1], b[0], b[1], (x + 0.5) * CELL, (y + 0.5) * CELL) <= pad) fn(y * w + x); };
    level.doors.forEach((d, i) => mark(d.a, d.b, 12, (c) => { this.open[c] = 1; this.door[c] = i; }));
    for (const g of level.glass || []) mark(g.a, g.b, 9, (c) => { if (this.door[c] < 0) this.door[c] = -2; });
    this.rooms = (level.rooms || []).map((r) => { let a = 0; const p = r.polygon || []; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; const area = Math.abs(a) / 2, floor = floorKind(r.floor), live = LIVE[floor], side = Math.sqrt(area), vault = r.kind === 'vault'; return { id: r.id, kind: String(r.kind || ''), floor, area, polygon: p, access: r.access, decay: clamp(0.2 + side * 0.0042 * live, 0.25, 2.6) * (vault ? 1.4 : 1), damp: (1500 + 5200 * live) * (vault ? 1.25 : 1), size: clamp(side / 480, 0.08, 1), wet: 0.35 + 0.45 * live }; });
    this.hall = { id: -1, kind: 'hall', floor: this.rooms[0]?.floor || 'concrete', area: 30000, decay: 0.95, damp: 4200, size: 0.32, wet: 0.6 };
    const pale = this.rooms.filter((r) => r.access !== 'secure').map((r) => r.floor); this.hall.floor = pale.sort((a, b) => pale.filter((v) => v === b).length - pale.filter((v) => v === a).length)[0] || this.hall.floor;
  }
  cell(x, y) { return clamp(Math.floor(y / CELL), 0, this.h - 1) * this.w + clamp(Math.floor(x / CELL), 0, this.w - 1); }
  room(x, y) { for (const r of this.rooms) if (inLoop(r.polygon, x, y)) return r; return this.hall; }
  listen(x, y) { this.x = x; this.y = y; if (this.cell(x, y) !== this.from) this.stale = true; }
  setDoor(i, open) { const c = open ? 0 : 1; if (this.closed[i] !== undefined && this.closed[i] !== c) { this.closed[i] = c; this.stale = true; } }
  // Carry the flood on by at most `budget` cells; swap in the new field when it is whole.
  work(budget = 1200) {
    const { w, h, open, door, queue, inq } = this, size = queue.length, next = 1 - this.now, dist = this.dist[next], back = this.back[next], shut = this.shut[next];
    if (!this.busy) { if (!this.stale) return; this.stale = false; this.busy = true; dist.fill(FAR); back.fill(-1); shut.fill(0); inq.fill(0); let c = (this.from = this.cell(this.x, this.y)); if (!open[c]) { let best = -1, bd = 99; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const k = c + j * w + i; if (open[k] && i * i + j * j < bd) { bd = i * i + j * j; best = k; } } if (best >= 0) c = best; } dist[c] = 0; queue[0] = c; this.head = 0; this.tail = 1; this.count = 1; }
    while (this.count && budget-- > 0) {
      const c = queue[this.head]; this.head = this.head + 1 === size ? 0 : this.head + 1; this.count--; inq[c] = 0; const cx = c % w, cy = (c / w) | 0, d = dist[c];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!i && !j) continue; const x = cx + i, y = cy + j; if (x < 0 || y < 0 || x >= w || y >= h) continue; const k = y * w + x; if (!open[k]) continue; if (i && j && (!open[cy * w + x] || !open[y * w + cx])) continue;
        const e = door[k], enter = e !== door[c] && (e === -2 || (e >= 0 && this.closed[e])), nd = d + (i && j ? 22.6 : 16) + (enter ? 130 : 0);
        if (nd < dist[k] - 0.01) { dist[k] = nd; back[k] = c; shut[k] = Math.min(9, shut[c] + (enter ? 1 : 0)); if (!inq[k]) { inq[k] = 1; queue[this.tail] = k; this.tail = this.tail + 1 === size ? 0 : this.tail + 1; this.count++; } }
      }
    }
    if (!this.count) { this.busy = false; this.now = next; this.ready = true; }
  }
  // What a sound at (x, y) is like from here. Written into `out` to stay free of garbage.
  hear(x, y, out, reach = 1) {
    const dx = x - this.x, dy = y - this.y, direct = Math.hypot(dx, dy); let far = direct * 1.6 + 60, shut = 1, ax = dx, ay = dy;
    if (this.ready) {
      const dist = this.dist[this.now], back = this.back[this.now], w = this.w; let c = this.cell(x, y);
      if (dist[c] >= FAR) for (const k of [c + 1, c - 1, c + w, c - w]) if (dist[k] < FAR) { c = k; break; }
      far = dist[c]; shut = this.shut[this.now][c];
      if (far < FAR) { far -= shut * 130; if (far > direct * 1.14 + 26 || shut) { let guard = 400; while (dist[c] > 84 && back[c] >= 0 && guard--) c = back[c]; ax = ((c % w) + 0.5) * CELL - this.x; ay = (((c / w) | 0) + 0.5) * CELL - this.y; if (Math.abs(ax) + Math.abs(ay) < 24) { ax = dx * 0.3; ay = dy * 0.3; } } }
    }
    const ref = 115 * reach, bend = far < FAR ? Math.max(0, far / Math.max(60, direct) - 1.08) : 9; let gain = far < FAR ? (1 / (1 + (far / ref) ** 1.45)) * dB(-9 * shut - 3 * Math.min(2.5, bend)) : 0, cut = far < FAR ? (15000 / (1 + far / 700)) * Math.exp(-1.1 * Math.min(2.5, bend)) * 0.16 ** shut + 260 : 0;
    const through = bend > 0.1 || shut ? (1 / (1 + (direct / ref) ** 1.45)) * dB(-19) : 0; // straight through the wall: only the thud survives
    if (through > gain) { gain = through; cut = 420; ax = dx; ay = dy; }
    const l = Math.hypot(ax, ay, 62); out.gain = gain; out.cut = cut; out.pan = clamp((ax / l) * 0.95, -0.95, 0.95); out.far = Math.min(far, 5000); out.shut = shut; out.send = clamp(0.1 + far / 900 + bend * 0.18, 0.1, 0.75); out.itd = out.pan * 0.00052;
    return out;
  }
}
