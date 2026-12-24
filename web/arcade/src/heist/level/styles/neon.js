// Neon: the night district. A theatre, a club that looks like a bunch of
// grapes, a crooked shopping street, a film lot.
import { Exact } from '../exact.js';
import { Path, block, ellipse, lerp, offset, polar, sector, soften, TAU } from '../geom.js';
import { H, LOBBY, VAULT, beyond, heart, poly, tower } from '../parts.js';
import { perimeterRooms } from '../plan.js';

// Seats in a fan before the stage, a curved foyer behind them, and backstage
// the long way round.
function theatre(p) {
  const { r, t } = p, form = p.opt('form', ['fan', 'box', 'round']), box = form === 'box', s = form === 'round' ? r.range(1.18, 1.4) : r.range(0.62, 0.85), R = (form === 'round' ? lerp(400, 480, t) : lerp(500, 640, t)) + r.range(-20, 30), o = r.range(140, 165), Y = box ? r.range(205, 235) : r.range(165, 190), where = p.opt('vault', ['stage door', 'box', 'wing']), wings = p.opt('wings', [2, 1, 2]), A = [0, 0], one = r.pick([-1, 1]);
  const turnX = box ? r.range(180, 230) : Y / Exact.tan(s), back = -r.range(20, 60), depth = r.range(170, 200), s2 = s + (H + 30) / R, side = 138, X = back - H;
  const arms = [-1, 1].map((k) => new Path([[X, k * Y], [Math.max(turnX, back + 90), k * Y], box ? [R + H / 2, k * Y] : polar(A, R + H / 2, k * (s + 0.02))], { bend: form === 'round' ? 150 : 260 }));
  // the foyer wraps the back of the house: an arc, or a long bar that may run out past one side
  const arc = box ? new Path([[R + H, -Y - (one < 0 ? r.range(230, 380) : r.range(50, 90))], [R + H, Y + (one > 0 ? r.range(230, 380) : r.range(50, 90))]]) : Path.arc(A, R + H, -s2, s2), len = arc.length, foyer = box ? arc.band(H, -o) : sector(A, 0, R + H + o, -s2, s2), rear = block(X - depth / 2 + 5, 0, depth + 10, 2 * (Y + H / 2 + 60)), tail = soften(rear, r.range(10, 90));
  p.outline(foyer, tail, block((X + (box ? R + 10 : turnX + 260)) / 2, 0, (box ? R + 10 : turnX + 260) - X, 2 * Y));
  arms.forEach((q, i) => p.outline(q.band(-H / 2, H / 2)));
  // side rooms along the aisles, but a full half circle leaves no room for them
  const dress = arms.map((q, i) => { const k = i ? 1 : -1; if ((wings < 2 && k !== one) || (form === 'round' && s > 1.27)) return []; const e = q.length - r.range(60, 160), b = q.band(k * H / 2 - k, k * (H / 2 + side), 40, e); p.outline(b); return p.strip(q, k * H / 2, k * (H / 2 + side), 40, e, r.range(180, 230)); });
  // foyer: the lobby in the middle, a bar on one side, shops or a gallery on the other
  const w = r.range(120, 160), m = len / 2 + r.range(-0.12, 0.12) * len, first = r.pick([-1, 1]);
  const left = p.strip(arc, 0, -o, 0, m - w, r.range(190, 250), (i) => ({ access: 0, use: i === 0 && first < 0 ? 'bar' : undefined })), right = p.strip(arc, 0, -o, m + w, len, r.range(190, 250), (i) => ({ access: 0, use: i === 0 && first > 0 ? 'bar' : undefined }));
  p.front = p.room(arc.band(0, -o - 60, m - w, m + w), LOBBY); p.door = arc.at(m, -o);
  // behind the stage
  const crew = new Path([[X, Y + H / 2 + 60], [X, -Y - H / 2 - 60]]);
  p.strip(crew, 0, -depth - 10, 0, crew.length, r.range(170, 210));
  const passage = p.hall(block(X + H / 2, 0, H, 2 * (Y + H / 2)), { access: 2, name: 'Stage door passage' });
  const house = p.room(box ? block((turnX + R) / 2, 0, R - turnX, 2 * Y) : sector(A, 0, R, -s, s), { use: 'theatre', access: 0, focus: [turnX * 0.4, 0] }); p.paint(house, block(turnX / 2 + 130, 0, turnX + 260, 2 * Y));
  const stage = p.room(block((back + Math.max(turnX, back + 90) + 30) / 2, 0, Math.max(turnX, back + 90) + 30 - back, 2 * Y), { use: 'backstage', access: 1, name: 'Main stage' }); p.join(stage, house, 'open');
  const halls = arms.map((q) => p.hall(q.band(-H / 2, H / 2), { access: 1, name: 'Side aisle' })); p.hall(arc.band(H, 0), { access: 0, name: 'Grand foyer' }); p.paint(p.front, arc.band(16, -o - 60, m - w * 0.7, m + w * 0.7));
  if (where === 'box') p.vault = p.paintIn(foyer, p.room(null, VAULT), arc.band(0, -o - 40, first < 0 ? len - 250 : 0, first < 0 ? len : 250)); else if (where === 'wing') { const i = one > 0 ? 1 : 0, cell = dress[i].at(-1); if (cell) { Object.assign(cell, VAULT, { role: 'room' }); p.vault = cell; } }
  if (!p.vault) p.vault = p.room(block(X - depth / 2, r.range(-60, 60), depth + 40, 240), VAULT);
  void left; void right; void halls; void passage;
}

