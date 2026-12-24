// Cryo: polar station. Pressed-metal modules with rounded corners, joined by
// corridors, dug into the ice where the wind is worst.
import { Path, block, bounds, ellipse, lerp, ngon, offset, polar, sector, soften, TAU } from '../geom.js';
import { H, LOBBY, VAULT, beyond, heart, poly } from '../parts.js';
import { inLoop } from '../../contract.js';
import { Exact } from '../exact.js';

// Six arms with side branches round a hexagonal hub.
function snowflake(p) {
  const { r, t } = p, n = p.opt('arms', [6, 5, 6]), inside = p.opt('hub', ['vault', 'lifts', 'void']), double = p.opt('ring', [1, 0, 1]) && t > 0.25, turn = r() * TAU, step = TAU / n, a = (i) => turn + i * step, k = 1 / Exact.cos(Math.PI / n), hex = (R, off = 0) => ngon(0, 0, R * k, n, turn + step / 2 + off);
  const core = r.range(104, 124), ring = core + H, mid = ring + r.range(122, 138), out = double ? mid + H : ring, front = 0, deep = Math.floor(n / 2) + (n === 5 ? r.int(2) : 0), lean = r.range(0.85, 1.15), wide = r.range(64, 72);
  const arms = Array.from({ length: n }, (_, i) => { const long = i === front || (i === deep && inside !== 'vault') ? 1 : i % 2 && r() < 0.4 ? 1 : 2; return { i, long, end: out + (i === front ? r.range(240, 275) : i === deep && inside !== 'vault' ? r.range(225, 260) : (long - 1) * 208 + lerp(212, 235, t) * r.range(0.97, 1.08)) }; });
  const branch = (q, d, s, l) => { const base = polar([0, 0], d, a(q.i)), dir = a(q.i) + s * lean, c = polar(base, l / 2, dir); return soften(block(...c, l, 2 * wide, dir), [6, 26, 26, 6]); };
  const parts = [];
  for (const q of arms) {
    const tip = polar([0, 0], q.end, a(q.i)), R = q.i === front ? r.range(135, 152) : r.range(102, 122), cap = r() < 0.5 ? ngon(...tip, R * 1.06, 6, a(q.i) + TAU / 12) : soften(ngon(...tip, R * 1.1, 6, a(q.i) + TAU / 12), 40);
    q.cap = cap; q.tip = tip; q.R = R;
    q.twigs = []; for (let j = 0; j < q.long; j++) for (const s of [-1, 1]) q.twigs.push(q.i === front || (q.i === deep && inside !== 'vault') ? block(...polar(polar([0, 0], (out + q.end) / 2 - 30, a(q.i)), s * (H / 2 + 62), a(q.i) + Math.PI / 2), q.end - out, 126, a(q.i)) : branch(q, out + 72 + j * 205, s, r.range(195, 235)));
    parts.push(...q.twigs, cap, block(...polar([0, 0], q.end / 2, a(q.i)), q.end, H, a(q.i)));
  }
  p.outline(hex(out), ...parts); if (!double) p.outline(hex(out));
  // tunnels in the ice from arm to arm, so that no arm is a dead end
  for (let j = 0, i = 1 + r.int(2); j < p.opt('tunnels', [2, 1, 3]) && i < n - 1; j++, i += n > 5 ? 2 : 1 + r.int(2)) { const u = arms[i], v = arms[i + 1], go = r.range(110, 190), way = new Path([u.tip, polar(u.tip, u.R + go, a(i) + TAU / 6), polar(v.tip, v.R + go, a(i + 1) - TAU / 6), v.tip], { bend: 130 }); p.outline(way.band(-H / 2, H / 2)); p.hall(way.band(-H / 2, H / 2), { access: i === deep || i + 1 === deep ? 2 : 1, name: 'Ice tunnel' }); }
  for (const q of arms) {
    for (const loop of q.twigs) p.room(loop);
    const access = q.i === front ? 0 : q.i === deep ? 2 : 1, end = q.i === front ? LOBBY : q.i === deep && inside !== 'vault' ? VAULT : {};
    p.hall(block(...polar([0, 0], (out + q.end) / 2 - 20, a(q.i)), q.end - out + 40, H, a(q.i)), { access: Math.max(q.i === front ? 0 : 1, access) });
    const cell = p.room(q.cap, end); if (q.i === front) { p.front = cell; p.door = polar(q.tip, q.R, a(q.i)); } if (end === VAULT) p.vault = cell;
  }
  if (double) {
    p.hall(hex(out), { access: 1, name: 'Outer ring' });
    for (let i = 0; i < n; i++) p.room(sector([0, 0], 0, out * 2, a(i), a(i + 1)).map((q) => q)).mask = 0;
    const cells = p.zones.splice(-n); p.mass(hex(mid)); cells.forEach((z) => p.zones.push({ ...z, mask: hex(mid) }));
    for (const i of p.opt('spokes', [[0, 2, 4], [1, 3, 5], [0, 3], [1, 2, 4]])) p.paintIn(hex(mid), p.hall(null, { access: 1 }), block(...polar([0, 0], mid / 2, a(i)), mid + 60, H, a(i)));
  }
  const hall = p.hall(hex(ring), { access: inside === 'vault' ? 2 : 1, name: 'Hub ring' }), h = heart(p, hex(core), inside, hall); if (inside === 'vault') p.vault = h;
}

