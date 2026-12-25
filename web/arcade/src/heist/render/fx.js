// Everything that flies, glints and rings. Bits have height, fall, bounce and
// die in steps; dull ones are lit by the room, bright ones light it.
import { css, hash2, ramp } from '../art/color.js';
import { widthOf, write } from '../art/font.js';
import { icon } from '../art/icons.js';

const { PI, abs, cos, floor, hypot, max, min, round, sin } = Math, TAU = PI * 2;
const paint = (s) => ramp(s).map(css), FIRE = paint('8c1e10 e0501c ff9c30 ffe070 fffbe0'), GOLD = paint('8c5410 d8902c ffc84c ffec98 fffdf0'), MINT = paint('128060 28c890 4ff0b8 b0ffe0 ffffff'), ICE = paint('1c5c9c 3c9cdc 7cd8ff c8f4ff ffffff'), ROSE = paint('6c1030 c02848 ff4a5c ff9c98 fff0e8');
const MOST = 420, BRIGHT = { spark: 1, star: 1, coin: 1, shard: 1, home: 1 }; // these shine by themselves
const BREAK = Array.from({ length: 64 }, (_, i) => hash2(i, 9, 31)); // where a ring comes apart first

const PINK = '#ff9ee8';
export class Effects {
  constructor(lights) { this.lights = lights; this.reset(null); }
  reset(T) { this.bits = []; this.rings = []; this.rays = []; this.flares = []; this.words = []; this.flash = new Map(); this.kick = 0; this.push = this.shine = null; this.wave = this.jolt = null; this.t = 0; this.n = 0; this.T = T; this.focus = null; this.heard = []; this.darts = new Map(); this.p = null; this.hp = undefined; if (T) { const F = T.floor.stone, P = ramp(T.prop.white), S = ramp(T.prop.screen); this.dust = [css(F[4]), css(F[3])]; this.glass = [css(P[4]), css(S[3]), css(P[3])]; } }
  rnd(a = 1, b) { const v = hash2(this.n++, 77, 5); return b === undefined ? v * a : a + v * (b - a); }
  bit(o) { if (this.bits.length > MOST) this.bits.shift(); this.bits.push({ z: 0, vx: 0, vy: 0, vz: 0, g: 0, t: 0, life: 0.5, drag: 2, ...o }); }
  puff(x, y, n, speed, dir, spread = PI) { for (let i = 0; i < n; i++) { const a = dir === undefined ? this.rnd(TAU) : dir + this.rnd(-spread, spread) / 2, v = speed * this.rnd(0.35, 1); this.bit({ k: 'puff', x: x + this.rnd(-3, 3), y: y + this.rnd(-2, 2), z: this.rnd(0, 3), vx: cos(a) * v, vy: sin(a) * v, vz: this.rnd(6, 20), drag: 5, life: this.rnd(0.28, 0.56), size: this.rnd(2, 4.4), c: this.dust[i & 1] }); } }
  sparks(x, y, z, n, speed, colors = FIRE, dir) { for (let i = 0; i < n; i++) { const a = dir === undefined ? this.rnd(TAU) : dir + this.rnd(-0.7, 0.7), v = speed * this.rnd(0.3, 1); this.bit({ k: 'spark', x, y, z, vx: cos(a) * v, vy: sin(a) * v, vz: this.rnd(10, 110), g: 320, drag: 1.4, life: this.rnd(0.25, 0.7), colors }); } }
  twinkles(x, y, z, n, r, colors) { for (let i = 0; i < n; i++) { const a = this.rnd(TAU), d = r * this.rnd(0.2, 1); this.bit({ k: 'star', x: x + cos(a) * d, y: y + sin(a) * d * 0.6, z: z + this.rnd(-4, 10), vz: this.rnd(6, 22), t: -this.rnd(0.3), life: this.rnd(0.35, 0.7), size: this.rnd(1.5, 4), colors, drag: 1 }); } }
  shards(x, y, n, speed, along) { for (let i = 0; i < n; i++) { const o = this.rnd(-0.5, 0.5), a = this.rnd(TAU); this.bit({ k: 'shard', x: x + (along ? along[0] * o : 0), y: y + (along ? along[1] * o : 0), z: this.rnd(4, 38), vx: cos(a) * speed * this.rnd(0.2, 1), vy: sin(a) * speed * this.rnd(0.2, 1), vz: this.rnd(-20, 70), g: 420, drag: 0.8, bounce: 0.34, life: this.rnd(2.2, 5), c: this.glass[floor(this.rnd(3))], size: this.rnd(1, 3.2) }); } }
  papers(x, y, n) { for (let i = 0; i < n; i++) { const a = this.rnd(TAU); this.bit({ k: 'paper', x, y, z: this.rnd(16, 28), vx: cos(a) * this.rnd(20, 70), vy: sin(a) * this.rnd(20, 70), vz: this.rnd(30, 90), g: 90, drag: 2.4, life: this.rnd(1.2, 2.4), phase: this.rnd(TAU) }); } }
  ring(x, y, r0, r1, life, color, o = {}) { this.rings.push({ x, y, r0, r1, life, t: 0, color, dash: 0, wide: 1, ...o }); }
  flare(x, y, r, life, color, power = 1) { this.flares.push({ x, y, r, life, t: 0, color, power }); }
  // Short strokes that shoot outward and thin away: the snap in a hit, a find, a fright.
  burst(x, y, n, r0, r1, life, color, o = {}) { this.rays.push({ x, y, n, r0, r1, life, t: 0, color, turn: this.rnd(TAU), wide: 1, from: 0, sweep: TAU, ...o }); }
  coins(x, y, z, n, speed) { for (let i = 0; i < n; i++) { const a = this.rnd(TAU), v = speed * this.rnd(0.25, 1); this.bit({ k: 'coin', x, y, z, vx: cos(a) * v, vy: sin(a) * v * 0.8, vz: this.rnd(90, 210), g: 460, drag: 0.7, bounce: 0.46, life: this.rnd(1.7, 3.4), phase: this.rnd(4) }); } }
  // Sparks that leap out, hang a moment and rush to the runner.
  gather(x, y, z, n, colors) { for (let i = 0; i < n; i++) { const a = (i / n) * TAU + this.rnd(0.5), v = this.rnd(70, 130); this.bit({ k: 'home', x, y, z, vx: cos(a) * v, vy: sin(a) * v, vz: this.rnd(0, 50), drag: 4.5, t: -this.rnd(0.05), life: 0.9, colors, late: this.rnd(0.2, 0.36) }); } }
  word(x, y, text, color, name) { this.words.push({ x, y, text, color, name, t: 0, life: 1.15 }); }

