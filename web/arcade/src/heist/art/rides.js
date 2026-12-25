// The ways out of the building and what is waiting behind them: the doors with their
// lamps, the sign over them, the lock seen cut open, and everything the crew flies.
import { bayer, hash2, hex, ramp } from './color.js';
import { GLOW, Model } from './model.js';
import { wayOf } from './ways.js';

const { PI, abs, atan2, cos, floor, hypot, max, min, round, sign, sin } = Math;
const STEEL = '0a0c1a 1e2542 38436c 62719e a8b6da', PLATE = '0c1024 28325a 46568c 7488be c0d0f0', INKY = '080a16 0e1224 151b34 202846 343e64';
const MINT = '0a3c34 12805e 2ee09a 96ffcc f2fff8', RED = '34060f 8c1420 f03c3c ff9080 ffe8e0', AMBER = '3a1c06 a05410 ffa82c ffe08c fff8dc', OFF = '100c1c 1a1630 28223e 38325a 4c4670', FLOOD = '2a9c78 74ecc0 c8ffe8 f2fff8 ffffff';
const BODY = '0c0e22 252b54 454f8a 8292cc dce6ff', WHITE = '30365c 7a84b0 c0cae6 eef3ff ffffff', GLASS = '08202e 124c62 2a94a8 80ece0 ecfffa', DARK = '06070f 0c0f1e 141930 20274a 303a66', GOLD = '4e2a0a a8641c f2ac3a ffe07e fffbe2';
const LAMP = { green: MINT, red: RED, amber: AMBER, off: OFF }, lit = () => 3 | GLOW;
export const WIDE = 20, HIGH = 42, TOP = 53; // half the opening, how high it is, and how high the whole doorway stands

