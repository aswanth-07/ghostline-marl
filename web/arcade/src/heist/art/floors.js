// Floors laid to the shape of their room: borders and courses run along the
// walls whatever their angle, stone is ringed in a round room, and everything
// sits one tone apart so people stay the loudest thing on it. A painter gets a
// point and answers with a tone, 0 (joint) to 4 (glint), or [ramp, tone].
//   c: u, v along the room's own axes from its middle; r, a: polar about it;
//      e: distance to the room's edge; x, y: world; R: the room frame
// A third number means the spot shines by itself: 1 always, 2 to 5 in turn.
import { noise, hash2, bayer } from './color.js';

const { floor, abs, PI, min, max, round, hypot } = Math, frac = (v) => v - floor(v), TAU = PI * 2;
// tone by a value 0..1 with a dithered edge between the steps
export const step = (v, x, y, lo = 1, hi = 3) => max(lo, min(hi, floor(lo + v * (hi - lo + 1) + (bayer(x, y) - 0.5) * 0.7)));
const slab = (u, v, w, h, offset = 0.5, seed = 0) => { const j = floor(v / h), o = (j & 1) * offset * w, i = floor((u + o) / w), fu = u + o - i * w, fv = v - j * h; return { i, j, fu, fv, id: hash2(i, j, seed), edge: min(fu, fv) }; };
// stones in rings for round rooms: the count per ring keeps their size even
function rings(c, h, w) { const j = floor(c.r / h), n = max(6, round((TAU * (j + 0.5) * h) / w)), q = ((c.a / TAU + 1) % 1) * n + (j & 1) * 0.5, i = floor(q) % n, fv = c.r - j * h, fu = frac(q) * ((TAU * c.r) / n); return { i, j, fu, fv, id: hash2(i, j, 7), edge: min(fu, fv) }; }
// broken flagstones: every stone its own shape, no two joints in line
function flags(x, y, s, seed) { const i = floor(x / s), j = floor(y / s); let a = 1e9, b = 1e9, id = 0; for (let v = j - 1; v <= j + 1; v++) for (let u = i - 1; u <= i + 1; u++) { const d = hypot(x - (u + 0.15 + hash2(u, v, seed) * 0.7) * s, (y - (v + 0.15 + hash2(u, v, seed + 1) * 0.7) * s) * 1.15); if (d < a) { b = a; a = d; id = hash2(u, v, seed + 2); } else if (d < b) b = d; } return { id, edge: b - a }; }
const on = (e, a, w = 1) => e >= a && e < a + w;
const crack = (c, k, s) => abs(noise(c.x * k, c.y * k * 1.2, s) - 0.5);
const cloud = (c, s = 1) => noise(c.x * 0.016, c.y * 0.02, s) * 0.65 + noise(c.x * 0.05, c.y * 0.06, s + 1) * 0.35;