// A dance floor in the round. Booths bulge out of it on every side.
function club(p) {
  const { r, t } = p, inside = p.opt('inside', ['floor', 'vault', 'floor']), pair = p.opt('rooms', [1, 2, 1]), core = inside === 'vault' ? r.range(104, 118) : 0, R1 = inside === 'vault' ? core + H + r.range(130, 150) : r.range(215, 250), ring = R1 + H, a0 = r() * TAU;
  // Bubbles round a ring corridor, sized at random, big ones where they matter.
  const blow = (c, ring0, from, to, plan) => { const out = []; let a = from; for (let i = 0; a < to - 0.1; i++) { const big = plan(i), R = big || r.range(84, 118), da = 2 * Exact.asin(Math.min(0.95, (R * 0.96) / (ring0 + R * 0.55))); if (a + da > to + 0.12) break; const m = a + da / 2; out.push({ a: m, R, c: polar(c, ring0 + R * 0.55, m), i }); a += da; } const slack = (to - a) / Math.max(1, out.length); out.forEach((b, i) => { b.a += slack * (i + 0.5); b.c = polar(c, ring0 + b.R * 0.55, b.a); }); return out; };
  const R2 = pair > 1 ? r.range(118, 150) : 0, ring2 = R2 + H, C2 = pair > 1 ? polar([0, 0], ring + ring2 + 22, a0) : null, gapA = pair > 1 ? 0.75 : 0;
  const deepAt = 2 + r.int(2), first = blow([0, 0], ring, a0 + gapA, a0 + TAU - gapA, (i) => (i === 0 ? 138 : i === deepAt + 2 && inside !== 'vault' && pair < 2 ? 135 : i % 3 === 1 ? r.range(118, 142) : 0));
  const second = C2 ? blow(C2, ring2, a0 + Math.PI + 0.95, a0 + 3 * Math.PI - 0.95, (i) => (i === 1 ? 132 : 0)) : [];
  const all = [...first, ...second], shape = (b) => ellipse(...b.c, b.R, b.R * r.range(0.92, 1.04), b.a), loops = all.map(shape);
  p.outline(ellipse(0, 0, ring + 46), ...loops, ...(C2 ? [ellipse(...C2, ring2 + 46)] : []));
  p.mass(ellipse(0, 0, ring + 46)); if (C2) p.mass(ellipse(...C2, ring2 + 46));
  all.forEach((b, i) => { const isFront = i === 0, isVault = !C2 ? inside !== 'vault' && b.i === deepAt + 2 : inside !== 'vault' && i === first.length + 1; const cell = p.room(loops[i], isFront ? LOBBY : isVault ? VAULT : b.R < 112 ? { use: r() < 0.62 ? 'karaoke' : undefined } : {}); if (isFront) { p.front = cell; p.door = polar(b.c, b.R, b.a); } if (isVault) p.vault = cell; });
  const hall = p.hall(ellipse(0, 0, ring), { access: 1, name: 'Mirror corridor' }), deepA = C2 ? a0 : first[Math.min(first.length - 1, deepAt + 2)].a; const dark = p.hall(sector([0, 0], 0, ring, deepA - 0.95, deepA + 0.95), { access: 2 });
  if (C2) { p.paint(dark, block(...polar([0, 0], ring + 16, a0), 116, 150, a0)); p.paint(dark, ellipse(...C2, ring2)); heart(p, ellipse(...C2, R2), p.opt('second', ['rooms', 'void', 'court']), dark); }
  const floor = p.room(ellipse(0, 0, R1), { use: 'club', access: 0, focus: [0, 0], island: core ? core + H : 0 });
  p.join(floor, hall, 'open');
  if (inside === 'vault') { p.hall(ellipse(0, 0, core + H * 0.86), { access: 2, name: 'Velvet ring' }); p.vault = p.room(ellipse(0, 0, core), VAULT); }
  if (!C2) p.stretch(a0 + p.opt('axis', [0, 1.57, 0.8]), p.opt('long', [1.22, 1, 1.12]));
}