// The doorway: a frame as deep as the wall, one lamp for every key, and leaves that slide or roll. `u` runs along it and the front looks into the room.
// `lamps` is one letter for each key: g, a, r or o. `open` runs from 0 to 1; what is behind it then is light. A doorway that has its back
// to us is `clear`: its leaves are mostly glass, so that whoever stands behind them is still seen.
export function gateModel(kind, T, open, lamps, live, flood, clear) {
  const { leaf } = wayOf(kind), m = new Model(), see = (paint) => (!clear ? paint : (f, a, b, A, H, t) => (f !== 'top' && b > 12 && b < H - 2 && min(a, A - a) > 1.4 && (floor(a) + floor(b) * 2) % 5 ? -1 : paint(f, a, b, A, H, t))), P = T.prop, shut = 1 - open, tint = live ? MINT : RED, face = leaf === 'glass' ? P.screen : leaf === 'lock' ? P.white : PLATE;
  if (flood && open > 0) m.box(0, -3.4, WIDE * 2, 0.8, 0, HIGH, FLOOD, (f, a, b, A, H) => (f === 'top' || f === 'side' ? -1 : (b > H * 0.86 ? 2 : b < H * 0.2 || abs(a - A / 2) > A * 0.44 ? 3 : 4) | GLOW));
  if (leaf === 'roll' && shut > 0.02) m.box(0, 0, WIDE * 2, 3, HIGH * open, HIGH, P.metal, see((f, a, b, A, H, t) => { const k = H - b; return f === 'top' ? t : k < 4 ? [AMBER, floor((a + k) / 4) % 2 ? 0 : 3] : k % 5 < 1 ? 0 : k % 5 < 2 ? 3 : t; }));
  if (leaf === 'swing') for (const k of [-1, 1]) if (shut > 0.05) m.box(k * (WIDE - WIDE * shut / 2), -1, WIDE * shut, 3, 0, HIGH, PLATE, see((f, a, b, A, H, t) => panel(a / shut, b, WIDE, H, t, f)));
  if (leaf === 'glass' || leaf === 'lock') for (const k of [-1, 1]) {
    const l = WIDE * shut; if (l < 1) continue;
    m.box(k * (WIDE - l / 2), 0, l, leaf === 'lock' ? 5 : 2.4, 0, HIGH, face, see((f, a, b, A, H, t) => {
      if (f === 'top') return t; if (f === 'side') return 1; const x = (f === 'front') === k > 0 ? a : A - a; // x is 0 where the two halves meet
      if (leaf === 'glass') return x < 1.4 || b < 1.6 || b > H - 3 ? [P.metal, 3] : (x + b) % 23 < 2 || ((x + b) % 23 > 4 && (x + b) % 23 < 5) ? 4 : (floor(a) + floor(b) * 2) % 5 < 1 ? 3 : 1;
      const r = hypot(x - 11, b - 13); return x < 1.4 ? 0 : r < 4.4 ? [GLASS, r < 3 && x + b < 24 ? 4 : 2] : r < 6 ? 4 : b > H - 9 && b < H - 3 ? [AMBER, floor((x + b) / 4) % 2 ? 0 : 2] : b > 22 && b < 24 ? 4 : b > 24 && b < 25 ? 1 : t;
    }));
  }
  for (const k of [-1, 1]) {
    m.box(k * (WIDE + 3), 0, 6, 11, 0, TOP - 7, STEEL, (f, a, b, A, H, t) => (f === 'top' ? t : b > H - 9 ? [AMBER, floor((a + b) / 3) % 2 ? 0 : 2] : b < 2 ? 3 : t)); // striped at the foot
    for (const v of [-1, 1]) m.box(k * (WIDE + 1.4), v * 5.9, 1.6, 0.9, 6, HIGH, tint, live ? lit : () => 1 | GLOW);
  }
  m.box(0, 0, WIDE * 2 + 12, 12, HIGH, TOP, STEEL, (f, a, b, A, H, t) => (f === 'top' ? t : b < 1.4 ? 4 : b > H - 1.6 ? 0 : t)).box(0, 0, WIDE * 2, 11, 0, 0.8, STEEL, (f, a, b) => (f === 'top' ? (floor((a + b) / 4) % 2 ? 1 : 3) : 0));
  [...lamps].forEach((c, i) => { const u = (i - (lamps.length - 1) / 2) * 9; for (const v of [-1, 1]) m.box(u, v * 6, 6.4, 0.8, HIGH + 2.6, HIGH + 8.4, INKY, () => 0).box(u, v * 6.5, 4.4, 0.8, HIGH + 3.6, HIGH + 7.4, LAMP[{ g: 'green', a: 'amber', r: 'red', o: 'off' }[c]], c === 'o' ? undefined : (f, a, b) => (a + b < 3 ? 4 : 3) | GLOW); });
  return m;
}
// One half of a heavy door: a push bar, a small window and a stripe; and the same on its hinge, for when it swings out where we can see it.
function panel(a, b, A, H, t, f) { if (f === 'top') return t; const x = min(a, A - a); return x < 1.4 || b < 1.4 ? 3 : x < 2.4 || b < 2.4 ? 1 : x > 5 && b > 6 && b < 15 ? [GLASS, a + b < 17 ? 4 : 2] : b > 20 && b < 23 ? 4 : b > 23 && b < 24 ? 0 : b > H - 8 && b < H - 3 ? [AMBER, floor((a + b) / 4) % 2 ? 0 : 2] : t; }
export const flapModel = () => new Model().box(WIDE / 2, 0, WIDE, 3, 0, HIGH, PLATE, (f, a, b, A, H, t) => panel(a, b, A, H, t, f));
// The lock the keys go in, on the seam between the two halves.
export const plateModel = (hot) => { const m = new Model(); for (const v of [-1, 1]) m.box(0, v * 2.6, 9, 1.6, 15, 28, GOLD, (f, a, b, A, H, t) => (f === 'top' ? 4 : a < 1 || b < 1 || a > A - 1 || b > H - 1 ? 1 : hypot(a - A / 2, b - 5) < 2 || (abs(a - A / 2) < 1 && b > 5 && b < 10) ? (hot ? [AMBER, 3 | GLOW] : 0) : 3)); return m; };

