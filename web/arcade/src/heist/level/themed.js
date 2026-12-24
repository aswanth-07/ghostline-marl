// Recipes for the rooms only one kind of building has: glasshouses, clubs, the
// ice station, the foundry and the machine fortress. Same rules as furnish.js.
import { Exact } from './exact.js';
import { PI, Q, cafeFour, cafeTable, chair, chat, greenery, hiding, post, shelfRow, windows } from './sets.js';

const ANY = [0, 0.5, 1, 1.6, 2.2, 2.8], SQUARE = [0, Q], ROUND = [0, Q, PI, -Q];
const stools = (n, v, spot, gap = 30) => Array.from({ length: n }, (_, i) => ['stool', (i - (n - 1) / 2) * gap, v, PI, i % 2 ? null : spot]);
const wild = (f, list) => { for (const [kind, per, lo, hi, spot = null, near = 'any'] of list) f.float([[kind, 0, 0, 0, spot]], { angles: ANY, near, n: f.n(per, lo, hi), aisle: 28, tries: 22 }); };
// Things set out in rings about a point: seats round a stage, moulds round a furnace.
const rings = (f, items, at, { from, step, gap, turn = 0, lanes = 0, most = 60, aisle }) => {
  const done = [], mates = lanes ? new Set() : null, far = Math.max(...f.p.cells.filter((_, k) => k % 9 === 0).map((i) => { const [x, y] = f.field.at(i); return Exact.hypot(x - at[0], y - at[1]); })), mid = Exact.atan2(f.heart[1] - at[1], f.heart[0] - at[0]);
  for (let R = from; R < far && done.length < most; R += step) {
    const n = Math.max(1, Math.floor((2 * PI * R) / gap)), da = gap / R;
    for (let i = 0; i < n; i++) {
      const k = i % 2 ? (i + 1) / 2 : -i / 2, a = mid + k * da + (lanes ? Math.sign(k) * (lanes / R) * Math.ceil(Math.abs(k * da * R) / 330 - 0.5) : 0);
      const set = f.place(items, at[0] + Exact.cos(a) * R, at[1] + Exact.sin(a) * R, a + Q + turn, { aisle, mates });
      if (set) { done.push(set); if (mates) set.forEach((q) => mates.add(q)); }
    }
  }
  return done;
};
const focus = (f) => f.p.cell.focus || f.heart;

