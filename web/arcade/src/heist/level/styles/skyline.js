// Skyline: glass office towers. Rooms want the windows, lifts and washrooms
// hide in the core, and the whole floor turns round it.
import { Exact } from '../exact.js';
import { Path, block, ellipse, lerp, mix, offset, polar, sector, soften, TAU } from '../geom.js';
import { H, LOBBY, VAULT, beyond, heart, poly, tower } from '../parts.js';
import { perimeterRooms } from '../plan.js';

// The centre line of a long bar: straight, bent in the middle, or stepped.
function line(p, L, form) {
  const { r } = p, k = r.pick([-1, 1]);
  if (form === 'bow') { const bend = r.range(0.35, 0.7), R = L / bend; return Path.arc([0, k * R], R, k * (-Math.PI / 2) - k * (bend / 2) * k, k * (-Math.PI / 2) + (bend / 2)); }
  const out = [[0, 0]], go = (l, a) => out.push(polar(out.at(-1), l, a));
  if (form === 'elbow') { const a = k * r.range(0.75, 1.15), f = r.range(0.4, 0.6); go(L * f, 0); go(L * (1 - f), a); return new Path(out, { bend: 460 }); }
  if (form === 'step') { const a = k * r.range(0.45, 0.62); go(L * 0.3, 0); go(L * 0.4, a); go(L * 0.3, 0); return new Path(out, { bend: 520 }); }
  return new Path([[0, 0], [L, 0]]);
}

