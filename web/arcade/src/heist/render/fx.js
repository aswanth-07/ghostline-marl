// Everything that flies, glints and rings. Bits have height, fall, bounce and
// die in steps; dull ones are lit by the room, bright ones light it.
import { css, hash2, ramp } from '../art/color.js';
import { widthOf, write } from '../art/font.js';
import { icon } from '../art/icons.js';

const { PI, abs, cos, floor, hypot, max, min, round, sin } = Math, TAU = PI * 2;
const paint = (s) => ramp(s).map(css), FIRE = paint('8c1e10 e0501c ff9c30 ffe070 fffbe0'), GOLD = paint('8c5410 d8902c ffc84c ffec98 fffdf0'), MINT = paint('128060 28c890 4ff0b8 b0ffe0 ffffff'), ICE = paint('1c5c9c 3c9cdc 7cd8ff c8f4ff ffffff'), ROSE = paint('6c1030 c02848 ff4a5c ff9c98 fff0e8');
const MOST = 420;

export class Effects {
  constructor(lights) { this.lights = lights; this.reset(null); }
  reset(T) { this.bits = []; this.rings = []; this.flares = []; this.words = []; this.flash = new Map(); this.kick = 0; this.wave = null; this.t = 0; this.n = 0; this.T = T; this.focus = null; this.heard = []; if (T) { const F = T.floor.stone, P = T.prop.white; this.dust = [css(F[4]), css(F[3])]; this.glass = [css(P[4]), css(T.prop.screen[3]), css(P[2])]; } }
  rnd(a = 1, b) { const v = hash2(this.n++, 77, 5); return b === undefined ? v * a : a + v * (b - a); }
  bit(o) { if (this.bits.length > MOST) this.bits.shift(); this.bits.push({ z: 0, vx: 0, vy: 0, vz: 0, g: 0, t: 0, life: 0.5, drag: 2, ...o }); }
  puff(x, y, n, speed, dir, spread = PI) { for (let i = 0; i < n; i++) { const a = dir === undefined ? this.rnd(TAU) : dir + this.rnd(-spread, spread) / 2, v = speed * this.rnd(0.35, 1); this.bit({ k: 'puff', x: x + this.rnd(-3, 3), y: y + this.rnd(-2, 2), z: this.rnd(0, 3), vx: cos(a) * v, vy: sin(a) * v, vz: this.rnd(6, 20), drag: 5, life: this.rnd(0.28, 0.56), size: this.rnd(2, 4.4), c: this.dust[i & 1] }); } }
  sparks(x, y, z, n, speed, colors = FIRE, dir) { for (let i = 0; i < n; i++) { const a = dir === undefined ? this.rnd(TAU) : dir + this.rnd(-0.7, 0.7), v = speed * this.rnd(0.3, 1); this.bit({ k: 'spark', x, y, z, vx: cos(a) * v, vy: sin(a) * v, vz: this.rnd(10, 110), g: 320, drag: 1.4, life: this.rnd(0.25, 0.7), colors }); } }
  twinkles(x, y, z, n, r, colors) { for (let i = 0; i < n; i++) { const a = this.rnd(TAU), d = r * this.rnd(0.2, 1); this.bit({ k: 'star', x: x + cos(a) * d, y: y + sin(a) * d * 0.6, z: z + this.rnd(-4, 10), vz: this.rnd(6, 22), t: -this.rnd(0.3), life: this.rnd(0.35, 0.7), size: this.rnd(1.5, 4), colors, drag: 1 }); } }
  shards(x, y, n, speed, along) { for (let i = 0; i < n; i++) { const o = this.rnd(-0.5, 0.5), a = this.rnd(TAU); this.bit({ k: 'shard', x: x + (along ? along[0] * o : 0), y: y + (along ? along[1] * o : 0), z: this.rnd(4, 38), vx: cos(a) * speed * this.rnd(0.2, 1), vy: sin(a) * speed * this.rnd(0.2, 1), vz: this.rnd(-20, 70), g: 420, drag: 0.8, bounce: 0.34, life: this.rnd(2.2, 5), c: this.glass[floor(this.rnd(3))], size: this.rnd(1, 3.2) }); } }
  papers(x, y, n) { for (let i = 0; i < n; i++) { const a = this.rnd(TAU); this.bit({ k: 'paper', x, y, z: this.rnd(16, 28), vx: cos(a) * this.rnd(20, 70), vy: sin(a) * this.rnd(20, 70), vz: this.rnd(30, 90), g: 90, drag: 2.4, life: this.rnd(1.2, 2.4), phase: this.rnd(TAU) }); } }
  ring(x, y, r0, r1, life, color, o = {}) { this.rings.push({ x, y, r0, r1, life, t: 0, color, dash: 0, wide: 1, ...o }); }
  flare(x, y, r, life, color, power = 1) { this.flares.push({ x, y, r, life, t: 0, color, power }); }
  word(x, y, text, color, name) { this.words.push({ x, y, text, color, name, t: 0, life: 1.15 }); }

