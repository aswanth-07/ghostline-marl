// A hand-made building that satisfies the contract, so every part can start
// before the real generator lands. Not shipped. Shapes are painted into a fine
// mask, its outline is traced, and the outline is straightened into walls.
import { CONTRACT_VERSION, inLoop } from './contract.js';

const W = 1500, H = 980, C = 4;
const poly = (...p) => p;
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const ring = (x, y, rx, ry, n = 40, a0 = 0, a1 = Math.PI * 2) => Array.from({ length: n + (a1 - a0 < 6.28 ? 1 : 0) }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]; });

const ROOMS = [
  ['Lobby', 'lobby', poly([70, 640], [330, 560], [430, 640], [430, 890], [70, 890]), 'marble', 'public', 0.8],
  ['Gallery', 'gallery', ring(480, 330, 250, 190), 'parquet', 'public', 0.6],
  ['Offices', 'office', poly([800, 70], [1180, 70], [1180, 290], [860, 330], [800, 270]), 'carpet', 'staff', 0.7],
  ['Kitchen', 'kitchen', rect(560, 640, 230, 230), 'checker', 'staff', 0.9],
  ['Server hall', 'server', poly([890, 600], [1180, 520], [1230, 700], [1230, 890], [890, 890]), 'grate', 'secure', 0.25],
  ['Vault', 'vault', ring(1345, 400, 105, 105), 'brass', 'secure', 0.5],
];
const HALLS = [
  poly([200, 600], [300, 400], [350, 425], [250, 625]),
  poly([690, 300], [830, 215], [860, 265], [720, 350]),
  poly([425, 740], [570, 740], [570, 796], [425, 796]),
  poly([620, 480], [676, 470], [690, 650], [634, 650]),
  poly([780, 730], [900, 730], [900, 786], [780, 786]),
  poly([980, 300], [1036, 292], [1066, 560], [1010, 570]),
  poly([1170, 190], [1330, 190], [1390, 310], [1340, 330], [1296, 244], [1170, 244]),
  poly([1200, 640], [1330, 640], [1330, 495], [1384, 495], [1384, 694], [1200, 694]),
];
const HOLES = [ring(480, 330, 74, 56, 28)]; // the atrium: a railing around open air

function trace(mask, w, h) {
  const edge = new Map(), key = (x, y) => y * (w + 1) + x, at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x];
  const add = (x0, y0, x1, y1) => { const k = key(x0, y0); if (!edge.has(k)) edge.set(k, []); edge.get(k).push(key(x1, y1)); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) {
    if (!at(x, y - 1)) add(x, y, x + 1, y); if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1); if (!at(x - 1, y)) add(x, y + 1, x, y);
  }
  const loops = [];
  while (edge.size) {
    const start = edge.keys().next().value, loop = []; let k = start;
    do { loop.push([(k % (w + 1)) * C, Math.floor(k / (w + 1)) * C]); const next = edge.get(k); const n = next.pop(); if (!next.length) edge.delete(k); k = n; } while (k !== start);
    loops.push(loop);
  }
  return loops;
}
function simplify(points, eps) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0], [bx, by] = points.at(-1), l = Math.hypot(bx - ax, by - ay) || 1; let far = 0, fi = 0;
  for (let i = 1; i < points.length - 1; i++) { const d = l === 1 ? Math.hypot(points[i][0] - ax, points[i][1] - ay) : Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / l; if (d > far) { far = d; fi = i; } }
  return far <= eps ? [points[0], points.at(-1)] : [...simplify(points.slice(0, fi + 1), eps).slice(0, -1), ...simplify(points.slice(fi), eps)];
}
function outline() {
  const w = W / C, h = H / C, mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = (x + 0.5) * C, py = (y + 0.5) * C;
    mask[y * w + x] = ([...ROOMS.map((r) => r[2]), ...HALLS].some((p) => inLoop(p, px, py)) && !HOLES.some((p) => inLoop(p, px, py))) ? 1 : 0;
  }
  return trace(mask, w, h).filter((l) => l.length > 12).map((l) => { const half = l.length >> 1; return [...simplify(l.slice(0, half + 1), 4).slice(0, -1), ...simplify([...l.slice(half), l[0]], 4).slice(0, -1)]; });
}