// The sign on top: somebody running for a door. It always faces whoever is looking.
const RUN = [['......##.', '......##.', '..####...', '.#.##.#..', '.#.##..#.', '...##....', '...####..', '..#...#..', '##...##..', '.........'], ['......##.', '......##.', '...###...', '..#####..', '...##.#..', '...##....', '...###...', '..#.#....', '..#..#...', '..##.....']];
export function signPixels(live, step) {
  const w = 34, h = 21, px = new Uint32Array(w * h), glow = new Uint32Array(w * h), S = ramp(STEEL), [ground, edge, man, shine] = live ? [hex('#0c9a62'), hex('#6cffc0'), hex('#ffffff'), 0xffffffff] : [hex('#3a0e18'), hex('#7a1c28'), hex('#d8505a'), 0x90ffffff];
  const put = (x, y, c, g = 0) => { if (x < 0 || y < 0 || x >= w || y >= h) return; px[y * w + x] = c; glow[y * w + x] = g; };
  for (const x of [7, 26]) for (let y = 16; y < h; y++) { put(x - 1, y, S[0]); put(x, y, S[3]); put(x + 1, y, S[0]); }
  for (let y = 0; y < 17; y++) for (let x = 0; x < w; x++) { const c = min(x, w - 1 - x) + min(y, 16 - y); if (c < 1) continue; const e = min(x, w - 1 - x, y, 16 - y); if (e < 1 || c < 2) put(x, y, S[0]); else if (e < 2) put(x, y, edge, shine); else put(x, y, live && bayer(x, y) < (9 - y) / 14 ? hex('#18b878') : ground, shine); }
  RUN[step & 1].forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') put(x + 5, y + 4, man, shine); }));
  for (let y = 3; y < 14; y++) for (let x = 23; x < 30; x++) if (x === 23 || x === 29 || y === 3 || (x > 26 && y < 14 && live)) put(x, y, man, shine); // the door they run for, ajar when it is
  if (live) { const k = step % 3; for (let i = 0; i <= 2; i++) for (const s of [-1, 1]) put(16 + k + 2 - i, 8 + s * i, man, shine); } else for (let i = 0; i < 6; i++) { put(16 + i, 6 + i, edge, shine); put(21 - i, 6 + i, edge, shine); }
  return { w, h, ox: -(w >> 1), oy: -h, px, glow };
}