// A long bar with a corridor on either side of the core.
function slab(p) {
  const { r, t } = p, form = p.opt('form', ['bar', 'elbow', 'bow', 'step']), entry = p.opt('entry', ['end', 'side', 'gate']);
  const L = lerp(form === 'bar' || form === 'bow' ? 1040 : 1240, 1720, t) + r.range(-60, 120), path = line(p, L, form);
  const c = r.range(78, 98), o = r.range(146, 176), D = c + H + o, end = path.length, cap = r.range(40, 170), tailCap = r.range(40, 150);
  const caps = [ellipse(...path.at(0), cap, D, path.angle(0)), ellipse(...path.at(end), tailCap, D, path.angle(end))];
  p.outline(path.band(-D, D), ...caps);
  const near = p.hall(null, { access: 1 }), deep = p.hall(null, { access: 2 }), over = path.extend(400);
  const tip = (cell, k, from, to) => { p.paint(cell, path.band(k < 0 ? -D : 0, k > 0 ? D : k < 0 ? 0 : D, from, to)); if (!k) p.paint(cell, path.band(-D, 0.5, from, to)); return cell; };
  const bow = (cell, k, first) => p.paintIn(first ? over.band(k > 0 ? 0 : -D - 60, k < 0 ? 0 : D + 60, 0, 401) : over.band(k > 0 ? 0 : -D - 60, k < 0 ? 0 : D + 60, 399 + end, 800 + end), cell, offset(caps[first ? 0 : 1], -30));
  // The core, piece by piece from s0 to s1.
  const core = (s0, s1, list) => {
    const sum = list.reduce((q, [, w]) => q + w, 0), k = (s1 - s0) / sum;
    let s = s0;
    for (const [kind, w0, hall] of list) {
      const loop = path.band(-c, c, s, s + w0 * k);
      s += w0 * k;
      if (kind === 'mass') p.mass(loop);
      else if (kind === 'lifts') p.join(p.room(loop, { use: 'liftlobby', access: 1 }), hall || near, 'open');
      else if (kind === 'lane') p.paint(hall || near, loop);
      else if (kind === 'vault') p.vault = p.room(loop, VAULT);
      else if (kind === 'void') p.room(loop, { role: 'void', use: 'void' });
      else p.room(loop);
    }
  };
  const extra = (n) => p.opt('core', [['room', 'lane', 'room'], ['void', 'room'], ['room', 'room', 'lane'], ['lane', 'void', 'lane']]).slice(0, n).map((kind) => [kind, { room: 165, lane: H, void: 190 }[kind]]);
  if (entry === 'side') { // in by the long side, lifts straight ahead, public end and private end
    const m = end * r.range(0.4, 0.55), w = r.range(150, 190), k = r.pick([-1, 1]), a0 = r.range(150, 220), a1 = end - r.range(150, 210), out = (v) => k * v;
    p.strip(path, out(c + H), out(D), a0, m - w, r.range(180, 230)); p.strip(path, out(c + H), out(D), m + w, a1, r.range(180, 230));
    p.strip(path, out(-c - H), out(-D), a0, a1, r.range(180, 240));
    for (const [first, from, to] of [[true, 0, a0], [false, a1, end]]) { const two = r() < 0.6; for (const q of two ? [-1, 1] : [0]) { const cell = p.room(null); tip(cell, q, from, to); if (q) bow(cell, q, first); else p.paint(cell, offset(caps[first ? 0 : 1], -30)); } }
    p.front = p.room(path.band(out(c), out(D), m - w, m + w), LOBBY); p.door = path.at(m, out(D));
    p.paint(near, path.band(out(c), out(c + H), a0, m - w), path.band(out(-c - H), out(-c), a0, m + w), path.band(-c - H, c + H, a0, a0 + H));
    p.paint(deep, path.band(out(c), out(c + H), m + w, a1), path.band(out(-c - H), out(-c), m + w, a1), path.band(-c - H, c + H, a1 - H, a1));
    core(a0 + H, m + w, [...extra(2), ['mass', 54], ['lifts', 118], ['mass', 54]]);
    core(m + w, a1 - H, [['room', 150], ['vault', 200]]);
    return;
  }
  const lob = r.range(220, 300), wide = r.range(170, 230), last = end - r.range(160, 230), flip = r.pick([-1, 1]);
  for (const k of [-1, 1]) p.strip(path, k * (c + H), k * D, lob, last + k * 30, wide);
  const split = r() < 0.6;
  for (const k of split ? [-1, 1] : [0]) { const cell = p.room(null); tip(cell, k, last - 10, end); if (k) bow(cell, k, false); else p.paint(cell, offset(caps[1], -30)); }
  p.front = p.room(path.band(-D, D, 0, lob), LOBBY); p.paint(p.front, offset(caps[0], -30));
  const flank = r.int(3) - 1, q = r.range(0.42, 0.55); // a café or a gallery takes one corner, or both
  for (const k of flank ? [flank] : [-1, 1]) { const side = p.room(path.band(k * D * q, k * (D + 40), 0, lob - 1), { access: 0 }); p.paintIn(over.band(k * D * q, k * (D + 40), 0, 400 + lob), side, offset(caps[0], -30)); }
  p.door = polar(path.at(0), -cap, path.angle(0));
  if (entry === 'gate') { // one checkpoint across the middle; the vault sits half way, not at the end
    const m = lerp(lob, last, r.range(0.44, 0.54));
    p.paint(near, path.band(-c - H, c + H, lob, m)); p.paint(deep, path.band(-c - H, c + H, m, last));
    core(lob, m - H * 0.2, [['mass', 54], ['lifts', 118], ['mass', 54], ['room', 130]]);
    core(m + H * 0.8, last - H, [['vault', 190], ...extra(3)].map(([a, b]) => [a, b, deep]));
    return;
  }
  const m1 = lerp(lob, last, r.range(0.42, 0.56)), m2 = lerp(lob, last, r.range(0.5, 0.66));
  p.paint(near, path.band(flip * (-c - H), flip * -c, lob, m1), path.band(flip * c, flip * (c + H), lob, m2));
  p.paint(deep, path.band(flip * (-c - H), flip * -c, m1, last), path.band(flip * c, flip * (c + H), m2, last), path.band(-c - H, c + H, last - H, last));
  core(lob, last - H, [['mass', 56], ['lifts', 118], ['mass', 56], ...extra(3), ['vault', 205]]);
}

// A crescent: rooms on both sides of one curved corridor and a garden held
// between the wings. The vault is the drum in the garden, or one of the tips.
// An S: two arcs that bend opposite ways, not quite the same length.
function wave(r, t) {
  const R = lerp(430, 480, t) + r.range(-10, 20), b = lerp(1.55, 1.95, t), one = b * r.range(0.92, 1.12), two = b * r.range(0.92, 1.12), k = r.pick([-1, 1]), pts = [];
  for (let i = 0, a = k * one * 0.5, q = [0, 0]; i < 80; i++) { pts.push(q); const s = i < 40 ? one : two, d = (i < 40 ? -k : k) * (s / 40); a += d / 2; q = polar(q, (R * s) / 40, a); a += d / 2; }
  const path = new Path(pts); path.turn = [(path.length * one) / (one + two), -k]; // where it turns over, and which side it bends to first
  return path;
}

