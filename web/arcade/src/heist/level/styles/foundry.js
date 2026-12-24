// Foundry: heavy industry. Long bays, a furnace drum, an engine roundhouse,
// sheds put up wherever there was room, chimneys at the corners.
import { Exact } from '../exact.js';
import { Path, block, ellipse, lerp, ngon, offset, polar, sector, soften, TAU } from '../geom.js';
import { H, LOBBY, VAULT } from '../parts.js';

// A chimney standing against the building: solid, round, seen from outside.
const stack = (p, at, R) => { p.outline(ellipse(...at, R)); p.mass(ellipse(...at, R)); };

// Rolling bays side by side, each as long as its work needed, offices across
// the front and a railway line that came later and cut the corner off.
function mill(p) {
  const { r, t } = p, n = p.opt('bays', [3, 3, 4]), form = p.opt('form', ['bow', 'slant', 'bar', 'slant']), office = r.range(158, 180), L = lerp(780, 1080, t) + r.range(-30, 60) - (n - 3) * 160, B = Array.from({ length: n }, () => r.range(196, 262)), k = r.pick([-1, 1]);
  const total = B.reduce((a, b) => a + b, 0) + (n - 1) * H, len0 = L + office + H, path = form === 'bow' ? (() => { const R = Math.max(len0 / 0.8, total * 1.35), a = len0 / R / 2; return Path.arc([0, 0], R, -a, a); })() : new Path([[0, 0], [len0, 0]]);
  const lanes = [], bays = []; let v = -total / 2;
  B.forEach((w, i) => { const far = len0 - (i === 0 || i === n - 1 ? r.range(60, 250) : r.range(0, 90)); bays.push([v, v + w, far]); v += w; if (i < n - 1) { lanes.push([v, v + H, i]); v += H; } });
  const s1 = office + H, reach = lanes.map(([, , i]) => Math.max(bays[i][2], bays[i + 1][2])), cross = lerp(s1, len0, r.range(0.48, 0.58)), deepBay = n === 3 ? p.opt('vault', [1, 0, 2]) : p.opt('vault', [1, 2, 3]);
  // the front range: offices, not quite as wide as the works, or a little wider
  const f0 = -total / 2 + r.range(-50, 90), f1 = total / 2 - r.range(-50, 90);
  p.outline(...bays.map(([a, b, far]) => path.band(a, b, office - 1, far)), ...lanes.map(([a, b], i) => path.band(a - 1, b + 1, office - 1, reach[i])), path.band(f0, f1, 0, office + 2), path.band(Math.min(f0, -total / 2), Math.max(f1, total / 2), office - 1, s1));
  const rails = p.opt('siding', [1, 1, 0]), railSide = deepBay === 0 ? 1 : deepBay === n - 1 ? -1 : k;
  // lean-tos along the long sides
  const lean = []; for (const side of [-1, 1]) { if (rails && side === railSide) continue; const bay = side < 0 ? bays[0] : bays[n - 1], edge = side < 0 ? bay[0] : bay[1]; let s = s1 + r.range(20, 120); for (let j = 0; j < p.opt(`lean${side}`, [2, 1, 2]) && s < bay[2] - 190; j++) { const w = r.range(170, 250), d = r.range(112, 150), loop = path.band(Math.min(edge - side, edge + side * d), Math.max(edge - side, edge + side * d), s, Math.min(bay[2], s + w)); p.outline(loop); lean.push([loop, s]); s += w + r.range(30, 160); } }
  const main = p.hall(path.band(Math.min(f0, -total / 2), Math.max(f1, total / 2), office, s1), { access: 1, name: 'Time-clock hall' });
  lanes.forEach(([a, b], i) => { p.paint(main, path.band(a, b, s1 - 1, cross + 1)); });
  const deep = p.hall(null, { access: 2, name: 'Crane walk' }); lanes.forEach(([a, b], i) => p.paint(deep, path.band(a, b, cross, reach[i])));
  bays.forEach(([a, b, far], i) => {
    const cut = cross - H / 2 + r.range(-40, 40), rest = far - cross - H / 2;
    if (cut - s1 > 390 && r() < 0.75) { const q = lerp(s1, cross - H / 2, r.range(0.36, 0.62)); p.room(path.band(a, b, s1, q)); p.room(path.band(a, b, q, cross)); } else p.room(path.band(a, b, s1, cross), b - a > 215 ? { use: r() < 0.7 ? 'mill' : 'workshop' } : {});
    if (i === deepBay) { const w = Math.max(200, Math.min(250, rest * 0.6)), z = rest - w > 150 ? far - w : cross + H / 2; if (z > cross + H / 2 + 10) p.room(path.band(a, b, cross, z)); p.vault = p.room(path.band(a, b, z, far), VAULT); }
    else if (rest > 400) { const q = lerp(cross, far, r.range(0.45, 0.6)); p.room(path.band(a, b, cross, q)); p.room(path.band(a, b, q, far)); } else p.room(path.band(a, b, cross, far));
  });
  p.paint(deep, path.band(-total / 2, total / 2, cross - H / 2, cross + H / 2));
  // the works railway
  if (rails) {
    const side = railSide, bay = side < 0 ? bays[0] : bays[n - 1], edge = side < 0 ? bay[0] : bay[1], sa = lerp(s1, cross, 0.3), va = r.range(130, 190), sb = Math.min(len0, bay[2] + 30), vb = -r.range(60, 120), a = path.at(sa, edge + side * va), b = path.at(sb, edge + side * vb), rail = new Path([a, b]).extend(r.range(20, 90), r.range(40, 130)), loop = rail.band(-78, 78);
    p.outline(loop); p.room(loop, { use: 'siding', access: 1 });
    const near = lerp(va, vb, (cross - sa) / (sb - sa)) - 78 * Exact.hypot(1, (vb - va) / (sb - sa)) + 10; // the crossing ends at the platform's edge
    if (near > 0) p.paint(deep, path.band(Math.min(edge - side * H, edge + side * near), Math.max(edge - side * H, edge + side * near), cross - H / 2, cross + H / 2));
  }
  lean.forEach(([loop]) => p.room(loop));
  const m = r.range(-0.18, 0.18) * total, w = r.range(125, 150);
  for (const [a, b] of [[f0, m - w], [m + w, f1]]) { const c = Math.max(1, Math.round((b - a) / 180)); for (let i = 0; i < c; i++) p.room(path.band(lerp(a, b, i / c), lerp(a, b, (i + 1) / c), 0, office)); }
  p.front = p.room(path.band(m - w, m + w, 0, office), LOBBY); p.outline(path.band(m - w + 20, m + w - 20, -40, 10)); p.paint(p.front, path.band(m - w + 20, m + w - 20, -40, 10)); p.door = path.at(0, m);
  for (const s of p.opt('stacks', [[0.3, 0.8], [0.55], [0.2, 0.5, 0.85]])) { const side = rails ? -railSide : r.pick([-1, 1]), bay = side < 0 ? bays[0] : bays[n - 1]; stack(p, path.at(lerp(s1, bay[2], s), (side < 0 ? bay[0] - 24 : bay[1] + 24)), r.range(34, 46)); }
  if (form === 'slant') { const q = r.range(0.24, 0.42) * r.pick([-1, 1]); p.transform(([x, y]) => [x + y * q, y]); } // the site was never square
}