// ---------------------------------------------------------------- the lock, cut open
// Seen from the side, like a drawing in a locksmith's book. Every key goes in and lifts
// its pins, all of them turn, the bolts draw back, and the night comes in through the gap.
export const PANEL = { w: 164, h: 68 };
const G = ramp(GOLD), ST = ramp(STEEL), PL = ramp(PLATE), DK = ramp(INKY), MI = ramp(MINT), AM = ramp(AMBER), RE = ramp(RED), WH = ramp(WHITE);
const ease = (t) => { t = max(0, min(1, t)); return t * t * (3 - 2 * t); }, snap = (t) => { t = max(0, min(1, t)); return 1 - (1 - t) ** 3; };
// s: { need, keys: [0..1 for each], turn: 0..1, bolt: 0..1, t }
export function paintLock(px, s) {
  const { w: W, h: H } = PANEL, put = (x, y, c) => { x = round(x); y = round(y); if (x > 1 && y > 1 && x < W - 2 && y < H - 2) px[y * W + x] = c; }, rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c); };
  const night = hex('#0b0a22'), dusk = hex('#1d1c4a');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const e = min(x, y, W - 1 - x, H - 1 - y), cut = min(x, W - 1 - x) + min(y, H - 1 - y); px[y * W + x] = cut < 2 ? 0 : e < 1 ? hex('#05040f') : e < 2 ? MI[3] : bayer(x, y) < 0.7 - y / H ? dusk : night; }
  const n = s.need, pitch = min(21, floor((H - 8) / n)), y0 = round(H / 2 - (pitch * (n - 1)) / 2), L = 70, R = 126, gap = 5 + round(s.bolt * 7);
  // the leaf the lock sits in, and the post its bolts reach into
  for (let y = 2; y < H - 2; y++) for (let x = L; x < W - 2; x++) { if (x >= R && x < R + gap) { put(x, y, s.bolt > 0.05 ? (bayer(x, y) < s.bolt ? WH[4] : MI[3]) : DK[0]); continue; } const post = x >= R, X = post ? x - R - gap : x - L, edge = X < 1 || (!post && x === R - 1); put(x, y, edge ? PL[4] : post ? (X < 2 ? PL[3] : (x * 3 + y) % 17 < 1 ? ST[1] : ST[2]) : y < 4 ? PL[3] : bayer(x, y) < 0.3 + (y / H) * 0.4 ? PL[1] : PL[2]); }
  for (let i = 0; i < n; i++) {
    const y = y0 + i * pitch, k = s.keys[i] ?? 0, going = snap(k), at = round(-78 * (1 - going)), T = s.turn, c = cos(T * PI), done = k >= 1;
    // the barrel: a dark way for the key, and four sprung pins over it
    rect(L + 3, y - 6, 40, 12, DK[2]); rect(L + 3, y - 6, 40, 1, PL[4]); rect(L + 3, y + 5, 40, 1, DK[0]); rect(L, y - 2, 41, 5, DK[0]);
    const tip = L + 38 + at;
    for (let j = 0; j < 4; j++) { const X = L + 8 + j * 8, cutAt = [1, 3, 0, 2][(j + i) & 3], under = tip > X, up = under ? (done ? 2 : 1 + ((X + at * 0.7 + 400) % 4)) : 0; rect(X, y - 5, 3, 3 - min(2, up), PL[3]); rect(X, y - 2 - up, 3, 3, done ? MI[2 + (T > 0)] : G[2]); if (cutAt > 2) put(X + 1, y - 2 - up, WH[4]); }
    // the key: a ring to hold, a stem, and teeth that swing round as it turns
    if (k > 0) {
      const bx = L - 13 + at, tall = max(1.2, 7 * abs(c));
      for (let yy = -8; yy <= 8; yy++) for (let xx = -8; xx <= 8; xx++) { const q = hypot(xx / 7, yy / tall), hole = hypot((xx + 1) / 3, yy / max(0.6, 3 * abs(c))); if (q > 1.12 || hole < 0.8) continue; put(bx + xx, y + yy, q > 0.94 ? G[0] : hole < 1.15 ? G[1] : xx + yy < -4 ? G[4] : xx + yy < 3 ? G[3] : G[2]); }
      rect(bx + 7, y - 1, 45, 3, G[2]); rect(bx + 7, y - 1, 45, 1, G[4]); rect(bx + 7, y + 1, 45, 1, G[1]); rect(bx + 8, y - 3, 3, 7, G[3]);
      const way = c >= 0 ? 1 : -1; for (const [j, l] of [[24, 3], [31, 2], [38, 4], [45, 3]]) { const d = round(l * abs(c)); for (let q = 1; q <= d; q++) rect(bx + j, y + 1 * way + q * way, 4, 1, q === d ? G[1] : G[2]); }
      if (k < 1 && going > 0.2) for (let q = 0; q < 5; q++) put(bx - 11 - q * 3 - hash2(q, i, 3) * 6, y - 5 + q * 2.4, G[3]);
    }
    const lamp = done ? MI : k > 0 ? AM : RE; for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) if (abs(xx) + abs(yy) < 4) put(R - 8 + xx, y - (pitch > 15 ? 6 : 4) + yy, xx + yy < -1 ? lamp[4] : lamp[done ? 3 : 2]);
    // the bolt, out of the leaf and into the post until everything has turned
    const back = round(26 * s.bolt), far = R + 20 - back, high = pitch > 15 ? 3 : 2; rect(L + 47, y - high + 2, far - L - 47, high * 2 + 1, G[2]); rect(L + 47, y - high + 2, far - L - 47, 1, G[4]); rect(L + 47, y + high + 2, far - L - 47, 1, G[1]); rect(far - 1, y - high + 2, 1, high * 2 + 1, G[0]);
  }
  hand(put, rect, s, y0, pitch, L);
}
// The runner's hand on the key that is going in, and then on the one that turns them all.
function hand(put, rect, s, y0, pitch, L) {
  let i = s.keys.findIndex((k) => k > 0 && k < 1), rest = 0; if (i < 0) { i = s.keys.filter((k) => k >= 1).length - 1; rest = 1; } if (i < 0) return;
  const k = s.keys[i], x = L - 23 + round(-78 * (1 - snap(k))), tilt = round(sin(s.turn * PI) * 4), y = y0 + i * pitch + (rest ? tilt : 0);
  rect(x - 60, y - 5, 50, 11, WH[2]); rect(x - 60, y - 5, 50, 1, WH[4]); rect(x - 60, y + 4, 50, 2, WH[1]); rect(x - 60, y + 6, 50, 1, WH[0]); // a white sleeve
  rect(x - 12, y - 6, 4, 13, MI[2]); rect(x - 12, y - 6, 4, 1, MI[4]); rect(x - 9, y - 6, 1, 13, MI[1]);
  for (let yy = -7; yy <= 7; yy++) for (let xx = -8; xx <= 9; xx++) { const q = hypot(xx / 9, yy / 7); if (q <= 1) put(x + xx, y + yy, q > 0.88 ? DK[0] : xx + yy * 1.6 < -6 ? PL[2] : (yy + 9) % 4 === 0 && xx > 0 ? DK[1] : DK[4]); }
  rect(x + 3, y - 5, 11, 4, DK[4]); rect(x + 3, y - 5, 11, 1, PL[2]); rect(x + 3, y - 1, 11, 1, DK[0]); rect(x + 14, y - 4, 1, 3, DK[0]); // the thumb
}