const marble = (c, F) => { // one polished sheet, a brass line along the walls, a star in the middle
  if (on(c.e, 13, 2)) return [F.brass, 3]; if (on(c.e, 15)) return 1; if (c.e < 13) return step(0.2 + cloud(c, 4) * 0.4, c.x, c.y);
  const big = c.R.deep > 70; if (big && c.r < 46) { const k = abs(frac((c.a / TAU) * 8) - 0.5) * 2, edge = 14 + k * k * 24; if (on(c.r, 42, 2)) return [F.brass, 3]; if (c.r < edge) return c.r > edge - 1.6 ? [F.brass, 2] : frac((c.a / TAU) * 8) < 0.5 ? [F.cloth, 2] : [F.cloth, 1]; }
  if (crack(c, 0.011, 5) < 0.0035) return 3; return cloud(c, 7) + (bayer(c.x, c.y) - 0.5) * 0.08 > 0.52 ? 3 : 2;
};
const boards = (c) => { const w = 9, len = 72, j = floor(c.v / w), q = slab(c.u + hash2(j, 1) * len, c.v, len, w, 0, 11); if (c.e < 6) return c.e > 5 ? 0 : 1; if (q.fv < 1) return 1; if (q.fu < 1) return 1; const g = noise(c.u * 0.05 + q.id * 90, c.v * 0.8, 4); return step(0.3 + q.id * 0.34 + (g - 0.5) * 0.3, c.x, c.y); };
const parquet = (c) => {
  if (on(c.e, 9, 5)) return on(c.e, 9) || on(c.e, 13) ? 0 : 1; if (c.e < 9) return step(0.3 + noise(c.x * 0.05, c.y * 0.05, 8) * 0.34, c.x, c.y);
  if (c.R.round) { const q = rings(c, 13, 40); return q.fv < 1 ? 1 : q.fu < 1 ? 1 : step(0.34 + q.id * 0.3 + noise(c.a * 30, c.r * 0.5, 2) * 0.16, c.x, c.y); }
  const w = 9, L = 4, a = floor((c.u + c.v) * 0.7071 / w), b = floor((c.v - c.u) * 0.7071 / w), U = (c.u + c.v) * 0.7071, V = (c.v - c.u) * 0.7071, k = (((a - b) % (2 * L)) + 2 * L) % (2 * L), across = k < L, id = across ? hash2(a - k, b, 21) : hash2(a, b + k - L * 2 + 1, 22);
  const long = across ? U - (a - k) * w : V - (b + (k - L) - L + 1) * w, wide = across ? V - b * w : U - a * w;
  if (wide < 1 || long < 1) return 1; return step(id * 0.26 + (across ? 0.42 : 0.3) + noise(long * 0.1 + id * 40, wide * 0.6, 3) * 0.12, c.x, c.y);
};
const carpet = (c) => { // pile with quiet lines that follow the walls, like a raked garden
  if (on(c.e, 9, 2)) return 3; if (c.e < 9) return 1; if (on(c.e, 20, 1) || on(c.e, 24, 1)) return 1;
  return cloud(c, 6) + (hash2(c.x, c.y, 2) - 0.5) * 0.24 > 0.6 ? 3 : 2;
};
const checker = (c) => { if (c.e < 12) return c.e > 10.5 ? 1 : 3; if (c.R.round) { const q = rings(c, 20, 22); return (q.i + q.j) & 1 ? 3 : 2; } const U = (c.u + c.v) * 0.7071, V = (c.v - c.u) * 0.7071, q = slab(U, V, 19, 19, 0, 5), k = (q.i + q.j) & 1; if (q.edge < 1) return 2; return k ? (noise(c.x * 0.07, c.y * 0.07) > 0.68 ? 4 : 3) : noise(c.x * 0.09, c.y * 0.09, 4) > 0.7 ? 1 : 2; };
function hexes(c, s) { const q = (c.u * 0.577 - c.v / 3) / s, r = (c.v * 0.667) / s; let x = round(q), z = round(r), y = round(-q - r); const dx = abs(x - q), dy = abs(y + q + r), dz = abs(z - r); if (dx > dy && dx > dz) x = -y - z; else if (dy <= dz) z = -x - y; const u = abs(c.u - s * 1.732 * (x + z / 2)), v = abs(c.v - s * 1.5 * z); return { id: hash2(x, z, 41), edge: s * 0.866 - max(u, u * 0.5 + v * 0.866) }; }
const tiles = (c) => { if (on(c.e, 8, 3)) return 1; const q = hexes(c, 7); return q.edge < 0.8 ? 1 : step(0.34 + q.id * 0.3 + (cloud(c, 3) - 0.5) * 0.4, c.x, c.y); };
const grate = (c) => { // tread plate, with a run of vents along the walls
  if (on(c.e, 12) || on(c.e, 25)) return 3; if (c.e > 13 && c.e < 25) return floor((c.x + c.y) / 2) % 3 === 0 ? 0 : 1;
  const i = floor(c.u / 8), j = floor(c.v / 8), a = floor(c.u) - i * 8, b = floor(c.v) - j * 8, d = (i + j) & 1; if ((d ? a === b : a + b === 7) && a > 1 && a < 6) return 3; return cloud(c, 3) + (bayer(c.x, c.y) - 0.5) * 0.12 > 0.6 ? 1 : 2;
};
const inlay = (c) => { if (on(c.e, 8, 2) || on(c.e, 20)) return 4; const ringed = abs(frac(c.r / 34) - 0.5) < 0.02, ray = c.r > 30 && abs(frac((c.a / TAU) * 16 + 0.5) - 0.5) * ((TAU * c.r) / 16) < 0.6; if (ringed || ray) return 1; if (c.r < 26 && c.r > 24) return 4; const k = (floor(c.r / 34) + floor(((c.a / TAU + 1) % 1) * 16)) & 1; return step((k ? 0.46 : 0.34) + (cloud(c, 9) - 0.5) * 0.4, c.x, c.y); };
const concrete = (c) => { const n = cloud(c, 1); if (crack(c, 0.013, 8) < 0.003 && noise(c.x * 0.02, c.y * 0.02, 5) > 0.45) return 1; return hash2(c.x, c.y, 5) > 0.99 ? 3 : step(0.12 + n * 0.62, c.x, c.y); };
const terrazzo = (c, F) => { if (on(c.e, 10, 2)) return [F.brass, 2]; const s = 6, i = floor(c.x / s), j = floor(c.y / s), h = hash2(i, j, 31), px = (i + 0.2 + hash2(i, j, 32) * 0.6) * s, py = (j + 0.2 + hash2(i, j, 33) * 0.6) * s; if (h > 0.5 && hypot(c.x - px, c.y - py) < 0.5 + h) return h > 0.9 ? [F.brass, 3] : h > 0.76 ? 3 : 1; return 2; };
const paving = (c) => { const q = c.R.round ? rings(c, 24, 36) : flags(c.u, c.v, 32, 3); return q.edge < 1.6 ? 1 : q.edge < 2.8 ? 3 : step(0.24 + q.id * 0.34 + (cloud(c, 2) - 0.5) * 0.5, c.x, c.y); };
const moss = (c, F) => { const n = noise(c.x * 0.035, c.y * 0.035, 4) * 0.65 + noise(c.x * 0.16, c.y * 0.16, 5) * 0.35, g = n + max(0, 0.2 - c.e * 0.012); if (g > 0.58) { const h = hash2(c.x, c.y, 3); return [F.cloth, g < 0.6 ? 1 : h > 0.95 ? 4 : g > 0.72 ? (h > 0.6 ? 3 : 2) : h > 0.8 ? 1 : 2]; } const q = flags(c.u, c.v, 28, 23); return q.edge < 2 ? [F.soil, 1] : step(0.3 + q.id * 0.3 + (n - 0.5) * 0.3, c.x, c.y); };
const soil = (c) => { const row = frac(c.e / 15), h = hash2(c.x, c.y, 6); return row < 0.14 ? 0 : row < 0.5 ? (h > 0.86 ? 3 : 2) : h > 0.92 ? 3 : h < 0.14 ? 0 : 1; };
const ice = (c) => { if (crack(c, 0.017, 2) < 0.005) return 4; if (crack(c, 0.036, 6) < 0.005) return 1; return step(0.15 + cloud(c, 7) * 0.8, c.x, c.y); };
const hazard = (c, F) => { if (c.e > 6 && c.e < 14) return floor((c.x + c.y) / 9) & 1 ? [F.metal, 0] : [F.brass, 3]; return concrete(c); };
const plates = (c) => { const q = flags(c.u, c.v * 0.9, 58, 13); if (q.edge < 1.4) return 0; if (q.edge < 2.8) return 3; if (q.edge > 5 && q.edge < 7.4 && floor(c.x / 2) % 6 === 0 && floor(c.y / 2) % 6 === 0) return 4; return step(0.26 + q.id * 0.2 + (cloud(c, 5) - 0.5) * 0.6, c.x, c.y); };

