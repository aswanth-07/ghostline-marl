// The still parts of a building: floors laid to the room's shape, walls at any
// angle with height and lit edges, the roofs around them, the tower's outside,
// and the moonlight that falls through its windows. The shape is worked out once
// per level; the pictures are painted tile by tile, the first time one is seen.
import { bayer, blend, hash2, hex, noise } from '../art/color.js';
import { floorOf } from '../art/floors.js';
import { furnace, wallArt, WALL_H } from '../art/walls.js';

export const PAD = 150;
export const TILE = 256;
export const CAP = 9; // thickness of a wall seen from above
const SUN = [0.42, 0.3]; // how far a shadow falls right and down per unit of height

// Distance from every pixel to the nearest border between two labels, in fifths.
// Two sweeps, done a band of rows at a time. A row's neighbours ride along in
// locals; the outermost pixels of the picture count as far from everything.
function down(label, d, w, y0, y1) {
  for (let y = y0; y < y1; y++) {
    let i = y * w + 2, z = i - w - w, left = 9999, a2 = d[i - w - 2], a1 = d[i - w - 1], a0 = d[i - w], b1 = d[i - w + 1], lo = label[i - 1];
    for (const e = i + w - 4; i < e; i++, z++) {
      const b2 = d[i - w + 2], l = label[i]; let v = 0;
      if (l === lo && l === label[i - w]) { v = left + 5; let k = a0 + 5; if (k < v) v = k; k = (a1 < b1 ? a1 : b1) + 7; if (k < v) v = k; k = a2 < b2 ? a2 : b2; const p = d[z - 1], q = d[z + 1]; if (p < k) k = p; if (q < k) k = q; k += 11; if (k < v) v = k; }
      d[i] = left = v; lo = l; a2 = a1; a1 = a0; a0 = b1; b1 = b2;
    }
  }
}
function back(label, d, w, y0, y1) {
  for (let y = y1; y >= y0; y--) {
    let i = y * w + w - 3, z = i + w + w, right = 9999, a2 = d[i + w + 2], a1 = d[i + w + 1], a0 = d[i + w], b1 = d[i + w - 1], lo = label[i + 1];
    for (const e = i - w + 4; i > e; i--, z--) {
      const b2 = d[i + w - 2], l = label[i]; let v = d[i];
      if (v) { if (l !== lo || l !== label[i + w]) v = 0; else { let k = right + 5; if (k < v) v = k; k = a0 + 5; if (k < v) v = k; k = (a1 < b1 ? a1 : b1) + 7; if (k < v) v = k; k = a2 < b2 ? a2 : b2; const p = d[z - 1], q = d[z + 1]; if (p < k) k = p; if (q < k) k = q; k += 11; if (k < v) v = k; } }
      d[i] = right = v; lo = l; a2 = a1; a1 = a0; a0 = b1; b1 = b2;
    }
  }
}
function* spread(label, w, h) {
  const d = new Uint16Array(w * h).fill(9999), band = 240;
  for (let y = 2; y < h; y += band) { down(label, d, w, y, Math.min(h, y + band)); yield; }
  for (let y = h - 3; y >= 0; y -= band) { back(label, d, w, Math.max(0, y - band + 1), y); yield; }
  return d;
}
// Even-odd fill of closed loops into a byte map, by scanlines.
export function fillLoops(loops, w, h, off, put) {
  const rows = new Map();
  for (const loop of loops) for (let i = 0; i < loop.length; i++) {
    let [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length]; if (ay === by) continue; if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
    for (let y = Math.max(0, Math.ceil(ay + off - 0.5)); y < Math.min(h, by + off - 0.5); y++) { let r = rows.get(y); if (!r) rows.set(y, r = []); r.push(ax + ((y + 0.5 - off - ay) * (bx - ax)) / (by - ay) + off); }
  }
  for (const [y, r] of rows) { r.sort((a, b) => a - b); for (let i = 0; i + 1 < r.length; i += 2) for (let x = Math.max(0, Math.ceil(r[i] - 0.5)); x < Math.min(w, r[i + 1] - 0.5); x++) put(y * w + x); }
}
function hull(p) { p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = (list) => { const o = []; for (const q of list) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (q[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (q[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return [...half(p), ...half(p.reverse())]; }
// A room's own axes: middle, the way it runs, and whether it is round.
export function frameOf(poly) {
  let A = 0, X = 0, Y = 0, P = 0, c4 = 0, s4 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], k = ax * by - bx * ay, l = Math.hypot(bx - ax, by - ay), t = Math.atan2(by - ay, bx - ax) * 4;
    A += k; X += (ax + bx) * k; Y += (ay + by) * k; P += l; c4 += Math.cos(t) * l * l; s4 += Math.sin(t) * l * l;
  }
  const angle = Math.atan2(s4, c4) / 4, area = Math.abs(A / 2) || 1; if (!A) return { x: poly[0]?.[0] || 0, y: poly[0]?.[1] || 0, angle: 0, c: 1, s: 0, area: 1, round: false, deep: 1 };
  return { x: X / (3 * A), y: Y / (3 * A), angle, c: Math.cos(angle), s: Math.sin(angle), area, round: poly.length >= 10 && (4 * Math.PI * area) / (P * P) > 0.86, deep: 1 };
}

export class Building {
  // shades: [{ part, x, y, c, s }] solid parts of still furniture, for their shadows
  constructor(level, T, make) { this.level = level; this.T = T; this.make = make; this.seed = level.seed | 0; this.art = wallArt(T); this.tiles = new Map(); this.w = Math.ceil(level.width) + PAD * 2; this.h = Math.ceil(level.height) + PAD * 2; this.rise = []; }
  // Works the shape out a piece at a time, so a loading screen can keep moving.
  *build(casts = []) {
    const { level, w, h } = this, n = w * h;
    const mask = this.mask = new Uint8Array(n), room = this.room = new Uint8Array(n), pit = this.pit = new Uint8Array(n);
    fillLoops(level.floor, w, h, PAD, (i) => { mask[i] = 1; });
    this.fires = this.T.walls === 'brick' ? level.floor.map(frameOf).filter((f) => f.round && f.area > 9000 && f.area < 6e4 && !mask[this.at(f.x, f.y)]).map((f) => ({ x: f.x, y: f.y, r: Math.sqrt(f.area / Math.PI) })) : []; if (this.fires.length) this.fire = furnace(this.T);
    this.frames = level.rooms.map((r) => frameOf(r.polygon)); level.rooms.forEach((r, k) => fillLoops([r.polygon], w, h, PAD, (i) => { if (mask[i]) { room[i] = k + 1; pit[i] = r.floor === 'void' ? 1 : 0; } }));
    this.painters = level.rooms.map((r) => floorOf(r.floor)); yield;
    const label = new Uint8Array(n); for (let i = 0; i < n; i++) label[i] = mask[i] ? room[i] + 1 : 0;
    this.dWall = yield* spread(mask, w, h); this.dRoom = yield* spread(label, w, h);
    for (let i = 0; i < n; i++) if (room[i]) { const f = this.frames[room[i] - 1], v = this.dRoom[i] / 5; if (v > f.deep) f.deep = v; }
    this.walls(level, w, h, n); yield;
    const cov = label; for (let i = 0; i < n; i++) cov[i] = mask[i] || this.face[i] >= 0 ? 1 : 0; this.cov = cov;
    this.dCov = yield* spread(cov, w, h); const built = this.built = new Uint8Array(n); for (let i = 0; i < n; i++) built[i] = cov[i] || this.dCov[i] < 420 ? 1 : 0;
    const g = yield* spread(built, w, h); for (let i = 0; i < n; i++) if (!cov[i] && g[i] <= 310) built[i] = 0; this.dRoof = yield* spread(built, w, h);
    const drop = this.drop = new Uint8Array(n); for (let i = w; i < n; i++) if (!built[i] || pit[i]) { const v = drop[i - w]; drop[i] = built[i - w] && !pit[i - w] ? 1 : v && v < 96 ? v + 1 : 0; }
    const dark = this.dark = new Uint8Array(n); for (const c of casts) this.cast(c, (i) => { if (mask[i] && !pit[i]) dark[i] = 1; });
    this.queue = []; for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE) this.queue.push([x / TILE, y / TILE]);
  }
  // Above every northern edge the wall stands up, as tall as there is room for.
  walls(level, w, h, n) {
    const { mask } = this, face = this.face = new Int16Array(n).fill(-1), faceH = this.faceH = new Uint8Array(n), wallU = this.wallU = new Float32Array(n), wallN = this.wallN = new Int8Array(n), outer = this.outer = new Uint8Array(n); this.rise = [];
    for (const loop of level.floor) {
      let u = 0;
      for (let i = 0; i < loop.length; i++) {
        const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length], len = Math.hypot(bx - ax, by - ay), dir = bx > ax ? 1 : -1; let best = 0;
        if (Math.abs(bx - ax) > 0.01) for (let x = Math.ceil(Math.min(ax, bx) + PAD - 0.5); x < Math.max(ax, bx) + PAD - 0.5; x++) {
          const t = (x + 0.5 - PAD - ax) / (bx - ax); let y = Math.round(ay + (by - ay) * t + PAD), ok = false;
          for (const d of [0, 1, -1, 2, -2, 3, -3]) if (y + d > 0 && y + d < h && mask[(y + d) * w + x] && !mask[(y + d - 1) * w + x]) { y += d; ok = true; break; }
          if (!ok) continue;
          let gap = 1; while (gap < 110 && y - 1 - gap >= 0 && !mask[(y - 1 - gap) * w + x]) gap++;
          const H = gap >= WALL_H + CAP ? WALL_H : Math.max(0, gap - Math.min(CAP, gap >> 1)), nx = Math.round((-(by - ay) * dir / (len || 1)) * 100); if (H > best) best = H;
          for (let k = 1; k <= H; k++) { const j = (y - k) * w + x; if (mask[j]) break; face[j] = y; faceH[j] = H; wallU[j] = u + len * t; wallN[j] = nx; outer[j] = gap >= 110 ? 1 : 0; }
        }
        u += len; this.rise.push(best);
      }
    }
  }
  cast({ p, x, y, c, s }, put) { // the shadow of one solid part: its outline swept away from the moon
    const pts = [], at = (u, v, z) => pts.push([x + u * c - v * s + z * SUN[0], y + u * s + v * c + z * SUN[1]]);
    if (p.t === 0) for (const a of [-1, 1]) for (const b of [-1, 1]) { at(p.u + a * p.hw, p.v + b * p.hd, p.z0); at(p.u + a * p.hw, p.v + b * p.hd, p.z1); }
    else if (p.t < 3) { const z0 = p.z0 ?? p.z - p.rad, z1 = p.z1 ?? p.z + p.rad * 0.6; for (let i = 0; i < 12; i++) { const a = i * 0.5236, C = Math.cos(a), S = Math.sin(a); at(p.u + C * p.rad, p.v + S * p.rad, Math.max(0, z0)); at(p.u + C * (p.rad1 ?? p.rad * 0.7), p.v + S * (p.rad1 ?? p.rad * 0.7), z1); } }
    else { for (let i = 1; i < p.pts.length; i++) { pts.length = 0; for (const [u, v, z] of [p.pts[i - 1], p.pts[i]]) { at(u - 1, v - 1, z); at(u + 1, v + 1, z); at(u + 1, v - 1, z); } fillLoops([hull([...pts])], this.w, this.h, PAD, put); } return; }
    fillLoops([hull(pts)], this.w, this.h, PAD, put);
  }
  // Whether a spot lies inside the building, where no rain falls.
  inside(x, y) { x += PAD; y += PAD; return x >= 0 && y >= 0 && x < this.w && y < this.h && (this.mask[y * this.w + x] > this.pit[y * this.w + x] || this.face[y * this.w + x] >= 0); }
  // Whether something can lie on the floor here.
  solid(x, y) { const k = this.at(x, y); return this.mask[k] === 1 && !this.pit[k]; }
  at(x, y) { return (Math.floor(y) + PAD) * this.w + Math.floor(x) + PAD; }

  // One square of the still picture, painted a few rows at a time.
  *paint(tx, ty) {
    const { w, h, mask, pit, room, face, faceH, wallU, wallN, outer, dWall, dRoom, dCov, dRoof, built, cov, drop, dark, frames, painters, art, T, seed } = this, F = T.floor, W = T.wall, hall = art.hall;
    const x0 = tx * TILE, y0 = ty * TILE, tw = Math.min(TILE, w - x0), th = Math.min(TILE, h - y0), px = new Uint32Array(tw * th), lit = new Uint32Array(tw * th), amb = new Uint32Array(tw * th); let any = false, shines = false; const beat = [];
    const c = { u: 0, v: 0, r: 0, a: 0, e: 0, x: 0, y: 0, R: null }, HALL = { x: 0, y: 0, c: 1, s: 0, round: false, deep: 30 };
    const A = blend(hex(T.ambient), 0xff100408, this.level.event?.kind === 'blackout' ? 0.42 : 0), dim = blend(0xff000000, A, 0.74), deep = blend(0xff000000, A, 0.86), moon = blend(A, hex(T.moon), 0.62), pale = blend(A, hex(T.moon), 0.34), top = blend(A, hex(T.moon), 0.24);
    const near = this.fires.filter((f) => f.x + PAD + f.r + 70 > x0 && f.x + PAD - f.r - 70 < x0 + tw && f.y + PAD + f.r + 90 > y0 && f.y + PAD - f.r - 70 < y0 + th), heat = hex('#ff8a34');
    const put = (o, v, r) => { if (typeof v !== 'object') return r[v]; if (v[2] === 1) { lit[o] = 0xffffffff; shines = true; } else if (v[2]) (beat[v[2] - 2] ??= new Uint32Array(tw * th))[o] = 0xffffffff; return typeof v[0] === 'number' ? v[0] : v[0][v[1]]; };
    for (let j = 0; j < th; j++) { if (j && j % 12 === 0) yield; for (let i = 0; i < tw; i++) {
      const x = x0 + i, y = y0 + j, k = y * w + x, o = j * tw + i, X = x - PAD, Y = y - PAD; amb[o] = 0xffffffff;
      if (mask[k] && !pit[k]) {
        const q = room[k], f = q ? frames[q - 1] : HALL, dx = X - f.x, dy = Y - f.y; let base, hit, own = 0;
        c.x = X; c.y = Y; c.R = f; c.u = dx * f.c + dy * f.s; c.v = dy * f.c - dx * f.s; c.e = (q ? dRoom[k] : dWall[k]) / 5 + 0.5; c.r = f.round ? f.deep - c.e : Math.hypot(dx, dy); c.a = Math.atan2(dy, dx);
        if (q) { const [name, paint, light] = painters[q - 1]; own = light; base = F[name]; hit = paint(c, F); } else { base = F[hall.base]; hit = hall.paint(c, F); }
        let r = base, t = hit; if (typeof hit === 'object') { r = hit[0]; t = hit[1]; if (hit[2] === 1) { lit[o] = 0xffffffff; shines = true; } else if (hit[2]) (beat[hit[2] - 2] ??= new Uint32Array(tw * th))[o] = 0xffffffff; }
        const dw = dWall[k] / 5; let shade = dark[k]; if (!shade && dw < 22) for (let z = 8; z < 44; z += 9) { const s = k - Math.round(z * SUN[1]) * w - Math.round(z * SUN[0]); if (!mask[s]) { shade = 1; break; } }
        if (shade && !lit[o]) t--; if (dw < 1.4) t--; px[o] = r[t < 0 ? 0 : t > 4 ? 4 : t];
        amb[o] = dw < 3 ? dim : dw < 8 && bayer(x, y) > (dw - 2) / 7 ? deep : A; if (own) amb[o] = blend(amb[o], F.glow[2], own);
        // moonlight: trace back up to the window it came through
        if (!dark[k]) { let yy = y, m = 0; while (m < 66 && yy > 0 && mask[yy * w + x - Math.round(m * 0.5)]) { yy--; m++; } const s = yy * w + x - Math.round(m * 0.5), z = Math.round(m * 0.62); if (m > 16 && m < 66 && face[s] >= 0 && outer[s] && faceH[s] === WALL_H) { const kk = (face[s] - 1 - z) * w + x - Math.round(m * 0.5), v = art.face(wallU[kk], z, WALL_H, 1, 0, 0, seed, 0); if (typeof v === 'object' && v[2]) amb[o] = m > 52 && bayer(x, y) > (66 - m) / 14 ? A : m > 40 ? pale : moon; } }
        if (art.wash && dw < 36) { let m = 0; while (m < 36 && mask[k - m * w]) m++; const s = k - m * w, on = face[s] >= 0, q2 = art.wash(on ? wallU[s] : X * 0.8 + Y * 0.6), d = on ? m : dw * 1.5; if (d < q2[1]) { const v = (1 - d / q2[1]) ** 1.3 * q2[2] * (on ? 1 : 0.5); amb[o] = blend(amb[o], q2[0], Math.floor(v * 7 + bayer(x, y)) / 7); } }
        for (const q of near) { const d = Math.hypot(X - q.x, Y - q.y) - q.r; if (d < 64) amb[o] = blend(amb[o], heat, Math.floor((1 - Math.max(0, d) / 64) ** 1.4 * 0.78 * 9 + bayer(x, y)) / 9); }
        any = true; continue;
      }
      const fire = near.find((q) => Math.hypot(X - q.x, Y - q.y) < q.r + 1.5);
      if (fire && face[k] >= 0) { amb[o] = blend(A, heat, 0.42); px[o] = put(o, this.fire.side(wallU[k], face[k] - 1 - y, faceH[k]), W.face); any = true; continue; }
      if (face[k] >= 0) {
        amb[o] = A; const z = face[k] - 1 - y, H = faceH[k], q = wallN[k] / 100, hit = art.face(wallU[k], z, H, outer[k], X, Y, seed, q); let r = W.face, t = hit, glow = 0; if (typeof hit === 'object') { r = hit[0]; t = hit[1]; glow = hit[2]; }
        if (glow) { lit[o] = 0xffffffff; shines = true; } else { if (art.wash) { const q2 = art.wash(wallU[k]), d = Math.abs(z - q2[3]); if (d < 15) amb[o] = blend(A, q2[0], Math.floor((1 - d / 15) * q2[2] * 7 + bayer(x, y)) / 7); } const s = -q * 1.25 + (bayer(x, y) - 0.5) * 0.8; if (s > 0.62) t++; else if (s < -0.62) t--; if (z >= H - 1) t = Math.max(t, 3); if (z < 1) t = 0; }
        px[o] = typeof r === 'number' ? r : r[t < 0 ? 0 : t > 4 ? 4 : t]; any = true; continue;
      }
      if (built[k] && !pit[k]) {
        const d = dCov[k] / 5 + 0.5, lip = cov[k + w] || cov[k + 1]; let t = 2; any = true; amb[o] = top; if (fire) { amb[o] = blend(A, heat, 0.36); px[o] = put(o, this.fire.top(X - fire.x, Y - fire.y, d, fire.r), W.cap); continue; }
        if (d <= CAP) { if (d < 1.2) t = lip ? 4 : 3; else if (d < 2.4) t = lip ? 3 : 2; else if (d > CAP - 1.4) t = 0; else if (d > CAP - 3) t = 1; else if (noise(X * 0.09, Y * 0.09, 12) > 0.66) t = 3; px[o] = W.cap[t]; continue; }
        const e = dRoof[k] / 5 + 0.5; if (e < 1.4) t = 4; else if (e < 5) t = 3; else if (e < 6.4) t = 0; else { const g = noise(X * 0.02, Y * 0.02, 3), s = Math.abs((d - CAP) % 28 - 14) > 13.4; t = s ? 0 : g > 0.62 && bayer(x, y) < 0.5 ? 2 : 1; if (d < CAP + 5 && bayer(x, y) > 0.35) t = 0; if (hash2(X, Y, 8) > 0.988) t++; }
        px[o] = W.roof[t]; continue;
      }
      const g = drop[k]; if (g) { const v = art.outside(X, g - 1, seed, !drop[k - 4] || !drop[k + 4] || Math.abs(drop[k - 4] - drop[k + 4]) > 5); if (1 - g / 96 > bayer(x, y) * 0.9) { px[o] = v[0]; any = true; amb[o] = A; if (v[1]) { lit[o] = 0xffffffff; shines = true; } } }
    } }
    const pic = (d) => { const q = this.make(tw, th), g = q.getContext('2d'), im = g.createImageData(tw, th); new Uint32Array(im.data.buffer).set(d); g.putImageData(im, 0, 0); return q; };
    return { x: x0 - PAD, y: y0 - PAD, w: tw, h: th, full: !px.includes(0), ground: any ? pic(px) : null, amb: pic(amb), lit: shines ? pic(lit) : null, beat: beat.length ? Array.from(beat, (d) => d && pic(d)) : null };
  }
  tile(tx, ty) { const k = ty * 64 + tx; let t = this.tiles.get(k); if (t) return t; const work = this.job?.k === k ? this.job.work : this.paint(tx, ty); if (this.job?.k === k) this.job = null; let r = work.next(); while (!r.done) r = work.next(); this.tiles.set(k, t = r.value); return t; }
  each(x, y, w, h, fn, force = true) { const c = Math.ceil(this.w / TILE), r = Math.ceil(this.h / TILE); for (let j = Math.max(0, Math.floor((y + PAD) / TILE)); j < r && j * TILE - PAD < y + h; j++) for (let i = Math.max(0, Math.floor((x + PAD) / TILE)); i < c && i * TILE - PAD < x + w; i++) { const t = force ? this.tile(i, j) : this.tiles.get(j * 64 + i); if (t) fn(t); } }
  // The part of a view that the building does not fill, as one box, or null: only there does anything outside show.
  bare(x, y, w, h, force) { let l = 1e9, t = 1e9, r = -1e9, b = -1e9; for (let j = Math.floor((y + PAD) / TILE); j * TILE - PAD < y + h; j++) for (let i = Math.floor((x + PAD) / TILE); i * TILE - PAD < x + w; i++) { const X = i * TILE - PAD - x, Y = j * TILE - PAD - y, has = i >= 0 && j >= 0 && i * TILE < this.w && j * TILE < this.h, q = has && (force ? this.tile(i, j) : this.tiles.get(j * 64 + i)); if (q && q.full && q.w === TILE && q.h === TILE) continue; l = Math.min(l, X); t = Math.min(t, Y); r = Math.max(r, X + TILE); b = Math.max(b, Y + TILE); } if (r < l) return null; l = Math.max(0, l); t = Math.max(0, t); return [l, t, Math.min(w, r) - l, Math.min(h, b) - t]; }
  // How far around a spot everything on screen is painted already.
  ready(cx, cy, x, y, w, h) { const c = Math.ceil(this.w / TILE), r = Math.ceil(this.h / TILE); let far = Infinity; for (let j = Math.max(0, Math.floor((y + PAD) / TILE)); j < r && j * TILE - PAD < y + h; j++) for (let i = Math.max(0, Math.floor((x + PAD) / TILE)); i < c && i * TILE - PAD < x + w; i++) if (!this.tiles.has(j * 64 + i)) { const X = i * TILE - PAD, Y = j * TILE - PAD; far = Math.min(far, Math.hypot(Math.max(X - cx, 0, cx - X - TILE), Math.max(Y - cy, 0, cy - Y - TILE))); } return far; }
  // Paint squares that are not on screen yet, nearest first, for a few milliseconds.
  prewarm(x, y, budget, now) {
    const end = now() + budget;
    while (now() < end) {
      if (!this.job) { let best = -1, d = 1e9; this.queue = this.queue.filter(([a, b]) => !this.tiles.has(b * 64 + a)); this.queue.forEach(([a, b], i) => { const q = Math.hypot((a + 0.5) * TILE - PAD - x, (b + 0.5) * TILE - PAD - y); if (q < d) { d = q; best = i; } }); if (best < 0) return true; const [a, b] = this.queue.splice(best, 1)[0]; this.job = { k: b * 64 + a, work: this.paint(a, b) }; }
      const r = this.job.work.next(); if (r.done) { this.tiles.set(this.job.k, r.value); this.job = null; }
    }
    return false;
  }
}
