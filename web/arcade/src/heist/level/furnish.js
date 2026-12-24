// Room recipes. Each one says how a real room of that use is laid out, and
// each layout is also a piece of play: racks and shelves break sight, counters
// give low cover, wardrobes hide you, and an aisle is a risk.
import { dial } from '../contract.js';
import { Exact } from './exact.js';
import { PI, Q, chair, DESK, seating, nook, cafeTable, cafeFour, longTable, pod, pair, meeting, meetSmall, boardTable, consoles, director, shelfRow, windows, chat, post, hiding, greenery } from './sets.js';
import { THEMED } from './themed.js';
import { DRESS } from './events.js';

// -------------------------------------------------------------------- rooms
export const RECIPES = {
  lobby(f) {
    const front = f.keep.find((k) => k.door.exit) || f.keep[0], away = (x, y) => Exact.atan2(y - front.y, x - front.x) - Q - f.axis;
    let desk = null;
    for (let i = 0; i < 60 && !desk; i++) { // the desk faces whoever comes in
      const reach = 150 + i * 2.4 * f.r(), a = Exact.atan2(front.n[1], front.n[0]) + (f.r() - 0.5) * Math.min(1.4, 0.3 + i / 40), x = front.x + Exact.cos(a) * reach, y = front.y + Exact.sin(a) * reach;
      desk = f.place([['reception', 0, 0], chair(-26, 28, PI, 'reception'), chair(26, 28, PI, null), ...(i < 24 ? [['art_wall', 0, 82, PI, 'view']] : [])], x, y, f.axis + away(x, y));
    }
    if (f.area > 42000 && f.odds(0.6)) f.float([[f.r.pick(['statue', 'fountain', 'planter']), 0, 0, 0, 'view']], { near: 'heart' });
    f.float(seating(f), { angles: [0, Q, PI, -Q], near: 'day', n: f.n(26000, 1, 3) });
    if (f.area > 34000) f.grid([['column', 0, 0]], 150, 150, { n: 4, least: 2 });
    f.wall('planter', { n: 2, on: 'day', apart: 120 }); greenery(f, 2);
    f.wall('kiosk', { spot: 'read', at: 'door' }); f.wall('painting', { n: 2, on: 'blank', apart: 110, spot: 'view' });
    windows(f, 2); chat(f, 1); post(f, 2);
  },
  liftlobby(f) {
    f.run(['lift'], { gap: 12, n: 3, on: 'blank', spot: 'lift' }); f.run(['lift'], { gap: 12, n: 3, on: 'blank', spot: 'lift' });
    f.wall('plant', { n: 2, at: 'corner', apart: 60 }); chat(f, 1);
  },
  lounge(f) {
    f.float(seating(f), { angles: [0, Q, PI, -Q], near: 'heart', n: f.n(15000, 1, 3) });
    f.wall('vending', { on: 'blank', spot: 'coffee', with: [['bin', 26, 2]] }); f.wall('bookshelf', { n: f.n(16000, 1, 2), on: 'blank', spot: 'read', apart: 80 });
    f.float(nook, { angles: [0, Q], near: 'day' }); greenery(f, 3); windows(f, 2); chat(f, 1);
  },
  cafe(f) {
    const till = f.run(['back_bar', 'fridge'], { on: 'blank', n: 2, least: 1 })[0];
    if (till) { const c = Exact.cos(till.angle), s = Exact.sin(till.angle), v = 7 + 34 + 12; f.place([['counter', -30, 0], ['counter', 30, 0, 0, 'serve'], ['till', 74, 0]], till.x - s * v, till.y + c * v, till.angle + PI, { aisle: 26 }); }
    f.grid(cafeFour, 118, 118, { n: f.n(12000, 2, 6) }); f.float(cafeTable, { angles: [0, Q], near: 'day', n: 2 });
    f.wall('cooler', { spot: 'coffee', on: 'blank' }); greenery(f, 2); windows(f, 1); chat(f, 1);
  },
  gallery(f) {
    const show = f.r.pick(['zigzag', 'plinths', 'cases']);
    if (show === 'zigzag') f.grid([['art_wall', 0, 0, 0, 'view']], 150, 92, { skew: 62, n: 6, aisle: 34 });
    else if (show === 'plinths') { f.float([['statue', 0, 0, 0, 'view'], ['bench', 0, 62, PI, 'bench']], { angles: [0, Q], near: 'heart' }); f.grid([['plinth', 0, 0, 0, 'view']], 108, 108, { n: 8 }); }
    else f.grid([['display', 0, 0, 0, 'view']], 104, 86, { n: 8, skew: 22 });
    f.float([['bench', 0, -10, PI], ['bench', 0, 10, 0, 'bench']], { angles: [0, Q], n: 1 });
    f.wall('painting', { n: f.n(9000, 3, 7), on: 'blank', apart: 74, spot: 'view' }); f.wall('light_stand', { n: 1, at: 'corner' }); post(f, 1);
  },
  canteen(f) {
    f.run(['counter', 'counter', 'counter', 'till'], { on: 'blank', n: 4, spot: (k, i) => (i === 1 ? 'serve' : null) });
    f.grid(longTable, 166, 108, { n: f.n(13000, 2, 6), least: 1 }).length || f.grid(cafeFour, 116, 116, { n: 5 });
    f.wall('vending', { n: 2, on: 'blank', spot: 'coffee', apart: 40 }); f.wall('bin', { n: 2, at: 'door', apart: 90 }); greenery(f, 1); windows(f, 1);
  },
  kitchen(f) {
    f.run(['stove', 'counter', 'sink', 'counter', 'fridge', 'fridge'], { n: 6, spot: (k) => ({ stove: 'stove', sink: 'sink', fridge: null })[k] ?? null });
    f.float([['island', 0, 0, 0, 'stove']], { angles: [0, Q], near: 'heart' });
    f.run(['fridge', 'counter', 'counter'], { n: 3 }); f.wall('shelf', { spot: 'shelf', on: 'blank' }); f.wall('bin', { at: 'corner' });
  },
  wc(f) {
    f.run(['cubicle'], { gap: 2, n: f.n(3600, 2, 4), spot: (k, i) => (i ? null : 'toilet'), on: 'blank' }); f.run(['sink'], { gap: 6, n: 3, spot: 'sink' });
    f.wall('bin', { at: 'door' });
  },
  office(f) {
    const n = f.n(6200, 1, 4);
    if (n > 1 && f.big > 74 && f.odds(0.45)) f.float(pair, { angles: [0, Q], near: 'heart' }); else f.wall('desk', { n, on: f.odds(0.6) ? 'day' : 'any', with: DESK, apart: 76 });
    if (f.solids.length < 1) f.wall('desk', { n: 1, with: DESK });
    f.wall(hiding(f, 'cabinet', 'bookshelf'), { on: 'blank', at: 'corner', spot: 'shelf' }); if (f.odds(0.5)) f.wall('bookshelf', { on: 'blank', spot: 'shelf' });
    if (f.odds(0.5)) f.wall('whiteboard', { on: 'blank', at: 'middle' }); if (f.odds(0.4)) f.wall('printer', { spot: 'copy' });
    greenery(f, 1 + f.r.int(2)); windows(f, 1);
  },
  openplan(f) {
    const big = f.grid(pod, 178, 142, { n: f.n(11000, 2, 9) });
    if (big.length < 2) f.grid(pair, 104, 138, { n: 5 });
    f.float([['cabinet', -22, 0], ['cabinet', 22, 0, 0, 'shelf']], { angles: [0, Q], near: 'any', n: f.n(30000, 1, 3) });
    f.wall('printer', { spot: 'copy', on: 'blank' }); f.wall('cooler', { spot: 'coffee', on: 'blank' }); f.wall('whiteboard', { n: 2, on: 'blank', apart: 130, spot: 'board' });
    f.wall(hiding(f, 'cabinet', 'bookshelf'), { n: 2, on: 'blank', apart: 120, spot: 'shelf' }); f.wall('planter', { n: 1, on: 'day' }); greenery(f, 2); windows(f, 2); chat(f, 1);
  },
  meeting(f) {
    f.float(meeting, { angles: [0, Q], near: 'heart' }).length || f.float(meetSmall, { angles: [0, Q], near: 'heart' }).length || f.float(cafeFour, { near: 'heart' });
    f.wall('screen_wall', { on: 'blank', at: 'middle', spot: 'board' }); f.wall('side_table', { on: 'blank', spot: 'coffee' }); greenery(f, 1); if (f.odds(0.4)) f.wall(hiding(f, 'cabinet', 'side_table'), { on: 'blank' }); windows(f, 1);
  },
  archive(f) {
    const n = f.big > 90 ? 2 : 1;
    f.grid(shelfRow('bookshelf', n), 66 * n + 40, 58, { angle: f.odds(0.3) ? Q : 0, n: f.n(4200 * n, 3, 14) });
    f.wall('desk', { with: DESK, at: 'door' }); f.wall('ladder', { at: 'corner' }); f.wall(hiding(f, 'cabinet', 'bookshelf'), { n: 2, on: 'blank', at: 'deep', apart: 60, spot: 'shelf' });
  },
  mail(f) {
    f.run(['shelf'], { n: 3, on: 'blank', spot: (k, i) => (i ? null : 'shelf') }); f.float([['workbench', 0, 0, 0, 'copy']], { angles: [0, Q] }); f.wall('printer', { n: 2, spot: 'copy', apart: 44 }); f.wall('cart', { at: 'corner' }); f.wall('bin', {});
  },
  store(f) {
    f.run(['shelf'], { n: 3, on: 'blank', spot: (k, i) => (i ? null : 'shelf') }); f.run(['shelf'], { n: 2, on: 'blank' }); f.wall('crate', { n: f.n(7000, 1, 3), at: 'corner', apart: 38 }); f.wall('cart', { at: 'deep' });
  },
  security(f) {
    const wall = f.wall('monitor_wall', { on: 'blank', at: 'middle' })[0];
    if (wall) { const c = Exact.cos(wall.angle), s = Exact.sin(wall.angle), v = 5 + 34 + 13; f.place(consoles, wall.x - s * v, wall.y + c * v, wall.angle, { aisle: 26 }) || f.float(consoles, { angles: [0, Q, PI, -Q] }); }
    else f.float(consoles, { angles: [0, Q, PI, -Q] });
    f.run([hiding(f, 'locker', 'cabinet')], { n: 4, spot: (k, i) => (i ? null : 'shelf') }); f.float(cafeTable, { angles: [0, Q], near: 'wall' });
    f.wall('cooler', { spot: 'coffee' }); f.wall('panel', { spot: 'repair', on: 'blank' }); post(f, 1);
  },
  server(f) {
    const n = f.big > 110 ? 3 : 2;
    f.grid(shelfRow('rack', n).map((q) => [q[0], q[1], q[2], 0, q[4] && 'repair']), 64 * n + 42, 66, { n: f.n(9000, 2, 12) });
    f.run(['cooling', 'cooling', 'battery'], { n: 3, on: 'blank' }); f.wall('console', { with: [chair(0, 25, PI, 'console')], on: 'blank' }); f.wall('panel', { on: 'blank', spot: 'repair' });
  },
  plant(f) {
    f.float([['generator', 0, 0, 0, 'repair']], { angles: [0, Q], near: 'heart', n: f.n(17000, 1, 2) });
    f.run(['tank', 'tank', 'pump'], { n: 3, on: 'blank', spot: (k) => (k === 'pump' ? 'repair' : null) }); f.wall('pipes', { n: 2, on: 'blank' }); f.wall('panel', { n: 2, on: 'blank', spot: 'repair', apart: 60 }); f.wall('tool_chest', { spot: 'repair' });
  },
  boardroom(f) {
    for (const n of [3, 2, 1]) if (f.float(boardTable(n), { angles: [0, Q], near: 'heart' }).length) break;
    f.wall('screen_wall', { on: 'blank', at: 'middle', spot: 'board' }); f.wall('side_table', { n: 2, on: 'blank', spot: 'coffee', apart: 90 }); f.wall('painting', { n: 2, on: 'blank', spot: 'view', apart: 90 }); f.wall('drape', { n: 2, on: 'day', apart: 120 }); greenery(f, 2); windows(f, 1);
  },
  executive(f) {
    f.float(director, { angles: [0, Q, PI, -Q], near: 'day' }).length || f.wall('lead_desk', { with: [chair(0, 27, PI)] });
    f.wall('safe', { on: 'blank', at: 'corner', spot: 'stash' }); f.wall('bookshelf', { n: 2, on: 'blank', spot: 'shelf', apart: 70 }); f.float(nook, { angles: [0, Q], near: 'any' });
    f.wall(hiding(f, 'cabinet', 'side_table'), { on: 'blank' }); f.wall('painting', { on: 'blank', spot: 'view' }); f.wall('drape', { on: 'day' }); greenery(f, 1); windows(f, 1);
  },
  vault(f) {
    f.vault = f.place([['pedestal', 0, 0]], ...f.heart, f.axis) || f.float([['pedestal', 0, 0]], { near: 'heart' })[0];
    const n = f.n(9000, 2, 5);
    for (let i = 0; i < 1 + (f.area > 30000); i++) f.run(['deposit_boxes'], { n, spot: (k, j) => (j ? null : 'shelf') });
    if (f.big > 96) { const R = f.r.range(76, Math.min(96, f.big - 36)), m = f.r.pick([3, 4, 6]), turn = f.r() * PI; for (let i = 0; i < m; i++) { const a = turn + (i * 2 * PI) / m; f.place([[f.r.pick(['column', 'plinth']), 0, 0]], f.heart[0] + Exact.cos(a) * R, f.heart[1] + Exact.sin(a) * R, a, { aisle: 27 }); } }
    f.wall('safe', { n: 2, apart: 80, at: 'deep', spot: 'stash' }); f.wall('display', { n: 1, spot: 'view' }); post(f, 2);
  },
  anteroom(f) { f.float([['gate_desk', 0, 0], chair(0, 26, PI, 'reception')], { angles: [0, Q, PI, -Q] }); f.wall('locker', { n: 2 }); post(f, 2); },
  terrace(f) {
    f.float([['bench', 0, -23, PI, 'bench'], ['planter', 0, 0], ['bench', 0, 23, 0, 'smoke']], { angles: [0, Q, 0.6, -0.6], near: 'any', n: f.n(19000, 1, 4) });
    f.wall('hedge', { n: f.n(12000, 2, 6), apart: 84, on: 'any' }); f.float([['tree', 0, 0]], { near: 'any', n: f.n(16000, 1, 4) }); f.wall('planter', { n: 2, apart: 100 }); windows(f, 3); chat(f, 1); f.wall('bench', { n: 1, spot: 'smoke' });
  },
  court(f) {
    f.float([['fountain', 0, 0, 0, 'view']], { near: 'heart' }); f.float([['bench', 0, -23, PI, 'bench'], ['hedge', 0, 0], ['bench', 0, 23, 0, 'smoke']], { angles: [0, Q, 0.7, -0.7], near: 'any', n: f.n(21000, 1, 5) });
    f.float([['tree', 0, 0]], { near: 'any', n: f.n(12000, 2, 7) }); f.wall('planter', { n: 3, apart: 120 }); chat(f, 1 + (f.area > 50000)); f.wall('bench', { n: 2, apart: 160, spot: 'bench' });
  },
  loading(f) {
    f.float([['crate', -18, -18], ['crate', 18, -18, 0, 'shelf'], ['crate', -18, 18], ['pallet', 24, 20]], { angles: [0, Q, PI, -Q, 0.4], near: 'any', n: f.n(14000, 1, 4) }); f.float([['forklift', 0, 0, 0, 'repair']], { angles: [0, 0.5, Q] }); f.run(['shelf'], { n: 4, on: 'blank', spot: (k, i) => (i ? null : 'shelf') }); f.wall('drum', { n: 3, apart: 26 }); f.wall('gate_desk', { spot: 'desk' }); post(f, 1);
  },
  stair(f) { f.wall('stairs', { at: 'deep' }); f.wall('extinguisher', {}); },
  // The night's event, where it takes over a whole room.
  works(f) {
    f.float([['scaffold', 0, 0, 0, 'repair'], ['ladder', 62, 0]], { angles: [0, Q, 0.3, -0.3], near: 'any', n: f.n(17000, 1, 3) });
    f.float([['dust_sheet', 0, 0]], { angles: [0, Q, 0.5, -0.5, 1], near: 'any', n: f.n(9000, 1, 5) });
    f.wall('dust_sheet', { n: f.n(11000, 1, 3), apart: 90, ...(f.big < 60 ? { w: 50, h: 28 } : {}) }); f.wall('scaffold', { n: f.n(26000, 0, 2), on: 'day', apart: 160 });
    f.wall('pallet', { n: 1, at: 'corner' }); f.wall('crate', { n: f.n(12000, 1, 3), at: 'corner', apart: 38 }); f.wall('drum', { n: 2, at: 'corner', apart: 26 }); f.wall('tool_chest', { spot: 'repair' });
    f.float([['work_lamp', 0, 0]], { near: 'heart' }); f.wall('ladder', { at: 'corner' }); if (f.area > 20000) f.grid([['column', 0, 0]], 160, 160, { n: 3, least: 2 });
    for (const k of f.keep.slice(0, 3)) f.place([['tape', 0, 0]], k.x + k.n[0] * 34, k.y + k.n[1] * 34, Exact.atan2(k.n[1], k.n[0]) + Q);
  },
  party(f) {
    const big = f.area > 36000 && f.big > 92 && f.place([['dancefloor', 0, 0]], ...f.heart, f.axis), at = f.heart, n = f.n(7000, 3, 8), a0 = f.r() * PI;
    if (!f.wall('dj_booth', { on: 'blank', at: 'middle', spot: 'desk', off: 34 }).length) f.wall('jukebox', { at: 'middle', spot: 'play' }); f.wall('speaker', { n: 2, apart: 130 });
    for (let i = 0; i < n; i++) { const a = a0 + (i * 2 * PI) / n, R = f.r.range(26, big ? 66 : 48); f.spot('dance', at[0] + Exact.cos(a) * R, at[1] + Exact.sin(a) * R, a + PI); }
    if (!f.wall('buffet', { n: f.n(30000, 1, 2), on: 'any', spot: 'serve', apart: 160 }).length) f.wall('buffet', { w: 74, h: 24, spot: 'serve' }); f.float(cafeTable, { angles: [0, Q, 0.6], near: 'any', n: f.n(15000, 2, 6) }); f.wall('sofa', { n: 2, spot: 'bench', apart: 110 });
    f.wall('gift', { n: 3, at: 'corner', apart: 20 }); f.wall('balloons', { n: f.n(9000, 3, 8), apart: 60 }); f.wall(hiding(f, 'drape', 'planter'), { n: 2, apart: 120 }); greenery(f, 2); chat(f, 2 + (f.area > 50000)); post(f, 1);
  },
  ...THEMED,
  hall(f) {
    const wide = f.big > 44, long = f.area / 68, kinds = f.p.level === 2 ? ['locker', 'column', 'bench', 'plinth'] : ['planter', 'bench', 'plant', 'column', 'vending', 'cooler'], n = Math.max(1, Math.round(long / 210));
    for (let i = 0; i < n; i++) { const kind = f.r.pick(kinds); f.wall(kind === 'locker' ? hiding(f, 'locker', 'plinth') : kind, { spot: { bench: 'bench', vending: 'coffee', cooler: 'coffee', planter: null }[kind] || null, score: (q) => Math.min(260, ...f.solids.map((o) => Exact.hypot(o.x - q.x, o.y - q.y))) / 50 }); }
    if (wide) f.grid([['column', 0, 0]], 130, 130, { n: 6 });
    f.wall('painting', { n: Math.round(long / 260), on: 'blank', spot: 'view', apart: 150 }); f.wall('extinguisher', { n: 1 + Math.floor(long / 700), on: 'blank', apart: 300 }); windows(f, Math.round(long / 400)); chat(f, Math.max(1, Math.round(long / 700)));
    const gates = f.keep.filter((k) => k.door.gate || k.door.lock === 'key' || k.door.kind === 'vault');
    f.keep = [...gates, ...f.keep.filter((k) => !gates.includes(k))]; post(f, Math.max(1, gates.length));
  },
};
// Something deep with a lid, wherever a building would really have one. The night
// staff call them bins. You will find another use for them.
const BINS = { skip: 'loading kitchen yard coils workshop mill casting siding plant diner cafe canteen works chiller', hamper: 'wc changing bunks medbay dressing gym suits lab clean store mail stair cells lounge karaoke office', trunk: 'backstage studio theatre shop archive gallery club arcade booth corestore' };
const BIN = new Map(Object.entries(BINS).flatMap(([k, v]) => v.split(' ').map((u) => [u, k])));
function bins(f) {
  const hall = f.p.role === 'hall', kind = hall ? (f.area > 24000 ? 'hamper' : null) : BIN.get(f.p.scene === 'works' ? 'works' : f.p.use);
  if (kind && f.p.scene !== 'party' && f.odds(dial(f.d, [0.95, 0.9, 0.8, 0.72, 0.64, 0.56]) * (f.p.use === 'office' ? 0.5 : 1))) f.wall(kind, { n: hall ? Math.min(3, Math.ceil(f.area / 70000)) : 1, at: hall ? 'any' : 'corner', apart: 260 });
}
export function furnish(f) {
  const { scene, scene2, use } = f.p;
  const first = scene2 === 'goods' && f.p.role !== 'hall';
  if (first) DRESS.goods(f);
  (RECIPES[scene || use] || RECIPES.store)(f);
  if (scene2 && !first) DRESS[scene2](f);
  bins(f);
  if (f.site.plan.keys.includes(f.p) && !f.spots.some((s) => s.kind === 'post')) post(f, 1); // somewhere to guard it from
  return f.finish();
}
