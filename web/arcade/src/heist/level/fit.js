// The furniture fitter. A room recipe says what belongs where ("a run of
// shelves on a blank wall", "desks in the middle with aisles"); this finds real
// places for it: square to the wall, clear of the doors, and never leaving a gap
// that looks passable but is not.
import { ACTOR_RADIUS } from '../contract.js';
import { Exact } from './exact.js';
import { PROPS } from './catalog.js';
import { TAU, clamp, wrapAngle } from './geom.js';
import { WALL } from './walls.js';

const SHUT = 14, PASS = 30; // a gap is either plainly closed or plainly open

const box = (kind, x, y, angle, o = {}) => {
  const k = PROPS[kind];
  if (!k) throw new Error(`no such prop: ${kind}`);
  const q = { kind, x, y, angle: wrapAngle(angle), w: o.w || k.w, h: o.h || k.h, solid: k.solid, tall: k.tall, hide: k.hide };
  q.c = Exact.cos(angle); q.s = Exact.sin(angle);
  return q;
};
export const local = (q, u, v) => [q.x + u * q.c - v * q.s, q.y + u * q.s + v * q.c];
const inside = (q, x, y, pad = 0) => Math.abs((x - q.x) * q.c + (y - q.y) * q.s) <= q.w / 2 + pad && Math.abs((y - q.y) * q.c - (x - q.x) * q.s) <= q.h / 2 + pad;
// Distance between two boxes; negative when they overlap.
export function gapOf(p, q) {
  const dx = q.x - p.x, dy = q.y - p.y, far = Exact.hypot(dx, dy) - (Exact.hypot(p.w, p.h) + Exact.hypot(q.w, q.h)) / 2;
  if (far > PASS) return far;
  const cc = Math.abs(p.c * q.c + p.s * q.s), ss = Math.abs(p.c * q.s - p.s * q.c), one = (a, b) => {
    const u = Math.abs(dx * a.c + dy * a.s) - a.w / 2 - (b.w * cc + b.h * ss) / 2, v = Math.abs(dy * a.c - dx * a.s) - a.h / 2 - (b.w * ss + b.h * cc) / 2;
    return Math.max(u, v);
  };
  const sep = Math.max(one(p, q), one(q, p));
  if (sep < 0) return sep;
  let best = Infinity;
  for (const [a, b] of [[p, q], [q, p]]) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [x, y] = local(b, (i * b.w) / 2, (j * b.h) / 2), u = Math.abs((x - a.x) * a.c + (y - a.y) * a.s) - a.w / 2, v = Math.abs((y - a.y) * a.c - (x - a.x) * a.s) - a.h / 2;
    best = Math.min(best, Exact.hypot(Math.max(u, 0), Math.max(v, 0)));
  }
  return best;
}
const SEATS = new Set(['chair', 'stool', 'sofa', 'armchair', 'bench', 'booth', 'seats', 'bed', 'bunk']);

export class Fit {
  constructor(site, p) {
    this.site = site; this.field = site.field; this.p = p; this.id = p.id;
    this.d = site.d; this.t = site.t; this.theme = site.theme; this.r = site.r.fork(`room${p.id}`);
    this.props = []; this.spots = []; this.solids = []; this.groups = [];
    this.keep = p.doors.concat(site.exits.filter((o) => o.a === p)).map((o) => {
      const k = o.a === p ? 1 : -1, n = [o.n[0] * k, o.n[1] * k], deep = o.kind === 'open' ? 34 : 46, a = Exact.atan2(n[1], n[0]) - Math.PI / 2;
      o.inner ||= new Map(); o.inner.set(p, [o.at[0] + n[0] * (WALL + 14), o.at[1] + n[1] * (WALL + 14)]);
      return { x: o.at[0] + n[0] * (WALL + deep / 2), y: o.at[1] + n[1] * (WALL + deep / 2), w: o.w + (o.kind === 'open' ? 8 : 20), h: deep, c: Exact.cos(a), s: Exact.sin(a), n, door: o };
    });
    this.walls = stretches(p);
    let far = -1;
    for (const i of p.cells) if (this.field.wall[i] > far) { far = this.field.wall[i]; this.heart = this.field.at(i); }
    this.big = far; this.area = p.cells.length * this.field.cell * this.field.cell;
    const long = this.walls.slice().sort((a, b) => straight(b) - straight(a))[0];
    this.axis = long ? long.angle : 0;
  }
  n(per, lo, hi) { return clamp(Math.floor(this.area / per + this.r()), lo, hi); }
  odds(p) { return this.r() < p; }