  // ------------------------------------------------------- what just happened
  ingest(events, sim) {
    for (const e of events) {
      const { x, y } = e, me = e.id === -1;
      switch (e.type) {
        case 'step': if (e.loud > 0.18) { this.puff(x, y, 1 + round(e.loud * 3), 26); if (me) this.ring(x, y, 5, 10 + e.loud * 46, 0.42, '#dfe8ff', { dash: 3, soft: 0.5 }); } if (!me && e.loud > 0.1) this.heard.push({ x, y, t: 0 }); break;
        case 'dash': this.puff(x, y, 9, 90); this.kick = max(this.kick, 0.1); break;
        case 'land': this.puff(x, y, 7, 60); break;
        case 'bump': this.puff(x, y, 3, 34); break;
        case 'hide': case 'unhide': this.puff(x, y, 5, 40); break;
        case 'throw': this.sparks(x, y, 20, 3, 40, GOLD); break;
        case 'clink': this.ring(x, y, 2, 26 + e.loud * 74, 0.55, '#ffe9a8', { dash: 2 }); this.sparks(x, y, 2, 6, 80, GOLD); this.flare(x, y, 26, 0.16, '#ffd066'); break;
        case 'distract': this.ring(x, y, 2, 40 + e.loud * 90, 0.7, '#8fe4ff', { dash: 2, wide: 2 }); break;
        case 'pulse': this.ring(x, y, 4, 190, 0.55, '#8fe4ff', { wide: 3 }); this.ring(x, y, 4, 150, 0.7, '#4aa8ff', { dash: 3 }); this.flare(x, y, 150, 0.4, '#7cd0ff', 1.2); this.sparks(x, y, 14, 26, 220, ICE); this.kick = max(this.kick, 0.4); break;
        case 'takedown': this.puff(x, y, 8, 52); this.twinkles(x, y, 26, 5, 12, GOLD); this.kick = max(this.kick, 0.22); break;
        case 'door_locked': this.sparks(x, y, 20, 4, 40, ROSE); this.flare(x, y, 24, 0.25, '#ff5060', 0.8); break;
        case 'vault_open': this.ring(x, y, 8, 210, 0.9, '#ffe9a8', { wide: 3 }); this.ring(x, y, 4, 130, 1.1, '#4ff0b8', { dash: 3 }); this.flare(x, y, 190, 1.1, '#ffe2a0', 1.3); this.sparks(x, y, 22, 40, 190, GOLD); this.twinkles(x, y, 18, 16, 40, MINT); this.puff(x, y, 16, 110); this.kick = max(this.kick, 0.75); this.focus = { x, y, t: 1.3 }; break;
        case 'glass_break': { const q = this.pane?.(x, y); this.shards(x, y, 46, 150, q); this.flare(x, y, 40, 0.14, '#dff4ff'); this.ring(x, y, 4, 60 + e.loud * 60, 0.5, '#dff4ff', { dash: 2 }); this.kick = max(this.kick, 0.34); break; }
        case 'light_off': case 'light_on': this.twinkles(x, y, 30, 2, 4, GOLD); break;
        case 'vent': this.puff(x, y, 10, 46); break;
        case 'key': this.twinkles(x, y, 12, 14, 18, GOLD); this.ring(x, y, 3, 44, 0.5, '#ffe9a8', { wide: 2 }); this.flare(x, y, 70, 0.5, '#ffd066', 1.1); { const G = sim?.goal; this.word(x, y - 40, G ? `Key ${G.keys} of ${G.need}` : 'Key', '#ffe08c', 'key'); } this.kick = max(this.kick, 0.12); break;
        case 'loot': this.twinkles(x, y, 12, 10, 14, GOLD); this.flare(x, y, 50, 0.4, '#ffd066'); this.ring(x, y, 3, 30, 0.4, '#ffe9a8'); this.word(x, y - 38, 'Nice', '#ffe08c', 'gem'); break;
        case 'hack_tick': this.sparks(x, y, 20, 2, 44, ICE); break;
        case 'hack_done': this.twinkles(x, y, 22, 8, 16, ICE); this.flare(x, y, 60, 0.5, '#7cd8ff'); break;
        case 'exit_open': this.ring(x, y, 6, 90, 0.9, '#4ff0b8', { wide: 2 }); this.flare(x, y, 110, 1, '#4ff0b8'); break;
        case 'escape': this.ring(x, y, 6, 150, 0.9, '#4ff0b8', { wide: 3 }); this.twinkles(x, y, 18, 22, 44, MINT); this.flare(x, y, 160, 1, '#4ff0b8', 1.2); break;
        case 'spot': this.ring(x, y, 6, 42, 0.32, '#ff5a68', { wide: 2 }); this.kick = max(this.kick, 0.2); break;
        case 'radio': this.ring(x, y - 42, 3, 13, 0.6, '#9cd8ff', { dash: 2, air: 1 }); this.ring(x, y - 42, 1, 9, 0.8, '#9cd8ff', { dash: 2, air: 1 }); break;
        case 'windup': this.ring(x, y, 34, 8, 0.24, '#ff8a70', { dash: 2 }); break;
        case 'strike': this.puff(x, y, 6, 70); this.arcs(x, y, sim, e.id); break;
        case 'hit': this.flash.set('player', 0.16); this.sparks(x, y, 22, 16, 170, ROSE); this.flare(x, y, 60, 0.2, '#ff6070', 1.2); this.ring(x, y, 4, 46, 0.3, '#ff9c98', { wide: 2 }); this.kick = max(this.kick, 0.6); break;
        case 'caught': this.kick = max(this.kick, 0.5); this.flash.set('player', 0.2); break;
        case 'near_miss': { const w = { behind: 'Unseen', locker: 'Phew', dodge: 'Dodged', burst: 'Got away' }[e.text]; if (w) this.word(x, y - 48, w, '#b0ffe0', null); this.twinkles(x, y, 24, 4, 14, MINT); break; }
        case 'camera_notice': this.ring(x, y - 38, 3, 16, 0.4, '#ffb43c', { air: 1 }); break;
        case 'camera_lock': this.ring(x, y - 38, 3, 26, 0.5, '#ff4a5c', { air: 1, wide: 2 }); this.flare(x, y, 60, 0.4, '#ff4a5c'); break;
        case 'alarm_up': case 'lockdown': { const heavy = e.type === 'lockdown' || e.id >= 2; if (heavy) { this.wave = { x, y, t: 0 }; this.kick = max(this.kick, 0.45); } break; }
        case 'backup': this.ring(x, y, 6, 110, 0.9, '#ff5a68', { wide: 2, dash: 3 }); this.flare(x, y, 120, 0.9, '#ff4a5c'); break;
        default:
      }
    }
  }
  // the sweep of a baton, as a short bright crescent
  arcs(x, y, sim, id) { const a = sim?.actors?.find((q) => q.id === id); this.rings.push({ x, y: y - 16, r0: 16, r1: 27, life: 0.17, t: 0, color: '#fff4e0', dash: 0, wide: 3, air: 1, from: (a?.facing || 0) - 1.1, to: (a?.facing || 0) + 1.1 }); }
  // small things that happen without an event: scuffs of someone running, steam, embers
  trail(x, y, vx, vy, fast) { if (this.rnd() < fast) this.bit({ k: 'puff', x: x - vx * 0.03 + this.rnd(-3, 3), y: y - vy * 0.03, z: 1, vx: -vx * 0.12, vy: -vy * 0.12, vz: this.rnd(4, 14), drag: 5, life: this.rnd(0.2, 0.42), size: this.rnd(1.6, 3), c: this.dust[1] }); }
  steam(x, y, z) { this.bit({ k: 'wisp', x: x + this.rnd(-1, 1), y, z, vx: this.rnd(-3, 5), vz: this.rnd(9, 15), drag: 0.4, life: this.rnd(0.7, 1.2), size: 1.5 }); }

