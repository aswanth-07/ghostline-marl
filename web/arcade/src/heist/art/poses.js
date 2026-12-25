// Every pose as a small function of phase u (0 to 1, looping) or progress.
// [frames, loop seconds, painter]. Strides (walk, run, sneak) are advanced by
// distance covered, so feet never slide.
const TAU = Math.PI * 2, { sin, cos, max, min, abs, floor } = Math;
const ease = (t) => t * t * (3 - 2 * t), seg = (u, a, b) => ease(min(1, max(0, (u - a) / (b - a))));
const pulse = (u, a, b, c, d) => seg(u, a, b) - seg(u, c, d); // up between a-b, down between c-d

// One foot over a stride: on the ground moving back, then lifted forward.
function foot(u, A, lift, stance = 0.55) {
  u -= floor(u);
  if (u < stance) { const t = u / stance; return [A * (1 - 2 * t), 0, t > 0.8 ? -(t - 0.8) * 5 : t < 0.12 ? 1.4 : 0, t > 0.75 ? (t - 0.75) * 5 : 0]; }
  const t = (u - stance) / (1 - stance); return [A * (-1 + 2 * ease(t)), sin(t * Math.PI) * lift, t < 0.4 ? -1.2 : 1.4 * t, 0];
}
function gait(u, { A, lift, stance, bob, w = 2.8, base = 0 }) {
  const l = foot(u, A, lift, stance), r = foot(u + 0.5, A, lift, stance);
  return { footL: [-w, l[0], l[1] + l[3]], footR: [w, r[0], r[1] + r[3]], toeL: l[2], toeR: r[2], hip: [sin(u * TAU) * 0.7, 0, base - bob * cos(u * 2 * TAU) * 0.5 - bob * 0.5], twist: -cos(u * TAU) * 0.16 };
}
const blinkAt = (u, at) => (u > at && u < at + 0.07 ? 0.1 : 1);