  // ------------------------------------------------------------ is it free?
  // `wall` props lean on a wall and may touch their neighbours.
  free(q, { wall = false, group = null, aisle = PASS, mates = null } = {}) {
    const { field: f, id } = this, hw = q.w / 2, hh = q.h / 2;
    if (f.in(q.x, q.y) !== id) return false;
    if (wall) {
      for (const u of [-hw + 1, 0, hw - 1]) { const [x, y] = local(q, u, hh - 1); if (f.in(x, y) !== id || f.clear(x, y) < 3) return false; }
      const [x, y] = local(q, 0, hh + 13); if (q.solid && f.clear(x, y) < 11) return false;
    } else {
      const nu = Math.max(1, Math.ceil(q.w / 26)), nv = Math.max(1, Math.ceil(q.h / 26)), least = q.solid ? aisle - 3 : 6;
      for (let i = 0; i <= nu; i++) for (const v of [-hh, hh]) { const [x, y] = local(q, -hw + (q.w * i) / nu, v); if (f.in(x, y) !== id || f.clear(x, y) < least) return false; }
      for (let j = 1; j < nv; j++) for (const u of [-hw, hw]) { const [x, y] = local(q, u, -hh + (q.h * j) / nv); if (f.in(x, y) !== id || f.clear(x, y) < least) return false; }
    }
    if (q.solid || wall) for (const k of this.keep) if (gapOf(k, q) < (wall ? 0 : 6)) return false;
    for (const o of this.solids) {
      if (group && group.includes(o)) continue;
      const g = gapOf(o, q);
      if (q.solid ? g < -0.3 || (g > SHUT || !wall && !(mates && mates.has(o))) && g < aisle : g < (wall ? 3 : q.kind === 'rug' ? 9 : -1)) return false;
    }
    if (q.tall && !q.solid && !wall) { // curtains and screens: never through one another, nor over a place somebody uses
      if (this.props.some((o) => o.tall && !o.solid && gapOf(o, q) < 4) || this.spots.some((s) => Math.abs((s.x - q.x) * q.c + (s.y - q.y) * q.s) < hw + 8 && Math.abs((s.y - q.y) * q.c - (s.x - q.x) * q.s) < hh + 8)) return false;
    }
    if (!q.solid && wall) for (const o of this.props) if (!o.solid && !o.under && gapOf(o, q) < 6) return false;
    return true;
  }
  add(q, spot, group) {
    q.group = group; this.props.push(q);
    if (q.solid) this.solids.push(q);
    if (spot) this.spotAt(q, spot);
    return q;
  }
  spotAt(q, kind, { u = 0, side = 1 } = {}) {
    const seat = SEATS.has(q.kind), sit = seat && !q.solid, [x, y] = sit ? [q.x, q.y] : local(q, u, side * (q.h / 2 + ACTOR_RADIUS + 3)), face = q.angle + (seat ? Math.PI / 2 : (-side * Math.PI) / 2);
    const s = { kind, x, y, facing: wrapAngle(face), room: this.id, of: q };
    this.spots.push(s);
    return s;
  }
  spot(kind, x, y, facing) { const s = { kind, x, y, facing: wrapAngle(facing), room: this.id, of: null }; this.spots.push(s); return s; }