// The furnace drum with its stoves, and ranges thrown out from it like the
// arms of a crane.
function furnace(p) {
  const { r, t } = p, R = lerp(212, 256, t) + r.range(-8, 16), core = r.range(72, 90), out = R + H, n = p.opt('tails', [3, 2, 3]), spin = p.opt('swing', [0.55, 0.9, 0.25]) * r.pick([-1, 1]), a0 = r() * TAU, C = [0, 0], shape = p.opt('drum', ['round', 'eight', 'round']);
  const drum = (q) => (shape === 'round' ? ellipse(0, 0, q) : ngon(0, 0, q * 1.05, 8, a0)), W = r.range(150, 172), gap = TAU / n;
  const tails = Array.from({ length: n }, (_, i) => { const a = a0 + i * gap + (i ? r.range(-0.18, 0.18) : 0), l = (n === 2 ? 560 : 440) * lerp(0.86, 1.2, t) * r.range(0.9, 1.12) * (i === 0 ? 0.82 : 1), p0 = polar(C, R - 4, a), p1 = polar(C, out + l * 0.34, a); return { a, i, path: new Path([p0, p1, polar(p1, l * 0.72, a + spin * (i % 2 && n === 2 ? -1 : 1))], { bend: 360 }) }; });
  const deep = n === 3 ? 1 + r.int(2) : 1, stoves = [];
  for (let i = 0; i < n; i++) { const m = p.opt(`stoves${i}`, [2, 0, 3]), mid = a0 + (i + 0.5) * gap; for (let j = 0; j < m; j++) { const q = r.range(84, 98); stoves.push(ellipse(...polar(C, out + q * 0.72, mid + (j - (m - 1) / 2) * 0.52 * (330 / out)), q)); } }
  for (const q of tails) p.outline(q.path.band(-W, W, 30)); p.outline(...stoves, drum(out));
  stoves.forEach((loop) => p.room(loop));
  for (const { i, path } of tails) {
    const len = path.length, end = len - r.range(185, 215), access = i === 0 ? 0 : i === deep ? 2 : 1, s0 = 12;
    for (const k of [-1, 1]) p.strip(path, k * (H / 2), k * W, s0, i === 0 ? end - 0 : end, r.range(175, 225));
    p.hall(path.band(-H / 2, H / 2, 20, end + 1), { access: Math.max(1, access) });
    const tip = path.band(-W, W, end, len);
    if (i === 0) { p.front = p.room(tip, LOBBY); const nose = ellipse(...path.at(len - 40), 110, W * 0.86, path.angle(len)); if (p.opt('nose', [0, 1])) { p.outline(nose); p.paint(p.front, offset(nose, -8)); } p.door = path.at(len); } else if (i === deep) p.vault = p.room(tip, VAULT); else p.room(tip, { use: p.opt('third', ['loading', 'mill', 'siding']), access: 1 });
  }
  // the conveyor gallery: a second way round between the ends of the ranges
  for (let i = 0; i < n; i++) if (n === 2 || i !== p.opt('open', [2, 1, 0])) {
    const u = tails[i], v = tails[(i + 1) % n], su = u.path.length * r.range(0.62, 0.7), sv = v.path.length * r.range(0.62, 0.7), a = u.path.at(su, W * 0.7), b = v.path.at(sv, -W * 0.7);
    let way = null; for (let far = r.range(60, 110); far < 420 && !way; far += 60) { way = new Path([a, u.path.at(su, W + far), v.path.at(sv, -W - far), b], { bend: 120 }); if (!Array.from({ length: 30 }, (_, j) => way.at((way.length * j) / 29)).every(([x, y]) => Exact.hypot(x, y) > out + 70)) way = null; } if (!way) continue;
    p.outline(way.band(-H / 2, H / 2)); const g = p.hall(null, { access: i === deep || (i + 1) % n === deep ? 2 : 1, name: 'Conveyor gallery' }), inside = way.band(-H / 2, H / 2, W * 0.3 - 1, way.length - W * 0.3 + 1); p.paint(g, inside);
  }
  p.hall(drum(out), { access: 1, name: 'Furnace gallery' });
  p.room(drum(R), { use: 'casting', access: 1, focus: C, core }); p.mass(ellipse(0, 0, core)); // the furnace itself
}