function crescent(p) {
  const { r, t } = p, C = [0, 0], form = p.opt('form', ['bow', 'wave', 'shoe']), n = r.range(118, 138), o = r.range(150, 170), entry = p.opt('entry', ['middle', 'tip', 'garden']);
  const want = p.opt('vault', ['drum', 'tip', 'inner']), where = form === 'wave' && want === 'drum' ? 'tip' : want;
  // one long bow, an S that bends both ways, or a horseshoe round a yard
  const R = form === 'bow' ? lerp(490, 640, t) + r.range(-20, 40) : lerp(400, 455, t) + r.range(-10, 20), sweep = form === 'shoe' ? lerp(4.05, 4.6, t) + r.range(-0.15, 0.15) : lerp(2.7, 3.7, t) + r.range(-0.3, 0.3), a0 = -Math.PI / 2 - sweep / 2, a1 = a0 + sweep;
  const path = form === 'wave' ? wave(r, t) : Path.arc(C, R, a0, a1), len = path.length, r0 = R - n, cap = (n + H + o) / 2;
  const drum = where === 'inner' || form === 'wave' ? 0 : Math.min(r0 - 130, r.range(150, 200)), ends = [0, len].map((s) => ellipse(...path.at(s, n - cap), cap, cap * r.range(0.3, 0.8), path.angle(s) + Math.PI / 2));
  const flip = r() < 0.5 ? 1 : -1, sd = form === 'wave' ? path.turn[0] : len * r.range(0.4, 0.6), w = r.range(130, 165), mid = entry === 'tip' ? sd - flip * len * 0.2 : sd, gate = mid + flip * (w + r.range(70, 160)), side = flip > 0 ? len : 0;
  const ways = drum ? [[lerp(mid, len - side, 0.5), 1], [lerp(gate, side, 0.5), 2]].map(([s, access]) => [Exact.atan2(...path.at(s).slice().reverse()), access]) : [];
  p.outline(path.band(n, -H - o), ...ends);
  let court = null;
  if (drum) {
    const [g0, g1] = ways.map(([a]) => a0 + ((((a - a0) % TAU) + TAU) % TAU)).sort((a, b) => a - b), garden = sector(C, 0, r0 + 2, g0, g1);
    p.outline(garden, ellipse(0, 0, drum), ...ways.map(([a]) => block(...polar(C, (r0 + drum) / 2, a), r0 - drum + 60, H, a)));
    court = p.room(garden, { use: 'terrace', access: 1, name: 'Sky garden' });
  } else { // the hollows are filled by halls that look out over the city
    const use = p.opt('hollow', ['terrace', 'gallery']), [turn, k] = path.turn ?? [];
    const deck = (s, side, x) => ellipse(...path.at(s, side > 0 ? n : -H - o), x, r.range(150, 175), path.angle(s)), bays = form === 'bow' ? [path.line(n - 2, len * 0.2, len * 0.8)] : form === 'shoe' ? [path.line(n - 2, 30, len - 30)]
      : [deck(turn * 0.42, k, turn * r.range(0.24, 0.3)), deck(lerp(turn, len, 0.58), -k, (len - turn) * r.range(0.24, 0.3))];
    bays.forEach((loop, i) => { p.outline(loop); const c = p.room(loop, { use: i ? 'terrace' : use, access: 1 }); court ??= c; });
  }
  const tips = ends.map((loop, i) => p.room(offset(loop, -20), where === 'tip' && (flip > 0) === (i === 1) ? VAULT : entry === 'tip' && (flip > 0) === (i === 0) ? LOBBY : {}));
  const front = entry === 'tip' ? tips[flip > 0 ? 0 : 1] : null;
  const gaps = front ? [[0, len]] : [[0, sd - w], [sd + w, len]], inner = front ? [[0, len]] : [[0, sd - w * 0.6], [sd + w * 0.6, len]];
  for (const [s0, s1] of gaps) p.strip(path, -H, -H - o, s0, s1, r.range(180, 240));
  for (const [s0, s1] of inner) p.strip(path, 0, n, s0, s1, r.range(165, 220));
  p.hall(path.band(0, -H, 0, len), { access: 1 });
  const deep = p.hall(flip > 0 ? path.band(0, -H, gate, len) : path.band(0, -H, 0, gate), { access: 2 });
  if (front) { p.front = front; const s = flip > 0 ? 0 : len; p.paint(front, flip > 0 ? path.band(n, -H - o, 0, 90) : path.band(n, -H - o, len - 90, len)); p.door = path.at(s, -40); } else {
    p.front = p.room(path.band(n, 0, sd - w * 0.6, sd + w * 0.6), LOBBY); p.paint(p.front, path.band(0.5, -H - o, sd - w, sd + w)); p.door = path.at(sd, -H - o);
  }
  if (where === 'tip') p.vault = tips[flip > 0 ? 1 : 0];
  if (where === 'inner') { const at = lerp(gate, side, 0.55), v = r.range(100, 125); p.vault = p.room(path.band(n, 0, at - v, at + v), VAULT); p.join(court, p.vault, 'none'); }
  if (!drum) return;
  const hub = p.room(ellipse(0, 0, drum), where === 'drum' ? VAULT : { use: r.pick(['gallery', 'cafe', 'boardroom']), access: 1, name: 'Rotunda' });
  if (where === 'drum') p.vault = hub;
  for (const [a, access] of ways) {
    const b = p.hall(block(...polar(C, (r0 + drum) / 2 + n / 2, a), r0 + n - drum + 20, H, a), { access, name: 'Bridge' });
    p.join(b, court, 'swing'); if (access === 2) p.join(b, deep, 'open');
  }
  p.join(court, hub, where === 'drum' ? 'none' : 'slide');
}

