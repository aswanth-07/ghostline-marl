// Core: the machine fortress. Closed shapes, thick walls, rings inside rings,
// and one way of thinking: everything looks at the middle.
import { Exact } from '../exact.js';
import { Path, block, bounds, ellipse, lerp, mix, ngon, offset, polar, sector, soften, TAU } from '../geom.js';
import { H, LOBBY, VAULT, beyond, heart, poly } from '../parts.js';
import { perimeterRooms } from '../plan.js';

// A gatehouse pushed out through the outer wall.
function gatehouse(p, a, R, deep = 0) {
  const { r } = p, w = r.range(236, 280), out = r.range(70, 130), form = p.opt('gate', ['horns', 'block', 'round']), c = polar([0, 0], R + out / 2 - deep / 2, a), b = block(...c, deep + out, w, a), cell = p.room(null, LOBBY);
  p.outline(b); p.paint(cell, b);
  if (form === 'round') { const e = ellipse(...polar([0, 0], R + out - 6, a), w * 0.3, w / 2, a); p.outline(e); p.paint(cell, e); } else if (form === 'horns') for (const k of [-1, 1]) { const h = block(...polar(polar([0, 0], R + out / 2 + 34, a), k * (w / 2 + 24), a + Math.PI / 2), out + 60, 52, a); p.outline(h); p.mass(h); }
  p.front = cell; p.door = polar([0, 0], R + out + (form === 'round' ? w * 0.3 : 0), a);
  return cell;
}

// Ring inside ring, each turned a little against the last, with the gates never
// in line with one another.
function keep(p) {
  const { r, t } = p, C = [0, 0], form = p.opt('form', ['hex', 'round', 'square', 'eight']), sides = { hex: 6, eight: 8, square: 4, round: 0 }[form], v = r.range(104, 122), d1 = r.range(118, 134), d2 = r.range(132, 152), a0 = r() * TAU, twist = p.opt('twist', [0, 1, 0.5]);
  const k = sides ? 1 / Exact.cos(Math.PI / sides) : 1, ring = (R, tw = 0) => (sides ? soften(ngon(0, 0, R * k, sides, a0 + tw), sides === 4 ? R * 0.16 : 14) : ellipse(0, 0, R)), slip = p.opt('centre', [0, 1, 0]) * r.range(26, 44), push = (loop, a = a0 + 1) => loop.map((q) => polar(q, slip, a));
  const r1 = v + H, r2 = r1 + d1, tw = twist * (sides ? Math.PI / sides : 0) * (sides === 4 ? 0.25 : 1);
  // a turned ring pokes its corners at the walls outside it: the walk gets wider to let them by
  const lean = sides ? Math.max(...ring(r2, tw).map(([x, y]) => Math.max(...Array.from({ length: sides }, (_, i) => { const a = a0 + ((i + 0.5) * TAU) / sides; return x * Exact.cos(a) + y * Exact.sin(a); })))) - r2 : 0;
  const r3 = r2 + H + 6 + Math.max(0, lean - 20), r4 = r3 + d2, cover = p.opt('outer', [1, 0.72, 0.5, 1]) * (t < 0.12 ? 0.8 : 1), face = a0 + (sides ? Math.PI / sides : 0) + r.int(sides || 6) * (TAU / (sides || 6));
  // the outer layer may be missing on one side, where the ring walk is the wall
  const gap = face + Math.PI + r.range(0.5, 1) * r.pick([-1, 1]), whole = ring(r4), half = (1 - cover) * Math.PI, keepIn = cover < 1 ? sector(C, 0, 3000, gap + half, gap - half + TAU) : null;
  const shell = (loop) => { if (!keepIn) return [loop]; const path = Path.ring(loop), pts = []; for (let s = 0; s < path.length; s += 9) { const q = path.at(s), a = Exact.atan2(q[1], q[0]), off = Math.abs(Exact.atan2(Exact.sin(a - gap), Exact.cos(a - gap))); if (off > half) pts.push([((a - gap) % TAU + TAU) % TAU, q]); } pts.sort((x, y) => x[0] - y[0]); return [[C, ...pts.map((q) => q[1])]]; };
  p.outline(ring(r3), ...shell(whole)); const pathOut = Path.ring(whole);
  perimeterRooms(p, pathOut, d2 + 4, r.range(180, 230), () => ({}));
  const walk = p.hall(ring(r3), { access: 1, name: 'Ring walk' });
  if (keepIn) { const bare = ring(r3); p.paint(walk, bare); }
  // inner layer, cut through by two passages that do not face the gate
  const inner = push(ring(r2 - slip * 0.4, tw)), cut = beyond(C, a0 + r.range(0.3, 0.6)); p.room(inner); perimeterRooms(p, Path.ring(inner), d1 + slip + 20, r.range(165, 215), () => ({ access: 2 }), { over: 0 }); void cut;
  const passes = p.opt('passages', [2, 3, 2]), pa = face + (passes === 3 ? Math.PI / 3 : Math.PI / 2) + r.range(-0.3, 0.3), core = p.hall(push(ring(r1, tw)), { access: 2, name: 'Inner ring' });
  for (let i = 0; i < passes; i++) p.paintIn(inner, core, block(...polar(polar(C, slip, a0 + 1), 300, pa + (i * TAU) / passes), 600, H, pa + (i * TAU) / passes));
  p.vault = p.room(push(p.opt('safe', ['same', 'round']) === 'same' ? ring(v, tw) : ellipse(0, 0, v)), VAULT);
  gatehouse(p, face, r4 - 4, d2 + 6);
  p.stretch(face + p.opt('axis', [0, Math.PI / 2]), p.opt('long', [1, 1.24, 1]));
}

