// What the runner throws, drops and picks up: smoke that hides whoever stands in
// it, glue on the floor, and weapons that wait to be taken.
import { bayer, hash2, pack } from '../art/color.js';

const { PI, abs, atan2, cos, floor, hypot, max, min, round, sin } = Math, TAU = PI * 2, list = (v) => v || [];
const paint = (make, w, h, fn) => { const c = make(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = new Uint32Array(im.data.buffer); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = fn(x, y) || 0; g.putImageData(im, 0, 0); return c; };
const SMOKE = [pack(118, 122, 158), pack(164, 170, 200), pack(208, 214, 234), pack(244, 246, 255)], GLUE = [pack(16, 84, 74), pack(34, 156, 116), pack(84, 226, 156), pack(214, 255, 226)];
const BATON = ['#ff9c8a', '#c94f6d'], GUN = ['#ffe070', '#3a4057'];

export class Arms {
  constructor(make) { this.make = make; this.kept = new Map(); }
  once(key, fn) { let v = this.kept.get(key); if (!v) this.kept.set(key, v = fn()); return v; }
  // One ball of smoke, round and lit from above, that comes apart at its edge.
  puff(r, way) { return this.once(`p${r}|${way}`, () => paint(this.make, r * 2, r * 2, (x, y) => { const a = x - r + 0.5, b = y - r + 0.5, d = hypot(a, b) / r + (hash2((x >> 1) + way * 9, y >> 1, 3) - 0.5) * 0.16; if (d > 1 || (d > 0.78 && bayer(x, y) < (d - 0.78) * 4.5)) return 0; const lit = 0.5 - (b / r) * 0.42 - (a / r) * 0.16 + (bayer(x, y) - 0.5) * 0.3; return SMOKE[max(0, min(3, floor(lit * 4)))]; })); }
  // A splash with lobes, dark at the rim, with a wet shine to one side.
  pool(way, step) {
    return this.once(`g${way}|${step}`, () => { const n = 84, R = 33 * (step / 6); return paint(this.make, n, n, (x, y) => { const a = x - n / 2 + 0.5, b = y - n / 2 + 0.5, t = atan2(b, a), e = R * (0.9 + 0.09 * sin(t * 5 + way * 2) + 0.07 * sin(t * 9 + way)) - hypot(a, b); if (e < 0) return 0; if (e < 1.5) return GLUE[0]; const s = hypot(a + R * 0.34, b + R * 0.38), w = hypot(a - R * 0.3, b - R * 0.32); return s < R * 0.17 ? GLUE[3] : w < R * 0.09 || (e > 3 && e < 5 && b < 0 && a < 0) ? GLUE[3] : e < 5 || bayer(x, y) < 0.22 ? GLUE[1] : GLUE[2]; }); });
  }
  // Flat on the floor, under everybody's feet.
  floor(g, K, sim, X, Y, on, t, still) {
    for (const q of list(sim.puddles)) {
      if (!on(q.x, q.y, 50)) continue; const left = q.until - (sim.tick || 0), c = this.pool(q.id % 4, left < 40 ? max(1, 6 - floor((40 - left) / 8)) : min(6, 1 + floor(q.t / 2))), x = round(q.x) - 42 - X, y = round(q.y) - 42 - Y; g.globalAlpha = 0.86; g.drawImage(c, x, y); K.globalAlpha = 0.3; K.drawImage(c, x, y); g.globalAlpha = K.globalAlpha = 1;
      if (still) continue; g.fillStyle = '#d6ffe2'; for (let i = 0; i < 3; i++) { const u = (t * 0.6 + i / 3 + q.id * 0.37) % 1, n = floor(t * 0.6 + i / 3 + q.id * 0.37), a = hash2(n, i, 7) * TAU, d = hash2(i, n, 9) * 22; if (u < 0.5) { const s = u < 0.4 ? 1 + round(u * 4) : 4; for (let k = 0; k < 8; k++) if (u < 0.4 || k % 2) g.fillRect(round(q.x + cos(a) * d + cos(k * 0.785) * s) - X, round(q.y + sin(a) * d + sin(k * 0.785) * s) - Y, 1, 1); } }
    }
  }
  // A weapon or a capsule, in the air or waiting. True when it was one of ours.
  thing(g, K, q, X, Y, t) {
    const club = q.kind === 'baton', gun = q.kind === 'stun'; if (!club && !gun && q.kind !== 'smoke' && q.kind !== 'glue') return false;
    const air = q.state === 'air', x = round(q.x) - X, y = round(q.y - (q.z || 0)) - Y; g.fillStyle = '#0c0a24'; g.globalAlpha = 0.34; g.fillRect(x - 5, round(q.y) - Y, 11, 2); g.globalAlpha = 1;
    if (!club && !gun) { const [a, b] = q.kind === 'smoke' ? ['#a4aac8', '#f4f6ff'] : ['#229c74', '#d6ffe2']; g.fillStyle = '#1c1024'; g.fillRect(x - 3, y - 6, 7, 7); g.fillStyle = K.fillStyle = a; g.fillRect(x - 2, y - 5, 5, 5); K.globalAlpha = 0.7; K.fillRect(x - 2, y - 5, 5, 5); K.globalAlpha = 1; g.fillStyle = b; g.fillRect(x - 1, y - 4, 2, 2); return true; }
    const turn = air ? t * 17 : 0.35 + (q.id % 5) * 0.6, c = cos(turn), s = sin(turn) * 0.7, [hi, lo] = club ? BATON : GUN, n = club ? 7 : 5, dot = (G, i, o, w) => G.fillRect(round(x + c * i - s * o) - (w >> 1), round(y - 3 + s * i + c * o) - (w >> 1), w, w);
    g.fillStyle = '#1c1024'; for (let i = -n; i <= n; i++) dot(g, i, 0, 5); if (gun) for (let o = 0; o < 5; o++) dot(g, -4, o, 5); for (const G of [g, K]) { G.globalAlpha = G === K ? 0.8 : 1; for (let i = -n; i <= n; i++) { G.fillStyle = club ? (i < -3 ? lo : hi) : i > 2 ? '#7cd8ff' : hi; dot(G, i, 0, club ? 2 : 3); } if (gun) { G.fillStyle = lo; for (let o = 1; o < 5; o++) dot(G, -4, o, 3); } G.globalAlpha = 1; }
    if (!air) { const u = (t * 0.9 + q.id * 0.31) % 1; if (u < 0.3) { const k = round(3 * sin(u / 0.3 * PI)); for (const G of [g, K]) { G.fillStyle = '#ffffff'; G.fillRect(x + 3 - k, y - 7, k * 2 + 1, 1); G.fillRect(x + 3, y - 7 - k, 1, k * 2 + 1); } } }
    return true;
  }
  // Over everybody, before the light falls on it.
  smoke(g, K, sim, X, Y, on, t, still) {
    for (const q of list(sim.clouds)) {
      if (!on(q.x, q.y, 110)) continue; const k = still ? 0 : t, left = (q.until - (sim.tick || 0)) / 60, all = [];
      for (let i = 0; i < 26; i++) { const a = i * 2.4 + q.id + k * (i % 2 ? 0.13 : -0.1), d = q.r * Math.sqrt((i + 0.5) / 26) * 0.92, r = max(6, round((13 + 13 * hash2(i, q.id, 5)) * min(1, q.r / 46))), up = 6 + 24 * hash2(q.id, i, 8) * (1 - d / 90) + sin(k * 1.3 + i) * 2; if (left < 1.4 && hash2(i, q.id, 2) > left / 1.4) continue; all.push([q.x + cos(a) * d, q.y + sin(a) * d * 0.86, up, r, i % 3]); }
      all.sort((a, b) => a[1] - b[1]); g.globalAlpha = 0.9; for (const [x, y, z, r, way] of all) { const c = this.puff(r, way), u = round(x) - r - X, v = round(y - z) - r - Y; g.drawImage(c, u, v); K.globalCompositeOperation = 'destination-out'; K.drawImage(c, u, v); K.globalCompositeOperation = 'source-over'; } g.globalAlpha = 1;
    }
  }
  // Whoever is in there still shows as an edge, so nobody loses themselves.
  within(g, sim, items, edge) { for (const it of items) if (it.actor && it.show > 0.5 && list(sim.clouds).some((q) => hypot(q.x - it.x, q.y - it.y) < q.r + 8)) { g.globalAlpha = it.show * 0.75; g.drawImage(edge(it), it.dx, it.dy); g.globalAlpha = 1; } }
  // A dog with a stick.
  stick(g, items) { for (const it of items) if (it.actor?.mode === 'fetch' && it.s.anchors.head) { const [a, b] = it.s.anchors.head, x = round(it.dx + it.s.ox + a), y = round(it.dy + it.s.oy + b) + 3; g.fillStyle = '#1c1024'; g.fillRect(x - 7, y - 1, 15, 4); g.fillStyle = BATON[0]; g.fillRect(x - 6, y, 13, 2); } }
}