// Wings meeting at a round core, terraces slung between them. Three wings or
// four, straight or curling like a pinwheel.
function trefoil(p) {
  const { r, t } = p, C = [0, 0], n = p.opt('wings', [3, 4, 3, 5]), curl = p.opt('curl', [0, 0.7, -0.7, 0]) * r.range(0.8, 1.2), centre = p.opt('centre', ['lifts', 'vault', 'void']);
  const W = n === 5 ? r.range(176, 188) : r.range(192, 212), core = centre === 'vault' ? r.range(112, 130) : r.range(92, 116), ring = core + H, front = r.int(n), deep = (front + Math.max(1, Math.floor(n / 2)) + (n === 3 ? r.int(2) : 0)) % n, dir = (i) => (i * TAU) / n + Math.PI / 2;
  const base = n === 5 ? 520 : n === 4 ? 480 : 500, L = Array.from({ length: n }, (_, i) => lerp(base, base + 190, t) * (i === front ? 0.9 : 1) * r.range(0.88, 1.12));
  const wing = L.map((l, i) => (curl ? new Path([C, polar(C, l * 0.45, dir(i)), polar(polar(C, l * 0.45, dir(i)), l * 0.62, dir(i) + curl)], { bend: 330 }) : new Path([C, polar(C, l, dir(i))])));
  const tips = wing.map((q) => ellipse(...q.at(q.length), r.range(40, 150), W, q.angle(q.length))), deck = p.opt('decks', ['all', 'some', 'none']);
  const slung = L.map((l, i) => sector(C, 0, Math.min(l, L[(i + 1) % n]) * r.range(0.66, 0.82), dir(i), dir(i) + TAU / n)).filter((_, i) => deck === 'all' || (deck === 'some' && i % 2 === 0));
  p.outline(...wing.map((q) => q.band(-W, W)), ...tips, ...slung, ellipse(0, 0, ring + 20));
  slung.forEach((loop) => p.room(loop, { use: 'terrace', access: 1 }));
  for (let i = 0; i < n; i++) {
    const q = wing[i], end = q.length, tip = end - r.range(20, 70), access = i === front ? 0 : i === deep ? 2 : 1;
    if (i === front) {
      const s = ring + r.range(140, 190);
      for (const k of [-1, 1]) p.room(q.band(k * H / 2, k * W, 60, s));
      p.front = p.room(q.band(-W, W, s, end), LOBBY); p.paint(p.front, offset(tips[i], -20), q.band(-H / 2, H / 2, 60, s + 1)); p.door = polar(q.at(end), 100, q.angle(end));
      continue;
    }
    const last = p.room(q.band(-W, W, tip, end), i === deep && centre !== 'vault' ? VAULT : {});
    p.paint(last, offset(tips[i], -20));
    for (const k of [-1, 1]) p.strip(q, k * H / 2, k * W, 60, tip, r.range(170, 220));
    if (i === deep && centre !== 'vault') p.vault = last;
    p.hall(q.band(-H / 2, H / 2, 60, tip), { access });
  }
  const hub = p.hall(ellipse(0, 0, ring), { access: centre === 'vault' ? 2 : 1, name: centre === 'vault' ? 'Vault ring' : 'Lift lobby' });
  if (centre === 'lifts') p.mass(ellipse(0, 0, core)); else { const h = heart(p, ellipse(0, 0, core), centre, hub); if (centre === 'vault') p.vault = h; }
}

