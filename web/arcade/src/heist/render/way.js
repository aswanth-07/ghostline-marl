// The way to go, for the person at the screen: marks on the floor that run ahead
// of the runner, an arrow where that way leaves the picture, and a sign over the
// thing itself. The shell works the way out (shell/guide.js) and hands it over.
import { widthOf, write } from '../art/font.js';
import { arrow, icon } from '../art/icons.js';

const { PI, atan2, cos, hypot, max, min, round, sin } = Math;
const GAP = 20, REACH = 330, ICON = { key: 'key', vault: 'gem', exit: 'door', tuck: 'drop' }, SIGN = { key: 'Key', vault: 'Vault', exit: 'Way out' };
const turnOf = (a) => ((round((a * 8) / PI) % 16) + 16) % 16;

// Calls back with evenly spaced spots along the way. They are counted from its far end, so they stay where they are as the runner walks.
function along(path, x, y, shift, reach, fn) {
  const legs = []; let all = 0, a = x, b = y; for (let i = 0; i < path.length; i += 2) { const d = hypot(path[i] - a, path[i + 1] - b); if (d > 1) legs.push([a, b, path[i], path[i + 1], d]); all += d; a = path[i]; b = path[i + 1]; }
  let at = 0, next = 16 + ((((all - 16 + shift) % GAP) + GAP) % GAP); for (const [u, v, s, t, d] of legs) { const c = (s - u) / d, n = (t - v) / d; while (next <= at + d) { if (next > reach || next > all - 14) return; fn(u + c * (next - at), v + n * (next - at), c, n, next); next += GAP; } at += d; }
}
export function floorWay(g, K, way, p, X, Y, t, still) {
  if (!way || p.pose === 'caught') return; const { path, ink, glow } = way;
  along(path, p.x, p.y, still ? 0 : (t * 14) % GAP, REACH, (x, y, c, s, d) => {
    const a = glow * min(1, (d - 14) / 12) * min(1, (REACH - d) / 150); if (a <= 0.02) return; const u = round(x) - X, v = round(y) - Y;
    for (const [G, tint, k] of [[g, '#120e2a', 0.5], [g, ink, 1], [K, '#ffffff', 0.9]]) { G.fillStyle = tint; G.globalAlpha = a * k; const drop = k === 0.5 ? 1 : 0; for (let i = 0; i < 5; i++) for (const m of i ? [-1, 1] : [1]) G.fillRect(round(u + c * (3 - i) - s * i * m), round(v + (s * (3 - i) + c * i * m) * 0.82) + drop, 2, 2); }
  }); g.globalAlpha = K.globalAlpha = 1;
}
// Over everything: the sign on the thing itself, or the arrow where the way leaves the picture. Tells which box it took.
export function overWay(g, marks, way, p, X, Y, box, t, still, busy) {
  if (!way) return; const sign = way.name || SIGN[way.kind]; const { path, ink, kind, m } = way, inside = (x, y) => x > box.l + 4 && x < box.r - 4 && y > box.t + 4 && y < box.b + 8, bob = still ? 0 : round(sin(t * 5) * 1.6), gx = round(way.x) - X, gy = round(way.y) - Y;
  const label = (s, x, y) => { const w = widthOf(s), l = max(box.l, min(box.r - w - 6, round(x - w / 2) - 3)); g.fillStyle = '#120e2a'; g.globalAlpha = 0.8; g.fillRect(l, y, w + 6, 11); g.globalAlpha = 1; g.fillStyle = ink; write(g, s, l + 3, y + 2); };
  if (inside(gx, gy - 20)) { if (busy) return; const y = max(box.t + 24, gy - 40 + bob); g.drawImage(marks.pic(arrow(4, ink)), gx - 8, y - 6); label(sign, gx, y - 17); return; }
  let a = round(p.x) - X, b = round(p.y) - Y - 6; for (let i = 0; i < path.length; i += 2) {
    const c = path[i] - X, d = path[i + 1] - Y; if (inside(c, d)) { a = c; b = d; continue; }
    let k = 1; const dx = c - a, dy = d - b; if (dx > 0) k = min(k, (box.r - 16 - a) / dx); if (dx < 0) k = min(k, (box.l + 16 - a) / dx); if (dy > 0) k = min(k, (box.b - 14 - b) / dy); if (dy < 0) k = min(k, (box.t + 16 - b) / dy); k = max(0, k);
    const x = a + dx * k, y = b + dy * k, turn = turnOf(atan2(dy, dx)), cs = cos((turn * PI) / 8), sn = sin((turn * PI) / 8), push = bob * 0.8; g.drawImage(marks.pic(arrow(turn, ink)), round(x + cs * push) - 8, round(y + sn * push) - 8); g.drawImage(marks.pic(arrow(turn, ink)), round(x - cs * 6 + cs * push) - 8, round(y - sn * 6 + sn * push) - 8);
    const ix = x - cs * 21, iy = y - sn * 19; marks.stamp(g, icon(ICON[kind], ink), ix, iy + 4); label(`${m} m`, ix, round(iy + 5)); return;
  }
}
