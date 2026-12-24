// Blows, so that they can be read before they land. The floor shows what a blow
// will reach and fills up until it falls; the blade glints just before; a ring
// closes on the runner in the same time, which is the moment to dash.
import { bayer, css, pack } from '../art/color.js';

const { PI, abs, atan2, ceil, cos, floor, hypot, max, min, round, sin } = Math, TAU = PI * 2;
const HOT = [[255, 176, 72], [255, 110, 64], [255, 62, 84]], WHITE = [255, 246, 232]; // it reddens as time runs out
const wrap = (a) => a - TAU * floor((a + PI) / TAU);
// The game says which blow is coming, how soon, how far and how wide an arc. What
// it does not say: how wide the body strikes to either side, and how fast it comes.
export const KINDS = {
  swing: { shape: 'wedge', half: 1.2, wide: 30, speed: 320, reach: 73, total: 0.45 }, lunge: { shape: 'lane', half: PI, wide: 22, speed: 375, reach: 124, total: 0.53 },
  leap: { shape: 'lane', half: PI, wide: 20, speed: 368, reach: 114, total: 0.38 }, aim: { shape: 'line', half: PI, wide: 11, speed: 430, reach: 300, total: 0.7 },
};
export const SHOTS = /dart/; // what flies; things thrown by hand are drawn elsewhere
const kindOf = (a) => (KINDS[a.attack] ? a.attack : KINDS[a.blow] ? a.blow : a.kind === 'hound' ? 'leap' : 'swing');

// The blow somebody is striking, in one form whatever it is; null when they are not. `left` counts down to the moment it is let go.
export function blowOf(a, since = 0, tick = 0) {
  if (a.attack === undefined ? a.pose !== 'windup' : !a.attack) return null;
  const kind = kindOf(a), q = KINDS[kind], ends = a.attack ? a.attackIn : a.until > tick ? (a.until - tick) / 60 : null, total = max(0.05, a.attack ? a.attackFor || q.total : ends === null ? q.total : since + ends), left = max(0, min(total, ends ?? total - since));
  return { kind, shape: q.shape, reach: a.attackReach || q.reach, half: min(q.half, a.attackArc || q.half), wide: q.wide, speed: q.speed, total, left, k: 1 - left / total, facing: a.facing };
}
// Is somebody standing at dx, dy inside it? `due` is when it would get there.
const depth = (q, c, s, x, y) => { const u = x * c + y * s, v = abs(y * c - x * s), d = hypot(x, y); return q.shape === 'wedge' ? min(q.reach - d, q.wide - v, (q.half - abs(atan2(v, u))) * d) : min(u, u > q.reach - q.wide ? q.wide - hypot(u - q.reach + q.wide, v) : q.wide - v); };
export const inside = (q, dx, dy, spare = 6) => hypot(dx, dy) < 14 || depth(q, cos(q.facing), sin(q.facing), dx, dy) > -spare;
export const due = (q, dx, dy) => q.left + max(0, hypot(dx, dy) - (q.shape === 'line' ? 14 : q.wide)) / q.speed;

export class Blows {
  constructor(make) { this.make = make; this.smears = []; this.closing = null; }
  reset() { this.smears = []; this.closing = null; }
  // How the body shows it: a thrust and a shot look nothing like a swing.
  pose(a) {
    const p = a.pose || 'idle', kind = kindOf(a), beast = a.kind === 'hound' || a.kind === 'drone';
    if (p === 'point') return a.attack === 'aim' ? (beast ? 'windup' : 'aim') : a.mode === 'strike' && a.blow === 'aim' ? (beast ? 'strike' : 'shoot') : p; if (beast) return p; return p === 'strike' && kind === 'lunge' ? 'lunge' : p === 'windup' && kind === 'lunge' ? 'coil' : p;
  }
  // The sweep itself, when it falls.
  strike(a, text) { const q = KINDS[text] || KINDS[kindOf(a)]; if (q.shape !== 'line') this.smears.push({ id: a.id, x: a.x, y: a.y, q: { ...q, half: min(q.half, 1.2), reach: q.shape === 'wedge' ? 46 : a.attackReach || q.reach, facing: a.facing }, t: 0, life: q.shape === 'wedge' ? 0.22 : 0.36, side: this.side = -(this.side || 1) }); if (this.smears.length > 8) this.smears.shift(); }
  // The runner's own: cooler, shorter, and gone sooner. It starts when the hands do.
  mine(p, text) { if (!p) return; const club = text === 'baton'; this.smears.push({ id: 'player', x: p.x, y: p.y, own: true, q: { shape: 'wedge', reach: club ? 42 : 30, half: club ? 1.4 : 0.8, facing: p.blowA ?? p.facing }, t: club ? -0.08 : -0.05, life: club ? 0.2 : 0.16, side: -1 }); }
  update(dt) { this.closing = null; this.smears = this.smears.filter((s) => (s.t += dt) < s.life); }

