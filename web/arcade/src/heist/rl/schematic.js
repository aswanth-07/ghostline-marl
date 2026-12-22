// A plain, clear picture of one game for development: the floor plan, everyone on
// it, and where they look. The real look lives in heist/render; this needs no
// assets and draws in under a millisecond, so it is what render() falls back to.
import * as V from './adapter.js';

const TAU = Math.PI * 2, FLOOR = { public: '#1d2634', staff: '#202c33', secure: '#2a2338' };
const poly = (ctx, pts) => { pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };

export function drawSchematic(ctx, env, { x, y, w, h, zoom, path = null, dark = true }) {
  const { sim, level } = env, p = sim.player;
  ctx.save(); ctx.fillStyle = '#0a0e16'; ctx.fillRect(x, y, w, h); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const cx = clampView(p.x, level.width, w / zoom), cy = clampView(p.y, level.height, h / zoom);
  ctx.translate(x + w / 2, y + h / 2); ctx.scale(zoom, zoom); ctx.translate(-cx, -cy);
  // floor, room by room, inside the walls
  ctx.save(); ctx.beginPath(); for (const loop of level.floor) poly(ctx, loop); ctx.fillStyle = '#1b2230'; ctx.fill('evenodd'); ctx.clip('evenodd');
  for (const r of level.rooms) { ctx.beginPath(); poly(ctx, r.polygon); ctx.fillStyle = FLOOR[r.access] || FLOOR.public; ctx.fill(); }
  if (dark) for (const l of sim.lights || level.lights) if (l.on !== false) { const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.radius); g.addColorStop(0, 'rgba(255,226,170,0.16)'); g.addColorStop(1, 'rgba(255,226,170,0)'); ctx.fillStyle = g; ctx.fillRect(l.x - l.radius, l.y - l.radius, l.radius * 2, l.radius * 2); }
  // what each watcher covers
  for (const a of sim.actors) if (V.moodOf(a) !== 3 && V.isThreat(a) && !V.isAway(a)) cone(ctx, env.geo, a.x, a.y, V.lookOf(a), V.reachOf(a, p.light), V.spreadOf(a), a.sees ? '255,92,92' : V.moodOf(a) === 2 ? '255,140,80' : V.moodOf(a) === 1 ? '255,209,102' : '138,180,255');
  for (const c of sim.cameras) if (V.cameraOn(sim, c)) cone(ctx, env.geo, c.x + Math.cos(c.look) * 6, c.y + Math.sin(c.look) * 6, c.look, c.range, c.cone, c.sees ? '255,92,92' : '180,160,255');
  ctx.restore();
  for (const q of level.props) { ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.angle); ctx.fillStyle = q.hide ? '#31505a' : q.tall ? '#3d4a61' : '#303b4f'; round(ctx, -q.w / 2, -q.h / 2, q.w, q.h, 3); ctx.fill(); ctx.restore(); }
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#7d93b5'; ctx.lineWidth = 3; ctx.beginPath(); for (const loop of level.floor) poly(ctx, loop); ctx.stroke();
  ctx.strokeStyle = 'rgba(140,210,255,0.7)'; ctx.lineWidth = 2; for (const g of level.glass || []) line(ctx, g.a, g.b);
  for (const d of sim.doors) { const k = Math.min(1, d.open), lx = d.a[0] + (d.b[0] - d.a[0]) * (1 - k), ly = d.a[1] + (d.b[1] - d.a[1]) * (1 - k); ctx.strokeStyle = V.doorLocked(sim, d) ? '#ff8f6b' : '#c8a86a'; ctx.lineWidth = 4; line(ctx, d.a, [lx, ly]); }
  if (path?.length > 1) { ctx.strokeStyle = 'rgba(124,246,196,0.55)'; ctx.lineWidth = 2; ctx.beginPath(); path.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.stroke(); }
  for (const g of env.mission.goals) if (!g.done && (g.kind !== 'exit' || g.ready)) mark(ctx, g, sim.time);
  for (const a of sim.actors) if (!V.isAway(a)) body(ctx, a, V.isThreat(a) ? (V.moodOf(a) === 2 ? '#ff6b6b' : '#8ab4ff') : '#9aa7ba');
  body(ctx, p, p.hidden ? '#3f9c7b' : '#7cf6c4', true);
  return { cx, cy, done: () => ctx.restore() };
}
const clampView = (v, size, span) => (span >= size + 40 ? size / 2 : Math.max(span / 2 - 20, Math.min(size - span / 2 + 20, v)));
const line = (ctx, a, b) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
function round(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function cone(ctx, geo, x, y, f, range, half, rgb) {
  const n = 14; ctx.beginPath(); ctx.moveTo(x, y); for (let i = 0; i <= n; i++) { const a = f - half + (2 * half * i) / n, r = geo.ray(x, y, Math.cos(a), Math.sin(a), range, false); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath();
  const g = ctx.createRadialGradient(x, y, 0, x, y, range); g.addColorStop(0, `rgba(${rgb},0.34)`); g.addColorStop(1, `rgba(${rgb},0.04)`); ctx.fillStyle = g; ctx.fill();
}
function body(ctx, a, color, me = false) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(a.x, a.y + 4, 10, 7, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(a.x, a.y, me ? 9.5 : 9, 0, TAU); ctx.fill(); ctx.strokeStyle = me ? '#ffffff' : 'rgba(8,12,18,0.8)'; ctx.lineWidth = me ? 2 : 1.5; ctx.stroke();
  ctx.fillStyle = '#0b1018'; ctx.beginPath(); ctx.arc(a.x + Math.cos(a.facing) * 5, a.y + Math.sin(a.facing) * 5, 2.4, 0, TAU); ctx.fill();
}
function mark(ctx, g, t) {
  const pulse = 1 + Math.sin(t * 4) * 0.08, c = { key: '#ffd166', vault: '#ff9ef0', exit: '#7cf6c4', loot: '#d9c9a0', marker: '#ffd166' }[g.kind]; ctx.save(); ctx.translate(g.x, g.y); ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = 2;
  if (g.kind === 'loot') { ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill(); ctx.restore(); return; }
  ctx.globalAlpha = 0.18; ctx.beginPath(); ctx.arc(0, 0, 20 * pulse, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, 16 * pulse, 0, TAU); ctx.stroke(); ctx.rotate(Math.PI / 4); ctx.fillRect(-4.5, -4.5, 9, 9); ctx.restore();
}
