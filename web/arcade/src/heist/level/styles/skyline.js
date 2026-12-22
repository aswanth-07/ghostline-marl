// Skyline: glass office towers. Rooms want the windows, lifts and washrooms
// hide in the core, and the whole floor turns round it.
import { Path, block, ellipse, lerp, mix, offset, polar, sector, soften, TAU } from '../geom.js';
import { perimeterRooms, spine } from '../plan.js';

const H = 84; // a corridor, wall centre to wall centre
const LOBBY = { use: 'lobby', access: 0 }, VAULT = { use: 'vault', access: 2 };

// A long bar on a gently bent spine, with a corridor on either side of the core.
function slab(p) {
  const { r, t } = p, L = lerp(1050, 1700, t) + r.range(-60, 120), path = spine(L, r.pick([0, 1, -1]) * r.range(0.25, 0.62), Path);
  const c = r.range(78, 96), o = r.range(150, 176), D = c + H + o, cap = r.range(90, 190), lob = r.range(230, 300), end = path.length;
  const nose = ellipse(...path.at(0), cap, D, path.angle(0)), tail = ellipse(...path.at(end), r.range(50, 150), D, path.angle(end));
  p.outline(path.band(-D, D), nose, tail);
  const last = end - r.range(170, 230), wide = r.range(170, 230);
  for (const k of [-1, 1]) p.strip(path, k * (c + H), k * D, lob, last + k * 30, wide);
  // The far end is one or two grand rooms with a view.
  const split = r() < 0.6;
  for (const k of split ? [-1, 1] : [0]) {
    const half = k ? path.band(0, k * (D + 60), last - 10, end) : path.band(-D - 60, D + 60, last - 10, end);
    const room = p.room(half), tip = offset(tail, -30);
    if (k) p.paintIn(path.extend(400).band(0, k * (D + 60), 400 + last, 800 + end), room, tip);
    else p.paint(room, tip);
  }
  p.front = p.room(path.band(-D, D, 0, lob), LOBBY);
  p.paint(p.front, offset(nose, -30));
  const flank = r.int(3) - 1, q = r.range(0.42, 0.55); // a café or a gallery takes one corner, or both
  for (const k of flank ? [flank] : [-1, 1]) { const side = p.room(path.band(k * D * q, k * (D + 40), 0, lob - 1), { access: 0 }); p.paintIn(path.extend(400).band(k * D * q, k * (D + 40), 0, 400 + lob), side, offset(nose, -30)); }
  p.door = path.at(0); p.door = [p.door[0] - Math.cos(path.angle(0)) * cap, p.door[1] - Math.sin(path.angle(0)) * cap];
  const m1 = lerp(lob, last, r.range(0.42, 0.56)), m2 = lerp(lob, last, r.range(0.5, 0.66));
  const near = p.hall(null, { access: 1 }), deep = p.hall(null, { access: 2 });
  p.paint(near, path.band(-c - H, -c, lob, m1), path.band(c, c + H, lob, m2));
  p.paint(deep, path.band(-c - H, -c, m1, last), path.band(c, c + H, m2, last), path.band(-c - H, c + H, last - H, last));
  // The core, from the front: lifts, lift lobby, services, then the vault.
  let s = lob;
  const next = (w) => { const loop = path.band(-c, c, s, s + w); s += w; return loop; };
  p.mass(next(58));
  p.join(p.room(next(r.range(112, 130)), { use: 'liftlobby', access: 1 }), near, 'open');
  p.mass(next(58));
  const left = last - H - s, vault = Math.min(left * 0.55, r.range(175, 225)), n = Math.max(1, Math.round((left - vault) / 170));
  for (let i = 0; i < n; i++) p.room(next((left - vault) / n));
  p.vault = p.room(next(last - H - s), VAULT);
}

