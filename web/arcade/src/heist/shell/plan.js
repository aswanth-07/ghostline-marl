// The floor plan: the Tab map in a run, and the traced route on the results.
import { INK } from './ui.js';
import { inLoop } from '../contract.js';
import { textWidth, wrap } from './font.js';
import { INKS } from './guide.js';
import { isTaken } from './parts.js';

const FILL = { public: '#3a3768', staff: '#322f5e', secure: '#4a2f5c' };
// Draws the building's outline once at the size asked for, then reuses it.
export class Plan {
  constructor(level) { this.level = level; this.baked = null; }
  fit(w, h) { const l = this.level, b = this.bounds(), k = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0)); return { k, ox: (w - (b.x1 - b.x0) * k) / 2 - b.x0 * k, oy: (h - (b.y1 - b.y0) * k) / 2 - b.y0 * k, l }; }
  bounds() {
    if (this.box) return this.box;
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const loop of this.level.floor) for (const [x, y] of loop) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); }
    return (this.box = b);
  }
  base(w, h, scale) {
    const key = `${w}x${h}x${scale}`;
    if (this.baked?.key === key) return this.baked;
    const img = document.createElement('canvas'), f = this.fit(w, h), c = ((img.width = Math.ceil(w * scale)), (img.height = Math.ceil(h * scale)), img.getContext('2d')), l = this.level;
    c.setTransform(f.k * scale, 0, 0, f.k * scale, f.ox * scale, f.oy * scale);
    const path = (loops) => { c.beginPath(); for (const p of loops) { p.forEach((v, n) => (n ? c.lineTo(v[0], v[1]) : c.moveTo(v[0], v[1]))); c.closePath(); } };
    path(l.floor); c.lineWidth = 4 / f.k; c.strokeStyle = '#05040e'; c.stroke(); c.fillStyle = '#292550'; c.fill('evenodd');
    c.save(); path(l.floor); c.clip('evenodd');
    for (const r of l.rooms) { path([r.polygon]); c.fillStyle = FILL[r.access] || FILL.public; c.fill(); }
    c.restore();
    path(l.floor); c.lineWidth = 1.3 / f.k; c.strokeStyle = '#8d86d6'; c.stroke();
    c.lineWidth = 2 / f.k;
    for (const d of l.doors) { c.strokeStyle = d.lock ? INK.gold : '#292550'; c.beginPath(); c.moveTo(d.a[0], d.a[1]); c.lineTo(d.b[0], d.b[1]); c.stroke(); }
    return (this.baked = { key, img, f });
  }
  // Room names, big rooms first, each on up to three short lines where nothing
  // else is written. A name with no room for it is left out.
  names(ui, x, y, f, o) {
    const taken = [], at = (px, py) => [x + px * f.k + f.ox, y + py * f.k + f.oy], hits = (b) => taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
    if (o.sim) for (const q of [...o.sim.objectives.filter((v) => v.kind !== 'loot' && !isTaken(v)), ...o.sim.exits]) { const [u, v] = at(q.x, q.y); taken.push([u - 6, v - 6, u + 6, v + 6]); }
    if (o.me) { const [u, v] = at(o.me.x, o.me.y); taken.push([u - 6, v - 6, u + 6, v + 6]); }
    const sized = this.level.rooms.map((r) => { const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]); return { r, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; }).sort((a, b) => b.w * b.h - a.w * a.h || a.r.id - b.r.id);
    for (const { r, w } of sized) {
      const lines = wrap(r.name, Math.max(30, Math.min(90, w * f.k * 0.85))).slice(0, 3), lw = Math.max(...lines.map((s) => textWidth(s))), lh = lines.length * 9, [u, v] = at(r.x, r.y);
      for (const [dx, dy] of [[0, 0], [0, -9], [0, 9], [-9, 0], [9, 0], [0, -15], [0, 15], [-15, -6], [15, 6]]) {
        const b = [u + dx - lw / 2 - 1, v + dy - lh / 2, u + dx + lw / 2 + 1, v + dy + lh / 2]; if (hits(b)) continue;
        if (!inLoop(r.polygon, (u + dx - x - f.ox) / f.k, (v + dy - y - f.oy) / f.k)) continue;
        taken.push(b); lines.forEach((s, i) => ui.text(s, Math.round(u + dx), Math.round(v + dy - lh / 2 + i * 9 + 1), { align: 0.5, color: INK.soft, shadow: '#05040e' })); break;
      }
    }
  }
  // o: { sim, path, marks, reach 0..1 of the path, names, next: where to go and the way there }
  draw(ui, x, y, w, h, o = {}) {
    const { img, f } = this.base(w, h, ui.scale), c = ui.ctx, l = this.level, at = (px, py) => [x + px * f.k + f.ox, y + py * f.k + f.oy];
    c.drawImage(img, x, y, w, h);
    const dot = (px, py, r, color) => { const [u, v] = at(px, py); ui.rect(u - r - 1, v - r - 1, r * 2 + 2, r * 2 + 2, '#05040e'); ui.rect(u - r, v - r, r * 2, r * 2, color); };
    const line = (pts, looks) => { for (const [color, width] of looks) { c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'round'; c.beginPath(); pts.forEach(([u, v], i) => (i ? c.lineTo(u, v) : c.moveTo(u, v))); c.stroke(); } };
    if (o.names) this.names(ui, x, y, f, o);
    if (o.path?.length > 3) {
      const n = Math.floor((o.path.length / 2) * (o.reach ?? 1));
      line(Array.from({ length: n }, (_, i) => at(o.path[i * 2], o.path[i * 2 + 1])), [['#05040e', 3], [INK.mint, 1.4]]);
      if (n) dot(o.path[n * 2 - 2], o.path[n * 2 - 1], 2, INK.white);
    }
    const s = o.sim, to = o.next;
    if (to && o.me) { const pts = [at(o.me.x, o.me.y)]; for (let i = 0; i < to.path.length; i += 2) pts.push(at(to.path[i], to.path[i + 1])); line(pts, [['#05040e', 4], [INKS[to.kind], 1.6]]); const [u, v] = at(to.x, to.y), p = Math.floor(ui.t * 2.5) % 2; ui.rect(u - 8 - p, v - 8 - p, 17 + p * 2, 17 + p * 2, INKS[to.kind], 0.45); }
    if (s) {
      for (const e of s.exits || l.exits) { const [u, v] = at(e.x, e.y); ui.icon('door', u - 4, v - 5, 1, e.open ? '' : '#6e67a6'); }
      for (const q of s.objectives) if (!isTaken(q) && q.kind !== 'loot') { const [u, v] = at(q.x, q.y); ui.icon(q.kind === 'vault' ? 'vault' : 'key', u - 4, v - 4); }
    }
    // A console shows you everyone for a while.
    if (s && s.intel > s.tick) for (const a of s.actors) if (!a.gone && !a.down) dot(a.x, a.y, 1.5, a.kind === 'worker' || a.kind === 'cleaner' ? INK.sky : INK.coral);
    for (const m of o.marks || []) if (m.at <= (o.reach ?? 1)) { const [u, v] = at(m.x, m.y); ui.rect(u - 5, v - 5, 11, 11, '#05040e', 0.75); ui.icon(m.icon, u - 4, v - 4); }
    if (o.me) { const [u, v] = at(o.me.x, o.me.y), p = Math.floor(ui.t * 2.5) % 2; ui.rect(u - 3 - p, v - 3 - p, 7 + p * 2, 7 + p * 2, INK.mint, 0.35); dot(o.me.x + 0.5, o.me.y + 0.5, 2, INK.mint); ui.rect(u + Math.cos(o.me.facing) * 5, v + Math.sin(o.me.facing) * 5, 2, 2, INK.white); }
  }
}