const rubber = (c) => { if (on(c.e, 7)) return 3; if (c.e < 7) return 1; const i = floor(c.u / 7), j = floor(c.v / 7), a = floor(c.u) - i * 7, b = floor(c.v) - j * 7; if (a > 1 && a < 5 && b > 1 && b < 5) return a === 2 && b === 2 ? 3 : 2; return cloud(c, 4) > 0.56 ? 1 : a === 5 || b === 5 ? 0 : 1; };

// ---- floors that belong to one kind of place
const sand = (c) => { // combed by the wind; the ripples bend and die out
  const h = hash2(c.x, c.y, 9), n = noise(c.x * 0.013, c.y * 0.016, 31), w = frac((c.y * 0.95 + c.x * 0.22 + noise(c.x * 0.03, c.y * 0.03, 32) * 34) / 8), deep = noise(c.x * 0.021 + 9, c.y * 0.03, 33);
  if (h > 0.9965) return 1; if (deep > 0.4 && w < 0.16 + (deep - 0.4) * 0.5) return 1; if (deep > 0.34 && w > 0.74) return 3; return step(0.3 + n * 0.5, c.x, c.y);
};
const deck = (c) => { // a boardwalk: boards laid across the way you walk, the dark showing between
  if (on(c.e, 7)) return 0; if (c.e < 7) return c.e < 2 ? 1 : 3; const w = 12, i = floor(c.u / w), a = c.u - i * w, id = hash2(i, 3, 17); if (a < 1.4) return 0; if (a < 2.6) return 3;
  if (a > w - 1.2) return 1; if ((on(c.e, 12, 1.5) || abs(c.v) < 1) && (on(a, 4, 1.5) || on(a, 8, 1.5))) return 0; return step(0.24 + id * 0.4 + (noise(c.v * 0.045 + id * 50, c.u * 0.9, 6) - 0.5) * 0.34, c.x, c.y);
};
const bricks = (c, F) => { // a soldier course along the walls, then herringbone or rings; weeds where it is damp
  const wet = noise(c.x * 0.02, c.y * 0.02, 51); if (c.e < 9) { const a = frac((c.x * 0.8 + c.y * 0.8) / 7); return c.e > 8 ? 0 : a < 0.16 ? 1 : 2; }
  let q; if (c.R.round) q = rings(c, 9, 19); else { const W = 9, L = 2, U = (c.u + c.v) * 0.7071, V = (c.v - c.u) * 0.7071, a = floor(U / W), b = floor(V / W), k = (((a - b) % (2 * L)) + 2 * L) % (2 * L), across = k < L; q = across ? { id: hash2(a - k, b, 61), edge: min(U - (a - k) * W, V - b * W) } : { id: hash2(a, b + k - 2 * L + 1, 62), edge: min(V - (b + k - 2 * L + 1) * W, U - a * W) }; }
  if (q.edge < 1.2) return wet > 0.62 && hash2(c.x, c.y, 7) > 0.35 ? [F.grass, 1] : 1; return q.id > 0.93 ? [F.stone, 2] : step(0.2 + q.id * 0.52 + (cloud(c, 5) - 0.5) * 0.4, c.x, c.y);
};
const grass = (c, F) => { // mown in broad bands that follow the walls, with clover and daisies
  const n = noise(c.x * 0.04, c.y * 0.04, 71), h = hash2(c.x, c.y, 72); if (n > 0.6) { const i = floor(c.x / 7), j = floor(c.y / 7), k = hash2(i, j, 73); if (k > 0.8) { const x = c.x - i * 7 - 3.5, y = c.y - j * 7 - 3.5, d = abs(x) + abs(y); if (d < 1) return [F.brass, 4]; if (d < 2.2) return k > 0.93 ? [F.tile, 3] : [F.stone, 4]; } }
  const band = floor(c.e / 26) & 1; return h > 0.94 ? 3 : h < 0.05 ? 1 : step(0.18 + band * 0.24 + n * 0.3, c.x, c.y);
};
const discs = (c, F) => { // a dance floor: tiles in rings about the middle, lit from below in waves that run outward
  if (c.e < 10) return c.e > 8.6 ? [F.glow, 4, 1] : c.e > 4 ? [F.metal, 0] : [F.metal, 1]; const q = rings(c, 24, 26), e = min(q.edge, 24 - q.fv), k = hash2(q.i, q.j, 81); if (e < 1.6) return [F.metal, 0];
  const lit = k > 0.62, r = k > 0.8 ? F.glow2 : k > 0.3 ? F.glow : F.cloth, t = e < 2.8 ? 0 : lit ? (e < 4.4 ? 1 : e > 8.5 && bayer(c.x, c.y) < 0.3 ? 2 : 1) : e > 8.5 && bayer(c.x, c.y) < 0.3 ? 1 : 0; // most tiles rest dark, so that people stand out
  return lit ? [r, min(4, t + (e < 2.8 ? 0 : 1)), 2 + (q.j & 3)] : [r, r === F.cloth ? min(2, t + 1) : t];
};
const gloss = (c, F) => { // black lacquer: a line of light along the walls, and what it throws back
  if (on(c.e, 11, 1.4)) return [F.glow, 2, 1]; if (on(c.e, 9.6, 1.4) || on(c.e, 12.4, 1.4)) return 0; const q = hexes(c, 26), g = noise(c.x * 0.075, c.y * 0.008, 91), near = max(0, 1 - abs(c.e - 11.6) / 14);
  if (q.edge < 1) return 0; if (near > 0 && near * 0.8 > bayer(c.x, c.y)) return [F.glow, 0]; if (hash2(c.x, c.y, 92) > 0.9985) return 4; return g > 0.66 && bayer(c.x, c.y) < 0.62 ? 2 : q.id > 0.7 && bayer(c.x, c.y) < 0.3 ? 2 : 1;
};
const stage = (c, F) => { // blacked boards, scuffed in the middle, with tape marks and a lit lip
  if (on(c.e, 5, 2)) return [F.glow2, 2, 1]; if (c.e < 8) return 0; const w = 14, j = floor(c.v / w), b = c.v - j * w; if (b < 1.2) return 0;
  const i = floor(c.u / 74), k = floor(c.v / 62), x = c.u - i * 74 - 20 - hash2(i, k, 95) * 34, y = c.v - k * 62 - 18 - hash2(i, k, 96) * 26; if (hash2(i, k, 97) > 0.52 && abs(x) < 5 && abs(y) < 5 && (abs(x - y) < 1.3 || abs(x + y) < 1.3)) return [hash2(i, k, 98) > 0.5 ? F.glow : F.glow2, 2];
  const worn = noise(c.u * 0.012, c.v * 0.02, 99) * 0.8 + noise(c.u * 0.22, c.v * 0.04, 94) * 0.36; return worn > 0.72 && bayer(c.x, c.y) < 0.7 ? 2 : b < 2.4 ? 2 : 1;
};
const riveted = (c, F) => { // boiler plate, laid like brickwork, rust creeping from the joints
  const q = slab(c.u, c.v, 78, 46, 0.42, 101), e = min(q.edge, 78 - q.fu, 46 - q.fv), rust = noise(c.x * 0.03, c.y * 0.03, 102) + max(0, 0.16 - e * 0.02); if (q.edge < 1.2) return 0; if (q.edge < 2.4) return 3;
  const a = frac((78 - q.fu < 7 || q.fu < 7 ? q.fv : q.fu) / 9.2) * 9.2; if (e > 3.4 && e < 6.4 && a > 3 && a < 6) return e < 4.4 || a < 4 ? 4 : 1; if (rust > 0.74 && hash2(c.x, c.y, 103) < (rust - 0.7) * 7) return [F.stone, rust > 0.86 ? 2 : 1];
  return step(0.2 + q.id * 0.26 + (cloud(c, 9) - 0.5) * 0.7, c.x, c.y);
};
const pale = (c, F) => { // ivory sheets, with lines of light that keep the shape of the room
  if (on(c.e, 14, 1.5) || (c.R.deep > 90 && on(c.e, 62, 1.5))) return [F.glow, 2, 1]; if (on(c.e, 12.6, 1.4) || on(c.e, 15.5, 1.4) || (c.R.deep > 90 && (on(c.e, 60.6, 1.4) || on(c.e, 63.5, 1.4)))) return 1;
  const near = min(abs(c.e - 14.7), c.R.deep > 90 ? abs(c.e - 62.7) : 99); if (near < 9 && (1 - near / 9) * 0.7 > bayer(c.x, c.y)) return [F.glow, 3]; const q = flags(c.u, c.v, 86, 111); return q.edge < 1.2 ? 1 : step(0.4 + q.id * 0.2 + (cloud(c, 4) - 0.5) * 0.5, c.x, c.y);
};

// name -> [ramp, painter, own light]. The maps may use any of these for `room.floor`.
export const FLOORS = {
  void: ['metal', concrete], sand: ['sand', sand], deck: ['wood', deck], brick: ['brick', bricks], grass: ['grass', grass], neon: ['metal', discs, 0.34], dark: ['metal', gloss, 0.16], stage: ['wood', stage], plate: ['metal', riveted], glass: ['tile', pale, 0.14],
  marble: ['stone', marble], parquet: ['wood', parquet], wood: ['wood', boards], carpet: ['cloth', carpet], checker: ['tile', checker], tile: ['tile', tiles], grate: ['metal', grate], brass: ['brass', inlay],
  concrete: ['stone', concrete], terrazzo: ['tile', terrazzo], moss: ['stone', moss], soil: ['soil', soil], ice: ['stone', ice], hazard: ['stone', hazard], hex: ['metal', (c) => { const q = hexes(c, 15); return q.edge < 0.9 ? 1 : step(0.28 + q.id * 0.36, c.x, c.y); }], steel: ['metal', plates], stone: ['stone', paving], paving: ['stone', paving], planks: ['wood', boards], rubber: ['metal', rubber],
};
export const floorOf = (kind) => FLOORS[kind] || FLOORS.concrete;
