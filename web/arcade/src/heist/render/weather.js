// What lies beyond the walls: the city far below, a wet market, a night garden,
// an ice field, a smelter's yard, a shaft with no floor. One picture that repeats,
// drifting slower than the building, with small things alive on top of it, and
// the weather that falls past the windows.
import { bayer, blend, hash2, hex, noise, ramp } from '../art/color.js';

const { PI, abs, floor, max, min, round, sin } = Math, TAU = PI * 2, P = 896;
const wrap = (v, n) => ((v % n) + n) % n;
// Uneven blocks that meet themselves again after n of them: { id, edge }.
// square: corners like a city's instead of a field's.
const cells = new Map();
function blocks(x, y, s, seed, square) {
  const n = P / s, i = floor(x / s), j = floor(y / s); let C = cells.get(seed); if (!C) { cells.set(seed, C = []); for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) C.push((0.12 + hash2(p, q, seed) * 0.76) * s, (0.12 + hash2(p, q, seed + 1) * 0.76) * s, hash2(p, q, seed + 2)); }
  let a = 1e9, b = 1e9, id = 0; for (let v = j - 1; v <= j + 1; v++) for (let u = i - 1; u <= i + 1; u++) { const k = (((v + n) % n) * n + (u + n) % n) * 3, dx = x - u * s - C[k], dy = y - v * s - C[k + 1], d = square ? max(abs(dx * 0.92 + dy * 0.39), abs(dy * 0.92 - dx * 0.39)) : dx * dx + dy * dy; if (d < a) { b = a; a = d; id = C[k + 2]; } else if (d < b) b = d; }
  return { id, edge: square ? b - a : Math.sqrt(b) - Math.sqrt(a) };
}
// Noise that repeats every P: its lattice wraps.
function drift(x, y, k, seed) {
  const n = round(P * k), X = wrap(x, P) * n / P, Y = wrap(y, P) * n / P, i = floor(X), j = floor(Y), i1 = (i + 1) % n, j1 = (j + 1) % n; let u = X - i, v = Y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash2(i, j, seed), b = hash2(i1, j, seed), c = hash2(i, j1, seed), d = hash2(i1, j1, seed); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
const ROADS = [[0.06, 20, 1, 0], [0.24, 34, 2, 2], [0.43, 18, 3, 4], [0.59, 40, 1, 1], [0.75, 16, 4, 5], [0.92, 30, 2, 3], [0.1, 26, 2, 1, 1], [0.27, 38, 1, 5, 1], [0.45, 16, 4, 3, 1], [0.6, 32, 2, 0, 1], [0.79, 40, 1, 2, 1], [0.95, 20, 3, 4, 1]];
const road = ([at, bow, k, off], v) => at * P + sin((v / P) * TAU * k + off) * bow;
const hills = (x, y, k, seed) => { const a = x + drift(x, y, 0.02, seed + 1) * 60, b = y + drift(x, y, 0.02, seed + 2) * 60; return drift(a, b, k, seed) * 0.66 + drift(a, b, k * 2.3, seed + 3) * 0.34; }; // softer, with bent edges
let lanes = null; // where every road runs, worked out once
const near = (x, y) => { lanes ||= ROADS.map((r) => Float32Array.from({ length: P }, (_, v) => road(r, v))); let d = 1e9; for (let i = 0; i < ROADS.length; i++) { const q = abs(ROADS[i][4] ? x - lanes[i][y] : y - lanes[i][x]), e = q > P / 2 ? P - q : q; if (e < d) d = e; } return d; };

// A town at night, far enough down that only its roofs and windows are left:
// bent rows of blocks, each cut into a few buildings that show us one side.
function town(o) {
  const c = (v) => hex(v), [nx, ny] = o.size, bw = P / nx, bh = P / ny, street = c(o.street), kerb = c(o.kerb), gap = c(o.gap), wall = c(o.wall), roofs = o.roofs.map(c), rims = roofs.map((v) => blend(v, 0xffffffff, 0.09)), park = o.park.map(c), lit = o.lit.map(c), way = c(o.road), line = c(o.line), wet = o.wet?.map(c);
  return (x, y) => {
    const r = near(x, y); if (r < 4) return r < 0.7 ? line : way; if (r < 6) return gap;
    const Y = y + sin((x / P) * TAU) * 16 + sin((x / P) * TAU * 3 + 1) * 6, j = floor(Y / bh), q = wrap(j, ny), X = x + sin((y / P) * TAU * 2 + 2) * 13 + hash2(q, 1, 61) * bw, i = floor(X / bw), p = wrap(i, nx), u = X - i * bw, v = Y - j * bh;
    if (u < 5 || v < 5) { if (wet) { const k = noise(x * 0.11, q, 4); if (k > 0.62 && bayer(x, y) < 0.4) return wet[(p + q) & 1]; } return (u < 5 ? v < 5 ? 0 : floor(v) % 11 === 3 && u > 4 : floor(u) % 13 === 6 && v > 4) && hash2(floor(x / 3), floor(y / 3), 8) > 0.35 ? lit[1] : street; }
    if (hash2(p, q, 5) > 0.9) return drift(x, y, 0.09, 3) > 0.5 ? park[1] : park[0]; const n = 2 + floor(hash2(p, q, 6) * 2.6), w = (bw - 5) / n, k = min(n - 1, floor((u - 5) / w)), m = hash2(p * 9 + k, q, 7) > 0.5 ? 1 : 2, d = (bh - 5) / m, l = min(m - 1, floor((v - 5) / d)), a = u - 5 - k * w, b = v - 5 - l * d, id = hash2(p * 9 + k, q * 3 + l, 9);
    if (a < 1 || b < 1) return (a < 1 && b > 2) || (b < 1 && a > 2) ? gap : kerb; const tall = 3 + floor(id * id * 11), t = floor(id * 97) % 4; if (d - b < tall) { const h = hash2(floor(x / 2), floor(y / 2) + 40, 11); return (x & 1) && (y & 1) && h > o.some ? (h > 0.975 ? lit[0] : h > 0.93 ? lit[2] : lit[1]) : wall; }
    if (b < 2 || a < 2) return rims[t]; const A = hash2(p * 9 + k, q * 3 + l, 12); if (A > 0.45 && a > w * 0.3 && a < w * 0.3 + 5 && b > 4 && b < 8) return b < 5 ? rims[t] : gap; return roofs[t];
  };
}
// Each answers with a packed colour for one dot. m: mix(from, to, amount).
const VIEWS = {
  city: () => town({ size: [16, 22], street: '#0c1138', kerb: '#141a48', gap: '#090d2c', roofs: ['#131a48', '#171f52', '#10163e', '#1b2459'], park: ['#10203c', '#152a44'], wall: '#0d1236', lit: ['#c8a078', '#7c6460', '#46649a'], some: 0.8, road: '#211f4a', line: '#5a4654' }),
  rain: () => town({ size: [14, 18], street: '#160c34', kerb: '#1c1040', gap: '#10082a', roofs: ['#1f1146', '#25144e', '#1a0e3c', '#2a185a'], park: ['#142048', '#1a2c58'], wall: '#1a0e3e', lit: ['#c84c9c', '#3c9cc0', '#7c4890'], some: 0.7, road: '#1c1444', line: '#5c2c74', wet: ['#5c2070', '#245078'] }),
  garden: (T) => { const L = ramp(T.prop.leaf), a = blend(0xff000000, L[0], 0.8), b = blend(L[0], L[1], 0.36), c = blend(L[0], L[1], 0.66), d = L[1], path = blend(L[0], T.floor.stone[1], 0.24), path2 = blend(L[0], T.floor.stone[1], 0.38), pond = hex('#0a3044'), shine = hex('#1c5c70'), bloom = [T.prop.cloth, T.prop.trim, T.prop.white].map((v) => blend(L[0], ramp(v)[2], 0.55)); return (x, y) => {
    const w = hills(x, y, 0.012, 21); if (w > 0.68) return w < 0.69 ? path2 : drift(x, y * 3, 0.05, 6) > 0.64 && bayer(x, y) < 0.7 ? shine : pond; const r = near(x, y); if (r < 7) return hash2(x, y, 5) > 0.86 || r > 6 ? path2 : path; if (r < 12) { const h = hash2(floor(x / 2), floor(y / 2), 7); return h > 0.94 ? bloom[floor(h * 997) % 3] : r > 11 ? a : bayer(x, y) > 0.5 ? c : b; }
    const t = blocks(x, y, 28, 31); if (t.id > 0.52 && t.edge > 5) { const k = drift(x + 4, y + 5, 0.14, 3); return t.edge < 6.4 ? a : k > 0.62 ? d : k > 0.45 ? c : b; } if (t.id > 0.52 && t.edge > 2.4) return a; return drift(x, y, 0.06, 2) + (bayer(x, y) - 0.5) * 0.2 > 0.54 ? b : blend(a, b, 0.55); }; },
  snow: () => { const a = hex('#1b3768'), b = hex('#25477c'), c = hex('#2e5488'), d = hex('#386196'), e = hex('#5480b0'), sea = hex('#112c58'), deep = hex('#0d244a'); return (x, y) => {
    const q = hills(x, y, 0.012, 5), k = q + (bayer(x, y) - 0.5) * 0.03; if (q < 0.3) return drift(x, y * 2, 0.06, 9) > 0.62 ? sea : deep; if (q < 0.312) return e; if (q < 0.33) return b; const s = hills(x - 5, y - 5, 0.012, 5) - q + (bayer(x, y) - 0.5) * 0.022, r = drift(x + drift(x, y, 0.03, 8) * 40, y * 2 + drift(x, y, 0.02, 7) * 90, 0.024, 15) + (bayer(x, y) - 0.5) * 0.12; if (hash2(x, y, 6) > 0.997) return e; return s > 0.062 ? a : s < -0.066 ? e : r > 0.62 ? d : k > 0.5 && r > 0.44 ? c : r > 0.4 ? c : b; }; },
  embers: () => { const a = hex('#1c0a14'), b = hex('#2c1220'), c = hex('#361a26'), rail = hex('#4a2c36'), hot = hex('#d8702c'), mid = hex('#8c341c'), low = hex('#48181c'); return (x, y) => {
    const v = hills(x, y, 0.0095, 41), z = abs(v - 0.5); if (z < 0.004) return drift(x, y, 0.08, 4) > 0.5 ? hot : mid; if (z < 0.008) return mid; if (z < 0.018) return bayer(x, y) < 0.6 ? low : a; const r = near(x, y); if (r < 6) { if (abs(r - 4) < 0.7) return rail; return (floor(x * 0.7) + floor(y * 0.7)) % 5 === 0 ? c : a; } const t = blocks(x, y, 56, 47, 1); if (t.id > 0.6 && t.edge > 6) return t.edge < 8 ? c : (floor(t.edge / 7) & 1) ? b : c; return drift(x, y, 0.07, 2) + (bayer(x, y) - 0.5) * 0.2 > 0.56 ? b : a; }; },
  shaft: () => { const a = hex('#07040f'), b = hex('#0f0a20'), c = hex('#140e2a'), line = hex('#1a3444'), gold = hex('#241a30'); return (x, y) => {
    const t = blocks(x, y, 64, 71), k = floor(t.edge / 6); if (t.edge < 1.2) return line; if (t.edge % 6 < 1) return k & 1 ? gold : c; return k > 3 ? a : k & 1 ? b : c; }; },
};
// what falls, how fast, how it leans, and its colours
const FALL = { city: null, rain: { n: 150, vy: 460, vx: -70, len: 9, colors: ['#8ca0f0', '#c0a8ff'] }, garden: { n: 34, fly: 1, colors: ['#e4fc94', '#b0f470'] }, snow: { n: 150, vy: 34, vx: -20, sway: 9, colors: ['#ffffff', '#d4ecff'] }, embers: { n: 60, vy: -30, vx: 12, sway: 7, colors: ['#ff9c40', '#ffd070', '#ff5c28'], glow: 1 }, shaft: { n: 44, vy: -12, vx: 0, sway: 5, colors: ['#5cf0c0', '#ffe080'], glow: 1 } };

export class Weather {
  constructor(make) { this.make = make; this.pics = new Map(); }
  *prepare(T) {
    this.T = T; this.kind = VIEWS[T.weather] ? T.weather : 'city'; let c = this.pics.get(this.kind);
    if (!c) { c = this.make(P, P); const g = c.getContext('2d'), im = g.createImageData(P, P), d = new Uint32Array(im.data.buffer), f = VIEWS[this.kind](T); for (let y = 0, i = 0; y < P; y++) { if (y % 32 === 31) yield; for (let x = 0; x < P; x++, i++) d[i] = f(x, y); } g.putImageData(im, 0, 0); this.pics.set(this.kind, c); } this.pic = c;
  }
  // Drawn first: everything else covers it.
  back(g, X, Y, w, h, t, still) {
    const k = 0.45, ox = round(X * k), oy = round(Y * k), sx = wrap(ox, P), sy = wrap(oy, P); for (let y = -sy; y < h; y += P) for (let x = -sx; x < w; x += P) g.drawImage(this.pic, x, y);
    if (this.kind === 'city' || this.kind === 'rain' || this.kind === 'embers') for (const [i, r] of ROADS.entries()) { // traffic, one way on each side of the road
      const cars = this.kind === 'embers' ? 2 : 18; for (let c = 0; c < cars * 2; c++) { const back = c & 1, v = wrap((c / (cars * 2)) * P + hash2(i, c, 3) * 60 + (still ? 0 : t) * (back ? -1 : 1) * (15 + hash2(c, i, 4) * 6), P), o = road(r, v) + (back ? -2 : 2), px = r[4] ? o : v, py = r[4] ? v : o; g.fillStyle = this.kind === 'embers' ? '#ffb050' : back ? '#ff5a50' : '#ffe8b8'; for (let y = wrap(round(py) - oy, P) - P; y < h; y += P) for (let x = wrap(round(px) - ox, P) - P; x < w; x += P) g.fillRect(x, y, r[4] ? 1 : 2, r[4] ? 2 : 1); }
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