export function sampleLevel(seed = 1, difficulty = 3) {
  const prop = (kind, x, y, w, h, angle = 0, o = {}) => ({ kind, x, y, w, h, angle, solid: true, tall: false, hide: false, ...o });
  const spot = (kind, x, y, facing, room) => ({ kind, x, y, facing, room });
  const ids = (list) => list.map((o, id) => ({ id, ...o }));
  return {
    version: CONTRACT_VERSION, seed, difficulty, theme: 'skyline', name: 'Halcyon House', width: W, height: H,
    floor: outline(), glass: [{ a: [560, 650], b: [560, 730] }],
    rooms: ids(ROOMS.map(([name, kind, polygon, floor, access, light]) => ({ name, kind, polygon, floor, access, light }))),
    doors: ids([
      { a: [250, 512], b: [296, 535], rooms: [0, 1], kind: 'swing', lock: null },
      { a: [750, 260], b: [782, 312], rooms: [1, 2], kind: 'slide', lock: null },
      { a: [500, 740], b: [500, 796], rooms: [0, 3], kind: 'swing', lock: null },
      { a: [840, 730], b: [840, 786], rooms: [3, 4], kind: 'slide', lock: null },
      { a: [1330, 540], b: [1384, 540], rooms: [4, 5], kind: 'vault', lock: 'key' },
    ]),
    props: ids([
      prop('reception', 220, 720, 120, 30), prop('plant', 100, 860, 20, 20), prop('sofa', 380, 860, 70, 26),
      prop('statue', 330, 270, 30, 30, 0, { tall: true }), prop('display', 620, 240, 46, 26, 0.6), prop('display', 610, 420, 46, 26, -0.6), prop('bench', 480, 480, 70, 18),
      prop('desk', 900, 130, 60, 30), prop('desk', 1010, 130, 60, 30), prop('desk', 1120, 130, 60, 30), prop('cabinet', 1150, 250, 26, 50, 0, { tall: true, hide: true }),
      prop('counter', 675, 850, 170, 26), prop('table', 670, 740, 60, 40), prop('fridge', 768, 662, 30, 30, 0, { tall: true }),
      prop('rack', 960, 700, 26, 130, 0, { tall: true }), prop('rack', 1040, 690, 26, 130, 0, { tall: true }), prop('rack', 1120, 680, 26, 130, 0, { tall: true }), prop('locker', 915, 860, 30, 30, 0, { tall: true, hide: true }),
      prop('pedestal', 1345, 390, 30, 30),
    ]),
    lights: ids([[220, 700], [480, 200], [360, 380], [620, 330], [960, 180], [1110, 180], [670, 740], [1000, 800], [1345, 400]].map(([x, y], i) => ({ x, y, radius: 170, color: i > 6 ? '#7fd8ff' : '#ffd9a0', kind: 'lamp', switch: null }))),
    spots: ids([
      spot('desk', 220, 690, 1.57, 0), spot('window', 90, 740, 3.14, 0), spot('bench', 480, 462, -1.57, 1), spot('window', 480, 160, -1.57, 1), spot('chat', 650, 330, 0, 1), spot('chat', 690, 330, 3.14, 1),
      spot('desk', 900, 160, -1.57, 2), spot('desk', 1010, 160, -1.57, 2), spot('desk', 1120, 160, -1.57, 2), spot('window', 980, 90, -1.57, 2),
      spot('coffee', 620, 826, 1.57, 3), spot('sink', 720, 826, 1.57, 3), spot('bench', 620, 740, 0, 3),
      spot('console', 1000, 860, -1.57, 4), spot('post', 1200, 760, 3.14, 4), spot('post', 1357, 600, 1.57, 4),
    ]),
    cameras: ids([{ x: 420, y: 650, facing: 2.6, sweep: 0.8, range: 230 }, { x: 1170, y: 80, facing: 2.4, sweep: 0.8, range: 240 }, { x: 1215, y: 720, facing: 3.1, sweep: 0.7, range: 230 }]),
    spawn: { x: 120, y: 820, facing: 0 },
    exits: ids([{ x: 100, y: 780, radius: 30, kind: 'front' }, { x: 1150, y: 110, radius: 30, kind: 'fire-escape' }]),
    objectives: ids([{ kind: 'key', x: 1040, y: 210, room: 2 }, { kind: 'key', x: 1180, y: 850, room: 4 }, { kind: 'vault', x: 1345, y: 425, room: 5 }, { kind: 'loot', x: 330, y: 300, room: 1 }, { kind: 'loot', x: 590, y: 690, room: 3 }]),
  };
}
