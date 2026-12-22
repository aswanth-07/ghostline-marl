// What lies beyond the walls: the city far below, a wet market, a night garden,
// an ice field, a smelter's yard, a shaft with no floor. One picture that repeats,
// drifting slower than the building, with small things alive on top of it, and
// the weather that falls past the windows.
import { bayer, blend, hash2, hex, noise, ramp } from '../art/color.js';

const { PI, abs, floor, hypot, max, min, round, sin } = Math, TAU = PI * 2, P = 448;
const wrap = (v, n) => ((v % n) + n) % n;
// Uneven blocks that meet themselves again after n of them: { id, edge }.
// square: corners like a city's instead of a field's.
function blocks(x, y, s, seed, square) { const n = P / s, i = floor(x / s), j = floor(y / s); let a = 1e9, b = 1e9, id = 0; for (let v = j - 1; v <= j + 1; v++) for (let u = i - 1; u <= i + 1; u++) { const p = wrap(u, n), q = wrap(v, n), dx = x - (u + 0.12 + hash2(p, q, seed) * 0.76) * s, dy = y - (v + 0.12 + hash2(p, q, seed + 1) * 0.76) * s, d = square ? max(abs(dx * 0.92 + dy * 0.39), abs(dy * 0.92 - dx * 0.39)) : hypot(dx, dy); if (d < a) { b = a; a = d; id = hash2(p, q, seed + 2); } else if (d < b) b = d; } return { id, edge: b - a }; }
// Noise that repeats every P: two copies faded across the seam.
function drift(x, y, k, seed) { const X = wrap(x, P), Y = wrap(y, P), u = X / P, v = Y / P, f = (a, b) => noise((X - a * P) * k + 50, (Y - b * P) * k + 50, seed); return (f(0, 0) * (1 - u) + f(1, 0) * u) * (1 - v) + (f(0, 1) * (1 - u) + f(1, 1) * u) * v; }
const ROADS = [[0.13, 16, 1, 0], [0.47, 26, 1, 2], [0.8, 18, 2, 4], [0.22, 20, 1, 1, 1], [0.62, 28, 1, 5, 1], [0.9, 14, 2, 3, 1]];
const road = ([at, bow, k, off], v) => at * P + sin((v / P) * TAU * k + off) * bow;
const near = (x, y) => { let d = 1e9; for (const r of ROADS) d = min(d, abs(r[4] ? wrap(x - road(r, y) + P / 2, P) - P / 2 : wrap(y - road(r, x) + P / 2, P) - P / 2)); return d; };

