// Greenhouse: botanic garden. Domes, naves and petals of glass, with the warm
// brick service rooms tucked in behind them.
import { Exact } from '../exact.js';
import { Path, block, ellipse, lerp, ngon, offset, polar, sector, soften, TAU } from '../geom.js';
import { H, LOBBY, VAULT, beyond, heart, poly } from '../parts.js';
import { perimeterRooms } from '../plan.js';

const CLIMATES = ['palmhouse', 'desert', 'orchid', 'grow', 'palmhouse', 'grow', 'palmhouse', 'grow'];
// Every glasshouse its own climate, the two next to each other always different.
const climates = (p) => { const list = CLIMATES.slice(0, 4), out = []; for (let i = list.length - 1; i > 0; i--) { const j = p.r.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; } let i = 0; return (more = {}) => { const use = i < 4 ? list[i] : CLIMATES[i % 8]; i++; out.push(use); return { use, access: use === 'grow' ? 1 : 0, ...more }; }; };

// The great palm house: a dome over a long nave, and a brick range behind it.
function palmhouse(p) {
  const { r, t } = p, bow = p.opt('bow', [0, 0.75, 0, -0.6]), L = lerp(820, 1180, t) + r.range(-40, 60), W = r.range(118, 140), o = r.range(135, 158), R = r.range(205, 250), next = climates(p);
  const path = bow ? Path.arc([0, Math.sign(bow) * (L / Math.abs(bow))], L / Math.abs(bow), -Math.sign(bow) * Math.PI / 2 - bow / 2, -Math.sign(bow) * Math.PI / 2 + bow / 2) : new Path([[0, 0], [L, 0]]);
  const at = p.opt('dome', [0.5, 0.5, 0.3, 0.66]) * L, c = path.at(at, 20), a = path.angle(at), where = p.opt('vault', ['tower', 'behind', 'apse']), back = -W - H;
  const domes = [ellipse(...c, R)], ends = [0, L].map((s) => ellipse(...path.at(s), r.range(60, W), W, path.angle(s)));
  const wings = p.opt('transepts', [0, 2, 1]), arms = [];
  for (let i = 0; i < wings; i++) { const s = wings === 1 ? (at < L / 2 ? L * 0.78 : L * 0.2) : i ? L - r.range(105, 150) : r.range(105, 150), d = r.range(170, 250), w = r.range(105, 125); if (Math.abs(s - at) > R + 50) arms.push([path.band(0, W + d, s - w, s + w), ellipse(...path.at(s, W + d), w, r.range(50, w), path.angle(s))]); }
  const tower = path.at(at < L / 2 ? L : 0, back - o * 0.35), tR = r.range(118, 135), far = at < L / 2 ? 1 : 0;
  p.outline(path.band(back - o, W), ...domes, ...ends, ...arms.flat(), ...(where === 'tower' ? [ellipse(...tower, tR)] : []));
  // houses, left and right of the dome
  for (const [s0, s1] of [[0, at], [at, L]]) { const n = Math.max(1, Math.round((s1 - s0 - R * 0.5) / r.range(300, 380))), cells = p.strip(path, -W, W, s0, s1, (s1 - s0) / n, () => next()); if (s0 === 0) p.paint(cells[0], offset(ends[0], -20)); else p.paint(cells.at(-1), offset(ends[1], -20)); }
  for (const arm of arms) { const cell = p.room(arm[0], next()); p.paint(cell, offset(arm[1], -20)); p.paint(cell, arm[0]); }
  const dome = p.room(domes[0], { use: 'palmhouse', access: 0, focus: c, name: 'Great dome' });
  // porch
  const pr = r.range(95, 120), pd = r.range(105, 150), porch = path.band(R - 30, R + pd, at - pr, at + pr), nose = ellipse(...path.at(at, R + pd), pr, r.range(30, 80), a);
  p.outline(porch, nose); p.front = p.room(porch, LOBBY); p.paint(p.front, offset(nose, -20), porch); p.join(p.front, dome, 'open'); p.door = path.at(at, R + pd + 60);
  // the back range
  const deepFrom = far ? lerp(at, L, 0.35) : 0, deepTo = far ? L : lerp(0, at, 0.65);
  p.hall(path.band(back, -W, 0, L), { access: 1 });
  const deep = p.hall(path.band(back, -W, deepFrom, deepTo), { access: 2 });
  if (where === 'behind') { const v = r.range(120, 150), m = far ? lerp(at, L, 0.66) : lerp(0, at, 0.34); p.strip(path, back, back - o, 0, m - v, r.range(170, 220)); p.strip(path, back, back - o, m + v, L, r.range(170, 220)); p.vault = p.room(path.band(back - o, back, m - v, m + v), VAULT); return; }
  p.strip(path, back, back - o, 0, L, r.range(170, 220));
  if (where === 'tower') { p.vault = p.room(ellipse(...tower, tR), VAULT); p.paint(deep, path.band(back, -W, far ? L - 210 : 0, far ? L : 210)); } else { const s0 = far ? L - r.range(120, 170) : 0, s1 = far ? L : r.range(120, 170); p.vault = p.room(path.band(-W, W, s0, s1), VAULT); p.paint(p.vault, offset(ends[far], -20), path.band(-W, W, s0, s1)); p.hall(path.band(back, -W, s0, s1), { access: 2 }); }
}