// An engine roundhouse: stalls in a fan about the turntable, a passage behind
// them, workshops behind that, and a gatehouse in the gap.
function roundhouse(p) {
  const { r, t } = p, n = Math.max(3, Math.round(lerp(4, 6, t) + r.range(-0.3, 0.3)) + p.opt('stalls', [1, -1, 0])), Y = lerp(196, 236, t) + r.range(-8, 14), D = r.range(196, 236), back = Y + D, out = back + H, facet = p.opt('walls', ['facets', 'round', 'facets']), wide = r.range(0.62, 0.74), sweep = Math.min(4.7, n * wide), a0 = -sweep / 2, C = [0, 0], step = sweep / n, where = p.opt('vault', ['tower', 'stall', 'end']);
  const rim = (R, i0 = 0, i1 = n) => { const k = facet === 'round' ? 0 : 1; if (!k) return Path.arc(C, R, a0 + i0 * step, a0 + i1 * step).p; return Array.from({ length: i1 - i0 + 1 }, (_, i) => polar(C, R / Exact.cos(step / 2), a0 + (i0 + i) * step)); };
  const slab = (R0, R1, i0 = 0, i1 = n) => [...rim(R1, i0, i1), ...rim(R0, i0, i1).slice().reverse()], deep = where === 'end' ? n - 1 : Math.max(1, Math.floor(n / 2) + r.int(2) - (n > 4 ? 0 : 1));
  const shops = []; for (let i = 0; i < n; i++) shops.push(r() < p.opt('shops', [0.85, 0.55, 1]) || Math.abs(i - deep) < 1 ? r.range(132, 168) : 0);
  p.outline(slab(Y - 10, out), ellipse(0, 0, Y + 6)); shops.forEach((d, i) => { if (d) p.outline(slab(out - 2, out + d, i, i + 1)); });
  // the gap: gatehouse in the middle, two cross passages from the yard to the back
  const g = TAU - sweep, mid = Math.PI, gate = Y + r.range(168, 200), side = (k) => (k < 0 ? a0 + sweep : a0 + TAU), pass = [1, -1].map((k) => { const a = k > 0 ? a0 : a0 + sweep, d = polar([0, 0], 1, a - (k * Math.PI) / 2); return [polar(C, Y - 30, a), polar(C, facet === 'round' ? out : out / Exact.cos(step / 2), a), d, k]; });
  const lanes = pass.map(([u, v, d]) => { const w = H; return [u, v, [v[0] + d[0] * w, v[1] + d[1] * w], [u[0] + d[0] * w, u[1] + d[1] * w]]; }), square = (l) => (((l[1][0] - l[0][0]) * (l[2][1] - l[1][1]) - (l[1][1] - l[0][1]) * (l[2][0] - l[1][0])) < 0 ? l.slice().reverse() : l);
  const house = sector(C, 0, gate, side(-1), side(1)); void g; p.outline(house, ...lanes.map(square));
  const cut = 0.36 + 34 / Y; // half the lobby's angle
  p.room(sector(C, 0, gate, side(-1), mid - cut)); p.room(sector(C, 0, gate, mid + cut, side(1))); p.front = p.room(sector(C, 0, gate, mid - cut, mid + cut), LOBBY); p.door = polar(C, gate, mid);
  if (p.opt('porch', [1, 0])) { const b = block(...polar(C, gate + 10, mid), 90, 2 * Exact.sin(cut) * gate * 0.82, mid); p.outline(b); p.paint(p.front, b); }
  shops.forEach((d, i) => { if (!d) return; const loop = slab(out - 1, out + d, i, i + 1); if (where === 'tower' && i === deep) { const c = polar(C, out + 105, a0 + (i + 0.5) * step), v = r.range(112, 128), sh = p.opt('tower', ['round', 'square']) === 'round' ? ellipse(...c, v) : ngon(...c, v * 1.25, 4, a0 + (i + 0.5) * step + Math.PI / 4); p.outline(sh); p.room(loop); p.vault = p.room(sh, VAULT); } else p.room(loop); });
  const near = p.hall(slab(back, out), { access: 1, name: 'Back passage' }), far = p.hall(slab(back, out, Math.max(0, deep - 1), Math.min(n, deep + 2)), { access: 2, name: 'Back passage' }); void far;
  lanes.forEach((l) => p.paint(near, square(l)));
  for (let i = 0; i < n; i++) { const v = where !== 'tower' && i === deep, use = v ? VAULT : i % 2 ? { use: r.pick(['workshop', 'mill']) } : {}, c = p.room(slab(Y, back, i, i + 1), use); if (v) p.vault = c; }
  const yard = p.room(facet === 'round' ? ellipse(0, 0, Y) : ngon(0, 0, (Y + 4) / Exact.cos(step / 2), Math.max(8, Math.round(TAU / step)), a0), { use: 'yard', access: 1, focus: C, name: 'Turntable yard' });
  if (where !== 'tower') p.join(yard, p.vault, 'none');
  for (const i of [0, n - 1]) if (r() < 0.6) stack(p, polar(C, out + (shops[i] || 0) + 20, a0 + (i + (i ? 0.75 : 0.25)) * step), r.range(32, 42));
  p.stretch(p.opt('axis', [Math.PI / 2, 0]), p.opt('long', [1, 1.2, 1]));
}

