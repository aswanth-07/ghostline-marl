// What is about to hurt you, drawn where it will happen: the ground a raised
// baton will cover, filling up until it falls, and the moment somebody sees you.
import { INK, ease } from './ui.js';

const REACH = 46, WIDE = 1.1, STEP = 2, REDS = { edge: '#ff5a68', fill: '#ff3d55', white: '#fff1e6' };

export class Threat {
  constructor() { this.clear(); }
  clear() { this.t = 9; this.who = -1; this.up = new Map(); }
  read(events) {
    for (const e of events) {
      if (e.type === 'spot') { this.t = 0; this.who = e.id; }
      if (e.type === 'windup') this.up.set(e.id, { t: 0, whole: 0 });
    }
  }
  // Swings are drawn in the world, under the display.
  world(ctx, sim, place, dt) {
    this.t += dt;
    for (const a of sim.actors) {
      const up = this.up.get(a.id); if (!up) continue; const hit = a.pose === 'strike'; if (a.gone || a.down || (a.pose !== 'windup' && !hit)) { this.up.delete(a.id); continue; }
      if (!up.whole) up.whole = Math.max(0.12, ((a.until || 0) - (sim.tick || 0)) / 60 || 0.45); up.t += dt; if (hit) { up.after = (up.after || 0) + dt; if (up.after > 0.16) { this.up.delete(a.id); continue; } }
      this.fan(ctx, place(a.x, a.y), place.zoom, a.facing, hit ? 1 : Math.min(1, 0.25 + 0.75 * up.t / up.whole), hit);
    }
  }
  fan(ctx, at, z, facing, k, hit) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); const R = REACH, s = STEP * z, cx = Math.cos(facing), cy = Math.sin(facing), least = Math.cos(WIDE);
    const inside = (x, y) => { const d = Math.hypot(x, y); return d < R && d > 5 && (x * cx + y * cy) / d > least ? d : 0; };
    for (let y = -R; y < R; y += STEP) for (let x = -R; x < R; x += STEP) {
      const d = inside(x, y); if (!d) continue; const rim = !inside(x + STEP, y) || !inside(x - STEP, y) || !inside(x, y + STEP) || !inside(x, y - STEP), full = d < 5 + (R - 5) * k;
      ctx.globalAlpha = hit ? (rim ? 0.9 : 0.5) : rim ? 0.95 : full ? 0.5 : 0.16; ctx.fillStyle = hit ? REDS.white : rim ? REDS.edge : REDS.fill;
      ctx.fillRect(Math.round(at.x + x * z), Math.round(at.y + y * z), s, s);
    }
    ctx.restore();
  }
  // Being seen: the frame of the picture snaps red, and a line says who.
  draw(ui, sim, place) {
    if (this.t > 0.9) return; const k = Math.max(0, 1 - this.t / 0.9), a = ui.still ? 0.5 : k * k;
    for (let i = 0; i < 7; i++) { const q = a * (1 - i / 7) * 0.8; ui.rect(i * 2, 0, 2, ui.h, INK.coral, q); ui.rect(ui.w - 2 - i * 2, 0, 2, ui.h, INK.coral, q); ui.rect(0, i * 2, ui.w, 2, INK.coral, q); ui.rect(0, ui.h - 2 - i * 2, ui.w, 2, INK.coral, q); }
    const e = sim.actors.find((q) => q.id === this.who); if (!e || this.t > 0.55) return; const from = place(e.x, e.y - 40), to = place(sim.player.x, sim.player.y - 18), n = 14, far = ease(this.t * 9);
    for (let i = 1; i < n; i++) { const f = i / n; if (f > far) break; ui.rect(((from.x + (to.x - from.x) * f) / ui.scale) - 1, ((from.y + (to.y - from.y) * f) / ui.scale) - 1, 3, 3, i % 2 ? '#ffffff' : INK.coral, Math.min(1, (0.55 - this.t) * 5)); }
  }
}
