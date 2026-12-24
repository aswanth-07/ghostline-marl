// Who everyone is: proportions, clothes and faces. Shapes differ before colours
// do, so a shadow on a wall still says guard, dog or cleaner.
import { hex } from './color.js';

const skinTones = ['4a2420 8a4a38 d08a62 f2bd8c ffe6c4', '32181c 5e3230 94573e c4835a eebb8c', '4a2a2c 96584a e0a07c fbd3ac fff0d8', '2a1418 482628 724034 a0664c d09a74'];
const hairTones = ['120e1c 251c30 40304a 6a5270 9a84a0', '2a1210 5a281c 94482a cc7a3e f6b468', '3a2410 7a5220 c49038 f0cc6c fff2b4', '20202e 4a4c60 8a90a6 c4ccdc f4f8ff', '30101e 701e38 b83a4e f0746c ffb89c'];

// ------------------------------------------------------------------ the runner
const coat = '2a2a66 5a6bb8 a6bfee e2f0ff ffffff', scarf = '0b3d50 12867f 2fcfa6 93fad0 effff6', night = '0a0820 15122f 221e4a 35306c 4e4890';
export const RUNNER = {
  id: 'runner', legs: 13, torso: 12, shoulder: 5.2, hipw: 2.6, arm: 13, head: 6.6, thigh: 2.6, shin: 1.9, boot: 2, sleeve: 2.3, hand: 1.8,
  coatRamp: coat, legRamp: '100e2a 211e4c 35336f 5452a0 8482cc', bootRamp: '0a0a1e 1c1b40 2f3064 575c9c 98a4dc', handRamp: scarf, sole: hex('#2fcfa6'),
  body({ st, p, T, hz, zs }) {
    const fl = p.flare, sw = p.sway, tk = p.tuck || 0, back = (a) => Math.max(0, -Math.sin(a)); // sin(a) > 0 is the front
    st.loft([
      [...T(0, 0, zs + 2.2), 3.2, 3], [...T(0, 0, zs + 0.6), 5.8, 4], [...T(0, 0, zs - 4), 5.7, 4.2], [...T(0, 0, hz + 1.5), 4.7, 3.8],
      [...T(sw * 0.4, -fl * 1.2, hz - 2.2, 0), 6, 4.9], [...T(sw, -fl * 3.4 + tk * 8, hz - 5.6 + fl * 1.6 + tk * 4, 0), 7.2 + fl * 0.6 - tk * 2, 5.8 + fl * 1.4 - tk * 1.6],
    ], coat, {
      skip: (a, t) => t > 0.66 && Math.abs(a - Math.PI / 2) < (t - 0.62) * 1.9 || t > 0.93 && Math.abs(a - Math.PI * 1.5) < 0.16,
      puff: (a, t) => (t > 0.6 ? (t - 0.6) * 0.34 * Math.sin(a * 5 + sw) + back(a) * (t - 0.6) * 0.3 : 0),
    });
    // strap and satchel
    for (let i = 0; i <= 9; i++) { const t = i / 9; st.dot(T(-4.6 + t * 9.4, 4.4 - Math.abs(t - 0.5) * 1.6, zs - t * 9.6), [0, 1, 0.1], hex(i % 4 === 1 ? '#e39a55' : '#8e4a34'), 1, 1, 2.6); st.dot(T(-4.6 + t * 9.4, -4.6 + Math.abs(t - 0.5) * 1.6, zs - t * 9.6), [0, -1, 0.1], hex('#8e4a34'), 1, 1, 2.6); }
    const g = st.group(), b = T(5.8, -1.4 - fl * 0.8, hz + 0.4, 0);
    st.limb([b[0], b[1] - 0.8, b[2]], [b[0], b[1] + 1, b[2]], 2.3, 2.3, '3a1a22 7d3e30 c4703e f0a860 ffe0a4', g);
    st.dot([b[0] + 2.2, b[1], b[2] + 0.4], [1, 0, 0.2], hex('#ffe0a4'), 1, 1, 3);
    // the scarf's wrap; its tails are live cloth, drawn by the renderer
    st.loft([[...T(0, 0.4, zs + 0.4), 5, 4.4], [...T(0, 0.5, zs + 2), 5.1, 4.6], [...T(0, 0.3, zs + 3.6), 4.2, 3.9]], scarf, { puff: (a, t) => Math.sin(a * 3 + t * 5) * 0.06 });
  },
  face({ st, p, H, Hn, d }) {
    const r = d.head, g = st.group(), fl = p.flare;
    st.ball(H(0, -0.8, 0.2), r, coat, g, -0.06, 1.04, 1);
    { const tk = p.tuck || 0; st.limb(H(0, -1.4, 2.4), H(0, -7.2 - fl * 2 + tk * 4, 6.2 - fl * 3 - tk * 4), 4.8, 0.8 + tk * 3, coat, g, -0.06); } // the hood's soft point falls behind
    st.ball(H(0, 2.7, -1.2), r - 1.75, night, undefined, -0.45, 1.06, 1);
    for (const s of [-1, 1]) { st.limb(H(0, 4.2, 4.5), H(s * 4.4, 2.8, 1.6), 1.6, 1.5, coat, g, 0.1); st.limb(H(s * 4.4, 2.8, 1.6), H(s * 3.9, 2.6, -4), 1.5, 1.2, coat, g, 0.05); } // the hood's rolled edge
    const e = p.eyes, mint = hex('#8df7cf'), glow = hex('#f2fff9');
    if (e > 0) for (const s of [-2.3, 2.3]) {
      const h = e >= 1.5 ? 4 : e >= 0.75 ? 3 : e > 0.3 ? 2 : 1, z = -1.2 + (p.brow || 0) * Math.sign(s) * 0.4;
      st.dot(H(s, 6.6, z), Hn(s * 0.12, 1, 0), h === 1 ? hex('#2fcfa6') : mint, 2, h, 3.4);
      if (h > 1) st.dot(H(s, 6.6, z + h / 2 - 0.5), Hn(s * 0.12, 1, 0), glow, 2, 1, 3.4);
    }
  },
};

