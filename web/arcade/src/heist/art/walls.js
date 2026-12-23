// What a wall wears. face(u, z, H, outer, ...) answers with a tone of the wall's
// own ramp, or [ramp, tone, shines]. u runs along the wall, z up from the floor.
import { noise, hash2, bayer, hex, blend, ramp } from './color.js';

export const WALL_H = 46;
const { floor, abs } = Math, mod = (v, m) => ((v % m) + m) % m;

// The view through a window: far towers with lights on, or whatever is out there.
function outlook(T) {
  const sky = hex(T.sky), haze = blend(sky, hex(T.moon), 0.42), glow = blend(sky, hex(T.lamp), 0.4), far = blend(sky, haze, 0.5), near = blend(sky, 0xff000000, 0.25), lamp = hex(T.lamp), star = hex(T.moon);
  return (u, z, X) => {
    const p = X * 0.9, a = floor(p / 9), b = floor((p + 40) / 14), ha = hash2(a, 3) * 17, hb = hash2(b, 9) * 11;
    if (T.weather === 'garden') { const l = noise(p * 0.16, z * 0.2, 5); return z < 8 + l * 16 ? (l > 0.5 ? blend(sky, 0xff5cb060, 0.5) : near) : bayer(floor(p), z) < (z - 12) / 40 ? sky : haze; }
    if (T.weather === 'snow') return z < 7 + noise(p * 0.06, 1) * 9 ? 0xfff4e4d0 : bayer(floor(p), z) < (z - 8) / 30 ? sky : haze;
    if (z < hb) return mod(floor(p), 3) && z % 3 && hash2(floor(p / 3) + b * 7, floor(z / 3), 4) > 0.55 ? lamp : near;
    if (z < ha + 4) return mod(floor(p), 2) && z % 2 && hash2(floor(p / 2), floor(z / 2), 5) > 0.72 ? glow : far;
    if (hash2(floor(p), z, 6) > 0.988) return star; return bayer(floor(p), z) < (z - 6) / 26 ? sky : haze;
  };
}