// A crescent round a drum: rooms on both sides of one curved corridor, and a
// roof garden held between the wings. The vault is the drum.
function crescent(p) {
  const { r, t } = p, C = [0, 0], n = r.range(118, 138), o = r.range(150, 170), R = lerp(490, 640, t) + r.range(-20, 40), sweep = lerp(2.8, 3.9, t) + r.range(-0.2, 0.2);
  const a0 = -Math.PI / 2 - sweep / 2, a1 = a0 + sweep, r0 = R - n, r1 = R + H + o, drum = Math.min(r0 - 130, r.range(160, 200)), cap = (r1 - r0) / 2;
  const path = Path.arc(C, R, a0, a1), len = path.length, ends = [a0, a1].map((a) => ellipse(...polar(C, r0 + cap, a), cap, cap * r.range(0.5, 0.8), a));
  const sd = len * r.range(0.38, 0.62), w = r.range(130, 165), flip = r() < 0.5 ? 1 : -1, gate = sd + flip * (w + r.range(90, 190)), side = flip > 0 ? len : 0;
  // Two bridges reach the drum. The far one starts behind the gate. The garden hangs between them.
  const ways = [[lerp(sd, len - side, 0.5), 1], [lerp(gate, side, 0.5), 2]].map(([s, access]) => [Math.atan2(...path.at(s).slice().reverse()), access]);
  const [g0, g1] = ways.map(([a]) => a0 + ((((a - a0) % TAU) + TAU) % TAU)).sort((a, b) => a - b), garden = sector(C, 0, r0 + 2, g0, g1);
  p.outline(path.band(n, -H - o), ...ends, garden, ellipse(0, 0, drum), ...ways.map(([a]) => block(...polar(C, (r0 + drum) / 2, a), r0 - drum + 60, H, a)));
  p.paint(p.room(null, { use: 'terrace', access: 1, name: 'Sky garden' }), garden);
  const court = p.zones.at(-1).cell;
  ends.forEach((loop) => p.room(offset(loop, -20)));
  for (const [s0, s1] of [[0, sd - w], [sd + w, len]]) p.strip(path, -H, -H - o, s0, s1, r.range(190, 240));
  for (const [s0, s1] of [[0, sd - w * 0.6], [sd + w * 0.6, len]]) p.strip(path, 0, n, s0, s1, r.range(170, 220));
  p.hall(path.band(0, -H, 0, len), { access: 1 });
  const deep = p.hall(flip > 0 ? path.band(0, -H, gate, len) : path.band(0, -H, 0, gate), { access: 2 });
  p.front = p.room(path.band(n, 0, sd - w * 0.6, sd + w * 0.6), LOBBY);
  p.paint(p.front, path.band(0.5, -H - o, sd - w, sd + w)); p.door = path.at(sd, -H - o);
  p.vault = p.room(ellipse(0, 0, drum), VAULT);
  for (const [a, access] of ways) {
    const b = p.hall(block(...polar(C, (r0 + drum) / 2 + n / 2, a), r0 + n - drum + 20, H, a), { access, name: 'Bridge' });
    p.join(b, court, 'swing'); if (access === 2) p.join(b, deep, 'open');
  }
  p.join(court, p.vault, 'none');
}

// Three wings meeting at a round lift core, terraces slung between them.
function trefoil(p) {
  const { r, t } = p, C = [0, 0], W = r.range(196, 212), core = r.range(88, 104), ring = core + H, front = r.int(3), deep = (front + 1 + r.int(2)) % 3;
  const L = [0, 1, 2].map(() => lerp(470, 680, t) * r.range(0.9, 1.1)), dir = (i) => (i * TAU) / 3 + Math.PI / 2, tips = L.map((l, i) => ellipse(...polar(C, l, dir(i)), r.range(60, 150), W, dir(i)));
  const wing = L.map((l, i) => new Path([C, polar(C, l, dir(i))])), slung = L.map((l, i) => sector(C, 0, Math.min(l, L[(i + 1) % 3]) * r.range(0.72, 0.84), dir(i), dir(i) + TAU / 3));
  p.outline(...wing.map((q) => q.band(-W, W)), ...tips, ...slung);
  slung.forEach((loop) => p.room(loop, { use: 'terrace', access: 1 }));
  for (const i of [0, 1, 2]) {
    const q = wing[i], tip = L[i] - r.range(20, 70), access = i === front ? 0 : i === deep ? 2 : 1;
    if (i === front) {
      const s = ring + r.range(150, 190);
      for (const k of [-1, 1]) p.room(q.band(k * H / 2, k * W, 60, s));
      p.front = p.room(q.band(-W, W, s, L[i]), LOBBY); p.paint(p.front, offset(tips[i], -20), q.band(-H / 2, H / 2, 60, s + 1)); p.door = polar(C, L[i] + 100, dir(i));
      continue;
    }
    const last = p.room(q.band(-W, W, tip, L[i]), i === deep ? VAULT : {});
    p.paint(last, offset(tips[i], -20));
    for (const k of [-1, 1]) p.strip(q, k * H / 2, k * W, 60, tip, r.range(170, 220));
    if (i === deep) p.vault = last;
    p.hall(q.band(-H / 2, H / 2, 60, tip), { access });
  }
  p.hall(ellipse(0, 0, ring), { access: 1, name: 'Lift lobby' });
  p.mass(ellipse(0, 0, core));
}

