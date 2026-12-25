// The camera: leads the way, leans toward danger, breathes when nothing moves,
// and shakes only for things that would shake you.
const { PI, abs, cos, exp, hypot, max, min, sin } = Math;

export class Camera {
  constructor() { this.reset(); }
  reset() { this.x = this.y = null; this.lx = this.ly = 0; this.shakeX = this.shakeY = this.px = this.py = this.vx = this.vy = 0; this.trauma = 0; this.t = 0; this.idle = 0; }
  kick(v) { this.trauma = min(1, max(this.trauma, v)); }
  // A shove in one direction that springs back.
  push(x, y) { this.vx += x * 26; this.vy += y * 26; }
  update(dt, sim, opts, focus, who) {
    this.t += dt; const p = who || sim.player, f = opts.focus; let tx, ty, k = 9;
    if (f) { tx = f.x; ty = f.y; k = 40; this.lx = this.ly = 0; }
    else {
      const v = hypot(p.vx || 0, p.vy || 0), go = min(1, v / 170); this.idle = v > 8 ? 0 : this.idle + dt; let lx = v > 8 ? ((p.vx || 0) / v) * go * 40 : cos(p.facing || 0) * 10, ly = v > 8 ? ((p.vy || 0) / v) * go * 30 : sin(p.facing || 0) * 8;
      // whoever is after the runner stays in the picture
      let wx = 0, wy = 0, ws = 0; for (const a of sim.actors || []) { if (a.gone || a.down) continue; const d = hypot(a.x - p.x, a.y - p.y), w = d < 420 ? (a.mood === 'hunting' ? 1 : a.awareness > 0.2 ? 0.5 : 0) * (1 - d / 420) : 0; wx += (a.x - p.x) * w; wy += (a.y - p.y) * w; ws += w; } if (ws > 0) { const c = min(0.26, ws * 0.3) / ws; lx = lx * 0.7 + wx * c; ly = ly * 0.7 + wy * c; }
      if (focus) { const d = hypot(focus.x - p.x, focus.y - p.y) || 1, q = min(1, focus.t * 1.6) * 0.6; if (d < 500) { lx += (focus.x - p.x) * q; ly += (focus.y - p.y) * q; } }
      const q = 1 - exp(-dt * 2.6); this.lx += (lx - this.lx) * q; this.ly += (ly - this.ly) * q; const b = opts.reducedMotion ? 0 : min(1, max(0, this.idle - 0.8)) * 1.4; tx = p.x + this.lx + sin(this.t * 0.7) * b; ty = p.y - 14 + this.ly + sin(this.t * 0.9 + 1) * b;
    }
    if (this.x === null || hypot(tx - this.x, ty - this.y) > 700) { this.x = tx; this.y = ty; } const q = 1 - exp(-dt * k); this.x += (tx - this.x) * q; this.y += (ty - this.y) * q;
    const amount = opts.reducedMotion ? 0 : Number(opts.shake ?? 1), s = this.trauma * this.trauma * 9 * amount; this.trauma = max(0, this.trauma - dt * 1.9); for (let n = 0; n < 2; n++) { this.vx -= (this.px * 420 + this.vx * 26) * dt / 2; this.vy -= (this.py * 420 + this.vy * 26) * dt / 2; this.px += this.vx * dt / 2; this.py += this.vy * dt / 2; } this.shakeX = (sin(this.t * 71) + sin(this.t * 113 + 1)) * 0.5 * s + this.px * amount; this.shakeY = (sin(this.t * 83 + 2) + sin(this.t * 127)) * 0.5 * s + this.py * amount;
  }
}
