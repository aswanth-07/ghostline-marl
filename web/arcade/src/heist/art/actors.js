// Moving figures, drawn when first needed and kept. A frame is a small canvas,
// its flat white twin (for silhouettes, hit flashes and after-images) and the
// places things hang from: hands, neck, head, torch.
import { BEASTS } from './beasts.js';
import { CAST } from './cast.js';
import { human } from './human.js';
import { AX, AY, BOX, Stage } from './puppet.js';
import { POSE, STRIDE, poseAt } from './poses.js';

const seedOf = (id) => { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
// Which hand-held thing a pose shows by itself, by who is holding it.
const HELD = { guard: 'torch', captain: null, sentry: null };
const ONCE = new Set(['windup', 'strike', 'throw', 'coil', 'lunge', 'aim', 'shoot', 'fall', 'roll', 'stumble', 'rise', 'shove', 'swing', 'block']); // these happen once and hold their last picture

const READY = { idle: 1, walk: 1, run: 1, sneak: 1, look: 1 }, WIELD = { windup: 1, strike: 1, coil: 1, lunge: 1, stalk: 1, block: 1 };

export class Actors {
  constructor(createCanvas) { this.make = createCanvas; this.frames = new Map(); this.designs = new Map(); this.out = new Uint32Array(BOX * BOX); this.poses = POSE; }
  design(kind, id) { const n = kind === 'runner' ? 0 : typeof id === 'number' ? id % 24 : seedOf(id) % 24, k = kind + n; let d = this.designs.get(k); if (!d) { d = (CAST[kind] || BEASTS[kind] || CAST.worker)(n); this.designs.set(k, d); d.key = k; } return d; }
  frame(design, pose, dir, frame, bearing = 'calm', item) {
    const key = `${design.key}|${pose}|${dir}|${frame}|${bearing}|${item || ''}`; let f = this.frames.get(key); if (f) return f;
    const st = new Stage((dir * Math.PI) / 8); if (design.draw) design.draw(st, design, pose, frame, bearing); else { const p = poseAt(pose, frame, design, bearing); if (item && (item[0] === '!' || !p.item)) p.item = item[0] === '!' ? item.slice(1) || null : item; human(st, design, p); } st.finish(this.out);
    f = this.pack(this.out, BOX, BOX, st.anchors); this.frames.set(key, f); return f;
  }
  pack(px, w, h, anchors) {
    const c = this.make(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = new Uint32Array(im.data.buffer); d.set(px); g.putImageData(im, 0, 0);
    const m = this.make(w, h), q = m.getContext('2d'); for (let i = 0; i < d.length; i++) d[i] = px[i] ? 0xffffffff : 0; q.putImageData(im, 0, 0);
    return { c, m, anchors, ox: AX, oy: AY };
  }
  // The frame number for an actor: strides by ground covered, the rest by time.
  tick(pose, seconds, travelled, offset = 0) { const [n, loop] = POSE[pose] || POSE.idle, s = STRIDE[pose]; if (ONCE.has(pose)) return Math.min(n - 1, Math.floor(seconds / loop * n)); const u = s ? travelled / s : seconds / loop + offset; return ((Math.floor(u * n) % n) + n) % n; }
  // A mark in front of its name puts it in place of what the pose holds by itself.
  own(weapon, pose) { return pose === 'aim' || pose === 'shoot' ? '!stun' : weapon && READY[pose] ? weapon : null; }
  held(kind, pose, hunting, bare) { if (bare && (WIELD[pose] || pose === 'run')) return '!'; if (hunting && pose === 'run' && (kind === 'guard' || kind === 'captain')) return 'baton'; return kind in HELD && (pose === 'walk' || pose === 'idle' || pose === 'look' || pose === 'run') ? HELD[kind] : null; }
}
export const dirOf = (angle) => ((Math.round((angle * 8) / Math.PI) % 16) + 16) % 16;
