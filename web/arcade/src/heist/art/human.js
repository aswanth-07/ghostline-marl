// The two-legged puppet: one skeleton, dressed by a design (cast.js) and moved
// by a pose (poses.js). Everything is in art pixels.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mid = (a, b, t = 0.5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// The joint between two bones of length l, bent toward `pole`.
function joint(a, b, l, pole) {
  const d = sub(b, a), len = Math.hypot(...d), m = mid(a, b), h = Math.sqrt(Math.max(0, l * l - (len * len) / 4)), q = Math.hypot(...pole) || 1;
  return [m[0] + (pole[0] / q) * h, m[1] + (pole[1] / q) * h, m[2] + (pole[2] / q) * h];
}
const reach = (a, b, max) => { const d = sub(b, a), l = Math.hypot(...d); return l <= max ? b : mid(a, b, max / l); };

export const REST = {
  hip: [0, 0, 0], lean: 0, side: 0, twist: 0, yaw: 0, nod: 0, tilt: 0, stretch: 0,
  handL: [-8, 1, 12], handR: [8, 1, 12], footL: [-3, 0, 0], footR: [3, 0, 0], toeL: 0, toeR: 0,
  eyes: 1, item: null, flare: 0, sway: 0, breathe: 0, lift: 0, brow: 0,
};

export function human(st, d, pose) {
  const p = { ...REST, ...pose }, hz = d.legs + p.hip[2], top = d.torso;
  st.lift = p.lift; st.topple(p.tip || 0, (d.legs + top + d.head * 1.6) / 2, 3.6); if (p.roll) st.tumble(p.roll, p.pivot || 8.6); if (p.eye) { st.eye = p.eye; st.dim = 0.34; }
  // torso space -> local space: lean, side bend, twist about the spine
  const cs = Math.cos(p.twist), sn = Math.sin(p.twist);
  const T = (s, f, z, tw = 1) => { const c = tw ? cs : 1, n = tw ? sn : 0, u = z - hz; return [p.hip[0] + s * c - f * n + p.side * u, p.hip[1] + f * c + s * n + p.lean * u, z + (u > 0 ? (p.stretch * u) / top : 0)]; };
  const sh = d.shoulder, zs = hz + top - 2 + p.breathe * 0.5, limbL = d.arm / 2, legL = (d.legs + 1) / 2;
  const shL = T(-sh, 0, zs), shR = T(sh, 0, zs), hipL = [p.hip[0] - d.hipw, p.hip[1], hz], hipR = [p.hip[0] + d.hipw, p.hip[1], hz];
  // legs
  const leg = (hip, foot, toe, side) => {
    const ankle = [foot[0], foot[1], foot[2] + 2.4], k = joint(hip, ankle, legL, [side * 0.25, 1, 0.1]), g = st.group();
    st.limb(hip, k, d.thigh, d.shin + 0.3, d.legRamp, g, -0.1); st.limb(k, ankle, d.shin + 0.2, d.shin, d.legRamp, g);
    const b = st.group(); st.limb([ankle[0], ankle[1] - 0.6, foot[2] + 1.9], [foot[0] + side * 0.3, foot[1] + 3.4, foot[2] + 1.5 + toe], d.boot, d.boot - 0.3, d.bootRamp, b);
    if (d.sole) for (const f of [-1.5, 1, 3.5]) st.dot([foot[0], foot[1] + f, foot[2] + 0.2 + (f > 0 ? toe * 0.8 : 0)], [0, 0.4, 0.8], d.sole, 1, 1, 3.5);
  };
  leg(hipL, p.footL, p.toeL, -1); leg(hipR, p.footR, p.toeR, 1);
  // hands and arms
  const arm = (s, hand, side) => {
    const h = reach(s, hand, d.arm), e = joint(s, h, limbL, [side * 0.8, -0.7, -0.35]), g = st.group();
    st.limb(s, e, d.sleeve, d.sleeve - 0.4, d.sleeveRamp || d.coatRamp, g); st.limb(e, mid(e, h, 0.8), d.sleeve - 0.3, d.cuff ?? d.sleeve - 0.5, d.foreRamp || d.sleeveRamp || d.coatRamp, g);
    st.ball(h, d.hand, d.handRamp); return h;
  };
  const hl = arm(shL, p.handL, -1), hr = arm(shR, p.handR, 1);
  st.anchor('handL', hl); st.anchor('handR', hr);
  // head
  const hr0 = d.head, neck = T(0, 0, hz + top + 0.5), cy = Math.cos(p.yaw + p.twist * 0.6), sy = Math.sin(p.yaw + p.twist * 0.6), hc = [neck[0] + p.tilt * 3, neck[1] + 0.6 + p.nod * 2.4, neck[2] + hr0 - 0.6 - Math.abs(p.nod) * 1.2 + p.breathe * 0.7];
  const H = (s, f, z) => { const zz = z - f * p.nod * 0.55, ff = f + z * p.nod * 0.55, ss = s + z * p.tilt * 0.4; return [hc[0] + ss * cy - ff * sy, hc[1] + ff * cy + ss * sy, hc[2] + zz - s * p.tilt * 0.4]; };
  const Hn = (s, f, z) => [s * cy - f * sy, f * cy + s * sy, z];
  st.anchor('head', [hc[0], hc[1], hc[2] + hr0 + 2]);
  const kit = { st, p, d, T, H, Hn, hl, hr, hz, zs, hc, shL, shR, hipL, hipR, mid };
  d.body(kit); d.face(kit);
  if (p.item) for (const it of [].concat(p.item)) ITEMS[it]?.(kit);
  st.anchor('neck', T(0, -2, zs + 1));
}

