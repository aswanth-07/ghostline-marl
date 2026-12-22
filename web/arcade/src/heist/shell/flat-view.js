// A plain stand-in renderer: floor, walls, doors, people as dots, sight cones.
// It only exists until the real one lands.
import { dialColor } from './dial.js';

const ROOM = { public: '#3b3f63', staff: '#33375a', secure: '#2a2c4e' };
export class FlatView {
  constructor() { this.camera = { x: 0, y: 0, zoom: 1 }; this.t = 0; this.kick = 0; }
  setLevel(level) { this.level = level; this.camera.x = level.spawn.x; this.camera.y = level.spawn.y; }
  ingest(events) { for (const e of events) if (e.type === 'spot' || e.type === 'hit' || e.type === 'vault_open') this.kick = 1; }
  update(dt, view, o) {
    this.t += dt; this.kick = Math.max(0, this.kick - dt * 3);
    const f = o.focus || view.player, k = o.focus ? 1 : 1 - Math.exp(-dt * 7), look = o.focus ? 0 : 0.22;
    this.camera.x += (f.x + (f.vx || 0) * look - this.camera.x) * k; this.camera.y += (f.y + (f.vy || 0) * look - this.camera.y) * k;
  }
  draw(ctx, W, H, view, o) {
    const l = this.level, z = Math.max(1, Math.round((o.focus?.zoom || 1) * Math.min(W, H * 1.6) / 560)), i = o.insets || { left: 0, right: 0, top: 0, bottom: 0 }, cx = (W + i.left - i.right) / 2, cy = (H + i.top - i.bottom) / 2, s = o.shake && !o.reducedMotion ? this.kick * 5 : 0;
    this.camera.zoom = z;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b0a1a'; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(z, 0, 0, z, Math.round(cx - this.camera.x * z + Math.sin(this.t * 50) * s), Math.round(cy - this.camera.y * z + Math.cos(this.t * 43) * s));
    const path = (loops) => { ctx.beginPath(); for (const p of loops) { p.forEach((v, n) => (n ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1]))); ctx.closePath(); } };
    path(l.floor); ctx.fillStyle = '#2f3258'; ctx.fill('evenodd');
    ctx.save(); path(l.floor); ctx.clip('evenodd');
    for (const r of l.rooms) { path([r.polygon]); ctx.fillStyle = ROOM[r.access] || ROOM.public; ctx.fill(); }
    for (const q of view.lights || l.lights) { const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.radius); g.addColorStop(0, 'rgba(255,222,160,.20)'); g.addColorStop(1, 'rgba(255,222,160,0)'); ctx.fillStyle = g; ctx.fillRect(q.x - q.radius, q.y - q.radius, q.radius * 2, q.radius * 2); }
    const cone = (a, range, half) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.arc(a.x, a.y, range, a.facing - half, a.facing + half); ctx.closePath(); ctx.fillStyle = a.awareness > 0.05 ? dialColor(0.3 + a.awareness * 0.45) + '44' : 'rgba(255,240,190,.10)'; ctx.fill(); };
    for (const a of view.actors) if (!a.gone && !a.down) cone({ x: a.x, y: a.y, facing: a.facing + a.glance, awareness: a.awareness }, a.range, a.fov);
    for (const c of view.cameras) if (c.off < view.tick) cone({ x: c.x, y: c.y, facing: c.look, awareness: c.awareness }, c.range, c.cone);
    ctx.restore();
    path(l.floor); ctx.strokeStyle = '#7d7ac0'; ctx.lineWidth = 5; ctx.stroke();
    for (const p of l.props) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle); ctx.fillStyle = p.hide ? '#3f7a72' : p.tall ? '#5a5590' : '#6b6699'; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); }
    ctx.lineWidth = 6; for (const d of view.doors) { const k = 1 - d.open; ctx.strokeStyle = d.lock ? '#ffce5c' : '#5fd9c0'; ctx.beginPath(); ctx.moveTo(d.a[0], d.a[1]); ctx.lineTo(d.a[0] + (d.b[0] - d.a[0]) * k, d.a[1] + (d.b[1] - d.a[1]) * k); ctx.stroke(); }
    for (const e of view.exits) { ctx.fillStyle = e.open ? 'rgba(79,227,181,.5)' : 'rgba(79,227,181,.15)'; ctx.beginPath(); ctx.arc(e.x, e.y, e.radius, 0, 7); ctx.fill(); }
    for (const q of view.objectives) if (!q.taken) { ctx.fillStyle = q.kind === 'loot' ? '#ff8fd2' : '#ffce5c'; const r = q.kind === 'vault' ? 11 : 6; ctx.fillRect(q.x - r, q.y - r + Math.sin(this.t * 3) * 2, r * 2, r * 2); }
    const body = (a, c) => { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(a.x, a.y + 3, 9, 5, 0, 0, 7); ctx.fill(); ctx.fillStyle = c; ctx.fillRect(a.x - 6, a.y - 24, 12, 26); ctx.fillStyle = '#ffd9b8'; ctx.fillRect(a.x - 5, a.y - 32, 10, 9); ctx.fillStyle = '#15122c'; ctx.fillRect(a.x + Math.cos(a.facing) * 4 - 1, a.y - 29, 3, 3); };
    for (const a of view.actors.filter((a) => !a.gone && a.hide < 0).sort((a, b) => a.y - b.y)) body(a, a.kind === 'worker' ? '#d08f5a' : a.mood === 'hunting' ? '#ff6b6b' : '#4f6fd9');
    body(view.player, '#4fe3b5');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