// Modules on legs, coupled nose to tail along a bent spine, and a tunnel in the
// ice beside them for days when nobody goes outside.
function train(p) {
  const { r, t } = p, n = Math.round(lerp(4, 5.6, t) + r()), form = p.opt('form', ['ess', 'bow', 'hook', 'bar']), k = r.pick([-1, 1]), W = r.range(172, 196), lens = Array.from({ length: n }, (_, i) => (i === 0 ? r.range(210, 240) : r.range(210, 340))), neck = r.range(50, 74), L = lens.reduce((a, b) => a + b, 0) + neck * (n - 1);
  const go = (list) => { const pts = [[0, 0]]; for (const [f, a] of list) pts.push(polar(pts.at(-1), L * f * 1.04, a)); return new Path(pts, { bend: 520 }); };
  const path = form === 'bow' ? Path.arc([0, 0], L / 1.1, -0.55, 0.55) : form === 'ess' ? go([[0.34, 0], [0.34, k * 0.75], [0.36, -k * 0.1]]) : form === 'hook' ? go([[0.62, 0], [0.42, k * 1.1]]) : go([[1, 0]]);
  const mods = []; let s = 0; for (const l of lens) { mods.push([s, Math.min(path.length, s + l), W * r.range(0.86, 1.08), W * r.range(0.86, 1.08)]); s += l + neck; }
  const at = p.opt('vault', ['end', 'middle', 'end']) === 'end' ? n - 1 : Math.max(2, n - 2), side = r.pick([-1, 1]), loops = mods.map(([a, b, u, v]) => soften(path.band(-u, v, a, b), r.range(34, 62)));
  p.outline(path.band(-H / 2, H / 2, 0, mods.at(-1)[1] - 6), ...loops);
  const tunnels = [], dig = (i, j, sd) => { const a = mods[i], b = mods[j], sa = lerp(a[0], a[1], 0.55), sb = b[1] - b[0] > 280 ? b[0] + 106 : lerp(b[0], b[1], 0.5), far = Math.max(a[2], a[3], b[2], b[3]) + r.range(110, 190), pts = [path.at(sa, sd * W * 0.6), path.at(sa, sd * far), path.at(lerp(sa, sb, 0.5), sd * far * r.range(1, 1.14)), path.at(sb, sd * far), path.at(sb, sd * W * 0.6)]; const q = new Path(pts, { bend: 130 }); p.outline(q.band(-H / 2, H / 2)); tunnels.push([q, j >= at ? 2 : 1]); };
  if (n < 6) dig(0, at, side); else { dig(0, 2, side); dig(2, at, -side); }
  if (n > 4 && r() < 0.6) dig(1, 3, n < 6 ? -side : side);
  for (const [q, access] of tunnels) p.hall(q.band(-H / 2, H / 2), { access, name: 'Ice tunnel' });
  mods.forEach(([a, b, u, v], i) => {
    if (i === 0) { p.front = p.room(loops[0], LOBBY); p.door = polar(path.at(0), 40, path.angle(0) + Math.PI); return; }
    p.mass(loops[i]);
    for (const q of [-1, 1]) { const w = (q > 0 ? v : u) + 5, cells = b - a > 290 || (i === at && b - a > 330) ? [[a, lerp(a, b, r.range(0.42, 0.58))], [0, b]] : [[a, b]]; if (cells[1]) cells[1][0] = cells[0][1]; for (const [x, y] of cells) { const loop = path.band(Math.min(0, q * w), Math.max(0, q * w), x, y); const cell = p.paintIn(loops[i], p.room(null, i === at && q === side && !(p.vault && p.vault.done) ? VAULT : {}), loop); if (i === at && q === side && !p.vault) { p.vault = cell; cell.done = true; } } }
  });
  p.hall(path.band(-H / 2, H / 2, mods[0][1], mods.at(-1)[1] - 6), { access: 1, name: 'Spine' }); p.hall(path.band(-H / 2, H / 2, lerp(mods[at - 1][1], mods[at][0], 0.5), mods.at(-1)[1] - 6), { access: 2, name: 'Spine' });
}