// A star fort: bastions at the corners, a curtain of rooms between them, and a
// tower in the yard.
function star(p) {
  const { r, t } = p, n = p.opt('points', [5, 6, 4]), o = r.range(134, 152), inner = lerp(200, 268, t) + r.range(-6, 14), R = inner + H + o, k = 1 / Exact.cos(Math.PI / n), a0 = r() * TAU, step = TAU / n, body = ngon(0, 0, R * k, n, a0), where = p.opt('vault', ['tower', 'bastion', 'tower']), blunt = p.opt('bastions', ['arrow', 'round', 'arrow']), long = r.range(0.92, 1.18);
  const front = 0, gate = a0 + (front + 0.5) * step, deep = Math.floor(n / 2) + r.int(2), horns = Array.from({ length: n }, (_, i) => { const a = a0 + i * step, base = R * k, e = lerp(150, 178, t) * long * r.range(0.95, 1.06), w = n === 4 ? 148 : 136; if (blunt === 'round') return ellipse(...polar([0, 0], base - 4, a), e * 0.86, e * 0.86, a); const tip = polar([0, 0], base + e, a), s = (q) => polar(polar([0, 0], base + e * 0.16, a), q * w, a + Math.PI / 2), b = (q) => polar(polar([0, 0], base - e * 0.86, a), q * w * 0.5, a + Math.PI / 2); return soften([b(1), b(-1), s(-1), tip, s(1)].reverse(), [4, 34, 22, 34, 4].reverse()); });
  const fix = (l) => { let s = 0; for (let i = 0; i < l.length; i++) { const u = l[i], v = l[(i + 1) % l.length]; s += u[0] * v[1] - v[0] * u[1]; } return s < 0 ? l.slice().reverse() : l; };
  p.outline(body, ...horns.map(fix)); perimeterRooms(p, Path.ring(body), o, r.range(170, 215), () => ({}));
  horns.map(fix).forEach((loop, i) => { const cell = p.room(loop, where === 'bastion' && i === deep ? VAULT : {}); if (cell.use === 'vault') p.vault = cell; });
  const walk = p.hall(ngon(0, 0, (R - o) * k, n, a0), { access: 1, name: 'Wall walk' }); if (where === 'bastion') p.paintIn(ngon(0, 0, (R - o) * k, n, a0), p.hall(null, { access: 2, name: 'Wall walk' }), sector([0, 0], 0, 2000, a0 + (deep - 0.8) * step, a0 + (deep + 0.8) * step));
  const yard = ngon(0, 0, inner * k, n, a0);
  if (where === 'tower') { // the vault tower stands free, two covered passages lead to it
    const v = r.range(100, 114), court = p.room(yard, { use: p.opt('yard', ['court', 'void', 'court']), access: 1 }), dir = gate + Math.PI + r.range(-0.5, 0.5), split = r.range(1.7, 2.6);
    if (court.use === 'void') court.role = 'void';
    const lane = p.hall(null, { access: 2, name: 'Causeway' }); for (const a of [dir, dir + split]) p.paintIn(yard, lane, block(...polar([0, 0], 400, a), 800, H, a));
    const sh = (q) => (p.opt('tower', ['round', 'same']) === 'round' ? ellipse(0, 0, q) : ngon(0, 0, q * k, n, a0 + (n === 4 ? 0 : step / 2))); p.paint(lane, sh(v + H * 0.94)); p.vault = p.room(sh(v), VAULT); if (court.role !== 'void') p.join(court, lane, 'glass');
  } else heart(p, yard, p.opt('inside', ['rooms', 'void', 'lane']), walk);
  gatehouse(p, gate, R - 4, o + 6);
  p.stretch(gate + p.opt('axis', [0, Math.PI / 2]), p.opt('long', [1, 1.22, 1.1]));
}