// A crooked street under neon with shops on both sides, and the alley behind.
function street(p) {
  const { r, t } = p, form = p.opt('form', ['vee', 'ring', 'ess', 'tee']), W = r.range(62, 72), shop = r.range(150, 172), back = r.range(130, 148), k = r.pick([-1, 1]);
  if (form === 'ring') { // a loop of street round one big house of entertainment
    const inner = soften(poly(p.opt('block', [4, 3, 5]), lerp(255, 310, t), r() * TAU, 1.2, 0.1, r), r.range(60, 130)), road = offset(inner, -2 * W), out = offset(road, -shop), a = r() * TAU, big = r.pick(['arcade', 'club']);
    p.outline(out); perimeterRooms(p, Path.ring(out), shop, r.range(170, 220), (_, i) => (i % 3 ? { access: 0 } : { access: 1 }));
    const lane = p.hall(road, { use: 'street', access: 0 }), bulge = p.opt('annex', ['far', 'side']) === 'far' ? a + Math.PI : a + 1.7, reach = Math.max(...out.map((q) => q[0] * Exact.cos(bulge) + q[1] * Exact.sin(bulge)));
    const c = polar([0, 0], reach + 70, bulge), v = r.range(112, 128), ann = ellipse(...c, v + H + 0, v + H, 0); // the vault house, joined on behind the shops
    p.outline(ellipse(...c, v + H)); p.hall(ann, { access: 2, name: 'Back alley' }); p.vault = p.room(ellipse(...c, v), VAULT); p.paintIn(out, p.hall(null, { access: 2, name: 'Back alley' }), block(...polar([0, 0], reach - 90, bulge + 0.36), 330, H, bulge), block(...polar([0, 0], reach - 90, bulge - 0.36), 330, H, bulge)); p.paintIn(road, lane, road);
    p.room(inner, { use: big, access: 0 }); p.paintIn(inner, p.room(null, { access: 1 }), beyond(polar([0, 0], 60, bulge), bulge)); if (r() < 0.7) p.paintIn(inner, p.room(null, { access: 1 }), sector([0, 0], 0, 900, bulge + 0.05, bulge + 1.7));
    const f = Math.max(...out.map((q) => q[0] * Exact.cos(a) + q[1] * Exact.sin(a))); p.front = p.paintIn(out, p.room(null, LOBBY), block(...polar([0, 0], f, a), 2 * shop + 40, 250, a)); p.paintIn(road, lane, road.length ? road : inner); p.zones.splice(p.zones.length - 1, 1); p.door = polar([0, 0], f, a); return;
  }
  const L = lerp(980, 1340, t) + r.range(-40, 60), bend = r.range(0.6, 0.95) * k, pts = [[0, 0]], go = (l, a) => pts.push(polar(pts.at(-1), l, a));
  if (form === 'vee' || form === 'tee') { const f = r.range(0.42, 0.58); go(L * f, 0); go(L * (1 - f), bend); } else { go(L * 0.34, 0); go(L * 0.34, bend); go(L * 0.32, bend * r.range(-0.2, 0.2)); }
  const path = new Path(pts, { bend: 330 }), len = path.length, v1 = -k * (W + shop), v2 = -k * (W + shop + H), v3 = -k * (W + shop + H + back), near = k * W, far = k * (W + shop), a0 = r.range(60, 120), a1 = len, b0 = r.range(130, 220), b1 = len - r.range(0, 120);
  const caps = [ellipse(...path.at(0), r.range(30, 90), W + shop, path.angle(0))], uneven = [];
  p.outline(path.band(Math.min(v1, far), Math.max(v1, far)), path.band(Math.min(v3, v1), Math.max(v3, v1), b0, b1), ...caps);
  // the far side of the street has fronts that step in and out
  let s = a0; while (s < a1 - 120) { const w = Math.min(a1 - s, r.range(150, 230)), e = a1 - s - w < 110 ? a1 : s + w, d = r() < 0.4 ? r.range(20, 70) : 0; if (d) { const q = path.band(near, k * (W + shop + d), s, e); p.outline(q); } uneven.push(p.room(path.band(near, k * (W + shop + d), s, e), { access: 0 })); s = e; }
  p.strip(path, -k * W, v1, a0, len, r.range(180, 230), (i) => ({ access: i % 3 === 2 ? 1 : 0 }));
  const yard = p.strip(path, v2, v3, b0, b1, r.range(180, 230)), road = p.hall(path.band(-W, W), { use: 'street', access: 0 }), alley = p.hall(path.band(Math.min(v1, v2), Math.max(v1, v2), b0, b1), { access: 1, name: 'Back alley' }), mid = lerp(b0, b1, 0.55); p.hall(path.band(Math.min(v1, v2), Math.max(v1, v2), mid, b1), { access: 2, name: 'Back alley' });
  const cut = [lerp(b0, b1, r.range(0.12, 0.2)), lerp(b0, b1, r.range(0.8, 0.88))]; for (const c of cut) p.paint(c > mid ? p.zones.at(-1).cell : alley, path.band(-k * (W - 2), v1, c - H / 2, c + H / 2)); // gaps between the shops
  p.vault = p.opt('vault', ['yard', 'end']) === 'end' ? p.room(path.band(Math.min(v1, v3), Math.max(v1, v3), b1 - 215, b1), VAULT) : yard.at(-1 - (r() < 0.4 && yard.length > 3 ? 1 : 0)); Object.assign(p.vault, VAULT);
  p.front = p.room(path.band(Math.min(v1, far), Math.max(v1, far), 0, a0 + 60), LOBBY); p.paint(p.front, offset(caps[0], -20)); p.door = polar(path.at(0), -90, path.angle(0));
  if (form === 'tee') { const at = path.at(len), a = path.angle(len), R = r.range(200, 240), c = polar(at, R - 50, a), loop = ellipse(...c, R, R * r.range(0.85, 1), a); p.outline(loop); p.room(loop, { use: r.pick(['club', 'arcade']), access: 0, focus: c }); p.paint(road, path.extend(0, 40).band(-W, W, len - 60, len + 40)); }
}