// ---------------------------------------------------------------- what waits outside
// Everything has its nose along +u. All of it is the crew's own: night blue, white and mint.
const pads = (m, list, z) => { for (const [u, v, r] of list) m.drum(u, v, r, z, z + 2.4, MINT, (f, a, b) => (f === 'top' ? 1 : 3) | GLOW).drum(u, v, r + 0.8, z + 2.4, z + 4.4, STEEL); return m; };
const eyes = (m, u, v, z) => { for (const k of [-1, 1]) m.box(u, k * v, 1.2, 4.4, z, z + 2.8, AMBER, () => 4 | GLOW); return m; }, tails = (m, u, v, z, w = 5) => { for (const k of [-1, 1]) m.box(-u, k * v, 1.2, w, z, z + 2.4, RED, lit); return m; };
const side = (paint) => (f, a, b, A, H, t) => (f === 'top' ? t : paint(a, b, A, H, t, f) ?? t);
export const RIDES = {
  // an open car: nobody has time for a roof
  car: () => {
    const m = pads(new Model(), [[20, 11, 5], [20, -11, 5], [-20, 11, 5], [-20, -11, 5]], 0);
    m.box(0, 0, 60, 25, 4, 12, BODY, side((a, b, A, H) => (b > H - 2.4 ? 0 : b > H - 4 ? [MINT, 3 | GLOW] : b < 1 ? 4 : undefined))).box(20, 0, 20, 22, 12, 14, BODY, (f, a, b, A, H, t) => (f === 'top' && abs(b - H / 2) < 1.6 ? [MINT, 2] : t)).box(-21, 0, 18, 24, 12, 16, BODY, side((a, b) => (b < 1 ? 4 : undefined)));
    m.box(-1, 0, 21, 18, 12, 12.6, DARK, () => 0).box(-9, 0, 4, 17, 12, 20, WHITE, (f, a, b, A, H, t) => (abs(a - A / 2) < 0.7 ? 1 : t)).box(-28, 0, 4, 26, 19, 20.6, BODY).box(-28, 9, 2, 2, 16, 19, BODY).box(-28, -9, 2, 2, 16, 19, BODY).box(-1, 12, 22, 1.4, 12, 14, BODY, () => 3).box(-1, -12, 22, 1.4, 12, 14, BODY, () => 3);
    m.box(10, 0, 1.4, 20, 13, 20, GLASS, (f, a, b, A, H) => (f === 'top' || b < 1 ? 4 : a + b > 10 && a + b < 12 ? 4 : (floor(a) + floor(b)) % 2 ? -1 : 3)); return tails(eyes(m, 30.4, 8, 7), 30.4, 8, 7.6);
  },
  bike: () => {
    const m = pads(new Model(), [[17, 0, 5.4], [-17, 0, 5.4]], 0); m.box(0, 0, 40, 6, 5, 10, BODY, side((a, b, A, H) => (b > H - 2 ? [MINT, 3 | GLOW] : undefined))).box(9, 0, 14, 8, 9, 14, WHITE).box(-9, 0, 18, 7, 9, 11.6, DARK, () => 2).box(-20, 0, 6, 8, 9, 13, BODY);
    m.line([[14, 0, 13], [11, 0, 19]], 2, STEEL, 3).line([[11, -6, 19.4], [11, 6, 19.4]], 2, STEEL, 4).box(17.4, 0, 1.4, 5, 10, 13, AMBER, () => 4 | GLOW).box(-23.4, 0, 1.2, 6, 10, 12, RED, lit); return m;
  },
  sled: () => {
    const m = new Model(); for (const k of [-1, 1]) m.box(2, k * 9, 46, 3, 0, 1.6, MINT, (f, a) => (f === 'top' ? 3 : 1)).line([[25, k * 9, 1], [30, k * 8, 5]], 3, MINT, 3).box(12, k * 9, 3, 2, 1.6, 6, STEEL).box(-10, k * 9, 3, 2, 1.6, 6, STEEL);
    m.box(-2, 0, 38, 13, 5, 10, BODY, side((a, b) => (b < 1 ? 4 : b > 2.6 && b < 4 ? [MINT, 3 | GLOW] : undefined))).box(15, 0, 14, 11, 9, 14, WHITE, (f, a, b, A, H, t) => t).box(-9, 0, 22, 9, 10, 12, DARK, () => 2).box(-21, 0, 5, 15, 8, 15, BODY).line([[14, 0, 14], [10, 0, 19]], 2, STEEL, 3).line([[10, -7, 19], [10, 7, 19]], 2, STEEL, 4);
    return tails(m.box(22.4, 0, 1.2, 7, 10, 13, AMBER, () => 4 | GLOW), 24, 5, 10, 4);
  },
  truck: () => {
    const m = pads(new Model(), [[26, 12, 5], [26, -12, 5], [-22, 12, 5], [-22, -12, 5], [2, 12, 5], [2, -12, 5]], 0);
    m.box(0, 0, 76, 28, 4, 9, STEEL, side((a, b, A, H) => (b > H - 2 ? [MINT, 3 | GLOW] : undefined))).box(-10, 0, 54, 28, 9, 38, WHITE, side((a, b, A, H, t, f) => (b > 15 && b < 18 ? [MINT, 2] : f !== 'side' && a > 14 && a < 42 && b > 2 && b < 13 && CREW(a - 14, b - 2) ? [BODY, 1] : a % 9 < 1 ? 1 : undefined)));
    m.box(28, 0, 20, 26, 9, 27, BODY, (f, a, b, A, H, t) => (f === 'side' && b < 11 && b > 2 && a > 2 && a < A - 2 ? [GLASS, (a + b) % 9 < 2 ? 4 : 2] : (f === 'front' || f === 'back') && b > 2 && b < 11 && a > 4 && a < 16 ? [GLASS, (a + b) % 9 < 2 ? 4 : 2] : t)); return tails(eyes(m, 38.4, 9, 10), 38.4, 9, 10);
  },
  pod: () => {
    const m = new Model(); m.drum(0, 0, 1, 0, 0.1, STEEL); for (const k of [-1, 1]) m.box(-10, k * 12, 16, 7, 8, 14, BODY).box(-19, k * 12, 2, 5, 9, 13, AMBER, () => 4 | GLOW); m.box(-12, 0, 14, 2.4, 22, 34, BODY);
    for (const [u, r] of [[-10, 11], [-4, 12], [2, 12], [8, 11], [13, 9]]) m.ball(u, 0, 15, r, WHITE); m.ball(11, 0, 18, 8.4, GLASS).box(-3, 0, 4, 25, 5, 27, MINT, (f, a, b) => (f === 'side' ? -1 : -1)); m.line(Array.from({ length: 25 }, (_, i) => [-3, cos(i * PI / 12) * 12.4, 15 + sin(i * PI / 12) * 12.4]), 2, MINT, 3, 1); return m.drum(-19, 0, 6, 11, 19, STEEL).box(-24, 0, 2, 8, 11, 19, AMBER, () => 4 | GLOW);
  },
  // a wing: ribs from the nose to a scalloped edge, white one side of each and mint the other
  glider: (k = 1) => {
    const m = new Model(); for (let i = -22; i <= 22; i++) { const s = i / 22, e = abs(s), z = 46 + 5 * e * (1 - e) * 2 - 3 * e; m.line([[(17 - e * 27) * k, s * 40 * k, z * 1], [(-9 - e * 6 + 3 * abs(sin(s * PI * 3))) * k, s * 40 * k, z - 1.5]], 2.4, i % 7 === 0 ? STEEL : e > 0.62 ? MINT : WHITE, e > 0.62 ? 2 : i < 0 ? 3 : 2); }
    for (const s of [-1, 1]) m.line([[17 * k, 0, 46], [-10 * k, s * 40 * k, 44]], 2, BODY, 1); return m.line([[6 * k, 0, 46], [3 * k, -5, 40]], 1.4, STEEL, 3).line([[6 * k, 0, 46], [3 * k, 5, 40]], 1.4, STEEL, 3).line([[3 * k, -7, 40], [3 * k, 7, 40]], 2, STEEL, 4);
  },
  drone: (spin = 0) => {
    const m = new Model(); for (const [u, v] of [[14, 14], [14, -14], [-14, 14], [-14, -14]]) { m.line([[0, 0, 58], [u, v, 60]], 3, STEEL, 2).drum(u, v, 2, 59, 63, STEEL); const a = spin * 0.9 + u; m.line([[u - cos(a) * 9, v - sin(a) * 9, 64], [u + cos(a) * 9, v + sin(a) * 9, 64]], 1.6, WHITE, 3).drum(u, v, 1.4, 57, 59, MINT, lit); }
    m.box(0, 0, 18, 13, 54, 61, BODY, side((a, b) => (b > 3 && b < 5 ? [MINT, 3 | GLOW] : undefined))).box(9.6, 0, 1, 6, 55, 58, AMBER, () => 4 | GLOW); for (const k of [-3, 3]) m.line([[0, k, 54], [0, k, 34]], 1.2, STEEL, 3); for (let z = 36; z < 54; z += 5) m.line([[0, -3, z], [0, 3, z]], 1.2, STEEL, 4); return m;
  },
  zip: () => new Model().drum(0, 0, 3, 45, 48, STEEL).line([[0, 0, 45], [0, 0, 41]], 2, STEEL, 3).line([[0, -7, 41], [0, 7, 41]], 2, MINT, 3),
};
// Their mark on the side of the van: a hood with two eyes.
const HOOD = ['...######...', '..########..', '.##########.', '.##..##..##.', '.##..##..##.', '.##########.', '.##########.', '.#.##.###.#.'];
const CREW = (x, y) => HOOD[floor(y / 1.3)]?.[floor(x / 1.3) - 5] === '#';