  // ------------------------------------------------------- what just happened
  ingest(events, sim) {
    for (const e of events) {
      const { x, y } = e, me = e.id === -1;
      switch (e.type) {
        case 'step': if (e.loud > 0.18) { this.puff(x, y, 1 + round(e.loud * 3), 26); if (me) this.ring(x, y, 5, 10 + e.loud * 46, 0.42, '#dfe8ff', { dash: 3, soft: 0.5 }); } if (!me && e.loud > 0.1) this.heard.push({ x, y, t: 0 }); break;
        case 'dash': { const p = me && sim?.player; this.puff(x, y, 9, 90); this.kick = max(this.kick, 0.1); if (p) { const v = hypot(p.vx || 0, p.vy || 0) || 1, a = Math.atan2(p.vy || 0, p.vx || 0); this.push = [(p.vx || 0) / v * -7, (p.vy || 0) / v * -7]; this.burst(x, y - 8, 7, 8, 30, 0.2, '#dfe8ff', { from: a + PI - 0.75, sweep: 1.5, turn: 0 }); } break; }
        case 'land': this.puff(x, y, 7, 60); break;
        case 'bump': this.puff(x, y, 3, 34); break;
        case 'hide': case 'unhide': this.puff(x, y, 5, 40); if (e.text === 'haul') { this.jolt = { x, y, t: 0 }; this.papers(x, y, 7); this.puff(x, y + 8, 9, 90); this.word(x, y - 44, 'Dragged out', '#ffa8b4'); } break;
        case 'throw': this.sparks(x, y, 20, 3, 40, GOLD); break;
        // somebody goes out of sight, and the lid still rattles
        case 'stash': { const deep = e.text === 'deep'; this.jolt = { x, y, t: 0 }; this.puff(x, y + 8, deep ? 12 : 6, deep ? 90 : 50); if (deep) this.papers(x, y, 5); this.word(x, y - 44, 'Tucked away', PINK, 'star'); this.kick = max(this.kick, 0.12); break; }
        case 'chute': { this.jolt = { x, y, t: 0 }; this.puff(x, y + 12, 14, 110); this.papers(x, y + 8, 9); this.ring(x, y + 12, 6, 235, 0.9, PINK, { dash: 3, wide: 2 }); this.flare(x, y + 6, 80, 0.4, PINK); this.word(x, y - 44, 'Wheee', PINK, 'star'); this.kick = max(this.kick, 0.3); break; }
        case 'seat': this.puff(x, y, 5, 40); this.word(x, y - 48, 'Just resting', PINK, 'star'); break;
        case 'dunk': { this.words = this.words.filter((q) => q.color !== PINK || q.t); this.burst(x, y - 22, 12, 9, 40, 0.28, '#fff4d0', { wide: 2 }); this.twinkles(x, y, 26, 10, 22, GOLD); this.word(x, y - 50, 'Head first!', '#ffe08c', 'star'); this.kick = max(this.kick, 0.5); break; }
        case 'clink': this.ring(x, y, 2, 26 + e.loud * 74, 0.55, '#ffe9a8', { dash: 2 }); this.sparks(x, y, 2, 6, 80, GOLD); this.flare(x, y, 26, 0.16, '#ffd066'); break;
        case 'distract': this.ring(x, y, 2, 40 + e.loud * 90, 0.7, '#8fe4ff', { dash: 2, wide: 2 }); break;
        case 'pulse': this.ring(x, y, 4, 190, 0.55, '#8fe4ff', { wide: 3 }); this.ring(x, y, 4, 150, 0.7, '#4aa8ff', { dash: 3 }); this.flare(x, y, 150, 0.4, '#7cd0ff', 1.2); this.sparks(x, y, 14, 26, 220, ICE); this.kick = max(this.kick, 0.4); break;
        case 'takedown': this.puff(x, y, 14, 74); this.burst(x, y - 24, 9, 7, 24, 0.26, '#fff4d0', { wide: 2 }); this.flare(x, y, 54, 0.22, '#ffe2a0'); this.twinkles(x, y, 26, 7, 14, GOLD); this.kick = max(this.kick, 0.22); break;
        case 'door_close': if (e.text === 'locker') { this.jolt = { x, y, t: 0 }; this.ring(x, y, 8, 150, 0.6, '#ffd36a', { dash: 3, wide: 2 }); this.word(x, y - 44, 'BANG', '#ffd36a'); this.puff(x, y + 8, 6, 60); } break; // slammed: the ring is the noise going out
        case 'door_locked': if (e.text === 'locker') { this.jolt = { x, y, t: 0 }; this.puff(x, y + 6, 3, 30); this.kick = max(this.kick, 0.12); break; } this.sparks(x, y, 20, 4, 40, ROSE); this.flare(x, y, 24, 0.25, '#ff5060', 0.8); break;
        case 'vault_open': this.ring(x, y, 8, 210, 0.9, '#ffe9a8', { wide: 3 }); this.ring(x, y, 4, 130, 1.1, '#4ff0b8', { dash: 3 }); this.flare(x, y, 190, 1.1, '#ffe2a0', 1.3); this.sparks(x, y, 22, 40, 190, GOLD); this.twinkles(x, y, 18, 16, 40, MINT); this.puff(x, y, 16, 110); this.coins(x, y, 26, 34, 190); this.papers(x, y, 9); this.shine = { x, y: y - 20, t: 0, life: 2.2 }; this.kick = max(this.kick, 0.75); this.focus = { x, y, t: 1.3 }; break;
        case 'glass_break': { const q = this.pane?.(x, y); this.shards(x, y, 46, 150, q); this.flare(x, y, 40, 0.14, '#dff4ff'); this.ring(x, y, 4, 60 + e.loud * 60, 0.5, '#dff4ff', { dash: 2 }); this.kick = max(this.kick, 0.34); break; }
        case 'light_off': case 'light_on': this.twinkles(x, y, 30, 2, 4, GOLD); break;
        case 'key': this.twinkles(x, y, 12, 8, 18, GOLD); this.gather(x, y, 14, 12, GOLD); this.burst(x, y - 12, 10, 8, 26, 0.28, '#fff0b8'); this.ring(x, y, 3, 44, 0.5, '#ffe9a8', { wide: 2 }); this.flare(x, y, 70, 0.5, '#ffd066', 1.1); { const G = sim?.goal; this.word(x, y - 40, G ? `Key ${G.keys} of ${G.need}` : 'Key', '#ffe08c', 'key'); } this.kick = max(this.kick, 0.12); break;
        case 'loot': this.twinkles(x, y, 12, 6, 14, GOLD); this.gather(x, y, 14, 7, GOLD); this.coins(x, y, 14, 5, 70); this.flare(x, y, 50, 0.4, '#ffd066'); this.ring(x, y, 3, 30, 0.4, '#ffe9a8'); this.word(x, y - 38, 'Nice', '#ffe08c', 'gem'); break;
        case 'hack_tick': this.sparks(x, y, 20, 2, 44, ICE); break;
        case 'hack_done': this.twinkles(x, y, 22, 8, 16, ICE); this.burst(x, y - 22, 8, 8, 24, 0.28, '#c8f4ff'); this.flare(x, y, 60, 0.5, '#7cd8ff'); break;
        case 'exit_open': this.ring(x, y, 6, 90, 0.9, '#4ff0b8', { wide: 2 }); this.flare(x, y, 110, 1, '#4ff0b8'); break;
        case 'escape': this.ring(x, y, 6, 150, 0.9, '#4ff0b8', { wide: 3 }); this.twinkles(x, y, 18, 22, 44, MINT); this.flare(x, y, 160, 1, '#4ff0b8', 1.2); this.coins(x, y, 30, 16, 120); this.papers(x, y, 14); this.shine = { x, y: y - 20, t: 0, life: 2.6 }; break;
        case 'spot': this.ring(x, y, 6, 42, 0.32, '#ff5a68', { wide: 2 }); this.burst(x, y - 46, 9, 9, 25, 0.3, '#ff8a80', { wide: 2, from: PI * 0.96, sweep: PI * 1.08, turn: 0 }); this.kick = max(this.kick, 0.2); break;
        case 'radio': this.ring(x, y - 42, 3, 13, 0.6, '#9cd8ff', { dash: 2, air: 1 }); this.ring(x, y - 42, 1, 9, 0.8, '#9cd8ff', { dash: 2, air: 1 }); break;
        case 'windup': this.flare(x, y, 44, 0.3, e.text === 'aim' ? '#5ab4ff' : '#ff8a50', 0.8); break;
        case 'strike': {
          const a = sim?.actors?.find((q) => q.id === e.id), dir = a?.facing || 0; this.kick = max(this.kick, 0.12);
          if (e.text === 'aim') { const c = cos(dir) * 17, s = sin(dir) * 10; this.flare(x + c, y + s, 76, 0.16, '#8cd8ff', 1.3); this.burst(x + c, y + s - 22, 7, 3, 24, 0.16, '#e8faff', { from: dir - 0.7, sweep: 1.4, turn: 0, wide: 2 }); this.sparks(x + c, y + s, 22, 9, 190, ICE, dir); this.puff(x + c, y + s, 4, 60, dir, 1); break; }
          if (e.text === 'lunge' || e.text === 'leap') this.puff(x, y, 10, 150, dir + PI, 1.3); else this.puff(x, y, 8, 80); this.flare(x, y, 60, 0.16, '#ffd0a0'); break;
        }
        case 'hit': {
          this.words = this.words.filter((q) => q.t > 0.3 || !/Dodged|Perfect/.test(q.text)); // it was not, after all
          if (e.text === 'dart') { // no heart lost, but the legs go numb
            let b = null, m = 90; for (const [id, q] of this.darts) { const d = hypot(q.x - x, q.y - y); if (d < m) { m = d; b = id; } } const q = this.darts.get(b), v = q ? hypot(q.vx, q.vy) || 1 : 1; if (q) { this.push = [q.vx / v * 6, q.vy / v * 6]; this.darts.delete(b); }
            this.flash.set('player', 0.2); this.sparks(x, y, 20, 22, 190, ICE); this.burst(x, y - 18, 9, 7, 34, 0.22, '#e8faff', { wide: 2 }); this.ring(x, y, 4, 44, 0.34, '#7cd8ff', { wide: 2 }); this.flare(x, y, 80, 0.26, '#7cc8ff', 1.3); this.word(x, y - 48, 'Stunned', '#a8ecff', null); this.kick = max(this.kick, 0.34); break;
          }
          this.flash.set('player', 0.16); const a = sim?.actors?.find((q) => q.id === e.id), d = a ? hypot(x - a.x, y - a.y) || 1 : 1; if (a) this.push = [((x - a.x) / d) * 10, ((y - a.y) / d) * 10]; this.sparks(x, y, 22, 16, 170, ROSE); this.burst(x, y - 20, 10, 8, 32, 0.24, '#fff0e8', { wide: 2 }); this.flare(x, y, 60, 0.2, '#ff6070', 1.2); this.ring(x, y, 4, 46, 0.3, '#ff9c98', { wide: 2 }); this.kick = max(this.kick, 0.6); break; }
        // the runner's hands, and what they do
        case 'swing': { const p = sim?.player, a = p?.blowA ?? 0; this.puff(x, y, 4, 70, a + PI, 1.2); break; }
        case 'raise': this.flare(x, y, 40, 0.16, '#5ab4ff', 0.7); break;
        case 'zap': { const a = sim?.player?.blowA ?? 0, c = cos(a) * 16, s = sin(a) * 9; this.push = [cos(a) * -8, sin(a) * -8]; this.flare(x + c, y + s, 110, 0.18, '#8cd8ff', 1.4); this.burst(x + c, y + s - 20, 9, 3, 28, 0.16, '#e8faff', { from: a - 0.7, sweep: 1.4, turn: 0, wide: 2 }); this.sparks(x + c, y + s, 20, 12, 200, ICE, a); this.kick = max(this.kick, 0.3); break; }
        case 'thump': case 'block': case 'parry': case 'floor': {
          const p = sim?.player, a = sim?.actors?.find((q) => q.id === e.id) || e, away = p ? Math.atan2(a.y - p.y, a.x - p.x) : 0, t = e.type, big = t === 'floor' || t === 'parry', mx = a.x - cos(away) * 9, my = a.y - sin(away) * 9;
          this.burst(mx, my - 20, big ? 12 : 7, 6, t === 'floor' ? 42 : big ? 36 : 22, big ? 0.26 : 0.18, t === 'block' ? '#ffd0a0' : '#f0fff8', { wide: 2, from: away - (big ? PI : 1.1), sweep: big ? TAU : 2.2, turn: 0 }); this.push = [cos(away) * (t === 'block' ? -5 : 6), sin(away) * (t === 'block' ? -5 : 6)];
          if (t !== 'block' && a.id !== undefined) this.flash.set(a.id, big ? 0.1 : 0.07);
          if (t === 'block') { this.sparks(mx, my, 22, 10, 150, GOLD, away + PI); this.word(a.x, a.y - 50, 'Blocked', '#ffc8a0', null); this.kick = max(this.kick, 0.24); break; }
          this.puff(a.x, a.y, big ? 14 : 7, big ? 120 : 80, away, 2); this.flare(mx, my, big ? 84 : 44, 0.2, t === 'parry' ? '#8cffd8' : '#ffe2a0', big ? 1.3 : 1); this.kick = max(this.kick, big ? 0.5 : 0.28);
          if (t === 'parry') { this.ring(mx, my, 5, 52, 0.34, '#b0ffe0', { wide: 2 }); this.sparks(mx, my, 24, 16, 210, MINT); this.word(a.x, a.y - 50, 'Parry', '#b0ffe0', 'star'); }
          if (t === 'floor') { this.twinkles(a.x, a.y, 16, 7, 16, GOLD); this.ring(a.x, a.y, 4, 40, 0.3, '#fff4d0', { dash: 3 }); if (e.text === 'stun') this.sparks(a.x, a.y, 16, 18, 170, ICE); this.word(a.x, a.y - 44, 'Down', '#ffe08c', 'star'); } break;
        }
        case 'snap': this.shards(x, y, 6, 90); this.puff(x, y, 4, 40); break;
        case 'arm': this.twinkles(x, y, 8, 7, 14, e.id < 0 ? MINT : ROSE); if (e.id < 0) { this.gather(x, y, 8, 6, MINT); this.flare(x, y, 46, 0.3, '#8cffd8'); } break;
        case 'fetch': this.twinkles(x, y, 22, 8, 16, GOLD); this.word(x, y - 34, 'Fetch', '#ffe08c', 'heart'); break;
        case 'smoke': this.puff(x, y, 18, 150); this.ring(x, y, 6, 84, 0.4, '#e8ecff', { dash: 3 }); this.flare(x, y, 60, 0.18, '#dfe8ff'); this.kick = max(this.kick, 0.14); break;
        case 'splat': this.sparks(x, y, 3, 14, 120, MINT); this.flare(x, y, 48, 0.24, '#4ff0b8', 0.8); break;
        case 'trip': this.sparks(x, y, 3, 14, 150, MINT); this.puff(x, y, 8, 110, sim?.actors?.find((q) => q.id === e.id)?.facing ?? 0, 1.4); this.word(x, y - 44, 'Splat', '#b0ffe0', null); this.kick = max(this.kick, 0.16); break;
        case 'caught': this.kick = max(this.kick, 0.5); this.flash.set('player', 0.2); break;
        case 'near_miss': { const w = { behind: 'Unseen', locker: 'Phew', dodge: 'Dodged', burst: 'Got away', slip: 'Perfect', crash: 'Crash' }[e.text]; if (this.words.some((q) => q.text === 'Perfect' && q.t < 0.5)) break; if (e.text === 'slip') { this.burst(x, y - 16, 12, 10, 38, 0.24, '#e8fff6', { wide: 2 }); this.ring(x, y, 6, 60, 0.4, '#ffffff', { dash: 3, wide: 2 }); this.flare(x, y, 80, 0.24, '#8cffd8', 1.2); this.kick = max(this.kick, 0.16); } if (w) this.word(x, y - 48, w, '#b0ffe0', null); this.twinkles(x, y, 24, 6, 14, MINT); this.ring(x, y, 8, 34, 0.36, '#4ff0b8', { wide: 2 }); break; }
        case 'camera_notice': this.ring(x, y - 38, 3, 16, 0.4, '#ffb43c', { air: 1 }); break;
        case 'camera_lock': this.ring(x, y - 38, 3, 26, 0.5, '#ff4a5c', { air: 1, wide: 2 }); this.flare(x, y, 60, 0.4, '#ff4a5c'); this.burst(x, y - 38, 8, 8, 22, 0.3, '#ff8a80'); break;
        case 'alarm_up': case 'lockdown': { const heavy = e.type === 'lockdown' || e.id >= 2; if (heavy) { this.wave = { x, y, t: 0 }; this.kick = max(this.kick, 0.45); } break; }
        case 'backup': this.ring(x, y, 6, 110, 0.9, '#ff5a68', { wide: 2, dash: 3 }); this.flare(x, y, 120, 0.9, '#ff4a5c'); break;
        default:
      }
    }
  }
  // small things that happen without an event: scuffs of someone running, steam, embers
  trail(x, y, vx, vy, fast) { if (this.rnd() < fast) this.bit({ k: 'puff', x: x - vx * 0.03 + this.rnd(-3, 3), y: y - vy * 0.03, z: 1, vx: -vx * 0.12, vy: -vy * 0.12, vz: this.rnd(4, 14), drag: 5, life: this.rnd(0.2, 0.42), size: this.rnd(1.6, 3), c: this.dust[1] }); }
  steam(x, y, z) { this.bit({ k: 'wisp', x: x + this.rnd(-1, 1), y, z, vx: this.rnd(-3, 5), vz: this.rnd(9, 15), drag: 0.4, life: this.rnd(0.7, 1.2), size: 1.5 }); }