  // One small picture, made anew each time; `fn(x, y)` gives a packed colour or 0.
  stamp(R, fn, put, box) {
    const n = R * 2, key = n <= 128 ? 128 : 256; let c = (this.papers ||= {})[key]; if (!c) { const m = this.make(key, key), g = m.getContext('2d'); c = this.papers[key] = { m, g, im: g.createImageData(key, key) }; c.d = new Uint32Array(c.im.data.buffer); }
    const o = key / 2, r = min(R, o), x0 = max(-r, floor(box?.[0] ?? -r)), y0 = max(-r, floor(box?.[1] ?? -r)), x1 = min(r, ceil(box?.[2] ?? r)), y1 = min(r, ceil(box?.[3] ?? r)); c.d.fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = fn(x, y); if (v) c.d[(y + o) * key + x + o] = v; } c.g.putImageData(c.im, 0, 0); put(c.m, o);
  }
  // On the floor, under everybody's feet. `lit` is the picture of what shines by itself.
  floor(g, lit, items, walk, base, p, X, Y, t, still) {
    this.now ||= new Map(); this.now.clear(); this.closing = null;
    for (const it of items) {
      const a = it.actor; if (!a || it.id === 'player' || it.show < 0.3) continue; const q = blowOf(a, t - (walk.get(a.id)?.since ?? t), this.tick); if (!q) continue; this.now.set(a.id, q);
      const dx = p.x - a.x, dy = p.y - a.y; if (inside(q, dx, dy)) this.near(due(q, dx, dy), q.k); if (q.left <= 0) continue; // let go: the sweep shows the rest
      const k = q.k, tone = HOT[min(2, floor(k * 3))], soon = q.left < 0.1, C = soon && !still && floor(t * 40) % 2 ? WHITE : tone, c = cos(q.facing), s = sin(q.facing), ax = round(it.x), ay = round(it.y), run = still ? 0 : t * 60;
      if (q.shape === 'line') { this.line(g, lit, q, C, it.show, ax, ay, c, s, base, run, X, Y); continue; }
      const full = pack(...C, 235), body = pack(...C, 120), pale = pack(...C, 70), rim = pack(38, 10, 40, 190), dim = pack(38, 10, 40, 110), edge = pack(...C.map((v) => v + (255 - v) * 0.45), 255), front = 8 + (q.reach - 8) * k, lane = q.shape === 'lane';
      const fn = (x, y) => {
        const e = depth(q, c, s, x, y); if (e < -1.4) return 0; const u = x * c + y * s, d = lane ? u : hypot(x, y); if (d < 8 || !base.solid(ax + x, ay + y)) return 0; if (e < 0) return rim; if (e < 1.3) return edge; if (abs(d - front) < 1.2) return full; const th = bayer(ax + x, ay + y);
        if (lane) { const w = (u + abs(y * c - x * s) * 0.8 - run) % 20; if ((w < 0 ? w + 20 : w) < 3) return d < front ? full : body; } return d < front ? (th < 0.62 ? body : pale) : th < 0.18 ? body : dim;
      };
      const w = q.wide + 3, r = q.reach + 3, box = lane ? [min(0, c * r) - w, min(0, s * r) - w, max(0, c * r) + w, max(0, s * r) + w] : null;
      this.stamp(ceil(r), fn, (m, o) => { g.globalAlpha = lit.globalAlpha = it.show; g.drawImage(m, ax - o - X, ay - o - Y); lit.globalCompositeOperation = 'source-over'; lit.drawImage(m, ax - o - X, ay - o - Y); g.globalAlpha = lit.globalAlpha = 1; }, box);
    }
    for (const z of this.shots || []) { const dx = p.x - z.x, dy = p.y - z.y, v = hypot(z.vx, z.vy) || 1, u = (dx * z.vx + dy * z.vy) / v; if (u > 0 && abs(dx * z.vy - dy * z.vx) / v < 17) this.near(max(0, u - 12) / v, 1); }
  }
  // The soonest moment at which something would reach the runner.
  near(left, k) { if (!this.closing || left < this.closing.left) this.closing = { left, k }; }
  // A dart's way: two dotted lines that close on the aim, a cross where it would stop.
  line(g, lit, q, C, show, ax, ay, c, s, base, run, X, Y) {
    let far = 10; while (far < q.reach && base.solid(ax + c * far, ay + s * far)) far += 4; const k = q.k, set = k > 0.72, x1 = round(ax + c * far) - X, y1 = round(ay + s * far) - Y;
    for (const G of [g, lit]) {
      if (G === g) { G.fillStyle = '#260a28'; G.globalAlpha = 0.5 * show; for (let u = 12; u < far; u += 2) G.fillRect(round(ax + c * u - X) - 1, round(ay + s * u - Y) - 1, set ? 4 : 3, set ? 4 : 3); }
      G.fillStyle = css(pack(...C)); for (let u = 12; u < far; u += 1.5) { const w = 2 + (1 - k) * 22 * (u / q.reach), x = ax + c * u - X, y = ay + s * u - Y; G.globalAlpha = 0.9 * show; if ((((u - run * 2) % 9) + 9) % 9 < 5) for (const v of [-w, w]) G.fillRect(round(x - s * v), round(y + c * v), 1, 1); if (set || u % 6 < 3) { G.globalAlpha = (set ? 1 : 0.7) * show; G.fillRect(round(x), round(y), set ? 2 : 1, set ? 2 : 1); } }
      G.globalAlpha = show; const e = 3 + round((1 - k) * 5); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) G.fillRect(x1 + i * e - (i ? 1 : 0), y1 + j * e - (j ? 1 : 0), i ? 3 : 1, j ? 3 : 1); G.globalAlpha = 1;
    }
  }
  // In the air, over the light: the glint, the sweep and the closing ring.
  over(g, items, p, X, Y, t, still) {
    for (const it of items) {
      const a = it.actor, q = a && it.id !== 'player' && it.show > 0.3 && this.now?.get(it.id); if (!q || q.left <= 0) continue; const c = cos(q.facing), n = sin(q.facing);
      if (q.shape === 'line') { // the charge gathers at the muzzle
        const x = round(it.x + c * 15) - X, y = round(it.y + n * 9 - (a.kind === 'drone' ? 30 : 23)) - Y, r = 1 + round(q.k * 3); g.fillStyle = '#4aa8ff'; g.fillRect(x - r, y, r * 2 + 1, 1); g.fillRect(x, y - r, 1, r * 2 + 1); for (let i = 0; i < 5; i++) { const e = (q.k * 2.6 + i / 5) % 1, b = i * 2.4 + 1, f = 12 * (1 - e); g.fillStyle = e > 0.6 ? '#ffffff' : '#7cd8ff'; g.fillRect(round(x + cos(b) * f), round(y + sin(b) * f), 1, 1); } g.fillStyle = '#ffffff'; g.fillRect(x - (r >> 1), y - (r >> 1), (r >> 1) * 2 + 1, (r >> 1) * 2 + 1); continue;
      }
      if (q.left > 0.17) continue; const u = 1 - q.left / 0.17, s = round(2 + 7 * sin(u * PI)), x = round(it.x - c * 5 - n * 9) - X, y = round(it.y - (a.kind === 'hound' ? 18 : 34) - n * 4) - Y;
      g.fillStyle = '#ffd8a0'; g.fillRect(x - s, y, s * 2 + 1, 1); g.fillRect(x, y - s, 1, s * 2 + 1); g.fillStyle = '#ffffff'; const m = s >> 1; g.fillRect(x - m, y, m * 2 + 1, 1); g.fillRect(x, y - m, 1, m * 2 + 1); g.fillRect(x - 1, y - 1, 3, 3);
    }
    for (const s of this.smears) {
      if (s.t < 0) continue; const it = items.find((v) => v.id === s.id); if (it && s.q.shape === 'wedge') { s.x = it.x; s.y = it.y; } else if (it) s.far = max(s.far || 0, (it.x - s.x) * cos(s.q.facing) + (it.y - s.y) * sin(s.q.facing)); // a swing goes along with its owner, and a streak ends where they are
      const u = s.t / s.life, { q } = s, c = cos(q.facing), n = sin(q.facing), up = 15, head = min(1, u * 2.6), tail = max(0, (u - 0.25) / 0.75);
      const shape = q.shape === 'wedge' ? (x, y) => { const d = hypot(x, y); if (d > q.reach || d < 10) return 0; const a = (wrap(atan2(y, x) - q.facing) * s.side + q.half) / (2 * q.half); if (a < tail || a > head) return 0; const w = (a - tail) / max(0.01, head - tail), inner = q.reach * (1 - 0.62 * w * (1 - tail * 0.8)); if (d < inner) return 0; const e = (d - inner) / (q.reach - inner); return w > 0.72 && e > 0.3 ? pack(255, 255, 250) : e > 0.6 ? s.own ? pack(214, 255, 240) : pack(255, 236, 190) : bayer(x + 512, y + 512) < 0.3 + w * 0.7 ? s.own ? pack(98, 226, 196, 220) : pack(255, 150, 96, 230) : 0; }
        : (x, y) => { const f = x * c + y * n, v = abs(y * c - x * n), far = (s.far ?? q.reach) + 14, from = far * tail, to = far; if (f < max(6, from) || f > to) return 0; const w = (f - from) / max(1, to - from), wide = 1 + q.wide * 0.45 * w; if (v > wide) return 0; return v < wide * 0.35 ? pack(255, 255, 250) : (floor(v * 1.4) % 3 && bayer(x + 512, y + 512) < 0.35 + w * 0.5) ? pack(255, 196, 130, 230) : 0; };
      this.stamp(ceil(q.reach) + 2, shape, (m, o) => g.drawImage(m, round(s.x) - o - X, round(s.y) - up - o - Y));
    }
    const q = this.closing; if (!q || still) return; const r = 9 + 24 * min(1, q.left / 0.5), n = round(r * TAU), x = round(p.x) - X, y = round(p.y) - 1 - Y, C = q.left < 0.16 ? '#ffffff' : css(pack(...HOT[min(2, floor(q.k * 3))])); g.fillStyle = C; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; if (floor(a * 4 / PI + 0.5) % 2) continue; g.fillRect(round(x + cos(a) * r), round(y + sin(a) * r), 2, 2); }
  }
}