// How the runner sits, hangs and flies on them; painters like those in poses.js.
export const RIDING = {
  drive: [8, 0.5, (u) => { const b = sin(u * PI * 2); return { hip: [0, -2.6, -5.4], lean: 0.16, footL: [-3, 5, 0], footR: [3, 5.6, 0], handL: [-3.4, 9, 15 + b * 0.4], handR: [3.4, 9, 15 - b * 0.4], nod: -0.1, flare: 0.4 + b * 0.1, eyes: 0.8 }; }],
  astride: [8, 0.4, (u) => { const b = sin(u * PI * 2); return { hip: [0, -4, -5], lean: 0.72, nod: -0.55, footL: [-6, -3, 2], footR: [6, -3, 2], toeL: -1, toeR: -1, handL: [-5.6, 11, 13 + b * 0.4], handR: [5.6, 11, 13 - b * 0.4], flare: 1 + b * 0.2, eyes: 0.7, stretch: 0.6 }; }],
  hang: [8, 0.6, (u) => { const b = sin(u * PI * 2); return { hip: [0, -1.5, 0], lean: 0.28 + b * 0.05, nod: -0.3, handL: [-5.4, 2, 38], handR: [5.4, 2, 38], footL: [-2.4, -5 + b * 1.6, 3], footR: [2.6, -3 - b * 1.6, 1.4], toeL: -2.6, toeR: -2.2, stretch: 1.6, flare: 1.1 + b * 0.25, eyes: 1 }; }],
  leap: [1, 1, () => ({ hip: [0, 0, -2], lean: 0.7, nod: -0.6, stretch: 1.6, footL: [-2.4, -10, 5], footR: [2.6, 7, 3], toeL: -2.4, toeR: 1, handL: [-8, 6, 27], handR: [8, 9, 25], flare: 1.4, eyes: 1 })],
};
export { ease, snap };