// A shell: one corridor winding in to the middle, chambers that grow outward,
// and ribs that let you skip a whole turn if you have the nerve. With two arms
// it is a galaxy: the public walks in by one, everything goes out by the other.
function nautilus(p) {
  const { r, t } = p, arms = p.opt('arms', [1, 2]), u = 1 / arms, pair = arms > 1, d0 = r.range(112, 126), grow = p.opt('flare', [1, 2.6]) * r.range(12, 22), v = r.range(104, 118), hand = r.pick([-1, 1]), a0 = r() * TAU, squash = p.opt('oval', [1, 0.84, 0.92]);
  const turns = (pair ? lerp(0.86, 1, t) : lerp(1.56, 1.95, t) - (grow > 26 ? 0.14 : 0)) + r.range(-0.04, 0.06), from = pair ? r.range(0.2, 0.23) : r.range(0.42, 0.5), R = (q) => v + H * 0.52 + q * arms * (H + d0) + grow * q * q, depth = (q) => R(q + u) - R(q) - H, zero = () => 0;
  const edge = turns - u, end = turns - p.opt('mouth', [0.14, 0.11, 0.17]), last = r.range(0.86, 1.02), hub = v + H, rim = (q) => H / 2 + depth(q) * last, down = (q) => hub - 12 - R(q), ring = (q) => ellipse(0, 0, q, q * squash), first = pair ? r.range(0.44, 0.47) : r.range(0.8, 0.88);
  const arm = Array.from({ length: arms }, (_, i) => {
    const at = (q, off = 0) => { const a = a0 + hand * (q + i * u) * TAU, l = R(q) + off; return [Exact.cos(a) * l, Exact.sin(a) * l * squash]; };
    // a stretch of the arm between two offsets from the corridor's centre line
    const piece = (q0, q1, lo, hi) => { const n = Math.max(3, Math.round((q1 - q0) * 60)), x = [], y = []; for (let j = 0; j <= n; j++) { const q = lerp(q0, q1, j / n); x.push(at(q, lo(q))); y.push(at(q, hi(q))); } const loop = [...y, ...x.reverse()]; return hand > 0 ? loop : loop.reverse(); };
    const row = (q0, q1, size, lo, hi) => { const out = []; for (let q = q0; q < q1 - 0.01;) { const w = size() / (TAU * R(q) + 300), e = q1 - q - w < w * 0.55 ? q1 : q + w; out.push(piece(q, e, lo, hi)); q = e; } return out; };
    const mid = (q0, q1) => piece(q0, q1, () => -H / 2, () => H / 2), foot = piece(from, from + 0.16 * u, down, zero);
    const rooms = [...row(from, edge, () => r.range(165, 210), zero, (q) => H / 2 + depth(q) + 2), ...row(edge, end, () => r.range(180, 230), zero, rim), ...row(first, u + from, () => r.range(185, 225), down, zero)];
    return { at, mid, foot, rooms, mouth: piece(end - 0.001, turns, zero, rim), wedge: piece(from, first + 0.02, down, zero) };
  });
  p.outline(ring(hub)); for (const m of arm) p.outline(m.mid(from, turns), m.wedge, ...m.rooms, m.mouth);
  for (const m of arm) m.rooms.forEach((loop) => p.room(loop));
  if (pair) p.room(arm[1].mouth, { use: p.opt('tail', ['court', 'plant', 'canteen']) });
  const gate = p.opt('gate', [0.75, 0.95, 0.66]) * (pair ? 0.62 : 1), name = 'Spiral walk', far = p.hall(arm[0].mid(from, turns), { access: 1, name }), near = p.hall(arm[0].mid(from, gate), { access: 2, name }); if (pair) p.paint(near, arm[1].mid(from, turns));
  p.paint(near, ...arm.map((m) => m.foot), ring(hub));
  const rib = (cell, x, y) => p.paint(cell, block(...mix(x, y, 0.5), Exact.hypot(y[0] - x[0], y[1] - x[1]), H, Exact.atan2(y[1] - x[1], y[0] - x[0])));
  for (const q of p.opt('ribs', [[0.62, 0.86], [0.55, 0.78], [0.7, 0.9]]).map((q) => q * u)) if (q + u < end - 0.04 && q < edge) rib(far, arm[pair ? 1 : 0].at(q, H / 2 - 4), arm[0].at(q + u));
  const q = p.opt('inner', [1.12, 1.24, 1.02]) * u; for (const m of arm) rib(near, m.at(q, down(q) - 20), m.at(q, -H / 2 + 3)); // the short way to the middle
  p.front = p.room(arm[0].mouth, LOBBY); p.paint(p.front, arm[0].mid(end, turns)); p.door = arm[0].at(turns, depth(turns) * 0.4);
  p.vault = p.room(ring(v), VAULT);
}