  update(dt) {
    this.t += dt; const keep = (q) => { q.t += dt; return q.t < q.life; };
    for (const b of this.bits) { if (b.t < 0) continue; const k = Math.exp(-b.drag * dt); b.vx *= k; b.vy *= k; b.vz -= b.g * dt; if (b.k === 'paper') { b.vx += cos(this.t * 5 + b.phase) * 90 * dt; if (b.vz < -16) b.vz = -16; } else if (!b.g) b.vz *= k; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.z < 0) { b.z = 0; if (b.bounce && b.vz < -30) b.vz *= -b.bounce; else { b.vz = 0; b.g = 0; b.vx *= 0.2; b.vy *= 0.2; } } }
    this.bits = this.bits.filter(keep); this.rings = this.rings.filter(keep); this.flares = this.flares.filter(keep); this.words = this.words.filter(keep); this.heard = this.heard.filter((q) => (q.t += dt) < 0.5);
    for (const [id, v] of this.flash) if (v - dt <= 0) this.flash.delete(id); else this.flash.set(id, v - dt); if (this.wave && (this.wave.t += dt) > 1.6) this.wave = null; if (this.focus && (this.focus.t -= dt) <= 0) this.focus = null;
  }
  // -------------------------------------------------------------------- drawing
  // Dull bits, drawn before the light falls on the room.
  under(g, X, Y, w, h) {
    for (const b of this.bits) {
      if (b.t < 0 || b.k === 'spark' || b.k === 'star') continue; const x = round(b.x) - X, y = round(b.y - b.z) - Y; if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue; const u = b.t / b.life; g.fillStyle = b.c || '#f4f0ff';
      if (b.k === 'puff') { const r = b.size * (u < 0.25 ? 0.7 + u : 1.1 - u * 0.75); g.globalAlpha = u < 0.55 ? 0.6 : 0.34; if (r < 1) g.fillRect(x, y, 1, 1); else for (let j = -floor(r); j <= r; j++) { const q = floor(Math.sqrt(max(0, r * r - j * j))); g.fillRect(x - q, y + j, q * 2 + 1, 1); } }
      else if (b.k === 'wisp') { g.globalAlpha = u < 0.5 ? 0.4 : 0.2; g.fillStyle = '#f4f0ff'; g.fillRect(x + round(sin(b.t * 7) * 1.4), y, 2, 2); }
      else if (b.k === 'paper') { const f = sin(b.t * 9 + b.phase); g.globalAlpha = u > 0.85 ? 0.5 : 1; g.fillStyle = f > 0 ? '#f8f4ea' : '#c8c2dc'; g.fillRect(x - 2, y - 1, 5, b.z ? 1 + round(abs(f) * 2) : 3); }
      else { g.globalAlpha = u > 0.85 ? 0.45 : 1; const s = b.size; g.fillRect(x, y, s > 2 ? 3 : s > 1.4 ? 2 : 1, s > 2.4 ? 2 : 1); }
    }
    g.globalAlpha = 1;
  }
  // The light that flashes throw.
  light(L, X, Y) { for (const f of this.flares) { const k = 1 - f.t / f.life, c = this.lights.disc(f.r, f.color, 5); L.globalAlpha = min(1, floor(k * 6 + 0.99) / 6 * f.power); L.drawImage(c, round(f.x) - f.r - X, round(f.y) - f.r - Y); } L.globalAlpha = 1; }
  // Bright bits, rings on the floor and words, drawn after it.
  over(g, X, Y, w, h, still) {
    for (const q of this.rings) {
      const u = q.t / q.life, r = q.r0 + (q.r1 - q.r0) * (1 - (1 - u) ** 2.4), x = q.x - X, y = q.y - Y; if (x < -r - 4 || y < -r - 4 || x > w + r + 4 || y > h + r + 4) continue; g.globalAlpha = (u < 0.45 ? 1 : u < 0.72 ? 0.6 : 0.3) * (q.soft || 0.85); g.fillStyle = q.color;
      const from = q.from ?? 0, sweep = (q.to ?? TAU) - from, n = max(8, round(abs(sweep) * r * 1.1)), wide = max(1, round(q.wide * (1 - u * 0.7))); for (let i = 0; i < n; i++) { if (q.dash && floor(i / q.dash) % 2) continue; const a = from + (i / n) * sweep; g.fillRect(round(x + cos(a) * r), round(y + sin(a) * r), wide, wide); }
    }
    g.globalAlpha = 1;
    for (const b of this.bits) {
      if (b.t < 0 || (b.k !== 'spark' && b.k !== 'star')) continue; const x = round(b.x) - X, y = round(b.y - b.z) - Y, u = b.t / b.life; if (x < -6 || y < -6 || x > w + 6 || y > h + 6) continue;
      if (b.k === 'spark') { const c = b.colors; g.fillStyle = c[max(0, 4 - floor(u * 5))]; g.fillRect(x, y, 1, 1); if (u < 0.6) { g.fillStyle = c[max(0, 3 - floor(u * 5))]; g.fillRect(round(b.x - b.vx * 0.018) - X, round(b.y - b.vy * 0.018 - b.z + b.vz * 0.018) - Y, 1, 1); if (u < 0.2) g.fillRect(x - 1, y, 2, 2); } }
      else { const s = round(b.size * sin(u * PI)); g.fillStyle = b.colors[s > 1 ? 3 : 2]; g.fillRect(x - s, y, s * 2 + 1, 1); g.fillRect(x, y - s, 1, s * 2 + 1); g.fillStyle = b.colors[4]; g.fillRect(x, y, 1, 1); if (s > 2) g.fillRect(x - 1, y - 1, 3, 3); }
    }
    if (this.wave) { const r = this.wave.t * 760, n = min(900, round(r * 2)), x = this.wave.x - X, y = this.wave.y - Y; g.fillStyle = '#ff4a5c'; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, px = x + cos(a) * r, py = y + sin(a) * r; if (px < -4 || py < -4 || px > w + 4 || py > h + 4) continue; g.globalAlpha = 0.8 * max(0, 1 - this.wave.t / 1.6); g.fillRect(round(px), round(py), 3, 3); if (i % 3 === 0) { g.globalAlpha *= 0.5; g.fillRect(round(px - cos(a) * 9), round(py - sin(a) * 9), 2, 2); } } g.globalAlpha = 1; }
  }
  say(g, X, Y, stamp, still) { for (const q of this.words) { const u = q.t / q.life, w = widthOf(q.text), rise = still ? 8 : round(14 * (1 - (1 - min(1, u * 1.6)) ** 3)), x = round(q.x - w / 2) - X, y = round(q.y) - rise - Y; g.globalAlpha = u > 0.85 ? 0.45 : 1; g.fillStyle = '#120e2a'; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [0, 2]]) write(g, q.text, x + a, y + b); g.fillStyle = q.color; write(g, q.text, x, y); if (q.name) stamp(g, icon(q.name, q.color), x - 7, y + 8); } g.globalAlpha = 1; }
}