// Sheds of every size on an old site, tied together afterwards by galleries.
function sheds(p) {
  const { r, t } = p, n = Math.round(lerp(4.6, 6.6, t)), size = lerp(0.86, 1, t), R = Math.max(468, (n * 505) / TAU) * lerp(0.94, 1.02, t), squash = r.range(0.86, 1), a0 = r() * TAU, centre = p.opt('centre', ['vault', 'casting', 'yard']), front = 0, deep = Math.floor(n / 2) + (n % 2 ? r.int(2) : 0);
  const at = Array.from({ length: n }, (_, i) => { const a = a0 + ((i + r.range(-0.12, 0.12)) * TAU) / n, q = R * r.range(0.93, 1.1); return [Exact.cos(a) * q, Exact.sin(a) * q * squash]; });
  const kinds = p.opt('mix', [['big', 'split', 'saw', 'split', 'big', 'saw'], ['split', 'saw', 'big', 'split', 'saw', 'big'], ['saw', 'split', 'split', 'big', 'split', 'saw']]);
  const items = at.map((c, i) => { // each shed stands squarely across the way through it
    const u = at[(i + n - 1) % n], w = at[(i + 1) % n], dir = Exact.atan2(w[1] - u[1], w[0] - u[0]) + r.range(-0.12, 0.12), kind = i === front ? 'gate' : i === deep && centre !== 'vault' ? 'vault' : kinds[i % 6];
    const W = kind === 'vault' ? r.range(230, 260) : size * (kind === 'big' ? r.range(270, 320) : kind === 'gate' ? r.range(260, 300) : r.range(290, 350)), h = kind === 'vault' ? r.range(215, 245) : kind === 'big' ? r.range(215, 250) : kind === 'gate' ? r.range(230, 260) : r.range(355, 400);
    return { c, dir, kind, w: W, h, i, out: Exact.cos(dir + Math.PI / 2 - Exact.atan2(c[1], c[0])) > 0 ? 1 : -1 };
  });
  const ring = new Path(items.flatMap((o) => [-1, 1].map((k) => polar(o.c, k * (o.w / 2 + 40), o.dir))), { closed: true, bend: 130 });
  const shape = (o) => { const b = block(...o.c, o.w, o.h, o.dir); if (o.kind !== 'saw') return o.kind === 'gate' ? soften(b, 26) : b; const l = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.36], [0.04, 0.52], [0, 0.38], [-0.5, 0.54]], q = l.map(([x, y]) => polar(polar(o.c, x * o.w, o.dir), y * o.h * o.out, o.dir + Math.PI / 2)); return o.out > 0 ? q : q.reverse(); };
  // small additions leaning on the big sheds
  const extra = []; for (const o of items) if (o.kind === 'big') { const m = 2, x0 = r.range(-0.1, 0.1) * o.w; for (let j = 0; j < m; j++) { const w = r.range(125, 155), d = r.range(110, 138), x = x0 + (j - 0.5) * 150; extra.push(block(...polar(polar(o.c, x, o.dir), (o.h / 2 + d / 2 - 2) * o.out, o.dir + Math.PI / 2), w, d, o.dir)); } }
  const vr = r.range(106, 120), mid = [0, 0], heartShape = centre === 'vault' ? p.opt('safe', ['round', 'square']) === 'round' ? ellipse(...mid, vr) : block(...mid, vr * 1.9, vr * 1.8, r() * TAU) : centre === 'casting' ? ellipse(...mid, r.range(150, 175), r.range(140, 165)) : ellipse(...mid, r.range(140, 165));
  // ways across the middle, always aimed at a shed that the covered way runs through
  const open = items.filter((o) => o.kind === 'split' || o.kind === 'saw'), first = r.int(open.length), spokes = Array.from({ length: Math.min(open.length, p.opt('spokes', [2, 3, 2])) }, (_, j) => new Path([mid, open[(first + j * (open.length > 3 ? 2 : 1)) % open.length].c]));
  p.outline(ring.band(-H / 2, H / 2), ...items.map(shape), ...extra, heartShape, ...spokes.map((q) => q.band(-H / 2, H / 2)));
  const walk = p.hall(ring.band(-H / 2, H / 2), { access: 1, name: 'Covered way' }); spokes.forEach((q) => p.paint(walk, q.band(-H / 2, H / 2)));
  extra.forEach((loop) => p.room(loop));
  items.forEach((o) => {
    const loop = shape(o), a = o.dir;
    if (o.kind === 'gate') { p.front = p.room(loop, LOBBY); p.door = polar(o.c, o.h / 2, Exact.atan2(o.c[1], o.c[0])); return; }
    if (o.kind === 'vault') { p.vault = p.room(loop, VAULT); return; }
    if (o.kind === 'big') { p.room(loop, { use: r.pick(['mill', 'workshop', 'coils']) }); return; }
    // the gallery runs straight through; rooms on both sides of it
    p.room(loop); const x = r.range(-40, 40), s = r.pick([-1, 1]); p.paintIn(loop, p.room(null), sector(polar(o.c, x, a), 0, 900, s > 0 ? a : a + Math.PI / 2, s > 0 ? a + Math.PI / 2 : a + Math.PI));
    p.paintIn(loop, walk, ring.band(-H / 2, H / 2), ...spokes.map((q) => q.band(-H / 2, H / 2)));
  });
  if (centre === 'vault') { spokes.forEach((q) => p.hall(q.band(-H / 2, H / 2, 0, vr + 118), { access: 2, name: 'Strong way' })); p.vault = p.room(heartShape, VAULT); } else if (centre === 'casting') p.room(heartShape, { use: 'casting', access: 1 }); else p.room(heartShape, { use: 'yard', access: 1, focus: mid });
  for (const o of items) if (o.kind !== 'gate' && r() < 0.45) stack(p, polar(polar(o.c, o.w / 2 - 20, o.dir), (o.h / 2 - 4) * o.out, o.dir + Math.PI / 2), r.range(30, 40));
}