// Each answers with a packed colour for one dot. m: mix(from, to, amount).
const VIEWS = {
  city: () => { const a = hex('#0b1032'), roofs = ['#161e4c', '#1c2658', '#121944', '#222c62'].map(hex), rim = hex('#303c78'), street = hex('#2c2a54'), warm = hex('#c89468'), amber = hex('#8a644c'), cool = hex('#5c84b8'), glow = hex('#6c4c50'); return (x, y) => {
    const r = near(x, y); if (r < 5) return r < 0.8 ? glow : street; if (r < 6.2) return (x * 3 + y * 5) % 23 < 2 ? warm : a; const q = blocks(x, y, 32, 3, 1); if (q.edge < 2) return hash2(floor(x / 2), floor(y / 2), 2) > 0.96 ? amber : a; const tall = 5 + floor(q.id * 13), s = blocks(x, y + tall, 32, 3, 1);
    if (s.edge < 2 || s.id !== q.id || near(x, y + tall) < 6) { const lit = hash2(floor(x / 2), floor(y / 3), 9); return x % 2 && y % 3 && lit > 0.62 ? (lit > 0.9 ? warm : lit > 0.8 ? cool : amber) : a; } if (q.edge < 3.2) return rim; return hash2(x, y, 4) > 0.997 ? cool : roofs[floor(q.id * 97) % 4]; }; },
  rain: () => { const a = hex('#120828'), b = hex('#221046'), c = hex('#30185e'), wet = hex('#1c1444'), pink = hex('#c83c98'), cyan = hex('#3aa8c8'), dimP = hex('#5c2070'), dimC = hex('#245078'); return (x, y) => {
    const r = near(x, y); if (r < 13) { const k = noise(wrap(x, P) * 0.09, 3, 4), g = drift(x, y, 0.03, 8), on = bayer(x, y) < 0.34 + g * 0.3; return k > 0.66 && on ? (k > 0.76 && g > 0.56 ? pink : dimP) : k < 0.34 && on ? (k < 0.24 && g > 0.56 ? cyan : dimC) : wet; } if (r < 14.4) return c; const q = blocks(x, y, 56, 13, 1); if (q.edge < 3) return a; const s = near(x, y + 12) < 13 || blocks(x, y + 12, 56, 13, 1).edge < 3; if (s) { const lit = hash2(floor(x / 11), floor(y / 40), 19); return lit > 0.62 && x % 11 > 2 && x % 11 < 8 && y % 5 ? (lit > 0.82 ? pink : cyan) : b; } if (q.edge < 5) return c; return q.id > 0.6 ? b : blend(a, b, 0.6); }; },
  garden: (T) => { const L = ramp(T.prop.leaf), a = blend(0xff000000, L[0], 0.8), b = blend(L[0], L[1], 0.5), c = blend(L[0], L[1], 0.95), d = L[2], path = blend(L[0], T.floor.stone[1], 0.5), path2 = blend(L[0], T.floor.stone[2], 0.5), pond = hex('#0a3a50'), shine = hex('#6cc8c8'), bloom = [T.prop.cloth, T.prop.trim, T.prop.white].map((v) => ramp(v)[2]); return (x, y) => {
    const w = drift(x, y, 0.012, 21); if (w > 0.66) return w < 0.672 ? path2 : drift(x, y * 3, 0.05, 6) > 0.64 && bayer(x, y) < 0.7 ? shine : pond; const r = near(x, y); if (r < 7) return hash2(x, y, 5) > 0.86 || r > 6 ? path2 : path; if (r < 12) { const h = hash2(floor(x / 2), floor(y / 2), 7); return h > 0.94 ? bloom[floor(h * 997) % 3] : r > 11 ? a : bayer(x, y) > 0.5 ? c : b; }
    const t = blocks(x, y, 28, 31); if (t.id > 0.52 && t.edge > 5) { const k = drift(x + 4, y + 5, 0.14, 3); return t.edge < 6.4 ? a : k > 0.62 ? d : k > 0.45 ? c : b; } if (t.id > 0.52 && t.edge > 2.4) return a; return drift(x, y, 0.06, 2) + (bayer(x, y) - 0.5) * 0.2 > 0.54 ? b : blend(a, b, 0.55); }; },
  snow: () => { const a = hex('#2c5490'), b = hex('#5484bc'), c = hex('#84b0dc'), d = hex('#b4d8f0'), e = hex('#e4f6ff'), sea = hex('#14386c'), deep = hex('#0e2a58'); return (x, y) => {
    const q = drift(x, y, 0.013, 5), k = q + (bayer(x, y) - 0.5) * 0.03; if (q < 0.37) return drift(x, y * 2, 0.06, 9) > 0.62 ? sea : deep; if (q < 0.382) return e; if (q < 0.4) return b; const s = drift(x - 5, y - 5, 0.013, 5) - q, r = drift(x, y * 2.2, 0.035, 15) + (bayer(x, y) - 0.5) * 0.12; if (hash2(x, y, 6) > 0.997) return e; return s > 0.022 ? a : s < -0.024 ? e : r > 0.62 ? d : k > 0.5 && r > 0.44 ? c : r > 0.4 ? c : b; }; },
  embers: () => { const a = hex('#1c0a14'), b = hex('#2c1220'), c = hex('#40202a'), rail = hex('#64404a'), hot = hex('#ff9030'), mid = hex('#c4441c'), low = hex('#6c1c1c'); return (x, y) => {
    const v = drift(x, y, 0.011, 41), z = abs(v - 0.52); if (z < 0.007) return drift(x, y, 0.08, 4) > 0.5 ? hot : mid; if (z < 0.013) return mid; if (z < 0.026) return bayer(x, y) < 0.6 ? low : a; const r = near(x, y); if (r < 6) { if (abs(r - 4) < 0.7) return rail; return (floor(x * 0.7) + floor(y * 0.7)) % 5 === 0 ? c : a; } const t = blocks(x, y, 56, 47, 1); if (t.id > 0.6 && t.edge > 6) return t.edge < 8 ? c : (floor(t.edge / 7) & 1) ? b : c; return drift(x, y, 0.07, 2) + (bayer(x, y) - 0.5) * 0.2 > 0.56 ? b : a; }; },
  shaft: () => { const a = hex('#07040f'), b = hex('#0f0a20'), c = hex('#1a1234'), line = hex('#2a5c5c'), gold = hex('#5a4030'); return (x, y) => {
    const t = blocks(x, y, 64, 71), k = floor(t.edge / 6); if (t.edge < 1.2) return line; if (t.edge % 6 < 1) return k & 1 ? gold : c; return k > 3 ? a : k & 1 ? b : c; }; },
};
// what falls, how fast, how it leans, and its colours
const FALL = { city: null, rain: { n: 150, vy: 460, vx: -70, len: 9, colors: ['#8ca0f0', '#c0a8ff'] }, garden: { n: 34, fly: 1, colors: ['#e4fc94', '#b0f470'] }, snow: { n: 150, vy: 34, vx: -20, sway: 9, colors: ['#ffffff', '#d4ecff'] }, embers: { n: 60, vy: -30, vx: 12, sway: 7, colors: ['#ff9c40', '#ffd070', '#ff5c28'], glow: 1 }, shaft: { n: 44, vy: -12, vx: 0, sway: 5, colors: ['#5cf0c0', '#ffe080'], glow: 1 } };