// An eye: two curved walls that meet in points, slipped past each other, and
// the vault for a pupil.
function eye(p) {
  const { r, t } = p, W = lerp(520, 640, t) + r.range(-20, 30), h = lerp(318, 352, t) + r.range(-10, 14), slip = p.opt('slip', [0, 1, -1]) * r.range(50, 110), o = r.range(134, 150), heavy = p.opt('lids', [0, 0.34, -0.42]) * r.range(0.85, 1.1), cy = -h * heavy, v = r.range(104, 118), tips = p.opt('tips', ['sharp', 'round', 'cut']);
  // one lid may hang lower than the other, all the way to a half moon
  const bow = (k) => { const e = h * (1 + k * heavy); return [e, (W * W + e * e) / (2 * e)]; };
  const lid = (k) => { const [e, Rr] = bow(k), half = e > W ? Math.PI - Exact.asin(W / Rr) : Exact.asin(Math.min(1, W / Rr)), c = [(k * slip) / 2, k * (Rr - e)], up = k > 0; return Array.from({ length: 41 }, (_, i) => { const a = -Math.PI / 2 + lerp(-half, half, i / 40); return [c[0] + Exact.cos(a) * Rr, up ? c[1] + Exact.sin(a) * Rr : c[1] - Exact.sin(a) * Rr]; }); };
  const top = lid(1), bottom = lid(-1).reverse(); let loop = [...top, ...bottom].filter((q, i, l) => !i || Exact.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 2); const [x0, , x1] = bounds(loop), cap = tips === 'sharp' ? 34 : tips === 'round' ? 95 : 70;
  loop = loop.filter((q) => q[0] > x0 + cap && q[0] < x1 - cap); if (tips === 'round') loop = soften(loop, loop.map((_, i) => (i === 0 || i === loop.length - 1 || Math.abs(loop[i][0] - loop[(i + 1) % loop.length][0]) < 3 || Math.abs(loop[i][0] - loop[(i + loop.length - 1) % loop.length][0]) < 3 ? 60 : 0)));
  p.outline(loop); const ring = offset(loop, o), core = offset(loop, o + H), iris = p.opt('iris', ['round', 'eight', 'round']), sh = (q) => (iris === 'round' ? ellipse(0, 0, q) : ngon(0, 0, q * 1.05, 8, 0.39)), cx = p.opt('pupil', [0, 1, -1]) * r.range(60, 150), move = (l) => l.map(([x, y]) => [x + cx, y + cy]);
  perimeterRooms(p, Path.ring(loop), o, r.range(180, 230), () => ({}));
  const outer = p.hall(ring, { access: 1, name: 'Gallery of screens' });
  if (core.length > 2) { p.room(core); p.paintIn(core, p.room(null), beyond([cx, 0], 0)); const q = (Math.max(...core.map((u) => u[0])) + cx + v + H) / 2; p.paintIn(core, p.room(null), beyond([q, 0], 0)); const u = (Math.min(...core.map((u) => u[0])) + cx - v - H) / 2; p.paintIn(core, p.room(null), beyond([u, 0], Math.PI)); }
  p.paintIn(offset(loop, o - 38), p.hall(null, { access: 2, name: 'Iris' }), move(sh(v + H))); p.vault = p.room(move(sh(v)), VAULT); void outer; void poly;
  const side = cx ? -Math.sign(cx) : r.pick([-1, 1]), end = side > 0 ? x1 : x0, where = p.opt('entry', ['corner', 'lid', 'corner']);
  if (where === 'corner') { p.front = p.paintIn(loop, p.room(null, LOBBY), side > 0 ? beyond([end - 250, 0], 0) : beyond([end + 250, 0], Math.PI)); p.door = [end, 0]; } else { const k = r.pick([-1, 1]), x = side * W * r.range(0.25, 0.45), a = (k * Math.PI) / 2 - side * k * 0.2, [e, Rr] = bow(-k), y = k * (Rr - e) * -1 + k * Math.sqrt(Math.max(0, (Rr - x - (k * slip) / 2) * (Rr + x + (k * slip) / 2))), b = block(...polar([x, y], -o / 2 + 30, a), o + 76, r.range(240, 280), a); p.outline(b); p.front = p.room(b, LOBBY); p.paintIn(ring, outer, ring.length ? block(...polar([x, y], -o - H / 2, a), H, 320, a) : b); p.door = polar([x, y], 70, a); }
}