export default {
  plans: { mill, furnace, roundhouse, sheds },
  turn: 0.35,
  names: [['Blackwater', 'Ironbridge', 'Coldharbour', 'Vulcan', 'Hammerfall', 'Redhill', 'Anvil', 'Cinder', 'Kilnmoor', 'Steelgate', 'Bessemer', 'Slagfield', 'Copperhead'], ['Works', 'Foundry', 'Mill', 'Steelworks', 'Ironworks', 'Forge']],
  rooms: { vault: ['Bullion store', 'Alloy vault'], lobby: ['Gatehouse', 'Time office'], server: ['Switch house'], security: ['Works police post', 'Gate control'], plant: ['Boiler house', 'Blower room', 'Compressor room'], canteen: ['Works canteen'], office: ['Works office', 'Drawing office', 'Wages office', "Foreman's office"], archive: ['Pattern store', 'Drawing store'], executive: ["Works manager's office"], store: ['Tool crib', 'Oil store'], lab: ['Assay office'], hall: ['Works passage'] },
  floors: { hall: 'concrete', lobby: 'brick', office: 'planks', executive: 'planks', store: 'brick', canteen: 'brick', vault: 'steel', archive: 'planks', lounge: 'planks' },
  programme: { must: [['security'], ['mill'], ['changing', 'wc'], ['canteen', 'kitchen'], ['plant'], ['coils'], ['loading']], fill: { workshop: 3, coils: 1.6, mill: 1.2, office: 1.8, plant: 0.8, lab: 0.7, archive: 0.8, store: 0.6, executive: 0.8, lounge: 0.5, meeting: 0.5, server: 0.4, wc: 0.5 } },
};