// Deep storage: cold cells down the middle, work rooms along a saw-tooth edge.
function coldstore(p) {
  const { r, t } = p, L = lerp(840, 1200, t) + r.range(-40, 60), form = p.opt('form', ['bar', 'bow', 'bend']), c = r.range(92, 112), path = form === 'bow' ? Path.arc([0, 0], L / 0.8, -0.4, 0.4) : form === 'bend' ? new Path([[0, 0], [L * 0.5, 0], polar([L * 0.5, 0], L * 0.5, r.pick([-1, 1]) * r.range(0.5, 0.75))], { bend: 480 }) : new Path([[0, 0], [L, 0]]);
  const len = path.length, v0 = c + H, lob = r.range(170, 210), last = len - r.range(10, 50), teeth = [], lean = r.pick([-1, 1]), one = p.opt('teeth', ['both', 'one', 'both']), bare = r.pick([-1, 1]);
  for (const k of [-1, 1]) { const from = lob - r.range(0, 60), m = Math.max(2, Math.round((last - from) / (one === 'one' && k === bare ? 240 : 205))), w = (last - from) / m; for (let i = 0; i < m; i++) { const s0 = from + i * w, flat = one === 'one' && k === bare, d0 = flat ? 140 : lean > 0 ? 112 : 205, d1 = flat ? 140 : lean > 0 ? 205 : 112, q = [path.at(s0, k * (v0 - 1)), path.at(s0 + w, k * (v0 - 1)), path.at(s0 + w, k * (v0 + d1)), path.at(s0, k * (v0 + d0))]; teeth.push(k > 0 ? q : q.reverse()); } }
  const nose = p.opt('nose', ['round', 'square']) === 'round' ? ellipse(...path.at(lob * 0.4), lob * 0.75, v0 * 0.95, path.angle(0)) : soften(path.band(-v0 - 40, v0 + 40, -1, lob * 0.75), 50);
  p.outline(path.band(-v0, v0, 0, len), ...teeth, nose);
  teeth.forEach((q) => p.room(q));
  // some end in a cross block, like a hammer
  if (p.opt('head', [0, 1, 0])) { const far = path.extend(0, 190), over = r.range(70, 130), b = far.band(-v0 - over, v0 + over, len + 1, far.length); p.outline(b); const m = 3; for (let i = 0; i < m; i++) p.room(far.band(lerp(-v0 - over, v0 + over, i / m), lerp(-v0 - over, v0 + over, (i + 1) / m), len, far.length)); }
  const mid = lerp(lob, last, r.range(0.45, 0.6)), x1 = len - H * 0.98, near = p.hall(path.band(-v0, v0, lob - 30, mid), { access: 1 }), deep = p.hall(path.band(-v0, v0, mid, len), { access: 2 });
  p.front = p.room(path.band(-v0, v0, 0, lob), LOBBY); p.paint(p.front, offset(nose, -10)); p.paint(near, path.band(-v0, v0, lob, mid)); p.door = polar(path.at(0), -120, path.angle(0));
  // the middle row: long freezers, lanes between them, the vault among them
  const slots = [], list = p.opt('row', [['cold', 'lane', 'vault', 'cold'], ['cold', 'cold', 'lane', 'vault'], ['lifts', 'cold', 'vault', 'lane', 'cold'], ['cold', 'vault', 'lane', 'cold']]).slice(); if (t > 0.6 && list.length < 5) list.unshift('cold', 'lane');
  const size = { cold: 1, lane: 0, vault: 0.9, lifts: 0.8 }, fixed = list.filter((q) => q === 'lane').length * H, unit = (x1 - lob - fixed) / list.reduce((a, q) => a + size[q], 0); let s = lob;
  for (const kind of list) { const w = kind === 'lane' ? H : unit * size[kind], loop = path.band(-c, c, s, s + w); s += w; const hall = s > mid ? deep : near; if (kind === 'lane') p.paint(hall, loop); else if (kind === 'vault') p.vault = p.room(loop, VAULT); else if (kind === 'lifts') heart(p, loop, 'lifts', hall, 1); else if (w > 330) { p.room(path.band(-c, c, s - w, s - w / 2), { use: 'corestore' }); p.room(path.band(-c, c, s - w / 2, s), { use: 'corestore' }); } else p.room(loop, { use: 'corestore' }); slots.push(kind); }
}