// -------------------------------------------------------------- shared tailoring
const gold = '5a3410 a8691c e8b23c ffe07a fffbe0', ink = hex('#1a1230');
function jacket(ramp, { hem = 2.4, flare = 0.8, w = 6.2, waist = 5.2, open = 0, neck = 3.4, depth = 4.2 } = {}) {
  return ({ st, p, T, hz, zs }) => {
    const sw = p.sway, fl = p.flare;
    st.loft([
      [...T(0, 0, zs + 2), neck, neck - 0.2], [...T(0, 0, zs + 0.6), w, depth], [...T(0, 0, zs - 4), w - 0.3, depth + 0.2], [...T(0, 0, hz + 1.5), waist, depth - 0.2],
      [...T(sw * 0.3, -fl * 0.4, hz - hem / 2, 0), waist + flare * 0.6, depth + flare * 0.4], [...T(sw * 0.6, -fl * hem * 0.32, hz - hem + fl * hem * 0.12, 0), waist + flare * 1.2, depth + flare],
    ], ramp, { skip: open ? (a, t) => t > 0.62 && Math.abs(a - Math.PI / 2) < (t - 0.58) * open : undefined, puff: (a, t) => (t > 0.62 ? (t - 0.62) * 0.22 * Math.sin(a * 4 + sw) : 0) });
  };
}
const belt = ({ st, T, hz }, color, buckle, w = 5.4, d = 4.2) => { for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; st.dot(T(Math.cos(a) * w, Math.sin(a) * d, hz + 0.8), [Math.cos(a), Math.sin(a), 0], hex(color), 1, 1, 2.4); } if (buckle) st.dot(T(0, d + 0.4, hz + 0.8), [0, 1, 0], hex(buckle), 2, 1, 2.6); };
function skinHead({ st, p, H, Hn, d }, { skin, hair, style = 'short', glasses, tash }) {
  const r = d.head;
  st.ball(H(0, 0.7, -0.4), r - 0.4, skin, undefined, 0.24, 0.98, 1);
  if (hair) {
    const g = st.group();
    st.ball(H(0, -1, 0.9), r + 0.1, hair, g, 0, 1.02, 1);
    st.limb(H(-3.2, 2.2, 4.7), H(3, 2.2, 5.1), 1.5, 1.7, hair, g, 0.1);
    if (style === 'bun') st.ball(H(0, -5, 5), 2.9, hair, undefined, 0.1);
    if (style === 'long') st.limb(H(0, -3.2, 0), H(0, -4 - p.flare, -7.6), 4.8, 3.2, hair, g);
    if (style === 'curly') for (const [a, b, c] of [[-3.8, 0, 4], [3.8, 0, 4], [0, -3.6, 4.4], [0, 2, 5.6], [-5, -2, 0.6], [5, -2, 0.6]]) st.ball(H(a, b, c), 2.7, hair, g, 0.08);
    if (style === 'pony') st.limb(H(0, -5.4, 2.6), H(p.sway, -8.4 - p.flare * 2, -4), 2, 1, hair);
  }
  const e = p.eyes, white = hex('#fff6ea'), dark = ink, b = p.brow || 0;
  if (e > 0) for (const s of [-2, 2]) {
    if (e <= 0.3) st.dot(H(s, 6, -0.8), Hn(s * 0.12, 1, 0), hex('#6a3a34'), 2, 1, 2.8);
    else { if (e > 1.4) st.dot(H(s, 6, -0.4), Hn(s * 0.12, 1, 0), white, 2, 4, 2.8); st.dot(H(s, 6, e < 0.7 ? -1.1 : -0.6), Hn(s * 0.12, 1, 0), dark, 1, e < 0.7 ? 1 : 2, 2.9); }
    if (b) st.dot(H(s, 6, 2 + (b > 0 ? 0.6 : 0)), Hn(s * 0.12, 1, 0), dark, 2, 1, 2.9);
  }
  if (glasses) for (const s of [-2, 2]) { st.dot(H(s, 6.2, 0.9), Hn(s * 0.12, 1, 0), hex('#dff2ff'), 3, 1, 2.9); st.dot(H(s, 6.2, -2.1), Hn(s * 0.12, 1, 0), hex('#7f9ec4'), 3, 1, 2.9); }
  if (tash) st.dot(H(0, 6.3, -2.9), Hn(0, 1, 0), hex(tash), 4, 1, 3);
  if (e > 1.4 || (e <= 0.2 && p.nod < -0.4)) st.dot(H(0, 6, -3.6), Hn(0, 1, 0), hex('#5a1830'), 2, 2, 3); // an open mouth
}
const pick = (list, n) => list[((n % list.length) + list.length) % list.length];