// Glass domes of different size round a planted-in service core.
function biomes(p) {
  const { r, t } = p, n = p.opt('domes', [4, 3, 5]), inside = p.opt('heart', ['vault', 'lifts', 'court']), core = inside === 'vault' ? r.range(105, 125) : r.range(90, 120), ring = core + H, a0 = r() * TAU, next = climates(p), front = 0, deep = Math.floor(n / 2), step = TAU / n;
  const size = n === 5 ? [150, 200] : n === 4 ? [170, 235] : [200, 260], giant = p.opt('giant', [0, 1, 0]) * (1 + r.int(n - 2)), R = Array.from({ length: n }, (_, i) => lerp(size[0], size[1], t * 0.6 + r() * 0.4) * (giant ? (i === giant ? 1.42 : 0.94) : 1)), dir = (i) => a0 + i * step + step / 2;
  const dome = R.map((q, i) => { const c = polar([0, 0], ring + q - 34, dir(i)); return [c, ellipse(...c, q, q * r.range(0.9, 1), dir(i))]; }), pods = [];
  for (let i = 0; i < n; i++) { const a = a0 + i * step, d = i === front ? r.range(255, 300) : r.range(200, 260), w = step * 0.52; pods.push(sector([0, 0], 0, ring + d, a - w, a + w)); }
  const lob = [polar([0, 0], ring + 235, a0 + front * step), r.range(120, 145)];
  p.outline(ellipse(0, 0, ring + 60), ...pods.map((q) => soften(q, 40)), ...dome.map((d) => d[1]), ellipse(...lob[0], lob[1]));
  const cells = pods.map((loop, i) => {
    if (i === front) return p.room(loop, LOBBY);
    const a = a0 + i * step, cell = p.room(loop, inside !== 'vault' && i === deep ? VAULT : {});
    if (!(inside !== 'vault' && i === deep)) p.paintIn(loop, p.room(null), beyond([0, 0], a + Math.PI / 2)); // two rooms per pod
    return cell;
  });
  p.front = cells[front]; p.paint(p.front, ellipse(...lob[0], lob[1] + 20)); p.door = polar(lob[0], lob[1], a0 + front * step);
  const houses = dome.map(([c, loop], i) => { const big = R[i] > 205 && r() < 0.5, cell = p.room(loop, next(big ? { focus: c } : {})); if (big && p.d > 2) p.paintIn(loop, p.room(null, next()), beyond(c, dir(i) + (r() < 0.5 ? 0 : r.pick([-0.5, 0.5])))); return cell; });
  const hall = p.hall(ellipse(0, 0, ring), { access: 1 }), a1 = a0 + deep * step, dl = inside === 'vault' ? 1.9 : 0.75, dark = p.hall(sector([0, 0], 0, ring, a1 - dl, a1 + dl), { access: 2 });
  const h = heart(p, ellipse(0, 0, core), inside, inside === 'lifts' ? hall : null);
  if (inside === 'vault') p.vault = h; else p.vault = cells[deep];
  void houses; void dark;
}