// Two towers of different shape joined by curved bridges.
function twins(p) {
  const { r, t } = p, A = lerp(330, 420, t) * r.range(0.95, 1.06), B = lerp(320, 420, t) * r.range(0.95, 1.06), gap = r.range(150, 220), rise = r.range(-140, 140), o = r.range(132, 150);
  const cx = A + gap + B, left = ellipse(0, 0, A, A * r.range(0.86, 1)), right = soften(block(cx, rise, B * 1.9, B * 1.8, r.range(0.2, 0.65) * r.pick([-1, 1])), r.range(50, 120));
  const spread = Math.min(A, B) * r.range(0.4, 0.5), ways = [-1, 1].map((k) => { const a = [0, k * spread], b = [cx, rise + k * spread], m = mix(a, b, 0.5); return new Path([a, [m[0], m[1] + k * r.range(20, 80)], b], { bend: 260 }); });
  p.outline(left, right, ...ways.map((w) => w.band(-H / 2, H / 2)));
  [left, right].forEach((loop) => perimeterRooms(p, Path.ring(loop), o, r.range(200, 250), () => ({})));
  // One side of the second tower is where the staff bridge lands; behind the gates it is all secure.
  const span = ways.map((w, i) => p.hall(w.band(-H / 2, H / 2), { access: i + 1, name: 'Sky bridge' }));
  const near = p.hall(offset(left, o), { access: 1 }), deep = p.hall(offset(right, o), { access: 2 }), core = offset(left, o + H);
  p.join(span[0], near, 'open'); p.join(span[1], deep, 'open');
  p.mass(core);
  p.join(p.paintIn(core, p.room(null, { use: 'liftlobby', access: 1 }), block(0, 0, A * 2, 118, r.range(-0.6, 0.6))), near, 'open');
  p.vault = p.room(offset(right, o + H), VAULT);
  const la = Math.PI + r.range(-0.8, 0.8);
  p.front = p.paintIn(left, p.room(null, LOBBY), sector([0, 0], A * 0.92 - o, A * 1.2, la - 0.65, la + 0.65)); p.door = polar([0, 0], A, la);
}

// A wedge on a corner site: rooms all round a planted atrium, vault in the prow.
function flatiron(p) {
  const { r, t } = p, S = lerp(720, 960, t), a = r.range(0.8, 1.05), x0 = -S * 0.75, o = r.range(140, 158);
  const loop = soften([[x0, -S * a * 0.62], [S * 1.05, r.range(-90, 90)], [x0 + r.range(-60, 90), S * a * 0.62]], [r.range(60, 120), r.range(110, 150), r.range(60, 120)]);
  p.outline(loop);
  perimeterRooms(p, Path.ring(loop), o, r.range(185, 240), () => ({}));
  const beyond = (x) => [[x, -S], [S * 2, -S], [S * 2, S], [x, S]], ring = offset(loop, o), tip = S * r.range(0.36, 0.46);
  p.hall(ring, { access: 1 });
  p.paintIn(ring, p.hall(null, { access: 2 }), beyond(tip - r.range(260, 330)));
  p.room(offset(loop, o + H), { use: 'court', access: 1, name: 'Atrium' });
  p.vault = p.paintIn(loop, p.room(null, VAULT), beyond(tip));
  const y = r.range(-0.12, 0.12) * S;
  p.front = p.room([[x0 - 90, y - 170], [x0 + o + 14, y - 170], [x0 + o + 14, y + 170], [x0 - 90, y + 170]], LOBBY); p.door = [x0, y];
}

export default {
  plans: { slab, crescent, trefoil, twins, flatiron },
  names: ['Halcyon Tower', 'Meridian House', 'Alder & Finch', 'Northlight', 'The Quill', 'Corvane Exchange', 'Sable Point', 'Osprey Court', 'Lantern Square', 'Vesper Row'],
  programme: {
    must: [['security'], ['canteen', 'kitchen'], ['server', 'plant'], ['wc']],
    fill: { office: 5, openplan: 3, meeting: 2.5, lounge: 1.2, gallery: 1, cafe: 0.8, archive: 1.2, mail: 0.8, executive: 1.6, boardroom: 1.4, store: 0.5, wc: 0.5, server: 0.6 },
  },
};