// A cave in the ice with huts standing in it, and a wall of ice across.
function cave(p) {
  const { r, t } = p, S = lerp(420, 560, t), n = 11 + r.int(4), rough = poly(n, S, r() * TAU, r.range(1.15, 1.45), 0.13, r), loop = soften(rough, r.range(18, 40)), [x0, y0, x1, y1] = bounds(loop), wall = p.opt('wall', ['across', 'slant', 'along']), a = wall === 'across' ? r.range(-0.15, 0.15) : wall === 'slant' ? r.range(0.4, 0.75) * r.pick([-1, 1]) : Math.PI / 2 + r.range(-0.2, 0.2);
  p.outline(loop); const cavern = p.hall(loop, { use: 'cavern', access: 1 }), cut = polar([0, 0], S * r.range(0.02, 0.16), a), deep = p.paintIn(loop, p.hall(null, { use: 'cavern', access: 2 }), beyond(cut, a)), pods = [], face = a + Math.PI + r.range(-0.4, 0.4);
  const reach = (b) => { let best = 0; for (let d = 40; d < 3000; d += 8) { const q = polar([0, 0], d, b); if (inLoop(loop, ...q)) best = d; } return best; }, edge = (q) => { let m = Infinity; for (let i = 0; i < loop.length; i++) { const u = loop[i], v = loop[(i + 1) % loop.length], l = (v[0] - u[0]) * (v[0] - u[0]) + (v[1] - u[1]) * (v[1] - u[1]) || 1, f = Math.max(0, Math.min(1, ((q[0] - u[0]) * (v[0] - u[0]) + (q[1] - u[1]) * (v[1] - u[1])) / l)); m = Math.min(m, Exact.hypot(u[0] + f * (v[0] - u[0]) - q[0], u[1] + f * (v[1] - u[1]) - q[1])); } return m; };
  const f = reach(face), lock = soften(block(...polar([0, 0], f - 10, face), 230, r.range(210, 250), face), 34); pods.push({ c: polar([0, 0], f - 10, face), R: 150 });
  const side = (q) => (q[0] - cut[0]) * Exact.cos(a) + (q[1] - cut[1]) * Exact.sin(a);
  const vR = r.range(114, 132), tries = (R, ok) => { for (let i = 0; i < 260; i++) { const q = [r.range(x0, x1), r.range(y0, y1)]; if (!inLoop(loop, ...q)) continue; const e = edge(q), hug = e < R * 0.75 && e > R * 0.2, free = e > R + 84; if (!(hug || free) || (ok && !ok(q, free))) continue; const line = Math.abs(side(q)); if (line < R + 60 && line > R * 0.35) continue; if (pods.every((o) => Exact.hypot(o.c[0] - q[0], o.c[1] - q[1]) > o.R + R + 88)) { const o = { c: q, R, free }; pods.push(o); return o; } } return null; };
  const v = tries(vR, (q, free) => free && side(q) > vR + 60) || tries(vR, (q) => side(q) > vR + 60) || { c: polar(cut, vR + 90, a), R: vR }; v.vault = true; if (!pods.includes(v)) pods.push(v);
  for (let i = 0, m = Math.round(lerp(9, 14, t)); i < m; i++) tries(i < 3 ? r.range(120, 140) : r.range(86, 122));
  p.outline(lock);
  pods.slice(1).forEach((o, i) => { const kind = p.opt('huts', ['round', 'box', 'six']), dir = r() * TAU, w = r.range(0.86, 1.1), sh = kind === 'round' ? ellipse(...o.c, o.R, o.R * 0.94, dir) : kind === 'six' ? soften(ngon(...o.c, o.R * 1.08, 6, dir), 16) : soften(block(...o.c, o.R * 1.75 * w, (o.R * 1.75) / w, dir), 30); p.outline(sh); if (o.vault) { p.vault = p.room(sh, VAULT); return; } p.room(sh); if (o.R > 124) p.paintIn(sh, p.room(null), beyond(o.c, dir)); void i; });
  p.front = p.room(lock, LOBBY); p.door = polar([0, 0], f + 110, face); void deep; void cavern;
}