// Petals of glass round a ring, with a covered walk out along their tips.
function petals(p) {
  const { r, t } = p, n = p.opt('petals', [7, 6, 8, 9]), inside = p.opt('heart', ['vault', 'court', 'vault']), walkway = p.opt('walk', ['half', 'full', 'none']), next = climates(p), a0 = r() * TAU, step = TAU / n;
  const core = inside === 'vault' ? r.range(110, 130) : r.range(120, 150), ring = core + H, D = Math.max(ring + 95, r.range(112, 128) / Exact.sin(step / 2)), wide = D * Exact.sin(step / 2) * 1.04, tip = D + lerp(210, 270, t) * r.range(0.95, 1.1), front = 0, deep = Math.round(n / 2) - (r() < 0.5 ? 0 : 1);
  const sharp = r.range(0.2, 0.85), leaf = Array.from({ length: n }, (_, i) => { const a = a0 + i * step, k = i === front ? 1.08 : r.range(0.92, 1.1); return [a, soften([polar([0, 0], ring - 40, a - step * 0.4), polar(polar([0, 0], D * 0.92, a), wide * 1.06, a - Math.PI / 2), polar(polar([0, 0], D + (tip - D) * 0.55, a), wide * 0.86, a - Math.PI / 2), polar([0, 0], tip * k + 30, a), polar(polar([0, 0], D + (tip - D) * 0.55, a), wide * 0.86, a + Math.PI / 2), polar(polar([0, 0], D * 0.92, a), wide * 1.06, a + Math.PI / 2), polar([0, 0], ring - 40, a + step * 0.4)], [0, 160, 260, wide * sharp, 260, 160, 0])]; });
  p.outline(ellipse(0, 0, ring + 70), ...leaf.map((q) => q[1]));
  const reach = D + (tip - D) * r.range(0.8, 0.9), side = Math.max(1, Math.floor(n / 4)), from = walkway === 'full' ? a0 + step * 0.4 : a0 + step * (deep - side), to = walkway === 'full' ? a0 + TAU - step * 0.4 : a0 + step * (deep + side);
  if (walkway !== 'none') { const band = sector([0, 0], reach - 96, reach, from, to); p.outline(band); p.hall(band, { access: walkway === 'full' ? 1 : 2, name: 'Glass walk' }); } // it runs from petal to petal, never through one
  p.mass(ellipse(0, 0, ring + 70));
  const cells = leaf.map(([a, loop], i) => {
    if (i === front) { p.front = p.room(loop, LOBBY); p.door = polar([0, 0], tip * 1.08, a); return p.front; }
    if (i === deep && inside !== 'vault') { p.vault = p.room(loop, VAULT); return p.vault; }
    const service = i % 2 === 0 || r() < 0.25, cell = p.room(loop, service ? {} : next());
    if (service && tip - ring > 270) p.paintIn(loop, p.room(null), r() < 0.5 ? beyond(polar([0, 0], ring + (tip - ring) * 0.5, a), a) : beyond([0, 0], a + Math.PI / 2));
    return cell;
  });
  const hall = p.hall(ellipse(0, 0, ring), { access: 1 }), a1 = a0 + deep * step, dl = inside === 'vault' ? 1.8 : step * 0.9; p.hall(sector([0, 0], 0, ring, a1 - dl, a1 + dl), { access: 2 });
  const h = heart(p, ellipse(0, 0, core), inside, hall); if (inside === 'vault') p.vault = h;
  p.stretch(a0 + p.opt('axis', [0, Math.PI / 2, 0.8]), p.opt('long', [1, 1.26, 1.12]));
}