export function wallArt(T) {
  const W = T.wall, P = T.prop, trim = W.trim, view = outlook(T), lamp = [hex(T.lamp), 0, 1], sign = [hex(T.accent), 0, 1], brassy = ramp(P.trim), leaf = ramp(P.leaf), metal = ramp(P.metal), dark = [W.face[0], 0];
  const seen = (u, z, X) => [view(u, z, X), 0, 1];
  // a hung picture, a notice or a vent, now and then
  const hung = (u, z, seed) => {
    const k = floor(u / 74), id = hash2(k, seed, 61), q = mod(u, 74) - 22; if (id < 0.4 || q < 0 || q >= 24 || z < 23 || z > 38) return null;
    const w = 12 + floor(hash2(k, seed, 62) * 3) * 6, y = z - 23; if (q >= w) return null; if (q < 1 || q >= w - 1 || !y || y === 15) return [brassy, y === 15 ? 3 : 2];
    if (id > 0.8) return [metal, y % 3 ? 1 : 3]; const n = noise(q * 0.22 + k * 9, y * 0.28, k), m = y < 4 + noise(q * 0.3, k) * 7; const pal = [P.cloth, P.leaf, P.screen, P.wood][floor(id * 40) & 3]; return [ramp(pal), m ? 2 : n > 0.5 ? 4 : 3];
  };
  const styles = {
    panel: { // walnut below, plaster above, tall windows on the street side
      face(u, z, H, out, X, Y, seed) {
        const bay = mod(u, 58); if (out && H >= 40 && bay >= 9 && bay < 50 && z >= 12 && z < 42) { if (bay < 10 || bay >= 49 || z < 13 || z >= 41) return [trim, 3]; const m = (bay - 9) % 14; return m === 13 || z === 32 ? [trim, 2] : m < 1 && z & 1 ? [W.face, 4, 1] : seen(u, z, X); }
        if (z < 3) return [trim, 1]; if (z < 4) return [trim, 3]; if (z < 17) { const g = mod(u, 20); return [trim, g < 1 ? 0 : g < 3 || g > 17 ? 2 : z < 6 || z > 14 ? 1 : g < 4 ? 1 : 2]; } if (z < 19) return [trim, z === 18 ? 4 : 3];
        if (z >= H - 4) return z === H - 4 ? 1 : 3; const p = hung(u, z, seed); if (p) return p; return mod(floor(u), 8) === 0 ? 1 : bayer(floor(u), z) < (z - 18) / 90 ? 3 : 2;
      },
      hall: { base: 'stone', paint: (c, F) => (c.e < 11 ? (c.e > 9.5 ? 0 : 2 + (noise(c.x * 0.05, c.y * 0.05) > 0.6 ? 1 : 0)) : c.e < 13 ? [F.brass, 3] : c.e < 15 ? [F.cloth, 1] : [F.cloth, hash2(c.x, c.y) > 0.86 ? 3 : 2]) },
    },
    neon: { // enamel panels with a lit tube running the whole length
      face(u, z, H, out, X, Y, seed) {
        const bay = mod(u, 96), k = floor(u / 96); if (z >= 33 && z < 35) return mod(u, 48) < 2 ? 1 : k % 3 ? [hex('#5ce8ff'), 0, 1] : sign; if (z === 32 || z === 35) return 0;
        if (out && H >= 40 && bay > 20 && bay < 76 && z > 6 && z < 29) { if (bay < 22 || bay > 74 || z < 8 || z > 27) return [metal, 2]; return (bay | 0) % 18 === 12 ? [metal, 1] : seen(u, z, X); }
        if (hash2(k, seed, 5) > 0.45 && !out && bay > 30 && bay < 64 && z > 8 && z < 27) { const q = bay - 30, y = z - 8, on = hash2(k, 7) > 0.5 ? P.screen : P.trim; if (q < 2 || q > 32 || y < 2 || y > 17) return [metal, 1]; const g = noise(q * 0.2 + k * 5, y * 0.24, k); return [ramp(on), g > 0.62 ? 4 : g > 0.42 ? 3 : 2, 1]; } // posters that glow
        if (z < 4) return [metal, z === 3 ? 3 : 1]; const g = mod(u, 24); if (g < 1) return 0; if (g < 2) return 3; if (z === 18) return 1; return z > 36 ? 1 : bayer(floor(u), z) < z / 60 ? 2 : 1 + (hash2(floor(u / 24), 3) > 0.6 ? 1 : 0);
      },
      hall: { base: 'tile', paint: (c, F) => { if (c.e > 9 && c.e < 10.5) return [F.brass, 4]; if (c.e < 9) return [F.stone, 2]; const g = mod(c.x + c.y, 18) < 1 || mod(c.x - c.y, 18) < 1; return g ? 1 : noise(c.x * 0.03, c.y * 0.05, 3) > 0.62 ? 3 : 2; } },
    },
    glass: { // iron and glass on a low stone wall, with green climbing it
      face(u, z, H, out, X, Y, seed) {
        const v = noise(u * 0.06, z * 0.05, seed + 3) + (z < 12 ? 0.12 : 0) + (z > 38 ? 0.1 : 0); if (v > 0.64) { const h = hash2(floor(u), z, 9); return [leaf, h > 0.9 ? 4 : h > 0.55 ? 3 : h > 0.2 ? 2 : 1]; }
        if (z < 11) { const row = floor(z / 5), g = mod(u + row * 9, 18); return z % 5 === 0 || g < 1 ? 1 : z === 10 ? 4 : 2 + (hash2(floor((u + row * 9) / 18), row) > 0.6 ? 1 : 0); }
        const g = mod(u, 26); if (g < 2) return [trim, g < 1 ? 3 : 1]; if (z === 28 || z >= H - 3) return [trim, z === H - 3 ? 1 : 3]; const arch = z > 34 && abs(g - 14) > 12 - (z - 34) * 0.8; if (arch) return [trim, 2];
        if (out) return (floor(g + z) % 17) < 2 ? [W.face, 4, 1] : seen(u, z, X); return floor(g + z) % 19 < 2 ? 4 : bayer(floor(u), z) < z / 70 ? 2 : 1;
      },
      hall: { base: 'soil', paint: (c, F) => { const n = noise(c.x * 0.07, c.y * 0.07, 2); if (c.e < 9 + n * 6) return [F.cloth, hash2(c.x, c.y) > 0.8 ? 3 : n > 0.5 ? 2 : 1]; const s = 15, i = floor(c.x / s), j = floor(c.y / s), px = (i + 0.3 + hash2(i, j) * 0.4) * s, py = (j + 0.3 + hash2(i, j, 2) * 0.4) * s, d = Math.hypot(c.x - px, (c.y - py) * 1.2); return d < 5.5 + hash2(i, j, 3) * 2 ? [F.stone, d < 4 ? 3 : 2] : [F.stone, 1]; } },
    },
    ice: { // white insulated panels, portholes, frost creeping from the floor
      face(u, z, H, out, X, Y, seed) {
        const f = 5 + noise(u * 0.1, seed) * 12 + noise(u * 0.4, 3) * 4; if (z < f) return z > f - 1.5 ? 4 : bayer(floor(u), z) < 0.6 ? 4 : 3;
        const g = mod(u, 40), cx = g - 20, cz = z - 26; if (out && H >= 40) { const d = Math.hypot(cx, cz); if (d < 9) return seen(u, z, X); if (d < 11) return [trim, cz + cx < 0 ? 4 : 2]; if (d < 12) return 1; }
        if (g < 1) return 0; if (g < 2) return 4; if (z === 40 || z === 41) return [trim, z === 41 ? 3 : 2, z === 41 ? 1 : 0]; if (!out && hash2(floor(u / 40), seed, 8) > 0.6 && abs(cx) < 9 && abs(cz) < 7) return [metal, z & 1 ? 3 : 1]; if ((g < 5 || g > 36) && (z === 36 || z === 15)) return 1; return bayer(floor(u), z) < 0.12 ? 2 : 3;
      },
      hall: { base: 'metal', paint: (c, F) => { if (c.e < 10) return [F.stone, noise(c.x * 0.06, c.y * 0.06) > 0.5 ? 3 : 2]; if (c.e < 11.5) return [F.wood, 1]; const k = (floor((c.x + c.y) / 4) + floor((c.x - c.y) / 4)) & 1; return k ? 3 : 2; } },
    },
    brick: { // old brick, riveted columns, pipes that sweat
      face(u, z, H, out, X, Y, seed) {
        const col = mod(u, 84); if (col < 9) return col < 1 || col >= 8 ? [trim, 0] : (col > 2 && col < 6 && z % 8 < 2) ? [trim, z % 8 ? 4 : 1] : [trim, col < 3 ? 3 : 2];
        if (z >= 36 && z < 41) return [brassy, z === 40 ? 3 : z === 39 ? 4 : z === 36 ? 0 : mod(u, 42) < 3 ? 1 : 2]; if (z === 35) return 0;
        if (out && H >= 40 && col > 28 && col < 66 && z > 12 && z < 32) { const e = Math.min(col - 28, 66 - col, z - 12, 32 - z); if (e < 2) return [trim, e < 1 ? 1 : 3]; return z % 5 === 0 ? [trim, 1] : [hex(noise(u * 0.12, z * 0.2, 4) > 0.5 ? '#ffc45c' : '#ff8420'), 0, 1]; } // louvres onto the furnace
        const row = floor(z / 5), g = mod(u + (row & 1) * 6, 12); if (z % 5 === 0 || g < 1) return 0; const h = hash2(floor((u + (row & 1) * 6) / 12), row, seed); return h > 0.86 ? 3 : h < 0.2 ? 1 : z % 5 === 4 ? 3 : 2;
      },
      hall: { base: 'metal', paint: (c, F) => { if (c.e > 8 && c.e < 13) return floor((c.x + c.y) / 7) & 1 ? [F.brass, 3] : 0; if (c.e < 8) return [F.stone, 1 + (noise(c.x * 0.08, c.y * 0.08) > 0.5 ? 1 : 0)]; const a = mod(c.x, 8), b = mod(c.y, 8), odd = (floor(c.x / 8) + floor(c.y / 8)) & 1; return (odd ? abs(a - b) < 1 : abs(a + b - 7) < 1) ? 3 : 2; } },
    },
    slab: { // ivory slabs, a gold seam, and the mint line that gives the place its name
      face(u, z, H, out, X, Y, seed) {
        const g = mod(u, 64); if (z === 9 || z === 10) return [hex(T.accent), 0, 1]; if (z === 8 || z === 11) return 0; if (z < 8) return [metal, z === 7 ? 3 : 1]; if (g < 2) return [trim, g < 1 ? 1 : 3]; if (g < 3) return 0; if (z >= H - 5) return [trim, z === H - 5 ? 1 : z === H - 1 ? 4 : 2];
        const r = abs(g - 33) + abs(z - 26) * 1.4; if (hash2(floor(u / 64), seed, 4) > 0.45) { if (abs(r - 17) < 1) return [trim, 2]; if (abs(r - 11) < 0.8) return 1; if (r < 3) return [trim, 3]; } return bayer(floor(u), z) < (z - 10) / 60 ? 3 : 2;
      },
      hall: { base: 'stone', paint: (c, F) => { if (c.e > 9 && c.e < 10.4) return [ACC(T), 3]; if (c.e > 8 && c.e < 11.4) return 0; if (c.e < 8) return [F.tile, 2]; const s = mod(c.x + c.y * 0.5, 40) < 1; return s ? 1 : noise(c.x * 0.03, c.y * 0.05, 2) > 0.6 ? 3 : 2; } },
    },
  };
  const city = T.weather === 'city' || T.weather === 'rain', body = blend(hex(T.fog), W.roof[3], 0.55), rib = blend(hex(T.fog), W.roof[4], 0.6), pane = blend(hex(T.fog), hex(T.lamp), 0.72), cool = blend(hex(T.fog), hex(T.moon), 0.5);
  return {
    ...(styles[T.walls] || styles.panel),
    // what a lit strip in the wall throws on the floor before it: [colour, reach, strength, height of the strip]
    wash: WASH[T.walls]?.(T),
    // storeys below: ribs, dark panes and a few lit ones, dissolving into the haze
    outside(x, k, seed, steep) { if (k < 2) return [W.roof[0], 0]; const f = floor((k - 2) / 12), r = (k - 2) % 12, q = mod(x, 11), id = hash2(floor(x / 11), f, seed); if (steep) return [blend(body, 0xff000000, 0.2), 0]; if (r < 3 || q < 2) return [r === 0 ? rib : body, 0]; if (!city && T.weather !== 'shaft') return [body, 0]; return id > 0.8 ? [pane, 1] : id > 0.68 ? [cool, 1] : [blend(body, 0xff000000, 0.35), 0]; },
  };
}
// The great furnace in the middle of a round smelter: plates of crust on molten
// metal seen from above, hotter towards the middle, and the mouths in its side.
export function furnace(T) {
  const [white, hot, red, low, crust, black] = ['#fff0a8', '#ffa030', '#e0501c', '#8c2414', '#3c141a', '#200c14'].map(hex), P = T.prop, iron = ramp(P.metal), brass = ramp(P.trim), S = 26;
  return {
    top(dx, dy, d, R) { // d: how far in from the rim
      if (d < 3) return [iron, d < 1 ? 0 : 3]; if (d < 9) { const a = mod(Math.atan2(dy, dx) * R / 16, 1); return a < 0.18 ? [brass, d < 5 ? 4 : 2] : [iron, d < 4 ? 2 : 1]; } if (d < 11) return [iron, 0]; if (d < 13) return [hot, 0, 1];
      const x = dx + noise(dx * 0.05, dy * 0.05, 3) * 18, y = dy + noise(dx * 0.05, dy * 0.05, 4) * 18, i = floor(x / S), j = floor(y / S); let a = 1e9, b = 1e9, id = 0;
      for (let v = j - 1; v <= j + 1; v++) for (let u = i - 1; u <= i + 1; u++) { const p = Math.hypot(x - (u + 0.15 + hash2(u, v, 81) * 0.7) * S, y - (v + 0.15 + hash2(u, v, 82) * 0.7) * S); if (p < a) { b = a; a = p; id = hash2(u, v, 83); } else if (p < b) b = p; }
      const e = b - a - (1 - Math.hypot(dx, dy) / R) * 7 * (0.6 + id * 0.8), n = noise(dx * 0.2, dy * 0.2, 9), g = 1 + floor(id * 4); if (e < 0.6) return [white, 0, 1]; if (e < 2.6) return [hot, 0, 1]; if (e < 4.4) return [red, 0, 1]; if (e < 6) return [low, 0, 1];
      return n > 0.7 ? [red, 0, 1 + g] : n > 0.6 ? [low, 0, 1] : [e < 7.4 ? black : n < 0.3 ? black : crust, 0];
    },
    side(u, z, H) {
      const q = mod(u, 58) - 29, arch = 25 - q * q * 0.055, m = abs(q) < 15 && z > 5 && z < arch; if (z >= H - 6) return [brass, z === H - 6 ? 0 : z === H - 1 ? 4 : z === H - 3 ? 1 : 3];
      if (m) { if (abs(q) > 13 || z < 7 || z > arch - 2) return [iron, 0]; const f = noise(q * 0.22, z * 0.16, floor(u / 58)) * 1.1 - (z - 6) / 26; return mod(q + 1, 7) < 1.4 ? [iron, 0] : [f > 0.32 ? white : f > 0.06 ? hot : f > -0.2 ? red : low, 0, 1]; }
      if (abs(q) < 18 && z > 4 && z < arch + 3) return [brass, q < 0 ? 3 : 2]; if (z < 4) return [iron, z === 3 ? 3 : 1]; if (abs(q) > 28) return 0; return abs(q) > 24 && z % 7 < 2 ? [iron, z % 7 ? 4 : 1] : [iron, noise(u * 0.08, z * 0.1, 6) > 0.6 ? 1 : 2];
    },
  };
}
const WASH = {
  neon: (T) => { const blue = hex('#5ce8ff'), pink = hex(T.accent); return (u) => [floor(u / 96) % 3 ? blue : pink, 34, 0.62, 34]; },
  slab: (T) => { const c = hex(T.accent); return () => [c, 22, 0.6, 10]; },
  ice: (T) => { const c = hex(T.accent); return () => [c, 20, 0.34, 41]; },
};
const ACC = (T) => (T.accRamp ||= ramp('0c3c3c 1c8468 3ccc98 8cf8cc f0fff8'));