// ---------------------------------------------------------------- held things
const metal = '12131f 3a4057 7480a0 b9c6dc ffffff';
export const ITEMS = {
  torch: ({ st, hr, d, p }) => { const a = p.aim || [0, 1, -0.12]; const g = st.group(); st.limb(hr, [hr[0] + a[0] * 5, hr[1] + a[1] * 5, hr[2] + a[2] * 5], 1.1, 1.5, metal, g); const tip = [hr[0] + a[0] * 6.4, hr[1] + a[1] * 6.4, hr[2] + a[2] * 6.4]; st.ball(tip, 1.5, 'a8762c ffd66b fff0b0 fffbe6 ffffff', undefined, 1); st.anchor('torch', tip); },
  mug: ({ st, hr }) => { const c = [hr[0] - 0.4, hr[1] + 1.6, hr[2] + 1.2]; st.loft([[c[0], c[1], c[2] - 1.6, 1.7, 1.7], [c[0], c[1], c[2] + 1.8, 1.9, 1.9]], '6b2b2f b8503f f08a5a ffd2a0 ffffff', {}); st.anchor('steam', [c[0], c[1], c[2] + 3]); },
  smoke: ({ st, hr }) => { st.dot([hr[0], hr[1] + 1.8, hr[2] + 0.8], [0, 1, 1], 0xffe8f0ff, 2, 1, 4); st.dot([hr[0], hr[1] + 3, hr[2] + 1], [0, 1, 1], 0xff3c8cff, 1, 1, 5); st.anchor('steam', [hr[0], hr[1] + 3, hr[2] + 1]); },
  phone: ({ st, hr }) => { st.limb([hr[0], hr[1] + 0.8, hr[2] - 1], [hr[0], hr[1] + 0.8, hr[2] + 2], 1.2, 1.2, '0b0e1a 1b2338 3f87c9 a8e4ff ffffff'); },
  radio: ({ st, hr }) => { const g = st.limb([hr[0], hr[1] + 0.6, hr[2] - 1], [hr[0], hr[1] + 0.6, hr[2] + 2], 1.4, 1.2, '0b0e1a 20263a 3d4763 77839f d8e4f4'); st.limb([hr[0] + 0.6, hr[1], hr[2] + 2], [hr[0] + 0.6, hr[1], hr[2] + 6], 0.55, 0.5, metal, g); st.dot([hr[0], hr[1] + 1.8, hr[2] + 1], [0, 1, 0.4], 0xff5060ff); },
  pad: ({ st, hl }) => { const c = [hl[0] + 2.4, hl[1] + 1, hl[2] + 1.4]; const g = st.group(); st.limb([c[0] - 2.4, c[1], c[2] - 0.6], [c[0] + 2.4, c[1], c[2] - 0.6], 1.9, 1.9, '0a1420 15324a 2fc7a8 8df7cf f2fff9', g, 0.2); st.anchor('screen', c); },
  loot: ({ st, hl, hr, mid: m }) => { const c = m(hl, hr); st.limb([c[0] - 3, c[1] + 1, c[2] + 1], [c[0] + 3, c[1] + 1, c[2] + 1], 3.4, 3.4, '4a2a10 9a5a1c e8a733 ffdd72 fffbe0'); st.dot([c[0], c[1] + 4.4, c[2] + 1.6], [0, 1, 0.3], 0xffffffff, 2, 2, 5); },
  launcher: ({ st, hr }) => { const g = st.group(); st.limb([hr[0], hr[1] - 1.5, hr[2] + 1], [hr[0], hr[1] + 7, hr[2] + 1.4], 1.5, 1.5, metal, g); st.limb(hr, [hr[0], hr[1] - 0.6, hr[2] - 3], 1.1, 1.1, metal, g); const tip = [hr[0], hr[1] + 8, hr[2] + 1.4]; st.ball(tip, 1.3, '1c5c9c 3c9cdc 7cd8ff c8f4ff ffffff', undefined, 1); st.anchor('tip', tip); },
  baton: ({ st, hr, p }) => { const a = p.aim || [0, 0.6, 0.8]; st.limb(hr, [hr[0] + a[0] * 11, hr[1] + a[1] * 11, hr[2] + a[2] * 11], 1.1, 1.3, '1a1026 4b2f5e c94f6d ff9c8a fff0d8', undefined, 0.2); st.anchor('tip', [hr[0] + a[0] * 11, hr[1] + a[1] * 11, hr[2] + a[2] * 11]); },
  stun: ({ st, hr }) => { const a = [0, 0.99, 0.1], g = st.group(); st.limb([hr[0], hr[1] - 0.6, hr[2] + 1.2], [hr[0] + a[0] * 5.4, hr[1] + a[1] * 5.4, hr[2] + 1.2 + a[2] * 5.4], 1.5, 1.4, '3a2408 a8762c ffd040 fff0a0 ffffff', g); const tip = [hr[0] + a[0] * 6.4, hr[1] + a[1] * 6.4, hr[2] + 1.2 + a[2] * 6.4]; st.ball(tip, 1.1, '1c5c9c 3c9cdc 7cd8ff c8f4ff ffffff', undefined, 1); st.anchor('tip', tip); },
  mop: ({ st, hl, hr }) => { const g = st.group(), a = hr, b = hl, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, k = (t) => [a[0] + (d[0] / l) * t, a[1] + (d[1] / l) * t, a[2] + (d[2] / l) * t]; st.limb(k(-8), k(13), 0.75, 0.75, '3a2418 7a4a2a c08048 f0be7c ffe9b8', g); const e = k(13); st.loft([[e[0], e[1], e[2] + 1, 1.2, 1.2], [e[0], e[1] + 0.5, Math.max(0.4, e[2] - 3.5), 4, 3]], '2f4a66 5f86a8 a5cde0 e4f8ff ffffff', { puff: (q) => Math.sin(q * 7) * 0.14 }); st.anchor('mop', [e[0], e[1], 0]); },
  clip: ({ st, hl }) => { const c = [hl[0] + 1.8, hl[1] + 1.2, hl[2] + 1.6]; st.limb([c[0] - 1.6, c[1], c[2] - 0.8], [c[0] + 1.6, c[1], c[2] + 0.6], 2.3, 2.3, '46301c 8a6238 f2ead2 fffdf2 ffffff', undefined, 0.25); },
};
