// The places worth sending somebody: rooms, doorways, ways out, the prizes and
// where people hide, each with a spot to stand and a walking map to it. Worked
// out once per building and shared by every night in it.
import { Exact } from '../../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;
const NAV = 8; // the sim's routing grid
export const NO_WAY = 4000;

const cache = new WeakMap();
export function floorOf(sim) { let f = cache.get(sim.world); if (!f) cache.set(sim.world, (f = new Floor(sim))); return f; }

export class Floor {
  constructor(sim) {
    const w = (this.world = sim.world), { level } = sim; this.cols = Math.ceil(w.nw / 2); this.rows = Math.ceil(w.nh / 2);
    this.open = new Uint8Array(level.doors.length); // for looking through doorways
    const put = (type, ref, x, y, more) => ({ type, ref, x, y, sx: x, sy: y, face: 0, room: -1, map: null, ...more });
    this.rooms = level.rooms.map((_, i) => { const h = w.heart[i]; return h ? put('room', i, h.x, h.y, { room: i }) : null; });
    this.doors = level.doors.map((d, i) => { const m = w.door[i]; return put('door', i, m.x, m.y, { lock: d.lock || null, rooms: d.rooms, sides: [this.beside(m, 1), this.beside(m, -1)] }); });
    this.exits = level.exits.map((e, i) => put('exit', i, e.x, e.y, this.post(e.x, e.y)));
    this.prizes = level.objectives.map((o, i) => (o.kind === 'key' || o.kind === 'vault' ? put('prize', i, o.x, o.y, { kind: o.kind, ...this.doorstep(level, o) }) : null));
    this.hides = sim.hides.map((h) => put('hide', h.id, h.sx, h.sy, { face: h.face, room: w.roomAt(h.sx, h.sy) }));
    for (const p of [...this.exits, ...this.prizes]) if (p) p.room = w.roomAt(p.x, p.y);
    this.locked = new Uint8Array(level.rooms.length); // rooms with no way in but a locked door
    for (let i = 0; i < level.rooms.length; i++) { const d = level.doors.filter((q) => q.rooms.includes(i)); if (d.length && d.every((q) => q.lock === 'key')) this.locked[i] = 1; }
  }
  spot(c) { return { sx: (c % this.world.nw + 0.5) * NAV, sy: (((c / this.world.nw) | 0) + 0.5) * NAV }; }
  beside(m, side) { const w = this.world, c = w.nearOpen(w.open, m.x + m.nx * 34 * side, m.y + m.ny * 34 * side, 5); return c < 0 ? null : { ...this.spot(c), face: atan2(-m.ny * side, -m.nx * side) }; }
  // Beside a thing, with a clear view of it and room to stand.
  post(x, y) {
    const w = this.world; let best = -1, bs = Infinity;
    for (const r of [34, 26, 46]) for (let i = 0; i < 12; i++) {
      const c = w.cellOf(x + cos(i * 0.5236) * r, y + sin(i * 0.5236) * r); if (c < 0 || !w.open[c]) continue; const p = this.spot(c);
      const s = w.hug[c] + (r === 34 ? 0 : 3) + (w.clear(x, y, p.sx, p.sy, this.open) ? 0 : 40); if (s < bs) { bs = s; best = c; }
    }
    if (best < 0) best = w.nearOpen(w.open, x, y, 12); if (best < 0) return { sx: x, sy: y, face: 0 };
    const p = this.spot(best); return { ...p, face: atan2(p.sy - y, p.sx - x) };
  }
  // Behind a locked door, the place to stand is in front of that door.
  doorstep(level, o) {
    const i = level.doors.findIndex((d) => d.lock === 'key' && d.rooms.includes(o.room)), w = this.world;
    if (i >= 0) { const m = w.door[i]; for (const side of [1, -1]) { const b = this.beside(m, side); if (b && w.roomAt(b.sx, b.sy) !== o.room) return { ...b, face: atan2(m.ny * side, m.nx * side) }; } }
    return this.post(o.x, o.y);
  }
  // Walking distance from anywhere to a place, doors open, on every second cell.
  map(p) {
    if (p.map) return p.map; const w = this.world, at = p.type === 'door' ? p : { x: p.sx, y: p.sy }, f = w.field(w.open, at.x, at.y), out = (p.map = new Uint16Array(this.cols * this.rows).fill(65535));
    for (let y = 0; y < w.nh; y++) for (let x = 0; x < w.nw; x++) { const v = f[y * w.nw + x], c = (y >> 1) * this.cols + (x >> 1); if (v < out[c]) out[c] = v; }
    return out;
  }
  walk(p, x, y) {
    const m = this.map(p), cx = (x / (NAV * 2)) | 0, cy = (y / (NAV * 2)) | 0; let best = 65535;
    for (let r = 0; r < 4 && best === 65535; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (r && Math.abs(i) !== r && Math.abs(j) !== r) continue; const u = cx + i, v = cy + j; if (u < 0 || v < 0 || u >= this.cols || v >= this.rows) continue; const d = m[v * this.cols + u]; if (d < best) best = d; }
    return best === 65535 ? NO_WAY : best;
  }
}
export const straight = (x, y, u, v) => hypot(u - x, v - y);