  // ------------------------------------------------------------- at the wall
  // Prop k standing at s along a wall, back flush to it.
  lean(wall, s, kind, o = {}) {
    const k = PROPS[kind], w = o.w || k.w, h = o.h || k.h, a = wall.at(s - w / 2), b = wall.at(s + w / 2);
    if (!wall.closed && (s - w / 2 < -0.01 || s + w / 2 > wall.length + 0.01)) return null;
    const l = Exact.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < w * 0.93) return null;
    const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    let push = 0, back = 0;
    for (const q of wall.between(s - w / 2, s + w / 2)) { const off = (q[0] - a[0]) * nx + (q[1] - a[1]) * ny; push = Math.max(push, off); back = Math.max(back, -off); }
    if (push > SHUT || back > SHUT) return null;
    const off = push + (o.off ?? 1) + h / 2;
    return box(kind, (a[0] + b[0]) / 2 + nx * off, (a[1] + b[1]) / 2 + ny * off, Exact.atan2(ny, nx) - Math.PI / 2, o);
  }
  // Things that belong to a prop, given in its own frame: [kind, u, v, turn, spot].
  extras(q, list) { return list.map(([kind, u, v, turn = 0, spot]) => { const [x, y] = local(q, u, v), e = box(kind, x, y, q.angle + turn); e.spot = spot; return e; }); }
  // `n` props at the walls, each where it scores best. `on`: day | blank | any.
  wall(kind, { n = 1, on = 'any', at = 'any', spot = null, with: extra = [], apart = 0, score = null, off, w, h } = {}) {
    const done = [];
    for (let k = 0; k < n; k++) {
      let best = null, bs = -Infinity;
      for (const wall of this.walls) {
        if (on === 'day' && !wall.day || on === 'blank' && wall.day) continue;
        const width = w || PROPS[kind].w, lo = wall.closed ? 0 : width / 2 + 2, hi = wall.closed ? wall.length : wall.length - width / 2 - 2;
        if (hi < lo) continue;
        const m = Math.max(1, Math.min(10, Math.round((hi - lo) / 26)));
        for (let i = 0; i <= m; i++) {
          const s = lo + ((hi - lo) * i) / m, q = this.lean(wall, s, kind, { off, w, h });
          if (!q) continue;
          const edge = wall.closed ? 0 : Math.min(s, wall.length - s) / 40;
          let v = this.r() * 2 + (at === 'corner' ? -edge * 2 : at === 'middle' ? -Math.abs(s - wall.length / 2) / 30 : 0) + (on === 'any' && wall.day && q.tall ? -2 : 0);
          if (at === 'deep') v += Math.min(...this.keep.map((o) => Exact.hypot(o.x - q.x, o.y - q.y)), 500) / 60;
          if (at === 'door') v -= Math.min(...this.keep.map((o) => Exact.hypot(o.x - q.x, o.y - q.y)), 500) / 60;
          if (score) v += score(q, wall, s);
          if (apart && done.length) { const g = Math.min(...done.map((o) => Exact.hypot(o.x - q.x, o.y - q.y))); if (g < apart) continue; v += Math.min(g, 400) / 120; }
          if (v <= bs || !this.free(q, { wall: true })) continue;
          const more = this.extras(q, extra);
          if (more.some((e) => !this.free(e, { wall: true, group: [q] }))) continue;
          bs = v; best = [q, more];
        }
      }
      if (!best) break;
      const g = this.groups.push([]) - 1;
      this.add(best[0], spot, g);
      for (const e of best[1]) this.add(e, e.spot, g);
      done.push(best[0]);
    }
    return done;
  }
  // A run of props side by side along one wall, cycling through `kinds`.
  run(kinds, { on = 'any', n = 99, gap = 0, spot = null, share = 1, with: extra = [], pick = 0, least = 1, center = true } = {}) {
    const width = (i) => PROPS[kinds[i % kinds.length]].w + gap, open = [];
    for (const wall of this.walls) {
      if (on === 'day' && !wall.day || on === 'blank' && wall.day) continue;
      let from = null;
      const step = 8, deep = PROPS[kinds[0]].h;
      for (let s = 0; s <= wall.length + step; s += step) {
        let ok = s <= wall.length;
        if (ok) { const [x, y, nx, ny] = wall.normal(s), u = x + nx * (deep / 2 + 1), v = y + ny * (deep / 2 + 1); ok = this.field.in(u, v) === this.id && !this.keep.some((q) => inside(q, u, v, 2)) && !this.solids.some((q) => inside(q, u, v, 4)); }
        if (ok && from === null) from = s;
        if (!ok && from !== null) { if (s - from > width(0)) open.push({ wall, a: from, b: Math.min(s, wall.length), l: s - from }); from = null; }
      }
    }
    for (const o of open) o.k = o.l + this.r() * 40; // drawn first: how often a sort compares two things is the browser's business
    open.sort((p, q) => q.k - p.k);
    for (const o of open.slice(pick)) {
      const list = [];
      let total = 0;
      const most = (o.b - o.a) * share;
      while (list.length < n && total + width(list.length) <= most) { total += width(list.length); list.push(kinds[list.length % kinds.length]); }
      if (list.length < least) continue;
      let s = center ? (o.a + o.b - total) / 2 : o.a + 1;
      const g = this.groups.push([]) - 1, out = [];
      list.forEach((kind, i) => {
        // Round a bend the next one slides along until their corners only touch.
        const last = out.slice(-1);
        let q = null;
        for (let e = 0; e <= 27 && !q; e += 3) {
          const c = this.lean(o.wall, s + e + width(i) / 2, kind), g = c && last.length ? gapOf(last[0], c) : 0;
          if (c && g >= -1.5 && (g <= SHUT || g >= PASS) && this.free(c, { wall: true, group: last })) { q = c; s += e; } else if (!last.length) break;
        }
        s += width(i);
        if (!q) return;
        const more = this.extras(q, extra);
        if (more.some((e) => !this.free(e, { wall: true, group: [q, ...last] }))) return;
        this.add(q, typeof spot === 'function' ? spot(kind, i) : spot, g); for (const e of more) this.add(e, e.spot, g);
        out.push(q);
      });
      if (out.length >= least) return out;
      if (!out.length) this.groups.pop();
    }
    return [];
  }

  // ------------------------------------------------------------ in the open
  // A set piece: [[kind, u, v, turn, spot], ...] around a middle point.
  piece(items, x, y, angle) {
    const c = Exact.cos(angle), s = Exact.sin(angle);
    return items.map(([kind, u, v, turn = 0, spot, o]) => { const q = box(kind, x + u * c - v * s, y + u * s + v * c, angle + turn, o); q.spot = spot; return q; });
  }
  fits(set, o) { const group = []; return set.every((q) => this.free(q, { ...o, group })); }
  commit(set) { const g = this.groups.push([]) - 1; for (const q of set) this.add(q, q.spot, g); return set; }
  place(items, x, y, angle, o) { const set = this.piece(items, x, y, angle); return this.fits(set, o) ? this.commit(set) : null; }
  // Props end to end along a drawn line, with a way through every so often.
  row({ kind = 'hedge', line, gate = 3 }) {
    const w = PROPS[kind].w + 2;
    let left = w / 2, k = this.r.int(gate);
    for (let i = 1; i < line.length; i++) {
      const [x0, y0] = line[i - 1], [x1, y1] = line[i], l = Exact.hypot(x1 - x0, y1 - y0), a = Exact.atan2(y1 - y0, x1 - x0);
      while (left <= l) { if (k++ % (gate + 1) < gate) { const q = box(kind, x0 + ((x1 - x0) * left) / l, y0 + ((y1 - y0) * left) / l, a); if (this.free(q, { group: this.solids.filter((o) => o.row) })) { q.row = true; this.add(q, null, this.groups.push([]) - 1); } } left += w; }
      left -= l;
    }
  }
  // Best open place for a set piece. near: heart | day | wall | any
  float(items, { angles = [0], near = 'heart', n = 1, tries = 34, score = null, aisle } = {}) {
    const out = [], cells = this.p.cells, reach = Math.min(...items.map(([k]) => Math.min(PROPS[k].w, PROPS[k].h))) / 2 + 16;
    for (let k = 0; k < n; k++) {
      let best = null, bs = -Infinity;
      for (let i = 0; i < tries; i++) {
        const at = i ? cells[this.r.int(cells.length)] : -1, [x, y] = i ? this.field.at(at) : this.heart;
        if (i && this.field.wall[at] < reach) continue;
        for (const a of angles) {
          const near0 = Exact.hypot(x - this.heart[0], y - this.heart[1]);
          let v = this.r() * 1.5 + (near === 'heart' ? -near0 / 40 : near === 'wall' ? -this.field.clear(x, y) / 20 : 0);
          if (near === 'day') v -= this.toDay(x, y) / 40;
          if (out.length) v += Math.min(260, ...out.map((o) => Exact.hypot(o[0].x - x, o[0].y - y))) / 60;
          if (score) v += score(x, y, a);
          if (v <= bs) continue;
          const set = this.piece(items, x, y, this.axis + a);
          if (this.fits(set, { aisle })) { bs = v; best = set; }
        }
      }
      if (!best) break;
      out.push(this.commit(best));
    }
    return out;
  }
  // The same set piece again and again on a lattice with aisles, like real desks
  // and real shelves. Tries a few offsets and keeps the fullest.
  grid(items, du, dv, { angle = 0, n = 99, cross = 0, aisle, skew = 0, flip = false, least = 1 } = {}) {
    const a = this.axis + angle, c = Exact.cos(a), s = Exact.sin(a), [hx, hy] = this.heart, R = Math.ceil(700 / Math.min(du, dv));
    let best = [], span = [Infinity, -Infinity, Infinity, -Infinity];
    for (const i of this.p.cells) { const [x, y] = this.field.at(i), u = (x - hx) * c + (y - hy) * s, v = (y - hy) * c - (x - hx) * s; span = [Math.min(span[0], u), Math.max(span[1], u), Math.min(span[2], v), Math.max(span[3], v)]; }
    for (const [pu, pv] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5], [(span[0] + span[1]) / 2 / du, (span[2] + span[3]) / 2 / dv], [(span[0] + span[1]) / 2 / du + 0.5, (span[2] + span[3]) / 2 / dv + 0.5]]) {
      const got = [];
      for (let j = -R; j <= R; j++) {
        const v = (j + pv) * dv;
        if (v < span[2] || v > span[3]) continue;
        for (let i = -R; i <= R; i++) {
          if (cross && ((i % cross) + cross) % cross === cross - 1) continue;
          const u = (i + pu) * du + j * skew;
          if (u < span[0] || u > span[1]) continue;
          const set = this.piece(items, hx + u * c - v * s, hy + u * s + v * c, a + (flip && j & 1 ? Math.PI : 0));
          if (this.fits(set, { aisle })) got.push(set);
        }
      }
      if (got.length > best.length) best = got;
    }
    if (best.length < least) return [];
    if (best.length > n) { best.sort((p, q) => Exact.hypot(p[0].x - hx, p[0].y - hy) - Exact.hypot(q[0].x - hx, q[0].y - hy)); best.length = n; }
    for (const set of best) this.commit(set);
    return best;
  }
  toDay(x, y) { let d = 400; for (const w of this.walls) if (w.day) for (const q of w.pts) d = Math.min(d, Exact.hypot(q[0] - x, q[1] - y)); return d; }
  toDoor(x, y) { return Math.min(500, ...this.keep.map((q) => Exact.hypot(q.x - x, q.y - y))); }

  // ------------------------------------------------------------- does it work?
  // Every door still reaches every other door and every spot, on foot.
  reach() {
    const { field: f } = this, mark = f.mark, blocked = ++f.stamp, seen = ++f.stamp, R = ACTOR_RADIUS, free = (i) => f.room[i] === this.id && f.wall[i] >= R && mark[i] !== blocked;
    for (const q of this.solids) f.block(q, R, blocked);
    const doors = this.keep.map((k) => { const [x, y] = k.door.inner.get(this.p); return f.nearest(x, y, free, 3); });
    const start = doors.find((i) => i >= 0) ?? -1, q = [start];
    if (start < 0) return { ok: !this.keep.length, near: () => -1 };
    mark[start] = seen;
    for (let k = 0; k < q.length; k++) for (const i of [q[k] + 1, q[k] - 1, q[k] + f.w, q[k] - f.w]) if (mark[i] !== seen && free(i)) { mark[i] = seen; q.push(i); }
    return { ok: doors.every((i) => i >= 0 && mark[i] === seen), near: (x, y, reach = 2) => f.nearest(x, y, (i) => mark[i] === seen, reach), open: q };
  }
  finish() {
    let state = this.reach();
    for (let g = this.groups.length - 1; g >= 0 && !state.ok; g--) {
      const drop = this.props.filter((q) => q.group === g);
      if (!drop.some((q) => q.solid)) continue;
      this.props = this.props.filter((q) => q.group !== g); this.solids = this.solids.filter((q) => q.group !== g); this.spots = this.spots.filter((s) => s.of?.group !== g);
      state = this.reach();
    }
    const kept = [];
    for (const s of this.spots) {
      const i = state.near(s.x, s.y, 3);
      if (i < 0) continue;
      const [x, y] = this.field.at(i), off = Exact.hypot(x - s.x, y - s.y), sat = s.of && SEATS.has(s.of.kind) && !s.of.solid;
      if (off > 9 && (sat ? off > 17 : off > 26)) continue; // nobody could stand there
      if (off > 9 && !sat) { s.x = x; s.y = y; }
      if (kept.some((o) => Exact.hypot(o.x - s.x, o.y - s.y) < 16)) continue;
      kept.push(s);
    }
    this.spots = kept; this.state = state;
    return state.ok;
  }
}
const straight = (w) => (w.closed ? 0 : w.length / (1 + Math.abs(w.turn) * 2));

