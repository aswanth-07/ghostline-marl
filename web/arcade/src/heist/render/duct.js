// The way through the walls, as one move: head first through the grating, along a
// duct drawn cut open like a doll's house, and up out of the floor at the far end.
// The game only slides a point from one grating to the other. This is a picture laid
// over it, worked out from the game's own clock, so the two can never drift apart.
// In the built page it comes with the second file (see build.mjs), which is there long
// before anybody has reached a grating.
import { bayer, blend, hash2, hex, ramp } from '../art/color.js';

const { PI, abs, atan2, ceil, exp, floor, hypot, max, min, round, sin } = Math, HALF = 11, TALL = 15, LIP = 3;
const dirOf = (a) => ((round((a * 8) / PI) % 16) + 16) % 16;
const seg = (t, a, b) => { t = max(0, min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
const clap = (t) => (t > 0 && t < 9 ? 0.34 * exp(-t / 2.6) * abs(sin(t * 0.9)) : 0); // a leaf that falls shut jumps a little

const line = (x, y, to) => { const dx = to.x - x, dy = to.y - y, far = hypot(dx, dy) || 1; return { x, y, c: dx / far, s: dy / far, far }; };
// The trip the runner is on, or null. `was` is the one of the frame before, `spot` where they last stood.
function ductOf(sim, was, spot) {
  const p = sim.player, c = p.duct, a = sim.alpha ?? 1; let d = was;
  if (c) {
    if (!d || d.to !== c.to || c.t < d.tick) { const to = (sim.vents || [])[c.to]; if (!to) return null; const from = spot && hypot(spot.x - c.x0, spot.y - c.y0) < 60 ? spot : { x: c.x0, y: c.y0 }; d = { ...line(c.x0, c.y0, to), to: c.to, n: c.n, end: to, out: { x: to.outX, y: to.outY }, from, face: hypot(from.x - c.x0, from.y - c.y0) > 3 ? atan2(c.y0 - from.y, c.x0 - from.x) : atan2(to.y - c.y0, to.x - c.x0), t: 0 }; }
    d.tick = c.t; d.old = d.t; d.t = max(0, c.t - 1 + a);
  } else { if (!d || !(p.stagger > 0) || hypot(p.x - d.out.x, p.y - d.out.y) > 30) return null; d.out = { x: p.x, y: p.y }; d.old = d.t; d.t = d.n + 9 - p.stagger + a; }
  const { n, far } = d, I = d.in = 10 + max(0, min(7, (n - 54) / 10)), t = d.t * 10 / I, end = d.t - n; d.u = min(1, d.t / n); d.k = seg(t, 9, 18) * (1 - seg(end, -12, -4)); // how much of the picture is the duct
  // along the tin: off with a push, then one haul after another, each a surge and a glide, and slower to the light
  const T = n - I - 9, m = max(0, min(1, (d.t - I) / T)), i = min(0.3, 9 / T), o = min(0.4, 9 / T), V = 1 / (1 - (i + o) / 2), go = far - 8, beat = go * V / T > 2 ? 16 : 24, way = m < i ? V * m * m / i / 2 : m > 1 - o ? 1 - V * (1 - m) ** 2 / o / 2 : V * (m - i / 2);
  const v = go * V / T; d.vx = d.c * v * 60; d.vy = d.s * v * 60; d.phase = d.t / beat / 2; d.at = go * way - 2; d.s1 = d.at + v * beat * 0.075 * sin((d.t / beat - 0.22) * 2 * PI) * min(1, m * 5, (1 - m) * 5);
  // where the runner is, seen from the room, and where the eye should be
  const half = d.t < n / 2, [A, B, e] = half ? [d.from, d, seg(t, 2, 9)] : [d.end, d.out, seg(end, -2, 5)], L = end > -9 ? far : d.t < I ? 0 : d.at, w = seg(t, 5, 14) * (1 - seg(end, -12, -4)); d.near = half ? A : B; d.px = A.x + (B.x - A.x) * e; d.py = A.y + (B.y - A.y) * e; d.cx = d.px + (d.x + d.c * L - d.px) * w; d.cy = d.py + (d.y + d.s * L - d.py) * w;
  // the two bodies in the open: one leaping in, one springing out; z is how high their feet are
  d.body = t < 15 ? { pose: 'dive', u: 0.15 + t / 15, z: 11 - (t < 5 ? 0.44 : 0.5) * (t - 5) ** 2, in: t > 6.5, r: 1 - seg(t, 4, 9), face: d.face } : end > -8 ? { pose: 'climb', u: (end + 8) / 17.6, z: end < 6 ? 8 - 0.45 * (end - 2) ** 2 : 0, in: end < -1, r: seg(end, -2, 5), face: atan2(d.s, d.c) } : null;
  d.show = max(0, min(1, (t - 10) / 3, (-5 - end) / 4)); d.lids = [-1.45 * seg(t, 0, 5) * (1 - seg(t, 15, 19)) - 0.3 * (1 - seg(t, 0, 5)) + clap(t - 19), 1.8 * seg(end, -12, -7) * (1 - seg(end, 0.5, 4)) + clap(end - 4)]; return d;
}
// A grating with its two leaves swung by `f`: down out of the way, or up. What it hides is a hole with a bit of lit tin.
// `near` draws only the leaf on this side, which passes in front of whoever is in the hole.
function lid(q, f, metal, near) {
  const { c, s } = q, r = ramp(metal), a = q.w / 2 - 2, b = q.h / 2 - 2, R = ceil(hypot(a, b) + b) + 2, W = R * 2, px = new Uint32Array(W * W), up = f > 0, S = sin(f), C = Math.cos(f);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const X = x - R + 0.5, Y = y - R + 2.5, u = X * c + Y * s, v = Y * c - X * s, hole = abs(u) < a && abs(v) < b; let t = -1;
    if (hole && !near) { const h = min(s ? (u + a * Math.sign(s)) / s : 99, c ? (v + b * Math.sign(c)) / c : 99); t = h < 1 ? 3 : h < 3 ? 2 : h < 7 && bayer(x, y) > (h - 3) / 5 ? 1 : 0; if (!t && h > 5) t = 9; }
    for (const e of c < 0 ? [1, -1] : [-1, 1]) {
      const mine = e * c > 0; if (near ? !mine : mine && up) continue; const k = (e * b - v) / (c * S + e * C), h = k * S, w = u + h * s; if (!(k >= 0 && k <= b) || abs(w) > a || (!up && !hole)) continue;
      const bar = e * (b - k) + q.h / 2; if (abs(w) > a - 1 || k > b - 1.2) t = up ? 4 : 2; else if (((bar % 4) + 4) % 4 >= 2) t = up ? 3 : 1; else if (abs(f) < 0.2) t = 0;
    }
    if (t >= 0) px[y * W + x] = t > 8 ? 0xff180a08 : r[t];
  }
  return { w: W, h: W, ox: -R, oy: -R, px };
}
// The duct's picture, painted once each time, while the runner is still busy with the grating.
function ductPicture(make, d, T) {
  const E = HALF + 7, ex = d.x + d.c * d.far, ey = d.y + d.s * d.far, x0 = floor(min(d.x, ex) - E - 6), y0 = floor(min(d.y, ey) - E - TALL), W = ceil(max(d.x, ex) + E + 6) - x0, H = ceil(max(d.y, ey) + E + LIP) - y0, c = make(W, H), g = c.getContext('2d'), im = g.createImageData(W, H), px = new Uint32Array(im.data.buffer);
  const tone = (a, k) => blend(hex(a), hex(T.fog || '#141034'), k), line = hex('#0a0818'), F = [tone('#1c2036', 0.2), tone('#343a5a', 0.2), tone('#4a5478', 0.15)], S = [tone('#56608a', 0.2), tone('#7480a8', 0.15), tone('#9caac8', 0.1), tone('#d8e2f4', 0.05)];
  const along = (x, y) => (x - d.x) * d.c + (y - d.y) * d.s, over = (x, y) => (y - d.y) * d.c - (x - d.x) * d.s, inside = (x, y, m = 0) => { const a = along(x, y); return a > -7 - m && a < d.far + 7 + m && abs(over(x, y)) < HALF + m; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x + x0, Y = y + y0; if (abs(over(X, Y)) > HALF + TALL + 4) continue; const a = along(X, Y), v = over(X, Y), rib = ((a % 18) + 18) % 18; let q = 0;
    if (inside(X, Y)) { const seam = rib < 1 ? 0 : rib < 2 ? 2 : 1, wear = hash2(floor(a / 18), 3, 7) > 0.6 && hash2(round(a) >> 1, round(v), 7) > 0.9; q = F[seam === 1 && (wear || bayer(X, Y) > 0.6 + abs(v) / 30) ? (wear ? 0 : 2) : seam]; }
    else if (inside(X, Y, 1.6)) q = inside(X, Y - 1, 0.4) || !inside(X, Y + 1, 0.4) ? line : S[2];
    else { let h = 0; for (let k = 1; k <= TALL; k++) if (inside(X, Y + k)) { h = k; break; } if (h) q = h >= TALL ? S[3] : h === TALL - 1 ? S[2] : h === 1 ? line : rib < 1 ? line : rib < 2 ? S[2] : (h === 4 || h === TALL - 4) && rib > 8 && rib < 10 ? S[3] : S[bayer(X, Y) < h / TALL - 0.3 ? 1 : 0]; else for (let k = 1; k <= LIP; k++) if (inside(X, Y - k, 1.6)) { q = k === LIP ? line : S[k === 1 ? 3 : 1]; break; } }
    px[y * W + x] = q;
  }
  g.putImageData(im, 0, 0); return { c, x: x0, y: y0 };
}
// Light through the slats of a grating, brighter the nearer the runner is.
function slats(g, d, end, k, much, color, X, Y) {
  const a = end ? d.far + 3 : -3, back = end ? -1 : 1; g.fillStyle = color;
  for (let i = -3; i <= 3; i++) for (let j = 0; j < 30; j++) { const f = 1 - j / 30; if (bayer(i * 5 + j, j) > f * (0.45 + 0.55 * k)) continue; const s = a + back * j, v = i * 3 * (1 + j * 0.006); g.globalAlpha = (0.25 + 0.6 * k) * f * much; g.fillRect(round(d.x + d.c * s - d.s * v) - X, round(d.y + d.s * s + d.c * v) - Y, 1, 1); } g.globalAlpha = 1;
}

// What the renderer asks: where the trip stands, and to draw the gratings, the runner in the open, and the inside of the duct.
export const ducts = (renderer) => new Ducts(renderer);
class Ducts {
  constructor(r) { this.r = r; this.reset(); }
  reset() { this.trip = this.spot = this.tin = null; this.lids = []; }
  update(sim) {
    const p = sim.player, d = this.trip = ductOf(sim, this.trip, this.spot), grip = p.hold > 0 && p.holdKind === 'vent' && sim.vents[p.holdId]; if (!p.duct) this.spot = { x: p.x, y: p.y };
    if (grip) this.tin ||= ductPicture(this.r.make, line(grip.x, grip.y, sim.vents[grip.to]), this.r.T); else if (!d) this.tin = null; this.lids = d ? [[d, d.lids[0]], [d.end, d.lids[1]]] : grip ? [[grip, -0.3 * p.hold]] : [];
    if (d) for (const [at, q, n, v] of [[d.in * 0.9, d, 8, 44], [d.in * 1.9, d, 5, 26], [d.n - 9, d.end, 7, 60], [d.n + 4, d.end, 4, 36]]) if (d.old < at && d.t >= at) this.r.fx.puff(q.x, q.y, n, v); return d;
  }
  // The two leaves of a grating somebody is at: those lying in the floor, or (`near`) the one that stands up in front.
  lid(q, near, put) { const f = this.lids.find(([v]) => v.x === q.x && v.y === q.y)?.[1] || 0, n = round(f * 12); if (!n || (near && n < 0)) return; const s = this.r.model(`lid${q.angle}|${q.w}|${n}|${near}`, () => ({ render: () => lid(q, n / 12, this.r.T.prop.metal, near) })); put(s, round(q.x) - s.ox, round(q.y) - s.oy); }
  // The runner leaping in or climbing out, cut off where the hole swallows them.
  body(a) {
    const r = this.r, d = this.trip, b = d.body; if (!b) return null; const D = r.actors.design('runner', 'player'), s = r.actors.frame(D, b.pose, dirOf(b.face), max(0, min(13, floor(b.u * 14)))), at = b.pose === 'dive' ? d : d.end;
    return r.wear({ actor: a, id: 'player', x: d.px, y: d.py, at: d.py - b.z, s, show: 1, r: (D.shoulder + 3.4) * b.r, flat: null, hole: b.in && r.flat.find((q) => q.kind === 'vent' && q.x === at.x && q.y === at.y) }, b.pose, b.z, b.in ? -60 : -1, d);
  }
  // In the duct: its picture, a pool of lamplight that goes with the runner, and the runner, who slides in from under one grating and out under the other.
  inside(g, items, X, Y) {
    const r = this.r, d = this.trip, q = (this.tin ||= ductPicture(r.make, d, r.T)), s = r.actors.frame(r.actors.design('runner', 'player'), 'crawl', atan2(d.s, d.c) * 8 / PI, floor(d.phase * 16) % 16), it = { actor: r.last.player, id: 'player', x: d.x + d.c * d.s1, y: d.y + d.s * d.s1, s, show: 1 }; if (!d.body) r.wear(it, 'crawl', 5, 2, d); const x = round(it.x), y = round(it.y) - 4; g.globalAlpha = 0.5 * d.k; g.drawImage(q.c, q.x - X, q.y - Y); g.globalAlpha = 1;
    for (const [R, tint, much] of [[104, '#ffffff', 1], [52, '#9cc0ff', 0.42]]) {
      const C = r.screen(`Q${R}`, R * 2, R * 2); C.globalCompositeOperation = 'source-over'; C.clearRect(0, 0, R * 2, R * 2); C.drawImage(q.c, q.x - x + R, q.y - y + R); C.globalCompositeOperation = much < 1 ? 'source-in' : 'destination-in'; C.drawImage(r.lights.disc(R, tint, 5, 0.9), 0, 0);
      g.globalCompositeOperation = much < 1 ? 'lighter' : 'source-over'; g.globalAlpha = much * d.k; g.drawImage(r[`Q${R}`], x - R - X, y - R - Y);
    }
    g.globalCompositeOperation = 'source-over'; slats(g, d, 1, d.u, d.k, r.T.lamp, X, Y); slats(g, d, 0, 1 - d.u, d.k, r.T.lamp, X, Y);
    it.dx = x - s.ox - X; it.dy = round(it.y) + 14 - round(6 * (1 - d.show)) - s.oy - Y; const C = r.screen('C', 96, 96); C.globalCompositeOperation = 'source-over'; C.clearRect(0, 0, 96, 96); C.drawImage(s.c, 0, 0); if (min(d.s1, d.far - d.s1) < 26) { C.globalCompositeOperation = 'destination-in'; C.drawImage(q.c, q.x - X - it.dx, q.y - Y - it.dy); } g.globalAlpha = d.show; g.drawImage(r.C, it.dx, it.dy); if (!d.body) { r.scarf.draw(g, X, Y, it.scarf); items.push(it); } g.globalAlpha = 1;
  }
}