export const STRIDE = { walk: 34, run: 58, sneak: 26, carry: 32, haul: 26 }; // art pixels per full cycle
export const POSE = {
  idle: [16, 3.2, (u) => { const b = sin(u * TAU); return { breathe: b * 0.8 + 0.2, handL: [-8.2, 0.6, 12 + b * 0.5], handR: [8.2, 0.6, 12 + b * 0.5], yaw: pulse(u, 0.5, 0.56, 0.8, 0.86) * 0.5, eyes: blinkAt(u, 0.44), sway: b * 0.35 }; }],
  walk: [8, 0.7, (u) => { const g = gait(u, { A: 5.6, lift: 3.2, stance: 0.58, bob: 1.4 }), a = cos(u * TAU); return { ...g, lean: 0.05, handL: [-8, -a * 4.6 + 1, 12.4 + abs(a)], handR: [8, a * 4.6 + 1, 12.4 + abs(a)], sway: sin(u * TAU) * 0.8, flare: 0.12 + abs(a) * 0.12 }; }],
  run: [8, 0.46, (u) => { const g = gait(u, { A: 9, lift: 7, stance: 0.42, bob: -2.4, w: 2.2, base: -0.6 }), a = cos(u * TAU); return { ...g, lean: 0.3, twist: -a * 0.34, nod: -0.24, handL: [-6.6, -a * 7.4 + 1.5, 16 - a * 2.6], handR: [6.6, a * 7.4 + 1.5, 16 + a * 2.6], sway: sin(u * TAU) * 0.8, flare: 0.75 + 0.25 * cos(u * 2 * TAU) }; }],
  sneak: [8, 1, (u) => { const g = gait(u, { A: 6.2, lift: 4.4, stance: 0.62, bob: 1, w: 3.6, base: -4.6 }), a = cos(u * TAU); return { ...g, lean: 0.36, nod: -0.34, handL: [-7.4, 4 - a * 2.4, 14.4], handR: [7.4, 4 + a * 2.4, 14.4], sway: a * 0.5, flare: 0.1, eyes: 0.8 }; }],
  dash: [4, 0.2, (u) => { const w = sin(u * TAU); return { hip: [0, 0, -5], lean: 0.95, nod: -0.7, stretch: 1.5, footL: [-2, -11 + w, 3.4], footR: [2.2, 5.5, 0.4], toeL: -2, toeR: 1, handL: [-6.4, -8, 17 + w], handR: [6.4, -8, 17 - w], flare: 1.5 + w * 0.15, eyes: 0.5, lift: 1 }; }],
  // The dodge: off one foot, over the shoulder as a ball, and up again already running.
  roll: [12, 0.25, (u) => {
    const k = seg(u, 0, 0.24), o = seg(u, 0.76, 1), t = k * (1 - o), r = min(1, max(0, (u - 0.16) / 0.64)), m = (a, b, c) => a * (1 - k) + b * t + c * o * k;
    return { roll: r < 1 ? r : 0, tuck: t, hip: [0, m(1, -4, 0), m(-3.4, -8.4, -4)], lean: m(0.95, 0.8, 0.6), nod: m(-0.6, 0.9, -0.4), stretch: m(1.4, -5.4, 0), footL: [-2.4, m(-10, -0.4, -8), m(2.4, 0.6, 2)], footR: [2.6, m(4.4, 0.8, 7), 0], toeL: m(-2, 0.4, -1.4), handL: [m(-6, -4.4, -6.6), m(9, 5, -5), m(17, 4, 15)], handR: [m(6, 4.4, 6.6), m(10, 5, 6), m(13, 4, 15)], twist: 0.4 * (1 - k) - 0.3 * o, flare: m(1.4, 0, 1), lift: u < 0.3 ? 3 * sin(u / 0.3 * Math.PI) : 0, eyes: 0.6 };
  }],
  // Through a vent. All three are one body at full stretch, turned as a whole about its middle: head first into the hole;
  // flat on the tin, seen from above, one arm hauling while the other reaches; and up out of it, over the rim, into a crouch.
  dive: [14, 0.3, (u) => { const c = seg(u, 0, 0.1) * (1 - seg(u, 0.16, 0.34)), o = seg(u, 0.16, 0.42), up = seg(u, 0.3, 0.7); return { roll: 0.46 * seg(u, 0.2, 0.8), pivot: 16, hip: [0, -2 * c, -5.5 * c], lean: 0.62 * c + 0.22 * o * (1 - up), nod: 0.5 * c - 0.5 * o * (1 - up), handL: [-5, 6 * c + 5 * o * (1 - up), 12 - 6 * c + 22 * o], handR: [5, 6 * c + 5 * o * (1 - up), 12 - 6 * c + 22 * o], footL: [-2.4, -5 * o * (1 - up), 0], footR: [2.4, 3 * c + 4 * o * (1 - up), 5 * o * (1 - up)], toeL: -2.4 * o, toeR: -2.4 * o, flare: 0.9 * o * (1 - 0.6 * up), eyes: 0.6 }; }],
  crawl: [16, 0.8, (u) => {
    const arm = (v) => { v -= floor(v); const a = seg(v, 0, 0.2), b = seg(v, 0.42, 0.94); return [4 * (a - b), 3 - 4 * pulse(v, 0.4, 0.5, 0.8, 0.96), 36 - 17 * (a - b)]; }, leg = (v) => { v -= floor(v); return 7 * (1 - seg(v, 0, 0.2) + seg(v, 0.55, 0.96)); }, l = arm(u), r = arm(u + 0.5), a = sin(u * TAU + 0.6), b = sin(u * 2 * TAU + 0.6);
    return { roll: 0.23, pivot: 16, lift: 3 + b * 0.5, eye: [0.85, 0.53, 0.85], hip: [a * 1.5, 0, 0], twist: a * 0.32, side: -a * 0.09, yaw: -a * 0.3, nod: -1.2 + b * 0.16, handL: [-5 - l[0], l[1], l[2]], handR: [5 + r[0], r[1], r[2]], footL: [-3.4, 0, leg(u + 0.5)], footR: [3.4, 0, leg(u)], toeL: -2.6, toeR: -2.6, sway: -a * 1.4, flare: 0.3 };
  }],
  climb: [14, 0.25, (u) => { const o = seg(u, 0.24, 0.5), k = pulse(u, 0.34, 0.54, 0.74, 1), s = seg(u, 0.74, 1); return { hip: [0, -1.5 * k, -7 * k], lean: 0.6 * k, nod: -0.5 * (1 - o) + 0.35 * k, handL: [-5 - 3 * o, 1 + 5 * k, 35 - 23 * o - 5 * k], handR: [5 + 3 * o, 1 + 5 * k, 35 - 23 * o - 5 * k], footL: [-2.6 - k, 1.5 * k, 0], footR: [2.6 + k, 2.4 * k, 0], toeL: -2.4 * (1 - o), toeR: -2.4 * (1 - o), flare: 0.9 * o * (1 - s), eyes: 0.8 }; }],
  hide: [12, 3.6, (u) => { const b = sin(u * TAU); return { hip: [0, -1.5, -7.4], lean: 0.42, nod: 0.12, footL: [-3.6, 1.8, 0], footR: [3.6, 2.6, 0], handL: [-3, 7, 7.6 + b * 0.3], handR: [3, 7.4, 8.4 + b * 0.3], breathe: b * 0.7, eyes: blinkAt(u, 0.6), yaw: sin(u * TAU) * 0.35, sway: 0.2 }; }],
  peek: [8, 2.4, (u) => { const b = sin(u * TAU); return { hip: [1.6, 0, -2.6], side: 0.3, lean: 0.16, tilt: 0.55, yaw: -0.12, footL: [-2.4, -1, 0], footR: [4.4, 2, 0], handL: [-5.4, 5.6, 17], handR: [8.6, 2, 11], breathe: b * 0.5, eyes: 1.6 }; }],
  interact: [6, 0.5, (u) => { const k = sin(u * Math.PI); return { lean: 0.12 + k * 0.08, handR: [3.6, 8 + k * 2, 17], handL: [-7.8, 1.4, 12], nod: 0.2, footR: [3, 2, 0] }; }],
  hack: [8, 0.56, (u) => { const w = sin(u * TAU * 2); return { hip: [0, 0, -2.4], lean: 0.18, nod: 0.55, handL: [-3.2, 7.4, 16], handR: [2.6, 8.6, 17.2 + w * 0.9], footL: [-3.6, -1, 0], footR: [3.6, 1.6, 0], item: 'pad', eyes: u > 0.86 ? 0.5 : 1, breathe: w * 0.15 }; }],
  carry: [8, 0.72, (u) => { const g = gait(u, { A: 5.2, lift: 3, stance: 0.6, bob: 1.2, base: -0.8 }); return { ...g, lean: -0.03, handL: [-3.4, 7, 15], handR: [3.4, 7, 15], item: 'loot', flare: 0.15, sway: sin(u * TAU) * 0.6 }; }],
  throw: [8, 0.42, (u) => { const w = seg(u, 0, 0.35), r = seg(u, 0.38, 0.6); return { twist: 0.75 * w - 1.35 * r, lean: -0.14 * w + 0.4 * r, handR: [8 + 1 * w - 4 * r, -5 * w + 14 * r, 12 + 13 * w - 7 * r], handL: [-7, 6 * w - 7 * r, 17 - 3 * r], footL: [-3, 4.4 * r, 0], footR: [3, -2.6 * w, 0], flare: 0.5 * r, eyes: 0.9 }; }],
  sit: [12, 3.6, (u) => { const b = sin(u * TAU); return { ...SEAT, breathe: b * 0.7, handL: [-3.6, 6, 11.4], handR: [3.6, 6, 11.4], yaw: pulse(u, 0.3, 0.38, 0.62, 0.7) * 0.6, eyes: blinkAt(u, 0.2) }; }],
  type: [8, 0.8, (u) => { const a = sin(u * TAU * 2), b = sin(u * TAU * 3 + 1); return { ...SEAT, lean: 0.14, nod: 0.12, handL: [-3.6, 9.4 + a * 0.5, 14.4 + max(0, a)], handR: [3.6, 9.4 + b * 0.5, 14.4 + max(0, b)], yaw: u > 0.7 ? 0.2 : 0 }; }],
  work: [8, 0.8, (u) => { const a = sin(u * TAU * 2), b = sin(u * TAU * 3 + 1); return { lean: 0.16, nod: 0.3, handL: [-4, 8.6 + a * 0.6, 16.4 + max(0, a)], handR: [4, 8.6 + b * 0.6, 16.4 + max(0, b)], footL: [-3.2, -0.6, 0], footR: [3.2, 1.4, 0], yaw: u > 0.7 ? 0.25 : 0 }; }], // the same at a counter, on their feet
  drink: [12, 3.2, (u) => { const k = pulse(u, 0.25, 0.42, 0.62, 0.78); return { handR: [6 - k * 4, 5 + k * 1, 14.4 + k * 9.4], handL: [-8, 0.8, 12], nod: -0.42 * k, item: 'mug', breathe: sin(u * TAU) * 0.4, eyes: k > 0.7 ? 0.1 : 1, side: -0.03 }; }],
  smoke: [12, 3.6, (u) => { const k = pulse(u, 0.15, 0.3, 0.45, 0.6); return { handR: [6.4 - k * 4.4, 4.4 + k * 1.6, 14 + k * 10], handL: [-5, -3.4, 12.6], nod: pulse(u, 0.55, 0.68, 0.85, 0.98) * -0.5, item: 'smoke', footR: [3.6, 1.6, 0], side: 0.05, breathe: k, eyes: k > 0.7 ? 0.4 : 1 }; }],
  chat: [12, 1.8, (u) => { const a = sin(u * TAU), b = max(0, sin(u * TAU * 2)); return { handR: [6.4 + a * 1.2, 5 + b * 1.6, 15.6 + b * 4], handL: [-6.6 + a, 4, 14 + max(0, -a) * 3], nod: b * 0.2, yaw: a * 0.16, side: a * 0.04, breathe: b * 0.4, hip: [a * 0.4, 0, 0] }; }],
  yawn: [12, 2.4, (u) => { const k = pulse(u, 0.1, 0.35, 0.65, 0.9); return { handR: [8 - k * 5, 0.6 + k * 5, 12 + k * 13.6], handL: [-8 - k * 2.5, 0.6 - k, 12 + k * 11], nod: -0.7 * k, breathe: k * 2, eyes: k > 0.3 ? 0.1 : 1, lean: -0.08 * k, stretch: k }; }],
  phone: [12, 3, (u) => { const a = sin(u * TAU); return { handR: [4.6, 3, 24.4], handL: [-5 + a, 3, 14 + max(0, a) * 4], item: 'phone', tilt: 0.24, yaw: a * 0.3, hip: [a * 0.7, 0, 0], side: 0.03, breathe: a * 0.3, footL: [-3.4, a > 0 ? 1 : 0, 0] }; }],
  inspect: [10, 2, (u) => { const a = sin(u * TAU); return { hip: [0, -0.6, -2.2], lean: 0.42, nod: 0.3, yaw: a * 0.4, handL: [-3.4, 5, 10], handR: [4 + a, 9, 15 + a], footL: [-3, -1.6, 0], footR: [3, 2, 0] }; }],
  look: [16, 2.6, (u) => { const y = pulse(u, 0.04, 0.14, 0.4, 0.55) - pulse(u, 0.45, 0.6, 0.86, 0.98); return { yaw: y * 1.1, twist: y * 0.24, handL: [-8.4, 1.6, 13.4], handR: [7.4, 4.6, 15.4], lean: 0.04, breathe: sin(u * TAU * 2) * 0.4, eyes: 1 }; }],
  startle: [8, 0.5, (u) => { const k = 1 - seg(u, 0.35, 1), j = sin(min(1, u * 2.4) * Math.PI); return { lift: j * 4.5, handL: [-9.6, 2.4, 14 + k * 7.6], handR: [9.6, 2.4, 14 + k * 7.6], footL: [-4, -0.6, j], footR: [4, 0.6, j], lean: -0.2 * k, eyes: 2, stretch: k * 1.4, brow: 1, flare: j * 0.5 }; }],
  point: [6, 0.8, (u) => { const w = sin(u * TAU) * 0.6; return { handR: [4.4, 12.6, 21 + w], handL: [-8.4, 0.4, 12.6], lean: 0.18, twist: -0.4, footR: [3.4, 3.2, 0], footL: [-3.4, -2.6, 0], brow: -1, item: 'reach' }; }],
  radio: [10, 1.6, (u) => { const a = sin(u * TAU * 2); return { handR: [4, 5.6, 21.4], handL: [-8, 0.8, 12], item: 'radio', nod: 0.12 + a * 0.08, tilt: 0.16, breathe: a * 0.3 }; }],
  windup: [6, 0.4, (u) => { const k = seg(u, 0, 0.7), q = u > 0.7 ? sin(u * 60) * 0.3 : 0; return { twist: 0.7 * k + q * 0.1, lean: -0.1 * k, hip: [0, -1 * k, -1.8 * k], handR: [9.4 + q, -4.6 * k, 14 + 11.4 * k], handL: [-5, 7 * k, 17], footL: [-3.4, 4 * k, 0], footR: [3.6, -3.6 * k, 0], item: 'baton', aim: [0.2, -0.6 * k + 0.3, 0.8], brow: -1 }; }],
  stalk: [24, 1, (u) => { const f = Math.round(u * 24), g = gait(floor(f / 6) / 4, { A: 5.6, lift: 3.6, stance: 0.55, bob: 1.2, base: -1.4 }), q = POSE.windup[2]((f % 6) / 6); return { ...q, footL: g.footL, footR: g.footR, toeL: g.toeL, toeR: g.toeR, hip: g.hip, lean: q.lean + 0.12 }; }], // the same with the feet still coming on: six pictures of the arm by four of the legs
  strike: [6, 0.28, (u) => { const k = seg(u, 0, 0.4), o = seg(u, 0.55, 1); return { twist: 0.7 - 1.7 * k + 0.6 * o, lean: 0.46 * k - 0.2 * o, hip: [0, 3.4 * k, -2.6 * k], handR: [9 - 9 * k, -4 + 15 * k - 3 * o, 25 - 11 * k], handL: [-7.6, 2 - 4 * k, 14], footL: [-3.4, -4 * k, 0], footR: [3.6, 6.4 * k, 0], item: 'baton', aim: [-0.75 * k + 0.2, 0.75, 0.6 - 0.95 * k], brow: -1, flare: k }; }],
  // Four more for the ways a blow can come: crouched like a spring, the thrust with the whole body, a steady aim, and the kick of a shot.
  coil: [6, 0.5, (u) => { const k = seg(u, 0, 0.6), q = u > 0.7 ? sin(u * 60) * 0.35 : 0; return { twist: 0.55 * k, lean: 0.42 * k, nod: -0.34 * k, hip: [q, -3.6 * k, -6.4 * k], handR: [8.4, 1 - 7.4 * k, 12.4 + 2 * k], handL: [-5, 3 + 6.6 * k, 13 + 4.4 * k], footL: [-3.8, 6 * k, 0], footR: [4, -6.4 * k, 0], toeR: -1.4 * k, item: 'baton', aim: [-0.12, 0.98, 0.14], brow: -1 }; }],
  lunge: [6, 0.3, (u) => { const k = seg(u, 0, 0.35), o = seg(u, 0.7, 1); return { twist: 0.5 - 1.2 * k, lean: 0.75 * k - 0.3 * o, nod: -0.3 * k, hip: [0, 6 * k, -4.4 * k + 1.4 * o], handR: [7 - 4.4 * k, -3 + 17.4 * k - 2 * o, 22 - 5 * k], handL: [-8, -3 - 4 * k, 16 + 3 * k], footL: [-3.2, -9.4 * k, 1.2 * k], footR: [3.4, 10 * k, 0], toeL: -1.6 * k, item: 'baton', aim: [-0.1, 0.98, 0.06], brow: -1, flare: 1.2 * k }; }],
  aim: [6, 0.5, (u) => { const k = seg(u, 0, 0.5), q = u > 0.8 ? sin(u * 70) * 0.2 : 0; return { twist: -0.5 * k, lean: 0.1 * k, handR: [4 + q, 4 + 9 * k, 14 + 8.6 * k], handL: [-4.4 + 5 * k, 4 + 4.6 * k, 14 + 6.4 * k], footL: [-3.6, 3.4 * k, 0], footR: [3.8, -3 * k, 0], hip: [0, -0.4, -1.2 * k], item: 'launcher', tilt: 0.12 * k, eyes: 0.6, brow: -1 }; }],
  shoot: [6, 0.3, (u) => { const k = 1 - seg(u, 0.1, 0.8); return { twist: -0.5 + 0.3 * k, lean: 0.1 - 0.22 * k, handR: [4, 13 - 4.6 * k, 22.6 + 4.6 * k], handL: [0.6, 8.6 - 3 * k, 20.4 + 2 * k], footL: [-3.6, 3.4, 0], footR: [3.8, -3, 0], hip: [0, -0.4 - 1.6 * k, -1.2], item: 'launcher', eyes: 0.6 + 0.6 * k, brow: -1 }; }],
  // The runner's own three: both palms with the whole body behind them, a wide flat sweep that carries the shoulders round, and (above) the shot. And how a guard takes one on the arm.
  shove: [8, 0.28, (u) => { const k = seg(u, 0, 0.2), t = seg(u, 0.18, 0.4), o = seg(u, 0.58, 1); return { lean: -0.16 * k + 0.56 * t - 0.26 * o, nod: -0.2 * t, twist: 0.2 * k - 0.3 * t + 0.1 * o, hip: [0, -1.6 * k + 6 * t - 3 * o, -1.4 * k - 2 * t + 2 * o], handL: [-4.6 + 1.4 * t, 2 * k + 18 * t - 15 * o, 14 + 6 * k - 1 * t - 6 * o], handR: [4.6 - 1.2 * t, 2 * k + 19.4 * t - 16 * o, 14 + 6 * k - 1.6 * t - 6 * o], footL: [-3.2, 3 * k - 11 * t + 7 * o, 1.4 * t * (1 - o)], footR: [3.4, -2 * k + 10 * t - 6 * o, 0], toeL: -1.6 * t * (1 - o), stretch: 1.2 * t * (1 - o), flare: 1.1 * t, eyes: 0.8, brow: -1 }; }],
  swing: [9, 0.37, (u) => { const k = seg(u, 0, 0.24), t = seg(u, 0.22, 0.5), o = seg(u, 0.62, 1), m = (a, b, c) => (a * k + (b - a) * t) * (1 - o) + c * o; return { twist: m(0.95, -1.15, 0), lean: m(0.05, 0.42, 0.1), nod: -0.2 * t, hip: [m(1.2, -1, 0), m(-1.6, 4, 0), m(-1.6, -2.6, -0.4)], handR: [9 + m(1, -10, 0), m(-7, 11, 1), 13 + m(6, 3, 0)], handL: [-7 + m(3, -1.4, 0), m(6, -5, 1), 13 + m(3, 1, 0)], footL: [-3.4, m(4.6, -7, 0), 0], footR: [3.6, m(-4.6, 7.6, 0), 0], toeL: -1.2 * t * (1 - o), item: 'baton', aim: [m(0.95, -0.72, 0.1), m(-0.3, 0.68, 0.5), m(0.34, 0.1, 0.8)], flare: 1.2 * t, eyes: 0.8, brow: -1 }; }],
  block: [6, 0.34, (u) => { const j = 1 - seg(u, 0, 0.5), k = 1 - seg(u, 0.6, 1); return { lean: -0.2 * j + 0.1, twist: -0.3 * k, nod: 0.1, hip: [0, -3 * j, -2.6 * k], handR: [8 - 8.6 * k, 1 + 8 * k - 3 * j, 13 + 9.4 * k], handL: [-7 + 1.6 * k, 1 + 6 * k - 2 * j, 13 + 5 * k], footL: [-3.8, 3.4, 0], footR: [4, -5.4 - 2 * j, 0], item: 'baton', aim: [-0.9 * k, 0.2, 0.5], eyes: 0.6, brow: -1 }; }],
  stunned: [10, 1.2, (u) => { const a = sin(u * TAU), b = cos(u * TAU); return { hip: [a * 1.6, b * 0.6, -3], side: a * 0.1, lean: 0.12, nod: 0.5, tilt: a * 0.4, handL: [-8 + a, 3, 9.4], handR: [8 + a, 3, 9.4], footL: [-4, 0, 0], footR: [4, 0.8, 0], eyes: 0.1 }; }],
  // A miss, or a push: pitched past the front foot, arms going round; then down low on one hand, looking back; and off the floor again by way of a knee.
  stumble: [8, 0.32, (u) => { const w = u * TAU * 1.25, s = sin(u * TAU * 1.5), k = 1 - seg(u, 0.7, 1) * 0.5; return { hip: [s * 1.2, 1.6 * k, -2.4 - u], lean: 0.66 * k, side: s * 0.12, nod: -0.4, twist: -0.5 + 0.5 * u, footL: [-3.4, 8 * sin(w + 0.4), max(0, 4 * cos(w))], footR: [3.6, -8 * sin(w + 0.4), max(0, -4 * cos(w))], toeR: -1, handL: [-10.4, 5 * cos(w), 19 + 6 * sin(w)], handR: [10.4, -5 * cos(w), 19 - 6 * sin(w)], flare: 1.1 * k, eyes: 1.8, brow: 1 }; }],
  brace: [8, 0.5, (u) => { const k = seg(u, 0, 0.6), b = sin(u * TAU); return { hip: [0, -1.4, -6.4 + 2.2 * k], lean: 0.62 - 0.2 * k, nod: -0.5, twist: -0.34 * (1 - k), footL: [-5, 6.4, 0], footR: [5, -7, 0], toeR: -1.8, handL: [-6.4, 8.6 - k, 3.4 + 6 * k], handR: [9.8, -4 + 3 * k, 15], breathe: b * 1.4, flare: 0.3, eyes: 0.8, brow: -1 }; }],
  rise: [10, 0.7, (u) => { const k = seg(u, 0, 0.42), o = seg(u, 0.5, 1), m = (a, b, c) => (a * (1 - k) + b * k) * (1 - o) + c * o; return { tip: k < 1 ? 1 - k : 0, hip: [0, m(0, -4, 0), m(0, -10.4, -0.6)], lean: m(0, 0.3, 0.1), nod: m(0, 0.4, 0.2), tilt: m(0.5, 0.1, 0), yaw: m(0.5, 0.2, 0), footL: [m(-4.6, -4.4, -3), m(0.4, 8, 0.6), 0], footR: [m(5.8, 4, 3.2), m(1.4, -4 * o + 9 * (1 - o), -1), 0], handL: [m(-12.4, -8.6, -8), m(0.6, -5, 2), m(19, 2, 12)], handR: [m(10.4, 5, 7), m(-1, 7, 3), m(5.4, 9, 12)], eyes: 0.1 + u, brow: -1 }; }],
  // Out cold: flat on the back, limbs where they fell, only the chest moving. Before it the fall, after it a sore head.
  down: [6, 2.4, (u) => ({ ...FLAT, breathe: sin(u * TAU) * 0.6 })],
  fall: [7, 0.42, (u) => { const k = u * u, b = u > 0.7 ? sin((u - 0.7) / 0.3 * Math.PI) : 0, m = (a, c) => a + (c - a) * k; return { tip: min(1, u * u * 2) - b * 0.05, hip: [0, 0, -3 * sin(u * Math.PI)], handL: [m(-8, FLAT.handL[0]), -5 * sin(u * Math.PI), m(20, FLAT.handL[2])], handR: [m(8, FLAT.handR[0]), -3 * sin(u * Math.PI), m(22, FLAT.handR[2])], footL: [m(-3, FLAT.footL[0]), 2 * b, 0], footR: [m(3, FLAT.footR[0]), 3 * b, 2 * k], nod: -0.4 * (1 - k), tilt: 0.5 * k, yaw: 0.5 * k, eyes: 0.1 }; }],
  daze: [10, 1.8, (u) => { const a = sin(u * TAU); return { hip: [0, -4, -10.6], lean: 0.2 + a * 0.03, footL: [-4.6, 9, 0], footR: [4.2, 11, 0], handL: [-8, -6, 2], handR: [3.4, 4, 22.6 - 10.6 * 0.2], nod: 0.3 + a * 0.08, tilt: 0.3 + a * 0.12, yaw: a * 0.2, eyes: 0.3 }; }],
  // Hauling somebody off: bent over them, hands under their arms, stepping backwards.
  haul: [8, 0.9, (u) => { const g = gait(1 - u, { A: 4.6, lift: 2.6, stance: 0.62, bob: 1.4, w: 3.4, base: -3.4 }), a = cos(u * TAU), t = max(0, sin(u * 2 * TAU)); return { ...g, hip: [g.hip[0], -4.4, g.hip[2]], lean: 0.62 - t * 0.12, nod: -0.16, handL: [-4.4, 9.4 - t, 6.6 + t], handR: [4.4, 9.4 - t, 6.6 + t], sway: a * 0.7, flare: 0.2 + t * 0.2 }; }],
  // Hiding in a corner, knees up and arms over the head, shaking; and the dog's nap, whose shape is in beasts.js.
  cower: [10, 1.5, (u) => { const q = sin(u * TAU * 5) * 0.4, k = pulse(u, 0.5, 0.58, 0.8, 0.88); return { hip: [q, -3, -9.2], lean: 0.5 - k * 0.14, nod: 0.5 - k * 0.5, footL: [-3.4, 3.4, 0], footR: [3.4, 4, 0], handL: [-4.6 + q, 6, 20.6 - k * 2], handR: [4.6 + q, 5.4, 21.4 - k * 5], yaw: k * 0.3, eyes: 0.1 + k * 1.7, brow: 1, breathe: q }; }],
  nap: [12, 3.4, () => ({})],
  caught: [10, 1.4, (u) => { const a = sin(u * TAU); return { hip: [0, -2.6, -6.4], footL: [-3.4, -5.4, 0.6], footR: [3.4, -5.4, 0.6], toeL: -2, toeR: -2, lean: 0.12, nod: 0.55, handL: [-8.6, 1.4, 21 + a * 0.4], handR: [8.6, 1.4, 21 - a * 0.4], breathe: a * 0.6, eyes: 0.4, knees: 1 }; }],
  cheer: [8, 0.72, (u) => { const j = max(0, sin(u * TAU)), k = max(0, -sin(u * TAU)); return { lift: j * 6, hip: [0, 0, -2.6 * k], handL: [-8.4 - k, 1.6, 25 + j * 4 - k * 5], handR: [8.4 + k, 1.6, 27 + j * 4 - k * 5], footL: [-3 - j, -2.6 * j, j * 1.4], footR: [3 + j, 1, 0], eyes: 1.5, flare: k * 0.8, stretch: j, nod: -0.2 }; }],
};
const FLAT = { tip: 1, handL: [-12.4, 0.6, 19], handR: [10.4, -1, 5.4], footL: [-4.6, 0.4, 0], footR: [5.8, 1.4, 1.4], toeL: -1, toeR: -1.4, tilt: 0.5, yaw: 0.5, eyes: 0.1 };
const SEAT = { hip: [0, -2.6, -5.4], lean: 0.02, footL: [-3, 5, 0], footR: [3, 5.6, 0] };
// How the body carries a mood; laid over any pose.
export const BEARING = {
  calm: null,
  tense: (p, u) => ({ ...p, hip: [p.hip?.[0] || 0, p.hip?.[1] || 0, (p.hip?.[2] || 0) - 1], lean: (p.lean || 0) + 0.1, brow: -1, breathe: (p.breathe || 0) + 0.5 * sin(u * TAU * 2) }),
  tired: (p) => ({ ...p, nod: (p.nod || 0) + 0.36, lean: (p.lean || 0) + 0.1, eyes: min(p.eyes ?? 1, 0.5), hip: [p.hip?.[0] || 0, p.hip?.[1] || 0, (p.hip?.[2] || 0) - 0.8] }),
  scared: (p, u) => ({ ...p, hip: [(p.hip?.[0] || 0) + sin(u * TAU * 6) * 0.5, p.hip?.[1] || 0, (p.hip?.[2] || 0) - 2.4], handL: [-3.6, 6, 20], handR: [3.6, 6, 20], eyes: 2, brow: 1, nod: -0.1 }),
};
export const bearingOf = (mood) => (mood === 'tired' ? 'tired' : mood === 'scared' ? 'scared' : mood === 'wary' || mood === 'alarmed' || mood === 'hunting' ? 'tense' : 'calm');

// Poses are written for the runner's height; other builds scale them.
export function poseAt(name, frame, build, bearing = 'calm') {
  const [n, , f] = POSE[name] || POSE.idle, u = (frame % n) / n; let p = f(u);
  const over = BEARING[bearing]; if (over) p = over(p, u);
  const k = (build.legs + build.torso) / 25, w = build.shoulder / 5.2, out = { ...p };
  for (const h of ['handL', 'handR']) if (p[h]) out[h] = [p[h][0] * (abs(p[h][0]) > 5 ? w : 1), p[h][1] * k, p[h][2] * k];
  if (p.hip) out.hip = [p.hip[0], p.hip[1], p.hip[2] * (build.legs / 13)];
  if (build.stance) for (const h of ['footL', 'footR']) { const q = p[h] || [h === 'footL' ? -3 : 3, 0, 0]; out[h] = [q[0] * build.stance, q[1], q[2]]; }
  return out;
}