// An old kitchen garden: crooked walls, lean-to houses along them, hedges, and
// a folly that is not a folly.
function walled(p) {
  const { r, t } = p, S = lerp(520, 660, t), n = p.opt('corners', [4, 5, 6, 4]), loop0 = poly(n, S * (n === 4 ? 1.12 : 1), r.range(0.5, 1), 1.18, 0.11, r), loop = soften(loop0, r.range(14, 60)), o = r.range(138, 156), next = climates(p), where = p.opt('vault', ['folly', 'range', 'folly']);
  p.outline(loop);
  const glassy = r.int(2), rooms = perimeterRooms(p, Path.ring(loop), o, r.range(200, 260), (_, i) => (i % 2 === glassy ? next() : {}));
  // some corners swell into a round pavilion
  const swell = loop0.map((q, i) => [q, i]).filter(() => r() < 0.45).slice(0, 2).map(([q]) => ellipse(...polar(q, 90, Exact.atan2(-q[1], -q[0])), r.range(120, 145)));
  p.outline(...swell); swell.forEach((q) => p.room(q, { use: 'orchid', access: 0 }));
  const hall = p.hall(offset(loop, o), { access: 1, name: 'Cloister' }), inner = offset(loop, o + H), c = [r.range(-22, 22), r.range(-18, 18)], a = r.range(-0.4, 0.4), split = p.opt('gardens', [2, 3, 1]);
  const hedges = [0, 1].map((k) => offset(inner, 74 + k * 86)).filter((q) => q.length > 2), beds = [];
  for (let k = 0; k < split; k++) beds.push(k ? p.paintIn(inner, p.room(null, { use: 'garden', access: k === 2 ? 1 : 0 }), beyond(c, a + (k * TAU) / split + 0.3), ...(split === 3 ? [sector(c, 0, 3000, a + (k * TAU) / 3, a + ((k + 1) * TAU) / 3)] : [])) : p.room(inner, { use: 'garden', access: 0 }));
  beds.forEach((b) => { b.rows = hedges.map((h) => [...h, h[0]]); });
  const face = Math.PI + r.range(-0.3, 0.3), ring = new Path([...loop, loop[0]]);
  void ring;
  if (where === 'folly') {
    const kind = p.opt('folly', ['round', 'eight', 'square']), fit = Math.min(...inner.map((q, i) => { const w = inner[(i + 1) % inner.length], l = Exact.hypot(w[0] - q[0], w[1] - q[1]) || 1; return Math.abs((w[0] - q[0]) * (q[1] - c[1]) - (q[0] - c[0]) * (w[1] - q[1])) / l; })), vr = Math.min(r.range(104, 122), Math.max(96, fit - H - 70)), sh = (R) => (kind === 'round' ? ellipse(...c, R) : ngon(...c, R * (kind === 'eight' ? 1.04 : 1.22), kind === 'eight' ? 8 : 4, a));
    p.hall(block(...polar(c, 1000, a), 2000, H, a), { access: 1 }).lane = true; // the covered way out to it
    p.paint(hall, ...[]); const lane = p.zones.at(-1).cell; p.zones.at(-1).mask = inner; p.paintIn(inner, lane, block(...polar(c, -1000, a), 2000, H, a));
    p.hall(sh(vr + H), { access: 2, name: 'Rotunda walk' }); p.vault = p.room(sh(vr), VAULT);
  } else {
    p.vault = p.paintIn(loop, p.room(null, VAULT), block(S * 0.98, r.range(-60, 60), 330, 300, r.range(-0.1, 0.1))); p.paintIn(offset(loop, o), p.hall(null, { access: 2 }), beyond([S * 0.42, 0], 0)); p.paintIn(inner, beds[0], inner);
    for (let k = 1; k < split; k++) p.paintIn(inner, beds[k], beyond(c, a + (k * TAU) / split + 0.3)); p.paintIn(inner, p.hall(null, { access: 1 }), block(...c, 3000, H, a)); if (split > 1) p.paintIn(inner, p.room(null, { use: 'cafe', access: 0, name: 'Tea house' }), ellipse(...c, r.range(105, 125)));
  }
  const reach = (() => { let best = 0; for (const q of loop) best = Math.max(best, q[0] * Exact.cos(face) + q[1] * Exact.sin(face)); return best; })();
  p.front = p.paintIn(loop, p.room(null, LOBBY), block(...polar([0, 0], reach, face), 2 * o + 60, r.range(250, 300), face)); p.paintIn(offset(loop, o), hall, block(...polar([0, 0], reach - o - H / 2, face), H, 700, face)); p.door = polar([0, 0], reach, face);
  void rooms;
}

export default {
  plans: { palmhouse, biomes, petals, walled },
  turn: 0.3,
  names: [['Verdant', 'Kingsfern', 'Willowmere', 'Saffron', 'Larkspur', 'Mossgate', 'Orangery', 'Thistledown', 'Evergreen', 'Marigold', 'Foxglove', 'Rosewater', 'Hollybank'], ['Gardens', 'Conservatory', 'Botanic', 'Glasshouse', 'Arboretum', 'Palmery', 'Hothouse']],
  rooms: { vault: ['Seed vault'], server: ['Climate control', 'Sensor room'], plant: ['Boiler house', 'Pump house'], archive: ['Herbarium', 'Seed library'], store: ['Tool store', 'Pot store'], lobby: ['Entrance hall', 'Ticket hall'], cafe: ['Tea room', 'Garden café'], openplan: ['Botany office'], executive: ["Head gardener's office", "Curator's office"], terrace: ['Glass terrace'], court: ['Fountain court', 'Fern court'] },
  floors: { hall: 'brick', lobby: 'deck', court: 'grass', anteroom: 'brick', store: 'brick', plant: 'brick' },
  programme: { must: [['security'], ['potting'], ['lab'], ['plant'], ['wc'], ['cafe', 'kitchen'], ['server']], fill: { grow: 2.2, potting: 1, lab: 1.2, office: 1.6, archive: 1.2, store: 0.5, plant: 0.8, server: 0.6, meeting: 0.7, executive: 0.8, orchid: 1, lounge: 0.5, wc: 0.4 } },
};