// Sound stages of every size down one side of a bent lot, trailers down the other.
function studios(p) {
  const { r, t } = p, k = r.pick([-1, 1]), L = lerp(960, 1300, t) + r.range(-40, 60), bend = r.range(0.35, 0.8) * r.pick([-1, 1]), form = p.opt('form', ['arc', 'kink', 'hook']), v = r.range(104, 122), end = p.opt('vault', ['drum', 'square', 'middle']);
  const path = form === 'arc' ? Path.arc([0, 0], L / 0.9, -0.45, 0.45) : form === 'kink' ? new Path([[0, 0], [L * 0.5, 0], polar([L * 0.5, 0], L * 0.5, bend)], { bend: 330 }) : new Path([[0, 0], [L * 0.62, 0], polar([L * 0.62, 0], L * 0.42, k * -1.15)], { bend: 330 });
  const len = path.length, o = r.range(136, 156), last = len - r.range(10, 60), stages = [], deep = [];
  let s = r.range(150, 200); const s00 = s; const n = Math.round((last - s) / 285);
  for (let i = 0; i < n; i++) { const w = (last - s) / (n - i) * (i < n - 1 ? r.range(0.85, 1.15) : 1), d = r.range(210, 330) - (i % 2 ? 0 : 40); stages.push([s, s + w, d]); s += w; }
  p.outline(path.band(-H / 2, H / 2, 0, len), path.band(Math.min(0, -k * (H / 2 + o)), Math.max(0, -k * (H / 2 + o)), 30, last), ...stages.map(([a, b, d]) => path.band(Math.min(0, k * (H / 2 + d)), Math.max(0, k * (H / 2 + d)), a + (d > 260 ? 0 : 0), b)));
  const lane = r.range(110, 130), rooms = stages.map(([a, b, d], i) => { const cell = p.room(path.band(k * H / 2, k * (H / 2 + d), a, b), { use: 'studio', access: 1 }); if (d > 265 && i % 2) { deep.push(p.room(path.band(k * (H / 2 + d - lane), k * (H / 2 + d), a, b), {})); } return cell; });
  p.strip(path, -k * H / 2, -k * (H / 2 + o), 30, last, r.range(170, 215)); p.hall(path.band(-H / 2, H / 2, 0, len), { access: 1, name: 'The lot' });
  const m = lerp(s00, last, 0.56), dark = p.hall(path.band(-H / 2, H / 2, m, len), { access: 2, name: 'The lot' });
  // the gate house
  const fr = r.range(125, 150), c0 = polar(path.at(0), -fr * 0.5, path.angle(0)), gate = r() < 0.5 ? ellipse(...c0, fr, fr * 1.15, path.angle(0)) : soften(block(...c0, fr * 1.9, fr * 2.2, path.angle(0)), 40); p.outline(gate); p.front = p.room(gate, LOBBY); p.door = polar(c0, -fr, path.angle(0));
  if (end === 'middle') { const i = Math.min(stages.length - 1, Math.ceil(stages.length * 0.6)), [a, b, d] = stages[i], e = Math.min(b, a + 230); p.vault = p.room(path.band(k * (H / 2), k * (H / 2 + Math.min(d, 200)), a, e), VAULT); return; }
  const a = path.angle(len), c = polar(path.at(len), v + H * 0.8, a), sh = (R) => (end === 'drum' ? ellipse(...c, R) : soften(block(...c, R * 1.8, R * 1.8, a + 0.35), 24)), big = sh(v + H + (r() < 0.5 ? o * 0.95 : 0));
  p.outline(big); if (Math.abs(big[0][0] - c[0]) + Math.abs(big[0][1] - c[1]) > v + H + 60) perimeterRooms(p, Path.ring(big), o * 0.95, 200, () => ({})); p.paint(dark, Math.abs(big[0][0] - c[0]) + Math.abs(big[0][1] - c[1]) > v + H + 60 ? offset(big, o * 0.95) : big, path.extend(0, 60).band(-H / 2, H / 2, len - 40, len + 60)); p.vault = p.room(sh(v), VAULT);
  void rooms;
}