// Two or three towers of different shape, joined by curved bridges.
function shape(r, kind, x, y, R) {
  const s = (loop) => loop.map(([u, v]) => [x + u, y + v]);
  if (kind === 'round') return ellipse(x, y, R, R * r.range(0.84, 1));
  if (kind === 'leaf') return s(soften(poly(4, R * 1.16, r() * TAU, r.range(0.95, 1.1), 0), r.range(R * 0.5, R * 0.7)));
  if (kind === 'prow') return s(soften(poly(3, R * 1.36, r() * TAU), R * 0.42));
  return s(soften(poly(kind === 'six' ? 6 : 4, R * (kind === 'six' ? 1.08 : 1.24), r() * TAU), r.range(20, 60)));
}
function twins(p) {
  const { r, t } = p, n = p.opt('towers', [2, 3, 2]), size = n === 3 ? [300, 370] : [330, 420], R = Array.from({ length: n }, () => lerp(...size, t) * r.range(0.94, 1.06)), o = r.range(132, 150);
  const kinds = [p.opt('first', ['round', 'square', 'prow', 'leaf']), p.opt('last', ['square', 'six', 'round', 'prow']), 'round'], gap = r.range(130, 210), at = [[0, 0]];
  at.push(polar(at[0], R[0] + R[1] + gap, r.range(-0.5, 0.5)));
  if (n === 3) at.push(polar(mix(at[0], at[1], r.range(0.35, 0.65)), R[2] + Math.max(R[0], R[1]) * r.range(0.75, 0.95), Exact.atan2(at[1][1], at[1][0]) + r.pick([-1, 1]) * Math.PI / 2));
  const loops = at.map(([x, y], i) => shape(r, kinds[i], x, y, R[i])), spans = [];
  const bridge = (i, j, off, bow, access) => { const a = Exact.atan2(at[j][1] - at[i][1], at[j][0] - at[i][0]) + Math.PI / 2, s = polar(at[i], off, a), e = polar(at[j], off, a); spans.push([new Path([s, polar(mix(s, e, 0.5), bow, a), e], { bend: 260 }), access, i, j]); };
  if (n === 2) for (const k of [-1, 1]) bridge(0, 1, k * Math.min(...R) * r.range(0.36, 0.46), k * r.range(20, 90), k < 0 ? 1 : 2);
  else { bridge(0, 1, 0, r.range(-60, 60), 1); bridge(1, 2, 0, r.range(-60, 60), 2); bridge(0, 2, 0, r.range(-60, 60), 1); }
  p.outline(...loops, ...spans.map(([w]) => w.band(-H / 2, H / 2)));
  loops.forEach((loop) => perimeterRooms(p, Path.ring(loop), o, r.range(190, 245), () => ({})));
  const span = spans.map(([w, access]) => p.hall(w.band(-H / 2, H / 2), { access, name: 'Sky bridge' }));
  const inside = [p.opt('inside', ['lifts', 'void', 'court']), 'vault', p.opt('third', ['rooms', 'void'])];
  const halls = loops.map((loop, i) => { const hall = p.hall(offset(loop, o), { access: i === 1 ? 2 : 1 }), h = heart(p, offset(loop, o + H), inside[i], hall); if (i === 1) p.vault = h; return hall; });
  spans.forEach(([, , i, j], k) => { for (const e of [i, j]) p.join(span[k], halls[e], (e === 1) === (spans[k][1] === 2) ? 'open' : 'slide'); });
  const la = Exact.atan2(-at[1][1], -at[1][0]) + r.range(-0.7, 0.7) * (n === 3 ? 0.4 : 1);
  p.front = p.paintIn(loops[0], p.room(null, LOBBY), sector([0, 0], R[0] * 0.9 - o, R[0] * 1.5, la - 0.62, la + 0.62)); p.door = polar([0, 0], R[0], la);
}