// The walls of a room between its corners.
class Stretch {
  constructor(pts, day, closed) {
    this.pts = pts; this.day = day; this.closed = closed; this.s = [0];
    for (let i = 1; i < pts.length; i++) this.s.push(this.s[i - 1] + Exact.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.length = this.s.at(-1);
    const a = pts[0], b = pts.at(-1), dir = (p, q) => Exact.atan2(q[1] - p[1], q[0] - p[0]);
    this.angle = closed ? 0 : dir(a, b); this.turn = closed ? TAU : wrapAngle(dir(pts.at(-2), b) - dir(a, pts[1]));
  }
  at(s) {
    const x = this.closed ? ((s % this.length) + this.length) % this.length : clamp(s, 0, this.length);
    let i = 0;
    while (i < this.s.length - 2 && this.s[i + 1] <= x) i++;
    const a = this.pts[i], b = this.pts[i + 1], t = (x - this.s[i]) / (this.s[i + 1] - this.s[i] || 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  normal(s) { const a = this.at(s - 5), b = this.at(s + 5), l = Exact.hypot(b[0] - a[0], b[1] - a[1]) || 1, [x, y] = this.at(s); return [x, y, -(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }
  between(s0, s1) {
    const out = [];
    for (let lap = this.closed ? -1 : 0; lap <= (this.closed ? 1 : 0); lap++) for (let i = 0; i < this.s.length; i++) { const s = this.s[i] + lap * this.length; if (s > s0 && s < s1) out.push(this.pts[i]); }
    return out;
  }
}
export function stretches(p) {
  const out = [];
  p.clear.forEach((loop, li) => {
    const n = loop.length, day = p.dayEdges[li], edge = [];
    for (let i = 0; i < n; i++) { const a = loop[i], b = loop[(i + 1) % n]; if (Exact.hypot(b[0] - a[0], b[1] - a[1]) > 0.05) edge.push({ a, b, day: !!day[a[2]], dir: Exact.atan2(b[1] - a[1], b[0] - a[0]) }); }
    const m = edge.length, breaks = [];
    for (let i = 0; i < m; i++) { const e = edge[i], q = edge[(i + m - 1) % m]; if (Math.abs(wrapAngle(e.dir - q.dir)) > 0.5 || e.day !== q.day) breaks.push(i); }
    if (!breaks.length) { out.push(new Stretch([...edge.map((e) => e.a), edge[0].a], edge[0].day, true)); return; }
    breaks.forEach((s, k) => {
      const e = breaks[(k + 1) % breaks.length], pts = [edge[s].a];
      let i = s;
      do { pts.push(edge[i].b); i = (i + 1) % m; } while (i !== e);
      out.push(new Stretch(pts, edge[s].day, false));
    });
  });
  return out.filter((w) => w.length > 12);
}