export default {
  plans: { theatre, club, street, studios },
  names: [['Electric', 'Midnight', 'Velvet', 'Neon', 'Paradise', 'Starlight', 'Cherry', 'Lucky', 'Blue Moon', 'Ultraviolet', 'Mirage', 'Golden', 'Laser'], ['Palace', 'Row', 'Club', 'Strip', 'Arcade', 'Lounge', 'Quarter']],
  rooms: { vault: ['Cash vault', 'Counting room'], executive: ["Owner's office", "Promoter's office"], office: ['Box office', 'Bookings office', 'Talent agency', "Manager's office"], lobby: ['Foyer', 'Neon gate', 'Ticket hall'], store: ['Beer cellar', 'Coat check', 'Prop store'], server: ['Lighting booth', 'Server closet'], security: ['Bouncers\' room', 'Camera room'], lounge: ['VIP lounge', 'Chill room'], plant: ['Amp room', 'Generator room'], court: ['Hanging garden'], archive: ['Film store', 'Record library'] },
  floors: { hall: 'dark', lobby: 'marble', lounge: 'carpet', wc: 'checker', office: 'planks' },
  programme: { must: [['security'], ['bar', 'kitchen'], ['server'], ['wc'], ['booth']], fill: { shop: 2, diner: 1, bar: 1, arcade: 1.1, karaoke: 1, dressing: 1.2, backstage: 0.8, booth: 0.8, lounge: 1, office: 1, executive: 1, store: 0.7, archive: 0.5, plant: 0.5, wc: 0.4 } },
};
