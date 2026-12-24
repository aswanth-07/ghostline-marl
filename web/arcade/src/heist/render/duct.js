// The way through the walls. While the runner crawls from one grating to the
// other, the building goes dark and the duct is drawn cut open, like a doll's
// house: tin walls, ribs, rivets, and light coming in through the far grating.
import { bayer, blend, hash2, hex } from '../art/color.js';

const { abs, ceil, floor, hypot, max, min, round } = Math, HALF = 11, TALL = 15, LIP = 3;

// Where the duct runs and how far along the runner is, or null outside one.
export function ductOf(sim) {
  const p = sim.player, c = p?.duct, to = c && (sim.vents || [])[c.to]; if (!to) return null;
  const dx = to.x - c.x0, dy = to.y - c.y0, far = hypot(dx, dy) || 1; return { x: c.x0, y: c.y0, c: dx / far, s: dy / far, far, u: min(1, c.t / c.n), out: { x: to.outX, y: to.outY } };
}
// Its picture, painted once each time the runner climbs in.
export function ductPicture(make, d, T) {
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
export function slats(g, d, end, k, color, X, Y) {
  const a = end ? d.far + 3 : -3, back = end ? -1 : 1; g.fillStyle = color;
  for (let i = -3; i <= 3; i++) for (let j = 0; j < 30; j++) { const f = 1 - j / 30; if (bayer(i * 5 + j, j) > f * (0.45 + 0.55 * k)) continue; const s = a + back * j, v = i * 3 * (1 + j * 0.006); g.globalAlpha = (0.25 + 0.6 * k) * f; g.fillRect(round(d.x + d.c * s - d.s * v) - X, round(d.y + d.s * s + d.c * v) - Y, 1, 1); } g.globalAlpha = 1;
}