export default {
  plans: { keep, star, nautilus, eye },
  turn: 0.3,
  names: [['Citadel', 'Monolith', 'Obsidian', 'Sentinel', 'Axiom', 'Cipher', 'Null', 'Zenith', 'Paragon', 'Bastion', 'Omega', 'Vector', 'Helix'], ['Core', 'Nexus', 'Complex', 'Ark', 'Array', 'Keep']],
  rooms: { vault: ['The Core', 'Kernel vault'], lobby: ['Checkpoint', 'Intake hall'], office: ['Analysis office', 'Operations desk', 'Signals room', 'Cipher office'], openplan: ['Operations floor'], canteen: ['Refectory'], store: ['Spares store'], archive: ['Tape library', 'Cold archive'], plant: ['Reactor control', 'Power hall'], executive: ["Overseer's office"], meeting: ['Briefing room'], lounge: ['Rest pod'], hall: ['Service passage'], court: ['Mirror court'] },
  floors: { hall: 'steel', lobby: 'grate', office: 'rubber', vault: 'glass', archive: 'steel', store: 'steel', court: 'glass', canteen: 'tile', executive: 'dark', meeting: 'rubber', lounge: 'rubber' },
  programme: { must: [['security'], ['server', 'chiller'], ['suits', 'clean'], ['plant'], ['wc'], ['cells']], fill: { server: 2, office: 2.4, archive: 1.2, lab: 1, clean: 1, chiller: 1, plant: 0.8, meeting: 0.8, store: 0.6, lounge: 0.5, executive: 0.7, canteen: 0.8, wc: 0.4, openplan: 0.6 } },
};