// ------------------------------------------------------------- people of the night
const navy = '10143a 24357c 3f62bd 7ea6f0 dcecff';
// One uniform, four people: the regular, the heavy in a bright vest, the tall one
// in a beret and long coat, the quick one in shirtsleeves with a bun.
const SHAPES = [
  { legs: 13, torso: 13.5, shoulder: 6.6, sleeve: 2.7, head: 6 }, { legs: 11.8, torso: 14.4, shoulder: 8, sleeve: 3.3, head: 6.2, thigh: 3.5, shin: 2.7, hipw: 3.6 },
  { legs: 15, torso: 14.4, shoulder: 6.2, sleeve: 2.5, head: 5.7 }, { legs: 13, torso: 12, shoulder: 5.6, sleeve: 2.2, head: 6.1, thigh: 2.6, shin: 2 },
];
const guard = (n) => {
  const v = n % 4, skin = pick(skinTones, (n >> 2) + v), hair = pick(hairTones, (n >> 1) + v * 2 + 1), sky = '1c2c68 4a6cb8 9cc0f4 d4e8ff ffffff', B = SHAPES[v], bw = B.shoulder / 6.6;
  return {
    id: 'guard', hipw: 2.9, arm: 14, thigh: 2.9, shin: 2.2, boot: 2.3, hand: 2, ...B,
    coatRamp: navy, legRamp: '0c0f2c 1a2354 2b3a7c 4a62b0 8aa6e8', bootRamp: '08081a 16162e 2b2c4c 555a86 a0a8d4', handRamp: skin, sleeveRamp: v === 3 ? sky : navy, foreRamp: v === 3 ? skin : navy,
    body(k) {
      const { st, T, zs, hz } = k; jacket(v === 3 ? sky : navy, { w: 7 * bw, waist: 5.7 * bw, hem: v === 2 ? 8 : 2.6, flare: v === 2 ? 1.2 : 0.5, open: v === 2 ? 1.5 : 0, depth: v === 1 ? 5.4 : 4.5 })(k); belt(k, '#151433', '#ffd66b', 5.9 * bw, v === 1 ? 5.5 : 4.5);
      if (v === 1) { const vest = '5a3c08 b07c10 ffd23c fff08c ffffe0'; st.loft([[...T(0, 0, zs + 1.2), 5.4, 4.8], [...T(0, 0, zs - 2), 7.6, 6], [...T(0, 0, zs - 9), 7, 6]], vest, {}); for (const z of [-4, -7]) for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; st.dot(T(Math.cos(a) * 7.6, Math.sin(a) * 6.2, zs + z), [Math.cos(a), Math.sin(a), 0], hex('#fffdf0'), 1, 1, 2.6); } }
      else for (const z of v === 3 ? [-1, -3, -5, -7] : [-1, -4, -7]) st.dot(T(0, 5, zs + z), [0, 1, 0], v === 3 ? hex('#24357c') : hex('#ffd66b'), v === 3 ? 2 : 1, v === 3 ? 2 : 1, 2.6);
      st.dot(T(-3.2 * bw, v === 1 ? 6.4 : 4.4, zs - 3), [-0.2, 1, 0], hex('#fff0b0'), 2, 2, 2.8); // the badge
      if (v !== 1) for (const s of [-1, 1]) st.limb(T(s * 5.4 * bw, 0, zs + 1.6), T(s * 7.8 * bw, 0, zs + 0.8), 1.4, 1.3, gold); // shoulder boards
      st.limb(T(-6 * bw, -0.6, hz - 1, 0), T(-6 * bw, -0.6, hz + 1.5, 0), 1.3, 1.3, '0a0a1c 1c1c38 32345c 5e648e a4acd8');
    },
    face(k) {
      const { st, H, Hn } = k; skinHead(k, { skin, hair, style: v === 3 ? 'bun' : 'short', tash: v === 1 ? '#3a2018' : null }); const g = st.group();
      if (v === 2) { st.loft([[...H(0, -0.8, 3), 6, 5.8], [...H(0, -0.8, 4.2), 6.1, 5.9]], '0a0a20 15183a 262b5c 444c90 7c88d0', { g }); st.loft([[...H(0, -0.8, 4), 6.2, 6], [...H(-1.8, -1, 6), 7.6, 6.8], [...H(-3, -1.2, 7), 5, 4.8], [...H(-3, -1.2, 7.3), 0.5, 0.5]], navy, {}); st.dot(H(2.6, 5.6, 5), Hn(0.4, 1, 0.2), hex('#ffd66b'), 2, 2, 3.4); return; }
      if (v === 3) { st.loft([[...H(0, -0.6, 3), 6.2, 6], [...H(0, -0.8, 6.2), 5.8, 5.6], [...H(0, -0.8, 7.2), 3.4, 3.4], [...H(0, -0.8, 7.5), 0.5, 0.5]], navy, { g }); st.limb(H(-2.4, 6, 2.8), H(2.4, 6, 2.8), 1.7, 1.7, navy, g); st.dot(H(0, 5.6, 5), Hn(0, 1, 0.2), hex('#ffd66b'), 2, 2, 3.4); return; }
      st.loft([[...H(0, -0.8, 3), 6, 5.8], [...H(0, -0.8, 4.4), 6, 5.8]], '0a0a20 15183a 262b5c 444c90 7c88d0', { g }); // peaked cap
      st.loft([[...H(0, -1, 4.4), 6.2, 6], [...H(0, -1.2, 6), 7, 6.6], [...H(0, -1.4, 7), 5.8, 5.4], [...H(0, -1.4, 7.4), 0.5, 0.5]], navy, {});
      st.limb(H(-3.4, 4.6, 3), H(3.4, 4.6, 3), 1.1, 1.1, '05050f 12122a 262a4e 6a74b0 d8e4ff'); st.dot(H(0, 5.8, 5.4), Hn(0, 1, 0.2), hex('#ffd66b'), 2, 2, 3.4);
    },
  };
};
const captain = (n) => ({
  id: 'captain', legs: 14.5, torso: 14.5, shoulder: 6.4, hipw: 2.8, arm: 15, head: 5.9, thigh: 2.7, shin: 2.1, boot: 2.3, sleeve: 2.7, hand: 2,
  coatRamp: '2c0a28 721a40 c03050 f4746a ffd0b0', legRamp: '180a20 301440 502462 7c4490 b884cc', bootRamp: '0a0614 1e1230 3a2450 6c4c86 b498d0', handRamp: '20202e 565a70 9aa2ba dfe6f4 ffffff',
  body(k) {
    const { st, T, zs, p } = k; jacket('2c0a28 721a40 c03050 f4746a ffd0b0', { w: 6.7, waist: 5.2, hem: 9.5, flare: 1.8, open: 1.7, depth: 4.4 })(k); belt(k, '#2a0e2a', '#ffe07a', 5.4, 4.3);
    for (const s of [-1, 1]) { st.loft([[...T(s * 6.6, 0, zs + 2), 1, 1], [...T(s * 6.8, 0, zs + 1.4), 2.8, 2.8], [...T(s * 7, 0, zs + 0.2), 2.9, 2.9]], gold); for (const z of [-2, -5]) st.dot(T(s * 2.2, 4.8, zs + z), [0, 1, 0], hex('#ffe07a'), 1, 1, 2.6); }
    st.loft([[...T(0, -2.4, zs + 1.6), 5.6, 3], [...T(p.sway * 0.4, -4 - p.flare * 1.5, zs - 7), 6.8, 3.2], [...T(p.sway, -5.4 - p.flare * 4.5, zs - 19 + p.flare * 4, 0), 8.6, 3.8]], '14122c 262a58 3e4888 6e7cc4 b8c6f4', { a0: Math.PI * 0.98, a1: Math.PI * 2.02, puff: (a, t) => t * 0.13 * Math.sin(a * 6 + p.sway) }); // half-cape
  },
  face(k) {
    const { st, H, Hn } = k; skinHead(k, { skin: pick(skinTones, n + 2), hair: pick(hairTones, 3), style: 'short' });
    const g = st.group(); st.loft([[...H(0, -0.8, 3.4), 6, 5.8], [...H(0, -0.8, 4.8), 6.1, 5.9]], gold, { g });
    st.loft([[...H(0, -0.6, 4.6), 6.6, 6.4], [...H(-1.4, -0.8, 6.8), 7.8, 7], [...H(-2.6, -1, 8), 5.4, 5], [...H(-2.8, -1, 8.4), 0.5, 0.5]], '2c0a28 721a40 c03050 f4746a ffd0b0'); st.dot(H(3, 5.6, 5.8), Hn(0.4, 1, 0.2), hex('#fffbe0'), 2, 2, 3.4);
  },
});
const sentry = () => ({
  id: 'sentry', legs: 12.5, torso: 15, shoulder: 8, hipw: 3.8, arm: 14.5, head: 6, thigh: 3.6, shin: 3.1, boot: 3, sleeve: 3.3, hand: 2.6, stance: 1.35,
  coatRamp: '1a1626 463e58 80788e c0bac6 fffaf0', legRamp: '14111e 302a40 544c66 8a829a c8c0d0', bootRamp: '100c18 2a2436 4c4458 847a8e d0c8d4', handRamp: '1c1420 4a3038 8a5040 d08850 ffd090', foreRamp: '1a1626 463e58 80788e c0bac6 fffaf0',
  body(k) {
    const { st, T, zs, hz } = k, plate = '1a1626 463e58 80788e c0bac6 fffaf0';
    jacket('14111e 302a40 544c66 8a829a c8c0d0', { w: 7.6, waist: 6.6, hem: 2, flare: 0.4, depth: 5 })(k);
    st.loft([[...T(0, 0.8, zs + 1), 6.4, 4.6], [...T(0, 1, zs - 2.4), 8, 6], [...T(0, 0.8, zs - 7), 6.6, 5.2]], plate, {});
    for (const s of [-1, 1]) { st.ball(T(s * 8.6, 0, zs + 0.4), 4.1, plate, undefined, 0.05); st.dot(T(s * 9.6, 3, zs + 0.6), [s * 0.6, 1, 0.2], hex('#ff9a3c'), 1, 2, 3.4); }
    st.dot(T(0, 7, zs - 3), [0, 1, 0.1], hex('#ffb84c'), 4, 1, 3); st.dot(T(0, 7, zs - 4.4), [0, 1, 0.1], hex('#ff7a2c'), 2, 1, 3); belt(k, '#ff9a3c', null, 6.8, 5.2);
    st.loft([[...T(0, -5.6, zs + 1), 4, 2.2], [...T(0, -6, zs - 7), 4.4, 2.6]], '141020 2e2840 504866 807898 c0b8d4', {});
  },
  face(k) {
    const { st, H, Hn, p } = k, plate = '1a1626 463e58 80788e c0bac6 fffaf0', g = st.group();
    st.ball(H(0, 0, 0.4), 6.6, plate, g, 0, 1.02, 1); st.limb(H(0, -4, 6.4), H(0, 3.6, 6.6), 1.2, 1, '1c1420 6a3024 c85c2c ff9a4c ffe0a0');
    for (let s = -4; s <= 4; s++) st.dot(H(s, 6.8 - Math.abs(s) * 0.45, 0), Hn(s * 0.14, 1, 0), hex(p.eyes < 0.3 ? '#7a3420' : Math.abs(s) < 2 ? '#fff0a8' : '#ffa23c'), 1, 2, 3.4);
    st.limb(H(-3, 4, -4), H(3, 4, -4), 1.8, 1.8, '14111e 302a40 544c66 8a829a c8c0d0');
  },
});
const SHIRTS = ['3a1c3a 8a3a5c d8688a ffaab0 ffe6dc', '0e2c3a 1c6474 38a8a4 86e4cc e8fff0', '40200e 9a5220 e4913c ffcc7a fff4d0', '20204c 4a4c9c 8088dc bcc8ff f0f4ff', '12301e 2c6c3c 5cac50 aae080 f0ffd0', '3a3848 787a94 bcc2d4 eef2fa ffffff'];
const worker = (n) => {
  const shirt = pick(SHIRTS, n), hair = pick(hairTones, n * 3 + 1), skin = pick(skinTones, n + 1), style = pick(['short', 'bun', 'curly', 'long', 'pony', 'short'], n * 5 + 2), long = n % 2;
  return {
    id: 'worker', legs: 12.4, torso: 12, shoulder: 5.3, hipw: 2.7, arm: 13, head: 6.2, thigh: 2.5, shin: 1.9, boot: 1.9, sleeve: 2.2, hand: 1.8,
    coatRamp: shirt, legRamp: pick(['1a1630 34304e 565274 8a88ac c4c4e0', '2c1c1c 5a3c38 8c6458 c49a84 f0d0b8', '101c34 22386a 3a5a9a 6e92cc b4d0f4'], n), bootRamp: '1a0e14 3c2228 6a3e3c a06a58 dca888', handRamp: skin, foreRamp: n % 3 ? shirt : skin,
    body(k) {
      const { st, T, zs } = k; jacket(shirt, { w: 5.7, waist: 4.7, hem: long ? 5 : 1.8, flare: long ? 1 : 0.2, depth: 4 })(k);
      if (long) { st.dot(T(0, 4.6, zs - 2), [0, 1, 0], hex('#fff6ea'), 2, 5, 2.6); }
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) st.dot(T(s * (2.6 - i * 0.5), 4.6, zs + 0.4 - i * 1.4), [0, 1, 0], hex('#ff6a7a'), 1, 1, 2.6); st.dot(T(0, 5, zs - 8), [0, 1, 0], hex('#ffffff'), 3, 2, 2.8); // the lanyard
    },
    face(k) { skinHead(k, { skin, hair, style, glasses: n % 4 === 2 }); },
  };
};
const cleaner = (n) => ({
  id: 'cleaner', legs: 11.6, torso: 12.4, shoulder: 5.6, hipw: 3, arm: 13, head: 6.2, thigh: 3, shin: 2.4, boot: 2.4, sleeve: 2.5, hand: 2.2,
  coatRamp: '0c2e34 1a6a62 36a884 80e0a4 e4ffd4', legRamp: '0c2e34 175650 2c8a72 58c094 a8f0c0', bootRamp: '40280c 9a6414 f0b82c ffe474 fffbd0', handRamp: '4a1030 a82858 f05a80 ff9cb0 ffe4e4', foreRamp: pick(skinTones, n + 1),
  body(k) {
    const { st, T, zs, hz } = k; jacket('0c2e34 1a6a62 36a884 80e0a4 e4ffd4', { w: 6, waist: 5.8, hem: 2, flare: 0.3, depth: 4.6 })(k);
    st.loft([[...T(0, 0.5, zs - 3), 3.6, 4.9], [...T(0, 0.6, hz), 5.4, 5], [...T(0, 0.8, hz - 5, 0), 5.8, 5.4]], '3a3a50 8a90a8 d0d6e4 f8faff ffffff', { a0: 0.35, a1: Math.PI - 0.35 }); st.dot(T(2, 5.6, hz - 1), [0, 1, 0], hex('#ffd23c'), 2, 2, 2.6);
  },
  face(k) {
    const { st, H } = k; skinHead(k, { skin: pick(skinTones, n + 1), hair: pick(hairTones, n), style: 'short' });
    const g = st.group(), wrap = '5a1c3c b83a5c f87a6c ffbc84 fff0c0'; st.ball(H(0, -1, 2), 6.8, wrap, g, 0, 1, 0.88); st.limb(H(-4, 3, 4), H(4, 3, 4), 1.9, 1.9, wrap, g, 0.1); st.ball(H(0.6, 3.4, 7.4), 2, wrap); st.ball(H(-2.6, 3, 7.6), 1.7, wrap);
  },
});
export const CAST = { runner: () => RUNNER, guard, worker, sentry, captain, cleaner };