  // Nothing tells where a dart ends, so they are followed from picture to picture.
  follow(shots) {
    const now = new Map(); for (const s of shots) { const w = this.darts.get(s.id); now.set(s.id, { x: s.x, y: s.y, z: s.z ?? 16, vx: s.vx, vy: s.vy }); if (w && (w.x !== s.x || w.y !== s.y)) this.bit({ k: 'spark', x: s.x - s.vx * 0.03, y: s.y - s.vy * 0.03, z: (s.z ?? 16) + this.rnd(-2, 2), vx: s.vx * 0.06 + this.rnd(-26, 26), vy: s.vy * 0.06 + this.rnd(-26, 26), vz: this.rnd(-10, 30), g: 120, life: this.rnd(0.16, 0.4), colors: ICE }); }
    for (const [id, q] of this.darts) if (!now.has(id)) { const back = Math.atan2(-q.vy, -q.vx); this.sparks(q.x, q.y, q.z, 8, 110, ICE, back); this.burst(q.x, q.y - q.z, 6, 2, 12, 0.18, '#c8f4ff', { from: back - 1.2, sweep: 2.4, turn: 0 }); this.flare(q.x, q.y, 34, 0.16, '#7cc8ff'); }
    this.darts = now;
  }

  // What somebody was just put into shakes, and settles.
  rattle(q) { const j = this.jolt; return j && abs(q.x - j.x) < 3 && abs(q.y - j.y) < 3 ? round(sin(j.t * 52) * 3.2 * (1 - j.t / 0.6)) : 0; }
  update(dt, p) { if (this.jolt && (this.jolt.t += dt) > 0.6) this.jolt = null;
    this.t += dt; this.p = p; if (p) { if (p.health > this.hp) { this.twinkles(p.x, p.y, 18, 12, 18, MINT); this.ring(p.x, p.y, 4, 40, 0.5, '#4ff0b8', { wide: 2 }); this.word(p.x, p.y - 48, 'Heart back', '#b0ffe0', null); } this.hp = p.health; } if (this.shine && (this.shine.t += dt) > this.shine.life) this.shine = null; const keep = (q) => { q.t += dt; return q.t < q.life; };
    for (const b of this.bits) { if (b.t < 0) continue; if (b.k === 'home' && b.t > b.late && p) { const ex = p.x - b.x, ey = p.y - b.y, ez = 18 - b.z, d = hypot(ex, ey, ez), v = 160 + (b.t - b.late) * 1500; if (d < 9) { b.t = b.life; continue; } b.vx = ex / d * v; b.vy = ey / d * v; b.vz = ez / d * v; } const k = Math.exp(-b.drag * dt); b.vx *= k; b.vy *= k; b.vz -= b.g * dt; if (b.k === 'paper') { b.vx += cos(this.t * 5 + b.phase) * 90 * dt; if (b.vz < -16) b.vz = -16; } else if (!b.g) b.vz *= k; const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt; if (b.bounce && this.floor && this.floor(b.x, b.y) && !this.floor(nx, ny)) { b.vx *= -0.4; b.vy *= -0.4; } else { b.x = nx; b.y = ny; } b.z += b.vz * dt; if (b.z < 0) { b.z = 0; if (b.bounce && b.vz < -30) b.vz *= -b.bounce; else { b.vz = 0; b.g = 0; b.vx *= 0.2; b.vy *= 0.2; } } }
    this.bits = this.bits.filter(keep); this.rings = this.rings.filter(keep); this.rays = this.rays.filter(keep); this.flares = this.flares.filter(keep); this.words = this.words.filter(keep); this.heard = this.heard.filter((q) => (q.t += dt) < 0.5);
    for (const [id, v] of this.flash) if (v - dt <= 0) this.flash.delete(id); else this.flash.set(id, v - dt); if (this.wave && (this.wave.t += dt) > 1.6) this.wave = null; if (this.focus && (this.focus.t -= dt) <= 0) this.focus = null;
  }
  // -------------------------------------------------------------------- drawing
  // Dull bits, drawn before the light falls on the room.
  under(g, X, Y, w, h) {
    for (const b of this.bits) {
      if (b.t < 0 || BRIGHT[b.k]) continue; const x = round(b.x) - X, y = round(b.y - b.z) - Y; if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue; const u = b.t / b.life; g.fillStyle = b.c || '#f4f0ff';
      if (b.k === 'puff') { const r = b.size * (u < 0.25 ? 0.7 + u : 1.1 - u * 0.75); g.globalAlpha = u < 0.55 ? 0.6 : 0.34; if (r < 1) g.fillRect(x, y, 1, 1); else for (let j = -floor(r); j <= r; j++) { const q = floor(Math.sqrt(max(0, r * r - j * j))); g.fillRect(x - q, y + j, q * 2 + 1, 1); } }
      else if (b.k === 'wisp') { g.globalAlpha = u < 0.5 ? 0.4 : 0.2; g.fillStyle = '#f4f0ff'; g.fillRect(x + round(sin(b.t * 7) * 1.4), y, 2, 2); }
      else if (b.k === 'paper') { const f = sin(b.t * 9 + b.phase); g.globalAlpha = u > 0.85 ? 0.5 : 1; g.fillStyle = f > 0 ? '#f8f4ea' : '#c8c2dc'; g.fillRect(x - 2, y - 1, 5, b.z ? 1 + round(abs(f) * 2) : 3); }
      else { g.globalAlpha = u > 0.85 ? 0.45 : 1; const s = b.size; g.fillRect(x, y, s > 2 ? 3 : s > 1.4 ? 2 : 1, s > 2.4 ? 2 : 1); }
    }
    g.globalAlpha = 1;
  }
  // The light that flashes throw.
  light(L, X, Y) { for (const f of this.flares) { const k = 1 - f.t / f.life, c = this.lights.disc(f.r, f.color, 5); L.globalAlpha = min(1, floor(k * 6 + 0.99) / 6 * f.power); L.drawImage(c, round(f.x) - f.r - X, round(f.y) - f.r - Y); } L.globalAlpha = 1; }
  // Long slow beams that turn behind something worth the whole night. They thin out in dithered steps, like every other light here.
  glory(L, X, Y, still, much = 1) {
    const q = this.shine; if (!q) return; const u = q.t / q.life, k = min(1, u * 7) * min(1, (1 - u) * 2.4) * much, turn = still ? 0 : this.t * 0.45, R = 150, x = round(q.x) - R - X, y = round(q.y) - R - Y; L.save(); L.translate(x, y);
    L.fillStyle = this.lights.once('glory', () => L.createPattern(this.lights.disc(R, '#ffdc94', 7, 1.9), 'no-repeat')); L.globalAlpha = 0.62 * k; for (const [n, half, way] of [[7, 0.1, 1], [4, 0.17, -0.7]]) for (let i = 0; i < n; i++) { const b = turn * way + (i / n) * TAU + sin(i * 2.4) * 0.16, r = R * (i % 2 ? 0.78 : 1); L.beginPath(); L.moveTo(R, R); L.lineTo(R + cos(b - half) * r, R + sin(b - half) * r); L.lineTo(R + cos(b + half) * r, R + sin(b + half) * r); L.closePath(); L.fill(); } L.restore(); L.globalAlpha = 1;
  }
  // Bright bits, rings on the floor and words, drawn after it.
  over(g, X, Y, w, h, still) {
    if (this.p?.slow > 0) { // little bolts run round legs that a dart has numbed
      const step = still ? 3 : floor(this.t * 16); for (let i = 0; i < 4; i++) { let a = hash2(step, i, 4) * TAU, r = 7, z = 2 + hash2(i, step, 6) * 15; for (let j = 0; j < 5; j++) { const b = a + (hash2(step + j, i, 8) - 0.5) * 1.5, s = 10 + hash2(j, step + i, 9) * 3, x0 = this.p.x + cos(a) * r, y0 = this.p.y + sin(a) * r * 0.6 - z, z1 = z + (hash2(i, step + j, 5) - 0.4) * 7, x1 = this.p.x + cos(b) * s, y1 = this.p.y + sin(b) * s * 0.6 - z1; for (let k = 0; k < 6; k++) { g.fillStyle = k + j < 5 ? '#ffffff' : '#7cd8ff'; g.fillRect(round(x0 + (x1 - x0) * k / 6) - X, round(y0 + (y1 - y0) * k / 6) - Y, 1, 1); } a = b; r = s; z = z1; } }
    }
    for (const q of this.rings) {
      const u = q.t / q.life, r = q.r0 + (q.r1 - q.r0) * (1 - (1 - u) ** 2.4), x = q.x - X, y = q.y - Y; if (x < -r - 4 || y < -r - 4 || x > w + r + 4 || y > h + r + 4) continue; g.globalAlpha = (u < 0.45 ? 1 : u < 0.72 ? 0.6 : 0.3) * (q.soft || 0.85); g.fillStyle = q.color;
      const from = q.from ?? 0, sweep = (q.to ?? TAU) - from, n = max(8, round(abs(sweep) * r * 1.1)), wide = max(1, round(q.wide * (1 - u * 0.7))); for (let i = 0; i < n; i++) { if (q.dash ? floor(i / q.dash) % 2 : u > 0.3 && BREAK[(i >> 2) & 63] < (u - 0.3) * 1.5) continue; const a = from + (i / n) * sweep; g.fillRect(round(x + cos(a) * r), round(y + sin(a) * r), wide, wide); }
    }
    g.globalAlpha = 1;
    for (const b of this.bits) {
      if (b.t < 0 || !BRIGHT[b.k]) continue; const x = round(b.x) - X, y = round(b.y - b.z) - Y, u = b.t / b.life; if (x < -6 || y < -6 || x > w + 6 || y > h + 6) continue;
      if (b.k === 'coin') { const f = b.z > 0.5 ? floor(b.t * 16 + b.phase) % 4 : 0, k2 = [2, 1, 0, 1][f]; if (u > 0.82 && floor(b.t * 18) % 2) continue; g.fillStyle = '#5c3008'; g.fillRect(x - k2 - 1, y - 3, k2 * 2 + 3, 3); g.fillRect(x - k2, y - 4, k2 * 2 + 1, 5); g.fillStyle = f === 2 ? '#fff4c8' : '#ffc84c'; g.fillRect(x - k2, y - 3, k2 * 2 + 1, 3); if (f !== 2) { g.fillStyle = '#fff4c8'; g.fillRect(x - k2, y - 3, 1, 2); } }
      else if (b.k === 'shard') { const s = b.size, wink = sin(b.t * 17 + b.x) > 0.55; g.globalAlpha = u > 0.85 ? 0.45 : 1; g.fillStyle = wink ? '#ffffff' : b.c; g.fillRect(x, y, s > 2 ? 3 : s > 1.4 ? 2 : 1, s > 2.4 ? 2 : 1); if (wink && b.z > 2) { g.fillRect(x, y - 1, 1, 3); g.fillRect(x - 1, y, 3, 1); } g.globalAlpha = 1; }
      else if (b.k === 'home') { const n = b.t > b.late ? 6 : 2; for (let i = 0; i < n; i++) { g.fillStyle = b.colors[max(1, 4 - (i >> 1))]; g.fillRect(round(b.x - b.vx * i * 0.006) - X, round(b.y - b.z - (b.vy - b.vz) * i * 0.006) - Y, i ? 1 : 2, i ? 1 : 2); } }
      else if (b.k === 'spark') { const c = b.colors; g.fillStyle = c[max(0, 4 - floor(u * 5))]; g.fillRect(x, y, 1, 1); if (u < 0.6) { g.fillStyle = c[max(0, 3 - floor(u * 5))]; g.fillRect(round(b.x - b.vx * 0.018) - X, round(b.y - b.vy * 0.018 - b.z + b.vz * 0.018) - Y, 1, 1); if (u < 0.2) g.fillRect(x - 1, y, 2, 2); } }
      else { const s = round(b.size * sin(u * PI)); g.fillStyle = b.colors[s > 1 ? 3 : 2]; g.fillRect(x - s, y, s * 2 + 1, 1); g.fillRect(x, y - s, 1, s * 2 + 1); g.fillStyle = b.colors[4]; g.fillRect(x, y, 1, 1); if (s > 2) g.fillRect(x - 1, y - 1, 3, 3); }
    }
    for (const q of this.rays) {
      const u = q.t / q.life, k = 1 - (1 - u) ** 2.6, a0 = q.r0 + (q.r1 - q.r0) * k * 0.72, x = q.x - X, y = q.y - Y; if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue; g.fillStyle = q.color; const from = q.from + q.turn;
      for (let i = 0; i < q.n; i++) { const a = from + ((i + 0.5) / q.n) * q.sweep, b1 = a0 + (q.r1 - q.r0) * (i % 2 ? 0.5 : 0.8) * (1 - u); for (let r = a0; r < b1; r++) { const s = u < 0.35 && r < (a0 + b1) / 2 ? q.wide : 1; g.fillRect(round(x + cos(a) * r), round(y + sin(a) * r), s, s); } }
    }
    if (this.wave) { const r = this.wave.t * 760, n = min(900, round(r * 2)), x = this.wave.x - X, y = this.wave.y - Y; g.fillStyle = '#ff4a5c'; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, px = x + cos(a) * r, py = y + sin(a) * r; if (px < -4 || py < -4 || px > w + 4 || py > h + 4) continue; g.globalAlpha = 0.8 * max(0, 1 - this.wave.t / 1.6); g.fillRect(round(px), round(py), 3, 3); if (i % 3 === 0) { g.globalAlpha *= 0.5; g.fillRect(round(px - cos(a) * 9), round(py - sin(a) * 9), 2, 2); } } g.globalAlpha = 1; }
  }
  say(g, X, Y, stamp, still, place) { for (const q of this.words) { const u = q.t / q.life, w = widthOf(q.text), rise = still ? 8 : round(14 * (1 - (1 - min(1, u * 1.6)) ** 3)), x = round(q.x - w / 2) - X, at = place({ x: x - 16, y: round(q.y) - rise - Y - 3, w: w + 20, h: 15 }, q); if (!at) continue; const lx = at.x + 16, y = at.y + 3; g.globalAlpha = u > 0.85 ? 0.45 : 1; g.fillStyle = '#120e2a'; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [0, 2]]) write(g, q.text, lx + a, y + b); g.fillStyle = q.color; write(g, q.text, lx, y); if (q.name) stamp(g, icon(q.name, q.color), lx - 7, y + 8); } g.globalAlpha = 1; }
}
