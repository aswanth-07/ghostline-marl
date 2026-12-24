// The moment somebody sees you. (Blows are drawn on the floor by render/blows.js.)
import { INK, ease } from './ui.js';

export class Threat {
  constructor() { this.clear(); }
  clear() { this.t = 9; this.who = -1; }
  read(events) {
    for (const e of events) if (e.type === 'spot') { this.t = 0; this.who = e.id; }
  }
  update(dt) { this.t += dt; }
  // Being seen: the frame of the picture snaps red, and a line says who.
  draw(ui, sim, place) {
    if (this.t > 0.9) return; const k = Math.max(0, 1 - this.t / 0.9), a = ui.still ? 0.5 : k * k;
    for (let i = 0; i < 7; i++) { const q = a * (1 - i / 7) * 0.8; ui.rect(i * 2, 0, 2, ui.h, INK.coral, q); ui.rect(ui.w - 2 - i * 2, 0, 2, ui.h, INK.coral, q); ui.rect(0, i * 2, ui.w, 2, INK.coral, q); ui.rect(0, ui.h - 2 - i * 2, ui.w, 2, INK.coral, q); }
    const e = sim.actors.find((q) => q.id === this.who); if (!e || this.t > 0.55) return; const from = place(e.x, e.y - 40), to = place(sim.player.x, sim.player.y - 18), n = 14, far = ease(this.t * 9);
    for (let i = 1; i < n; i++) { const f = i / n; if (f > far) break; ui.rect(((from.x + (to.x - from.x) * f) / ui.scale) - 1, ((from.y + (to.y - from.y) * f) / ui.scale) - 1, 3, 3, i % 2 ? '#ffffff' : INK.coral, Math.min(1, (0.55 - this.t) * 5)); }
  }
}