export class Weather {
  constructor(make) { this.make = make; this.pics = new Map(); }
  reset(T) { this.T = T; this.kind = VIEWS[T.weather] ? T.weather : 'city'; let c = this.pics.get(this.kind); if (!c) { c = this.make(P, P); const g = c.getContext('2d'), im = g.createImageData(P, P), d = new Uint32Array(im.data.buffer), f = VIEWS[this.kind](T); for (let y = 0, i = 0; y < P; y++) for (let x = 0; x < P; x++, i++) d[i] = f(x, y); g.putImageData(im, 0, 0); this.pics.set(this.kind, c); } this.pic = c; }
  // Drawn first: everything else covers it.
  back(g, X, Y, w, h, t, still) {
    const k = 0.45, ox = round(X * k), oy = round(Y * k), sx = wrap(ox, P), sy = wrap(oy, P); for (let y = -sy; y < h; y += P) for (let x = -sx; x < w; x += P) g.drawImage(this.pic, x, y);
    if (this.kind === 'city' || this.kind === 'rain' || this.kind === 'embers') for (const [i, r] of ROADS.entries()) { // traffic, one way on each side of the road
      const cars = this.kind === 'embers' ? 1 : 9; for (let c = 0; c < cars * 2; c++) { const back = c & 1, v = wrap((c / (cars * 2)) * P + hash2(i, c, 3) * 60 + (still ? 0 : t) * (back ? -1 : 1) * (15 + hash2(c, i, 4) * 6), P), o = road(r, v) + (back ? -2 : 2), px = r[4] ? o : v, py = r[4] ? v : o; g.fillStyle = this.kind === 'embers' ? '#ffb050' : back ? '#ff5a50' : '#ffe8b8'; for (let y = wrap(round(py) - oy, P) - P; y < h; y += P) for (let x = wrap(round(px) - ox, P) - P; x < w; x += P) g.fillRect(x, y, r[4] ? 1 : 2, r[4] ? 2 : 1); }
    }
  }
  // Rain, snow and sparks, everywhere but under a roof that has been lifted off.
  fall(g, base, X, Y, w, h, t, still) {
    const F = FALL[this.kind]; if (!F || still && F.vy > 100) return; const W = w + 40, H = h + 40;
    for (let i = 0; i < F.n; i++) {
      const a = hash2(i, 1, 5), b = hash2(i, 2, 5), s = 0.7 + hash2(i, 3, 5) * 0.6, dx = F.fly ? sin(t * 0.5 * s + i) * 26 : (F.vx || 0) * t * s + (F.sway ? sin(t * 1.3 * s + i) * F.sway : 0), dy = F.fly ? sin(t * 0.37 * s + i * 2) * 20 : F.vy * t * s;
      const x = floor(wrap(a * W + dx - X * s, W)) - 20, y = floor(wrap(b * H + dy - Y * s, H)) - 20; if (x < 0 || y < 0 || x >= w || y >= h || base.inside(x + X, y + Y)) continue;
      if (F.fly || F.glow) { const p = sin(t * (F.fly ? 1.7 : 5) * s + i * 5); if (p < -0.3) continue; g.globalAlpha = p > 0.3 ? 0.95 : 0.5; } else g.globalAlpha = F.len ? 0.42 : 0.86;
      g.fillStyle = F.colors[i % F.colors.length]; if (F.len) { for (let k = 0; k < F.len; k++) g.fillRect(x + (k >> 2), y - k, 1, 1); } else { const z = s > 1.1 ? 2 : 1; g.fillRect(x, y, z, z); }
    }
    g.globalAlpha = 1;
  }
}
