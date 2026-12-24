// The two that are not people: the night dog and the house drone.
import { hex } from './color.js';
import { POSE, STRIDE } from './poses.js';

const TAU = Math.PI * 2, { sin, cos, abs } = Math, ink = hex('#120c20'), gold = hex('#ffd66b');
const COATS = [['1c1018 4a2a2a 8c5238 cc8a54 f6cc94', '0c0814 1e1626 382a40 5c4a62 9486a0'], ['20202e 4c5066 8c92ac c8cede f6f8ff', '12141e 2a2e40 4a5068 747c98 b4bcd4'], ['2a1410 6e3a1c b86c2c eaa850 ffdf9c', '3c2018 7a4a2c c08a54 ecc490 fff0d0']];
const FUR = '10143a 24357c 3f62bd 7ea6f0 dcecff';
// What a dog's body does in each pose: haunch and chest height, head, tail, jaw.
const DOG = {
  idle: (u) => ({ head: 0.8 * sin(u * TAU), yaw: sin(u * TAU) > 0.6 ? 0.5 : 0, tail: 0.3 * sin(u * TAU * 2), pant: 1 }), look: (u) => ({ head: 1.4, yaw: sin(u * TAU) * 0.9, ears: 1.4, tail: 0 }),
  sit: (u) => ({ rump: -5.4, seat: 1, head: 1.6 + sin(u * TAU) * 0.4, tail: 0.6 * sin(u * TAU * 3), pant: 1 }), inspect: (u) => ({ chest: -1.6, head: -9, reach: 2, yaw: sin(u * TAU) * 0.5, tail: 0.5 * sin(u * TAU * 2), nose: 1 }),
  startle: () => ({ chest: -1, rump: 1, head: 2, ears: 1.8, back: 1.5 }), windup: () => ({ chest: -3.4, rump: 1.6, head: -3.4, ears: -1, back: 2, jaw: 1, tail: 0.1 }), strike: (u) => ({ chest: 3.4, rump: -0.4, lift: 3 * sin(u * Math.PI), head: 1.4, reach: 3, jaw: 2, leap: 1 }),
  point: () => ({ head: 1, reach: 1, jaw: 1, ears: 1, tail: 0.2 }), yawn: (u) => ({ chest: -3.6 * sin(u * Math.PI), head: 1, jaw: 2 * sin(u * Math.PI) }), stumble: (u) => ({ chest: -5.4 + 3 * u, rump: 1.4, head: -3.4, reach: 1.6, yaw: 0.5 * sin(u * TAU), ears: 1.4, leap: 1 - u }), brace: (u) => ({ chest: -2.4, rump: -0.6, head: -1.4, ears: -1, jaw: 1, tail: 0.1, back: 1, yaw: 0.3 * sin(u * TAU) }), rise: (u) => ({ rump: -7.6 + 7.6 * u, chest: -8 + 8 * u, head: -9.4 + 9.4 * u, reach: 1.6 * (1 - u), ears: -1, shut: u < 0.3 }), stunned: (u) => ({ rump: -5.4, seat: 1, head: -1, yaw: sin(u * TAU) * 0.6, ears: -1, dizzy: 1 }), down: () => ({ rump: -7.6, chest: -8, head: -9.4, reach: 1.6, ears: -1, flat: 1, shut: 1 }),
};
// Asleep: nose to tail in a ring on the floor, the back rising and falling, one ear twitching now and then.
function ring(st, d, u) {
  const [c, k] = d.coat, b = sin(u * TAU) * 0.5, g = st.group(), on = (deg, r, z) => [cos(deg * TAU / 360) * r, sin(deg * TAU / 360) * r, z];
  const S = [[-118, 5.6, 4.2, 4.4], [-62, 5.6, 4.7 + b, 4.8], [-6, 5.4, 4.9 + b, 4.9], [48, 5.6, 4.6 + b * 0.6, 4.6], [92, 6, 4, 3.8]].map(([a, r, z, w]) => [on(a, r, z), w]);
  for (let i = 1; i < 5; i++) st.limb(S[i - 1][0], S[i][0], S[i - 1][1], S[i][1], c, g); for (let i = 1; i < 4; i++) st.limb([S[i - 1][0][0] * 1.06, S[i - 1][0][1] * 1.06, S[i - 1][0][2] + 2.7], [S[i][0][0] * 1.06, S[i][0][1] * 1.06, S[i][0][2] + 2.7], 3, 3, i === 3 ? FUR : k, g, 0.05);
  st.limb(on(74, 8.6, 1.3), on(118, 9.6, 1.2), 1.5, 1.3, c); st.limb(on(-126, 7.4, 2), on(-162, 7.6, 1.8), 1.7, 1.5, k); st.limb(on(-162, 7.6, 1.8), on(-196, 6.6, 1.8), 1.5, 0.9, c);
  const H = on(140, 7.6, 5.4 + b * 0.3), y = -2.7, cy = cos(y), sy = sin(y), at = (s, f, z) => [H[0] + s * cy + f * sy, H[1] + f * cy - s * sy, H[2] + z], hg = st.group(); st.ball(H, 4.7, c, hg, 0.05); st.limb(at(0, 2.6, -1.2), at(0, 7, -2.2), 2.6, 1.8, c, hg, 0.15); st.dot(at(0, 8.5, -1.4), [sy, cy, 0.3], ink, 2, 2, 3.2);
  for (const s of [-1, 1]) { st.limb(at(s * 2.8, -0.8, 2.4), at(s * 5, -2, u > 0.7 && u < 0.78 && s > 0 ? 6.4 : 3.4), 2.1, 0.9, k); st.dot(at(s * 2.3, 4, 0.9), [s * 0.5 + sy, cy, 0.5], ink, 2, 1, 3); }
  st.anchor('head', [H[0], H[1], H[2] + 7]); st.anchor('neck', S[4][0]);
}
function dog(st, d, pose, frame) {
  const [n] = POSE[pose] || POSE.idle, u = (frame % n) / n; if (pose === 'nap') return ring(st, d, u); const going = pose in STRIDE, fast = pose === 'run' || pose === 'dash', q = going ? (fast ? { chest: 1.6 * sin(u * TAU), rump: -1.6 * sin(u * TAU), head: 1.2 * sin(u * TAU + 0.6), reach: 1.6, ears: -1, back: 0, tail: 0.1 } : { head: 0.7 * sin(u * TAU * 2), tail: 0.35 * sin(u * TAU * 2) }) : (DOG[pose] || DOG.idle)(u);
  const [c, k] = d.coat, chest = 12.4 + (q.chest || 0), rump = 11.8 + (q.rump || 0), g = st.group(); st.lift = q.lift || 0;
  const A = [0, 6 + (q.leap || 0) * 2, chest], B = [0, -7, rump], seat = q.seat, flat = q.flat;
  // four legs: a walk crosses them, a run gathers and stretches
  const leg = (s, at, z, ph, hind) => { const A0 = fast ? 9 : 4.6, w = u + ph, x = w - Math.floor(w), st0 = fast ? 0.4 : 0.6; let f = 0, l = 0; if (going) { if (x < st0) f = A0 * (1 - (2 * x) / st0); else { const t = (x - st0) / (1 - st0); f = A0 * (2 * t - 1); l = sin(t * Math.PI) * (fast ? 4.5 : 2.4); } } if (q.leap) f = hind ? -6 : 6, l = 3;
    const foot = seat && hind ? [s * 4, at + 5, 0] : flat ? [s * 5, at + (hind ? -4 : 6), 0] : [s * 2.6, at + f, l], hip = [s * 2.8, at, z - 1.5], knee = [s * 3.1, (hip[1] + foot[1]) / 2 + (hind ? 2.2 : -1.2), (hip[2] + foot[2]) / 2 + 0.6], h = st.group(); st.limb(hip, knee, hind ? 3 : 2.3, 1.6, c, h, -0.05); st.limb(knee, [foot[0], foot[1], foot[2] + 1], 1.5, 1.2, c, h); st.limb([foot[0], foot[1], foot[2] + 0.9], [foot[0], foot[1] + 1.8, foot[2] + 0.8], 1.3, 1.2, k, h); };
  const P = fast ? [0, 0.12, 0.5, 0.62] : [0, 0.5, 0.75, 0.25]; leg(-1, A[1] - 1, chest, P[0]); leg(1, A[1] - 1, chest, P[1]); leg(-1, B[1], rump, P[2], 1); leg(1, B[1], rump, P[3], 1);
  const m = [0, 0, (chest + rump) / 2 + (q.back || 0) - 0.4]; st.limb(A, m, 5, 4.2, c, g); st.limb(m, B, 4.2, 4.3, c, g); st.limb([0, 3, chest + 2.6], [0, -6, rump + 2.2], 3.4, 2.8, k, g, 0.05); // a darker saddle
  st.loft([[0, 4.4, chest - 5.4, 0.5, 2.2], [0, 4.2, chest - 4, 4, 2.2], [0, 4, chest, 5.5, 2.3], [0, 3.8, chest + 4, 3.6, 2.2], [0, 3.8, chest + 5.3, 0.6, 2]], FUR, {}); st.dot([0, 3.8, chest + 5.6], [0, 0, 1], gold, 2, 1, 3);
  // tail, neck and head
  const wag = (q.tail || 0) * 7, T = [B[0], B[1] - 3.6, rump + 2]; st.limb(T, [wag * 0.6, T[1] - 4, flat ? 2 : fast ? T[2] + 1 : T[2] + 4.4], 1.7, 1.4, c); st.limb([wag * 0.6, T[1] - 4, flat ? 2 : fast ? T[2] + 1 : T[2] + 4.4], [wag, T[1] - 5.4, flat ? 1.6 : fast ? T[2] : T[2] + 8.4], 1.5, 0.8, k);
  const H = [0, A[1] + 5.4 + (q.reach || 0), chest + 7 + (q.head || 0)], y = q.yaw || 0, cy = cos(y), sy = sin(y), at = (s, f, z) => [H[0] + s * cy + f * sy, H[1] + f * cy - s * sy, H[2] + z], hg = st.group(); st.limb([0, A[1] + 1.6, chest + 1.4], at(0, -1.6, -1), 3.8, 3.2, c, g, 0.05); st.ball(H, 4.6, c, hg, 0.05); st.limb(at(0, 2.6, -1.2), at(0, 7, -1.8), 2.5, 1.7, c, hg, 0.15); if (q.jaw) st.limb(at(0, 2.6, -2.8), at(0, 6, -3 - q.jaw), 1.4, 1, '3c0818 8c1430 e85068 ffa0a0 fff0e8');
  if (q.pant && u > 0.3) st.dot(at(0, 6.6, -3.8), [0, 1, 0], hex('#f27a8c'), 2, 2, 3); st.dot(at(0, 8.4, -1), [sy, cy, 0.3], ink, 2, 2, 3.2); const e = q.ears ?? 0;
  for (const s of [-1, 1]) { st.limb(at(s * 2.8, -0.6, 2.8), at(s * (e < 0 ? 4.4 : 4), e < 0 ? -4 : -0.6, e < 0 ? 3 : 5 + e * 0.7), 2, 0.9, k); if (!q.shut) { st.dot(at(s * 2, 4, 0.8), [s * 0.4 + sy, cy, 0.1], ink, 1, 2, 3); st.dot(at(s * 2, 4, 1.4), [s * 0.4 + sy, cy, 0.1], hex(q.jaw ? '#ff6a5a' : '#ffe6b0'), 1, 1, 3.1); } }
  st.anchor('head', [H[0], H[1], H[2] + 8]); st.anchor('neck', [0, A[1], chest + 4]);
}
const BLADE = '3a4a80 6a80b8 a8bce8 dce8ff ffffff', SHELL = '141a3a 3a4a80 8296c8 d0dcf4 ffffff', DARK = '080a18 161a34 2c3460 5a68a0 a8b8e4';
function drone(st, d, pose, frame, mood) {
  const [n] = POSE[pose] || POSE.idle, u = (frame % n) / n, off = pose === 'down' || pose === 'stunned', tip = pose === 'run' ? 0.34 : pose === 'walk' ? 0.16 : pose === 'windup' ? -0.25 : 0, Z = off ? 5 : 27 + sin(u * TAU) * 1.2, V = (s, f, z) => [s, f * cos(tip) + z * sin(tip), Z + z - f * sin(tip)];
  for (const [s, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = s * 9, y = f * 8, a = off ? s : frame * 1.9 + s * f * 0.6 + f; st.limb(V(s * 3, f * 3, 0.6), V(x, y, 1.4), 1.2, 1, DARK); st.limb(V(x, y, 0.6), V(x, y, 3.4), 1.5, 1.1, SHELL); const g = st.group(); for (const k of [-1, 1]) st.limb(V(x, y, 4.4), V(x + cos(a) * 6 * k, y + sin(a) * 6 * k, 4.4), 0.9, 0.7, BLADE, g, 0.2); }
  st.loft([[...V(0, 0, 4), 0.5, 0.5], [...V(0, 0, 3.6), 3.6, 4], [...V(0, 0, 1.6), 5.4, 6], [...V(0, 0, -1), 5, 5.6], [...V(0, 0, -2.6), 2.6, 3], [...V(0, 0, -3), 0.5, 0.5]], SHELL, {});
  const eye = off ? '1a0c18 3a1c2c 5a2a3a 7a3a48 9a5a60' : mood === 'tense' ? '4a0c20 b01c38 ff5a5a ffb0a0 fff0e8' : '0c3050 1c80b0 5cf0ff b8fcff ffffff', g = st.ball(V(0, 5, 1.4), 3.3, DARK); st.ball(V(0, 6.6, 1.8), 2.4, eye, undefined, 0.3); st.limb(V(-1, -3.4, 4), V(1, -3.4, 4), 0.9, 0.9, frame % 8 < 4 && !off ? '4a0c20 b01c38 ff5a78 ffb0a0 fff0e8' : DARK, g); st.anchor('head', V(0, 0, 10)); st.anchor('neck', V(0, 3.4, -3.4));
}
const build = { legs: 13, torso: 12, shoulder: 5.2 };
export const BEASTS = { hound: (n) => ({ ...build, id: 'hound', shoulder: 7, coat: COATS[n % COATS.length], draw: dog }), drone: () => ({ ...build, id: 'drone', shoulder: 6, draw: drone }) };