// A wedge on a corner site: rooms all round something open, the vault in the
// prow, at the back, or in the middle.
function flatiron(p) {
  const { r, t } = p, S = lerp(720, 960, t), a = r.range(0.8, 1.05), x0 = -S * 0.75, o = r.range(140, 158), sides = p.opt('sides', [3, 4, 5]), where = p.opt('vault', ['prow', 'heart', 'back']);
  const rough = sides === 3 ? [[x0, -S * a * 0.62], [S * 1.05, r.range(-90, 90)], [x0 + r.range(-60, 90), S * a * 0.62]] : sides === 4 ? [[x0, -S * 0.5], [S * r.range(0.6, 0.8), -S * r.range(0.6, 0.72)], [S * r.range(0.75, 0.95), S * r.range(0.1, 0.3)], [x0 + r.range(20, 160), S * 0.56]] : [[x0, -S * 0.36], [-S * 0.1, -S * 0.66], [S * 0.8, -S * 0.42], [S * 0.62, S * 0.46], [x0 + 40, S * 0.5]];
  const loop = soften(rough, rough.map((_, i) => (sides === 3 && i === 1 ? r.range(110, 150) : r.range(40, 120))));
  p.outline(loop);
  perimeterRooms(p, Path.ring(loop), o, r.range(180, 240), () => ({}));
  const e = sides - 3, aim = e ? Exact.atan2(rough[e][0] - rough[e + 1][0], rough[e + 1][1] - rough[e][1]) : 0; // square to the far wall
  const far = Math.max(...loop.map((q) => q[0] * Exact.cos(aim) + q[1] * Exact.sin(aim))), ring = offset(loop, o), tip = sides === 3 ? S * r.range(0.34, 0.44) : far - r.range(215, 245), past = (x) => beyond(polar([0, 0], x, aim), aim), hall = p.hall(ring, { access: 1 }), gate = where === 'back' ? tip : tip - (where === 'heart' ? r.range(290, 370) : r.range(230, 330));
  const deep = p.paintIn(ring, p.hall(null, { access: 2 }), where === 'back' ? beyond([-S * 0.05, 0], -Math.PI / 2) : past(gate)), inner = offset(loop, o + H), mid = p.opt('middle', ['court', 'void', 'lifts', 'rooms']);
  heart(p, inner, where === 'heart' && mid === 'lifts' ? 'court' : mid, hall);
  if (where === 'heart') { // the vault stands free in the middle of the atrium's far end
    const c = gate + r.range(0, 24), v = p.room(null, VAULT); p.paintIn(inner, deep, past(c)); p.vault = p.paintIn(inner, v, past(c + H));
  } else if (where === 'back') p.vault = p.paintIn(loop, p.room(null, VAULT), block(S * 0.42, -S * 0.5, r.range(230, 280), S * 0.5));
  else { p.paintIn(ring, deep, past(tip - H)); p.vault = p.paintIn(loop, p.room(null, VAULT), past(tip)); }
  if (where === 'back') { p.paintIn(ring, deep, ring); p.paintIn(ring, hall, beyond([0, -S * 0.02], Math.PI / 2)); heart(p, inner, mid, hall); }
  const y = r.range(-0.1, 0.12) * S;
  p.front = p.room([[x0 - 90, y - 165], [x0 + o + 14, y - 165], [x0 + o + 14, y + 165], [x0 - 90, y + 165]], LOBBY); p.door = [x0, y];
}

export default {
  plans: { slab, crescent, trefoil, twins, flatiron },
  names: [['Halcyon', 'Meridian', 'Alder', 'Northlight', 'Corvane', 'Sable', 'Osprey', 'Lantern', 'Vesper', 'Marlow', 'Quill', 'Ardent', 'Kestrel', 'Solace', 'Tidewell', 'Ravel', 'Juniper'], ['Tower', 'House', 'Exchange', 'Court', 'Point', 'Place', 'Building']],
  programme: {
    must: [['security'], ['canteen', 'kitchen'], ['server', 'plant'], ['wc']],
    fill: { office: 5, openplan: 3, meeting: 2.5, lounge: 1.2, gallery: 1, cafe: 0.8, archive: 1.2, mail: 0.8, executive: 1.6, boardroom: 1.4, store: 0.5, wc: 0.5, server: 0.6 },
  },
};