export const THEMED = {
  void() {},
  street(f) {
    const long = f.area / 130;
    f.float([['bench', 0, -23, PI, 'bench'], ['planter', 0, 0], ['bench', 0, 23, 0, 'bench']], { angles: SQUARE, near: 'heart', n: Math.max(1, Math.round(long / 420)) });
    f.float([['kiosk', 0, 0, 0, 'read']], { angles: ROUND, near: 'heart', n: Math.round(long / 360) }); f.float([['tree', 0, 0]], { near: 'heart', n: Math.round(long / 300) });
    f.wall('vending', { n: Math.round(long / 380), spot: 'coffee', apart: 180 }); f.wall('arcade', { n: Math.round(long / 420), spot: 'play', apart: 160 }); f.wall('painting', { n: Math.round(long / 200), apart: 130, spot: 'view' }); f.wall('bin', { n: Math.round(long / 500), apart: 200 });
    windows(f, 2); chat(f, 1 + Math.round(long / 600)); post(f, 2);
  },

  // ------------------------------------------------------------- glasshouses
  palmhouse(f) {
    f.float([['pond', 0, 0, 0, 'view'], ['bench', 0, 78, PI, 'bench']], { angles: ANY, n: f.n(60000, 1, 2) });
    wild(f, [['thicket', 11000, 3, 12], ['palm', 8500, 3, 14], ['tree', 26000, 1, 5], ['boulder', 42000, 0, 3], ['fern', 9000, 2, 10]]);
    f.wall('thicket', { n: f.n(17000, 1, 6), apart: 130 }); f.wall('bench', { n: 2, spot: 'bench', apart: 180 }); f.wall('soil_bin', { spot: 'tend' }); f.float([['potting_bench', 0, 0, 0, 'tend']], { angles: SQUARE }); windows(f, 2); chat(f, 1);
  },
  desert(f) {
    wild(f, [['boulder', 12000, 2, 8], ['cactus', 5200, 5, 18, 'view'], ['planter', 26000, 1, 4]]);
    f.float([['bench', 0, -10, PI, 'bench'], ['bench', 0, 10, 0, 'bench']], { angles: ANY, n: f.n(46000, 1, 2) }); f.wall('cactus', { n: f.n(12000, 2, 7), apart: 60 }); f.wall('potting_bench', { spot: 'tend' }); f.wall(hiding(f, 'thicket', 'planter'), { n: 2, apart: 160 }); windows(f, 2); chat(f, 1);
  },
  orchid(f) {
    f.grid([['trellis', -40, 0], ['trellis', 40, 0], ['planter', -40, 19, 0, 'tend'], ['planter', 40, -19, PI, 'view']], 206, 104, { n: f.n(16000, 1, 6) });
    wild(f, [['fern', 12000, 1, 6], ['palm', 26000, 0, 3]]); f.float([['display', 0, 0, 0, 'view']], { angles: SQUARE, n: 2 }); f.wall('planter', { n: 3, apart: 100, spot: 'view' }); f.wall('bench', { spot: 'bench' }); f.wall('thicket', { n: 1, at: 'corner' }); windows(f, 1); chat(f, 1);
  },
  grow(f) {
    const n = f.big > 92 ? 2 : 1;
    f.grid(Array.from({ length: n }, (_, i) => ['grow_bed', (i - (n - 1) / 2) * 96, 0, 0, i ? null : 'tend']), 96 * n + 44, 74, { n: f.n(8200 * n, 2, 14) });
    f.wall('potting_bench', { n: f.n(26000, 1, 2), spot: 'tend', apart: 150 }); f.wall('soil_bin', { n: 2, apart: 90 }); f.wall('tank', { on: 'blank', at: 'corner' }); f.wall('pump', { spot: 'repair', on: 'blank' }); f.wall(hiding(f, 'thicket', 'planter'), { n: 2, apart: 130 }); windows(f, 1);
  },
  potting(f) {
    f.run(['potting_bench', 'potting_bench', 'soil_bin'], { n: 4, spot: (k, i) => (i ? null : 'tend') }); f.float([['potting_bench', 0, -15, PI, 'tend'], ['potting_bench', 0, 15, 0, 'shelf']], { angles: SQUARE });
    f.run(['shelf'], { n: 2, on: 'blank', spot: 'shelf' }); f.wall('cart', { at: 'corner' }); f.wall('sink', { spot: 'sink' }); f.wall('soil_bin', { at: 'corner' }); f.wall(hiding(f, 'cabinet', 'shelf'), { on: 'blank' });
  },
  garden(f) {
    for (const line of f.p.cell.rows || []) f.row({ line });
    f.float([['pond', 0, 0, 0, 'view'], ['bench', 0, 74, PI, 'bench']], { angles: ANY, near: 'any', n: f.n(120000, 1, 2) });
    f.float([['grow_bed', 0, -46, 0, 'tend'], ['grow_bed', 0, 0], ['grow_bed', 0, 46, 0, 'tend']], { angles: SQUARE, near: 'any', n: f.n(90000, 1, 4) });
    f.float([['bench', 0, -23, PI, 'bench'], ['hedge', 0, 0], ['bench', 0, 23, 0, 'smoke']], { angles: ANY, near: 'any', n: f.n(70000, 1, 5) });
    wild(f, [['tree', 24000, 3, 14], ['hedge', 26000, 2, 10], ['fern', 34000, 1, 6]]); f.float([['statue', 0, 0, 0, 'view']], { near: 'any' }); f.wall('hive', { n: 3, apart: 34 }); f.wall('hedge', { n: f.n(40000, 2, 8), apart: 150 }); chat(f, 2);
  },
  lab(f) {
    f.grid([['lab_bench', 0, 0, 0, 'desk'], ['stool', -26, 27, PI, null], ['stool', 26, -27, 0, null]], 156, 98, { n: f.n(9500, 1, 6) });
    f.run(['fume_hood', 'fume_hood', 'freezer'], { n: 3, on: 'blank', spot: (k, i) => (i ? null : 'repair') }); f.wall('microscope', { n: 2, spot: 'desk', apart: 90 }); f.wall('whiteboard', { spot: 'board', on: 'blank' }); f.wall('sink', { spot: 'sink' }); f.wall(hiding(f, 'cabinet', 'bookshelf'), { n: 2, on: 'blank', spot: 'shelf', apart: 90 }); f.wall('specimen', { at: 'corner', spot: 'view' });
  },

  // --------------------------------------------------------------- nightlife
  club(f) {
    const at = focus(f);
    if (!f.p.cell.island) f.place([['dancefloor', 0, 0]], ...at, f.axis);
    f.wall('dj_booth', { on: 'blank', at: 'middle', spot: 'desk', off: 34 });
    for (let i = 0, n = f.n(15000, 4, 9), a0 = f.r() * PI; i < n; i++) { const a = a0 + (i * 2 * PI) / n, R = (f.p.cell.island || 0) + f.r.range(26, 66), x = at[0] + Exact.cos(a) * R, y = at[1] + Exact.sin(a) * R; f.spot('dance', x, y, a + PI); }
    f.wall('speaker', { n: f.n(16000, 2, 6), apart: 130 }); f.wall('booth', { n: f.n(15000, 2, 6), apart: 80, spot: 'bench' }); rings(f, [['table', 0, 0, 0, 'chat']], at, { from: (f.p.cell.island || 80) + 60, step: 90, gap: 130, most: f.n(15000, 2, 7) });
    f.float([['bar', 0, 0, 0, 'serve'], ...stools(4, -26, 'eat')], { angles: ROUND, near: 'wall' }); chat(f, 2); post(f, 2);
  },
  bar(f) {
    const back = f.run(['back_bar', 'back_bar', 'fridge'], { on: 'blank', n: 2, least: 1 })[0] || f.run(['back_bar'], { n: 1 })[0];
    if (back) { const c = Exact.cos(back.angle), s = Exact.sin(back.angle), v = 7 + 32 + 13; f.place([['bar', 0, 0, 0, 'serve'], ...stools(4, -27, 'eat', 34)], back.x - s * v, back.y + c * v, back.angle + PI, { aisle: 26 }); }
    f.wall('booth', { n: f.n(9000, 2, 5), spot: 'bench', apart: 72 }); f.float([['pool_table', 0, 0, 0, 'play']], { angles: SQUARE }); f.grid(cafeTable, 124, 96, { n: f.n(13000, 1, 5) }); f.wall('jukebox', { spot: 'play' }); f.wall('piano', { at: 'corner', spot: 'view' }); f.wall('painting', { n: 2, apart: 90, spot: 'view' }); chat(f, 1);
  },
  arcade(f) {
    f.grid([-42, -14, 14, 42].flatMap((u) => [['arcade', u, -14, PI, u === -14 ? 'play' : null], ['arcade', u, 14, 0, u === 14 ? 'play' : null]]), 156, 118, { n: f.n(17000, 1, 6) });
    f.run(['arcade'], { n: 5, on: 'blank', spot: (k, i) => (i % 2 ? 'play' : null) }); f.run(['arcade'], { n: 4, on: 'blank', spot: (k, i) => (i % 2 ? 'play' : null) }); f.float([['pool_table', 0, 0, 0, 'play']], { angles: SQUARE }); f.wall('till', { spot: 'desk' }); f.wall('vending', { spot: 'coffee' }); f.wall('jukebox', { spot: 'play' }); chat(f, 1);
  },
  karaoke(f) {
    f.wall('screen_wall', { on: 'blank', at: 'middle', spot: 'view' }); f.float([['low_table', 0, 0], ['sofa', 0, -38, 0, 'bench'], ['sofa', -47, 8, -Q, 'bench']], { angles: ROUND }).length || f.float([['low_table', 0, 0], ['sofa', 0, -38, 0, 'bench']], { angles: ROUND }); f.wall('speaker', { n: 2, at: 'corner', apart: 70 }); f.wall(hiding(f, 'drape', 'side_table'), {}); f.wall('plant', { at: 'corner' });
  },
  theatre(f) {
    const at = focus(f), near = Math.min(...f.p.cells.filter((_, k) => k % 5 === 0).map((i) => { const [x, y] = f.field.at(i); return Exact.hypot(x - at[0], y - at[1]); }));
    rings(f, [['seats', 0, 0, PI, 'watch']], at, { from: near + 74, step: 58, gap: 101, lanes: 40, most: 64, turn: PI, aisle: 30 });
    f.float([['mixing_desk', 0, 0], chair(-24, 27, PI, 'console'), chair(24, 27, PI, 'console')], { angles: ROUND, near: 'wall' }); f.wall('drape', { n: 4, apart: 120 }); f.wall('speaker', { n: 2, apart: 200 }); post(f, 3);
  },
  backstage(f) {
    f.grid([['set_wall', 0, 0, 0, 'repair']], 168, 78, { skew: 48, n: f.n(15000, 1, 5) }); f.wall('clothes_rail', { n: f.n(16000, 1, 3), spot: 'shelf', apart: 90 }); f.float([['crate', -18, 0], ['crate', 18, 0, 0, 'shelf']], { angles: ANY, near: 'any', n: f.n(22000, 1, 3) });
    f.wall('drape', { n: 2, apart: 110 }); f.wall('light_stand', { n: 3, apart: 50 }); f.wall('ladder', { at: 'corner' }); f.float([['piano', 0, 0, 0, 'view']], { angles: ANY, near: 'any' }); f.wall('panel', { on: 'blank', spot: 'repair' });
  },
  dressing(f) {
    f.run(['mirror_desk'], { n: 4, gap: 6, on: 'blank', with: [chair(0, 22, PI, 'desk')] }); f.wall(hiding(f, 'clothes_rail', 'side_table'), { n: 2, spot: 'shelf', apart: 80 }); f.wall('sofa', { spot: 'bench' }); f.wall('mannequin', { n: 2, at: 'corner', apart: 30 }); f.wall('sink', { spot: 'sink' });
  },
  studio(f) {
    const sets = [
      [['set_wall', 0, -70], ['set_wall', -64, -14, -Q], ['sofa', 0, -46, 0, 'bench'], ['low_table', 0, -8], ['camera_rig', 0, 78, PI, 'desk'], ['light_stand', -52, 70], ['light_stand', 52, 70]],
      [['set_wall', -62, -60], ['set_wall', 62, -60], ['bed', 0, -14, 0, 'bench'], ['camera_rig', -34, 84, PI, 'desk'], ['camera_rig', 48, 84, PI], ['light_stand', 96, 40]],
      [['set_wall', 0, -62], ['bar', 0, -18, 0, 'serve'], ...stools(3, 10, 'eat', 36), ['camera_rig', 10, 88, PI, 'desk'], ['light_stand', -66, 60]],
    ];
    for (let i = 0, n = f.n(38000, 1, 3); i < n; i++) f.float(f.r.pick(sets), { angles: [...ROUND, 0.5, -0.5], near: i ? 'any' : 'heart' });
    f.wall('mixing_desk', { spot: 'console', on: 'blank', with: [chair(0, 27, PI, 'console')] }); f.wall('clothes_rail', { n: 2, spot: 'shelf', apart: 100 }); f.wall('crate', { n: f.n(20000, 1, 4), at: 'corner', apart: 40 }); f.wall('drape', { n: 2, apart: 120 }); f.wall('side_table', { spot: 'coffee' }); chat(f, 1);
  },
  booth(f) {
    f.float([['mixing_desk', 0, 0], chair(-24, 27, PI, 'console'), chair(24, 27, PI, 'console')], { angles: ROUND }); f.run(['rack', 'rack'], { n: 2, on: 'blank', spot: (k, i) => (i ? null : 'repair') }); f.wall('sofa', { spot: 'bench' }); f.wall('monitor_wall', { on: 'blank', at: 'middle' }); f.wall(hiding(f, 'cabinet', 'speaker'), { on: 'blank' });
  },
  diner(f) {
    const back = f.run(['stove', 'fridge', 'counter'], { on: 'blank', n: 3, least: 1, spot: (k) => (k === 'stove' ? 'stove' : null) })[0];
    if (back) { const c = Exact.cos(back.angle), s = Exact.sin(back.angle), v = back.h / 2 + 32 + 13; f.place([['bar', 0, 0, 0, 'serve'], ...stools(5, -27, 'eat')], back.x - s * v, back.y + c * v, back.angle + PI, { aisle: 26 }); }
    f.wall('booth', { n: f.n(8000, 2, 6), spot: 'eat', apart: 70, on: 'any' }); f.grid(cafeFour, 118, 118, { n: f.n(15000, 1, 5) }); f.wall('till', { at: 'door', spot: 'desk' }); f.wall('vending', { spot: 'coffee' }); greenery(f, 1); windows(f, 1);
  },
  shop(f) {
    const goods = f.r.pick(['display', 'bookshelf', 'clothes_rail']);
    f.grid([[goods, 0, 0, 0, 'shelf']], goods === 'display' ? 96 : 112, 76, { n: f.n(6500, 2, 9), angle: f.odds(0.5) ? Q : 0 }); f.run([goods === 'clothes_rail' ? 'clothes_rail' : 'bookshelf'], { n: 3, on: 'blank', spot: (k, i) => (i ? null : 'shelf') }); f.wall('counter', { spot: 'desk', at: 'deep', with: [] }); f.wall('mannequin', { n: 3, on: 'any', at: 'door', apart: 30 }); f.wall('mirror_desk', { spot: 'view' }); f.wall('poster', { n: 2, apart: 70 });
  },

  // ------------------------------------------------------------- ice station
  corestore(f) {
    const n = f.big > 110 ? 2 : 1;
    f.grid(shelfRow('core_rack', n).map((q) => [q[0], q[1], q[2], 0, q[4] && 'shelf']), 82 * n + 42, 64, { n: f.n(7600 * n, 2, 12), angle: f.odds(0.3) ? Q : 0 }); f.run(['freezer'], { n: 3, on: 'blank' }); f.wall('cart', {}); f.wall('lab_bench', { spot: 'desk', at: 'door' }); f.wall('panel', { spot: 'repair', on: 'blank' });
  },
  bunks(f) {
    f.run(['bunk'], { n: 4, gap: 18, on: 'blank', spot: (k, i) => (i % 2 ? null : 'sleep') }); f.run(['bunk'], { n: 3, gap: 18, spot: (k, i) => (i ? null : 'sleep') }); f.run([hiding(f, 'locker', 'side_table')], { n: 4, spot: (k, i) => (i ? null : 'shelf') }); f.float(cafeTable, { angles: SQUARE }); f.wall('curtain', { n: 1 }); f.wall('poster', { n: 2, apart: 60 }); windows(f, 1);
  },
  medbay(f) {
    f.run(['bed'], { n: 3, gap: 34, on: 'any', spot: (k, i) => (i ? null : 'sleep') }); f.float([['curtain', 0, 0]], { angles: SQUARE, n: 2 }); f.wall('desk', { with: [chair(0, 26, PI)] }); f.wall('sink', { spot: 'sink' }); f.wall(hiding(f, 'cabinet', 'bookshelf'), { n: 2, on: 'blank', spot: 'shelf', apart: 60 }); f.wall('microscope', { spot: 'desk' });
  },
  gym(f) {
    f.run(['treadmill'], { n: 5, gap: 16, on: 'any', spot: (k, i) => (i % 2 ? 'gym' : null) }); f.grid([['bench', 0, 0, 0, 'gym']], 116, 74, { n: f.n(9000, 2, 5) }); f.run([hiding(f, 'locker', 'bench')], { n: 4, on: 'blank' }); f.wall('cooler', { spot: 'coffee' }); f.wall('screen_wall', { on: 'blank' }); windows(f, 1);
  },
  suits(f) {
    f.run(['suit_rack'], { n: 3, on: 'blank', spot: (k, i) => (i ? null : 'shelf') }); f.run(['suit_rack'], { n: 2 }); f.float([['bench', 0, 0, 0, 'bench']], { angles: SQUARE, n: f.n(11000, 1, 2) }); f.wall('locker', { n: 2, apart: 28 }); f.wall('panel', { spot: 'repair', on: 'blank' }); f.wall('mat', { at: 'door' });
  },
  cavern(f) {
    const long = f.area;
    f.float([['boulder', -20, -14, 0.3], ['boulder', 26, 12, -0.5], ['crate', -26, 34, 0.4, 'shelf']], { angles: ANY, near: 'any', n: f.n(52000, 1, 6) }); wild(f, [['boulder', 24000, 2, 12], ['drum', 44000, 0, 5]]);
    f.float([['tank', 0, 0, 0, 'repair'], ['pump', 50, 4, 0, 'repair']], { angles: ANY, near: 'any', n: f.n(120000, 1, 2) }); f.float([['core_rack', 0, 0, 0, 'shelf']], { angles: ANY, near: 'wall', n: f.n(90000, 1, 3) }); f.wall('boulder', { n: f.n(26000, 2, 9), apart: 110 }); f.wall('work_lamp', { n: f.n(50000, 1, 4), apart: 200 }); chat(f, 1 + (long > 120000)); windows(f, 1); post(f, 2);
  },

  // ---------------------------------------------------------- heavy industry
  casting(f) {
    const at = focus(f), R = f.p.cell.core || 0;
    if (!R) f.place([['crucible', 0, 0, 0, 'repair']], ...at, 0) || f.float([['crucible', 0, 0, 0, 'repair']], {});
    rings(f, [['mould', 0, 0, 0, 'repair']], at, { from: R + 96, step: 92, gap: 84, most: f.n(11000, 4, 12), aisle: 30 }); f.float([['ladle', 0, 0, 0, 'repair']], { near: 'any', n: f.n(46000, 1, 3) }); f.wall('pipes', { n: f.n(34000, 1, 4), on: 'blank', apart: 130 }); f.wall('panel', { n: 2, spot: 'repair', apart: 140 }); f.wall('console', { spot: 'console', with: [chair(0, 25, PI, 'console')] }); f.wall('tool_chest', { n: 2, spot: 'repair', apart: 120 }); f.wall('drum', { n: 3, apart: 26 }); chat(f, 1); post(f, 1);
  },
  mill(f) {
    f.float([['conveyor', -124, 0], ['press', 0, 0, 0, 'repair'], ['conveyor', 91, 0], ['coil', 180, 0]], { angles: [0], n: f.n(52000, 1, 3), aisle: 32 }).length || f.float([['conveyor', -92, 0], ['press', 0, 0, 0, 'repair'], ['coil', 54, 0]], { angles: SQUARE, n: 2 });
    f.grid([['lathe', 0, 0, 0, 'repair']], 140, 92, { n: f.n(22000, 1, 5) }); f.wall('tool_chest', { n: 2, spot: 'repair', apart: 100 }); f.wall('panel', { n: 2, spot: 'repair', apart: 160 }); f.wall('coil', { n: f.n(26000, 1, 4), apart: 60 }); f.wall('console', { spot: 'console' }); f.wall(hiding(f, 'locker', 'tool_chest'), { n: 2, apart: 40 }); chat(f, 1); windows(f, 1);
  },
  workshop(f) {
    f.grid([['lathe', 0, 0, 0, 'repair']], 134, 90, { n: f.n(11000, 1, 6) }); f.run(['workbench', 'tool_chest', 'workbench'], { n: 4, spot: (k) => (k === 'workbench' ? 'repair' : null) }); f.wall('press', { spot: 'repair', on: 'blank' }); f.run(['shelf'], { n: 2, on: 'blank', spot: 'shelf' }); f.wall(hiding(f, 'locker', 'tool_chest'), { n: 2, apart: 30, on: 'blank' }); f.wall('bin', { at: 'door' }); windows(f, 1);
  },
  coils(f) {
    f.grid([['coil', -26, 0], ['coil', 26, 0, 0, 'shelf']], 146, 78, { n: f.n(7600, 2, 12) }); f.float([['forklift', 0, 0, 0, 'repair']], { angles: [0, 0.6, Q, -0.6], near: 'any' }); f.wall('pallet', { n: 3, apart: 52 }); f.wall('drum', { n: 3, apart: 26, at: 'corner' }); f.wall('gate_desk', { spot: 'desk', at: 'door' });
  },
  changing(f) {
    f.grid([['locker', -28, -11, PI], ['locker', 0, -11, PI], ['locker', 28, -11, PI, 'shelf'], ['locker', -28, 11], ['locker', 0, 11, 0, 'shelf'], ['locker', 28, 11]], 128, 104, { n: f.n(12000, 1, 4) }); f.run(['locker'], { n: 5, on: 'blank' }); f.float([['bench', 0, 0, 0, 'bench']], { angles: SQUARE, n: 2 }); f.run(['sink'], { n: 2, gap: 6, spot: 'sink' }); f.wall('cubicle', { spot: 'toilet' });
  },
  siding(f) {
    for (let k = 0, done = 0; k < 9 && done < 1; k++) { // one long track with wagons standing on it
      const c = Exact.cos(f.axis), s = Exact.sin(f.axis), shift = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 12;
      for (let i = -9; i <= 9; i++) { const x = f.heart[0] + c * i * 120 - s * shift, y = f.heart[1] + s * i * 120 + c * shift; if (f.place([['rails', 0, 0]], x, y, f.axis)) { done++; if (f.odds(0.5)) f.place([['wagon', 0, 0, 0, 'shelf']], x, y, f.axis, { aisle: 32 }); } }
    }
    f.float([['crate', -18, -18], ['crate', 18, -18, 0, 'shelf'], ['pallet', 0, 22]], { angles: ANY, near: 'any', n: f.n(26000, 1, 4) }); f.wall('drum', { n: 4, apart: 26 }); f.wall('gate_desk', { spot: 'desk' }); f.wall('shelf', { n: 2, on: 'blank', spot: 'shelf', apart: 100 }); chat(f, 1); post(f, 2);
  },
  yard(f) {
    const at = focus(f);
    if (f.p.cell.focus) { f.place([['turntable', 0, 0]], ...at, f.r() * PI); f.place([['wagon', 0, 0, 0, 'repair']], ...at, f.r() * PI, { aisle: 32 }); }
    f.float([['crate', -18, -18], ['crate', 18, -18, 0, 'shelf'], ['crate', -18, 18], ['pallet', 24, 20]], { angles: ANY, near: 'any', n: f.n(34000, 1, 6) }); f.float([['hopper', 0, 0, 0, 'repair']], { near: 'any', n: f.n(70000, 1, 3) }); f.float([['forklift', 0, 0, 0, 'repair']], { angles: ANY, near: 'any' }); f.wall('drum', { n: 5, apart: 26 }); f.wall('coil', { n: f.n(30000, 1, 5), apart: 90 }); f.wall('bench', { n: 2, spot: 'smoke', apart: 200 }); chat(f, 1); post(f, 2);
  },

  // ------------------------------------------------------ the machine fortress
  chiller(f) {
    f.grid([['cooling', -28, 0], ['cooling', 28, 0, 0, 'repair']], 156, 84, { n: f.n(10000, 1, 8) }); f.run(['tank', 'pump', 'tank'], { n: 3, on: 'blank', spot: (k) => (k === 'pump' ? 'repair' : null) }); f.wall('pipes', { n: 3, apart: 100 }); f.wall('panel', { n: 2, spot: 'repair', apart: 90 });
  },
  clean(f) {
    f.grid([['lab_bench', -57, 0, 0, 'desk'], ['lab_bench', 57, 0, PI, 'desk']], 270, 92, { n: f.n(16000, 1, 5) }).length || f.grid([['lab_bench', 0, 0, 0, 'desk']], 156, 92, { n: 4 }); f.run(['suit_rack'], { n: 2, at: 'door', spot: 'shelf' }); f.wall('fume_hood', { n: 2, spot: 'repair', apart: 80, on: 'blank' }); f.wall('microscope', { n: 2, spot: 'desk', apart: 80 }); f.wall('curtain', { n: 1 }); f.wall('panel', { spot: 'repair' });
  },
  cells(f) {
    f.run(['bed'], { n: 4, gap: 30, spot: (k, i) => (i ? null : 'sleep') }); f.float([['gate_desk', 0, 0], chair(0, 26, PI, 'desk')], { angles: ROUND }); f.wall('panel', { spot: 'repair' }); f.wall('curtain', { n: 2, apart: 60 }); f.run(['locker'], { n: 2 }); post(f, 1);
  },
};