export default {
  plans: { snowflake, train, coldstore, cave },
  turn: 0.35,
  names: [['Halley', 'Aurora', 'Frostline', 'Polaris', 'Whiteout', 'Glacier', 'Borealis', 'Permafrost', 'Icefall', 'Hoarfrost', 'Snowdrift', 'Winterhold'], ['Station', 'Base', 'Outpost', 'Camp', 'Observatory', 'Post', 'Shelter']],
  rooms: { vault: ['Core vault', 'Deep freeze'], lobby: ['Airlock', 'Arrivals hall'], server: ['Data hall', 'Telemetry room'], security: ['Station control', 'Watch room'], plant: ['Heat plant', 'Generator room'], lounge: ['Wardroom', 'Common room'], canteen: ['Mess hall'], office: ['Base office', 'Survey office', 'Weather desk', 'Radio room'], archive: ['Survey archive'], executive: ["Station chief's cabin"], store: ['Dry store', 'Sled store'], hall: ['Corridor', 'Passage'] },
  floors: { hall: 'rubber', lobby: 'grate', canteen: 'rubber', lounge: 'carpet', store: 'steel', vault: 'ice', cavern: 'ice', executive: 'planks' },
  programme: { must: [['security'], ['canteen', 'kitchen'], ['lab', 'corestore'], ['plant', 'server'], ['wc'], ['bunks'], ['suits']], fill: { bunks: 2, corestore: 1.5, lab: 1.2, office: 1.4, medbay: 1, gym: 0.8, lounge: 1, store: 0.6, server: 0.7, plant: 0.6, archive: 0.5, executive: 0.7, meeting: 0.6, wc: 0.4 } },
};
