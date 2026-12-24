// Every sector is one architectural idea drawn in tiles: twin towers, a
// broadcast mast, a flower, a snowflake, meshing gears, and the approved Core.
// Seeds move, resize, reconnect and refurnish the idea without losing its
// silhouette. A room is a union of shapes, and only painted tiles carry it.
import { TIERS, TILE_SIZE, TILE_WALL } from '../core/config.js';
import { Grid, blockedTiles, cameraCanSweepPosition, tileCenter, worldToTile } from '../core/generation.js';
import { MAPS } from './maps.js';

// `label` counts down on the HUD. `detail` explains the system key beforehand.
function spec(keys, guards, cameras, pulseCharges, droneTrace, par, effect, label, detail) {
  return Object.freeze({ keys, guards, cameras, pulseCharges, droneTrace, par, effect, label, detail,
    drones: droneTrace <= 100, responders: keys === 4 ? 2 : 1, cameraDispatch: 1 });
}

export const SECTORS = Object.freeze({
  1: spec(1, 1, 1, 1, 101, 40, '', '', ''),
  2: spec(2, 2, 2, 1, 101, 58, 'signal', 'Cameras off', 'Every camera goes dark'),
  3: spec(3, 3, 3, 2, 101, 75, 'jam', 'Radios jammed', 'Nearby guards cannot call for help'),
  4: spec(4, 4, 4, 2, 90, 98, 'cooling', 'Drone grounded', 'The response drone cannot launch'),
  5: spec(4, 6, 4, 2, 84, 120, 'power', 'Freight cameras off', 'The freight crossing goes unwatched'),
  6: spec(4, 7, 4, 2, 74, 135, 'security', 'Security blind', 'Cameras stop sending guards and every radio jams'),
});

function stream(seed) {
  return (n) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
}

// Stretch different strips of the building together with every fixture and
// waypoint on them. Reflection changes the approach without breaking joints.
function axis(size, random, fixed) {
  const wide = new Uint8Array(size);
  if (!fixed) for (let i = 0; i < 4; i++) wide[4 + random(size - 8)] = random(4);
  const reverse = !fixed && random(2);
  const edge = [0];
  for (const span of wide) edge.push(edge.at(-1) + 1 + span);
  const length = edge.at(-1);
  const left = (x, w = 1) => reverse ? length - edge[x + w] : edge[x];
  const at = (x) => left(x) + (wide[x] >> 1);
  const span = (x, w) => edge[x + w] - edge[x];
  return { length, at, left, span, reverse };
}

// --------------------------------------------------------------- shapes
// A shape is a tile test with bounds. Rectangles stay plain [x, y, w, h, cut].
const shape = (x0, y0, x1, y1, has) => ({ x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1), has });
const about = (x, y, r, has) => shape(x - r - 1, y - r - 1, x + r + 1, y + r + 1, (u, v) => has(u - x, v - y));
const RAD = Math.PI / 180;
const turn = (a) => a - 360 * Math.round(a / 360);

// An ellipse, optionally rotated: domes, leaves and petals.
function disc(x, y, rx, ry = rx, angle = 0) {
  const c = Math.cos(angle * RAD), s = Math.sin(angle * RAD);
  return about(x, y, Math.max(rx, ry), (u, v) => ((u * c + v * s) / (rx + 0.3)) ** 2 + ((v * c - u * s) / (ry + 0.3)) ** 2 <= 1);
}
// Part of an annulus centred on `angle`, reaching `reach` degrees each way.
function arc(x, y, r0, r1, angle = 0, reach = 180) {
  return about(x, y, r1, (u, v) => {
    const r = Math.hypot(u, v);
    return r >= r0 && r <= r1 + 0.3 && Math.abs(turn(Math.atan2(v, u) / RAD - angle)) <= reach;
  });
}
function gear(x, y, r, teeth, depth, angle = 0) {
  return about(x, y, r + depth, (u, v) => {
    const d = Math.hypot(u, v);
    return d <= r + 0.3 || (d <= r + depth + 0.3 && Math.cos(teeth * (Math.atan2(v, u) - angle * RAD)) > 0.1);
  });
}
// A passage of any direction through the listed points.
function beam(w, ...points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return shape(Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w, (x, y) => {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points[i - 1], [c, d] = points[i];
      const u = c - a, v = d - b;
      const t = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));
      if (Math.hypot(x - a - t * u, y - b - t * v) <= w / 2 + 0.1) return true;
    }
    return false;
  });
}
function poly(...points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return shape(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [a, b] = points[i], [c, d] = points[j];
      if ((b > y + 0.5) !== (d > y + 0.5) && x + 0.5 < ((c - a) * (y + 0.5 - b)) / (d - b) + a) inside = !inside;
    }
    return inside;
  });
}
const polar = (x, y, stretch = 1) => (r, angle) => [
  Math.round(x + stretch * r * Math.cos(angle * RAD)), Math.round(y + r * Math.sin(angle * RAD))];

const SIZES = [[61, 38], [71, 43], [80, 53], [93, 63], [106, 63], [112, 64]];

function draw(seed, tier, variant) {
  const fixed = variant === MAPS[tier - 1].seed;
  const approved = fixed && tier === 6;
  const design = SECTORS[tier];
  const layout = stream(variant);
  const sizes = stream(variant ^ 0x9747b28c);
  const fixtures = stream(variant ^ 0xa511e9b3);
  const objectives = stream(variant ^ 0x6e624eb7);
  const security = stream(approved ? variant : variant ^ 0x85ebca6b);
  // Preserve the starting patrol phases on the signature Core.
  if (approved) for (let i = 0; i < 5; i++) security(1);
  const [width, height] = SIZES[tier - 1];
  const X = axis(width, sizes, fixed);
  const Y = axis(height, sizes, fixed);
  const grid = new Grid(X.length, Y.length);
  const roomOf = new Int16Array(grid.cells.length).fill(-1);
  const solid = new Uint8Array(grid.cells.length);
  const props = [], rooms = [], guards = [], cameras = [];

  function paint(x, y, id, wall) {
    if (x < 1 || y < 1 || x > width - 2 || y > height - 2) return;
    const x0 = X.left(x), y0 = Y.left(y);
    for (let v = y0; v < y0 + Y.span(y, 1); v++) {
      const a = v * grid.width + x0, b = a + X.span(x, 1);
      grid.cells.fill(wall ? TILE_WALL : 0, a, b);
      if (id >= 0 || wall) roomOf.fill(id, a, b);
    }
  }
  function fill(s, id, wall = false) {
    if (Array.isArray(s)) {
      const [x, y, w, h, cut = 0] = s;
      for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) {
        if (Math.min(i, w - i - 1) + Math.min(j, h - j - 1) >= cut) paint(x + i, y + j, id, wall);
      }
    } else for (let x = s.x0; x <= s.x1; x++) for (let y = s.y0; y <= s.y1; y++) if (s.has(x, y)) paint(x, y, id, wall);
  }
  function room(role, name, ...pieces) {
    const roomId = rooms.length;
    const s = pieces[0];
    const x = Math.max(1, s.x0 ?? s[0]), y = Math.max(1, s.y0 ?? s[1]);
    const w = Math.min(width - 1, s.x1 ?? x + s[2]) - x, h = Math.min(height - 1, s.y1 ?? y + s[3]) - y;
    rooms.push({ roomId, role, name, x: X.left(x, w) - 1, y: Y.left(y, h) - 1,
      width: X.span(x, w) + 2, height: Y.span(y, h) + 2 });
    for (const piece of pieces) fill(piece, roomId);
  }
  // Passages keep the material of any room they cross.
  const hall = (w, ...points) => fill(beam(w, ...points), -1);
  const mass = (...pieces) => { for (const piece of pieces) fill(piece, -1, true); };
  function pipe(w, ...points) {
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1], [u, v] = points[i];
      const pad = w >> 1;
      fill([Math.min(x, u) - pad, Math.min(y, v) - pad, Math.abs(u - x) + w, Math.abs(v - y) + w], -1);
    }
  }
  const pending = [];
  function block(kind, x, y, w, h) {
    // Alternating covers shorten or shift along their long axis.
    const trim = !fixed && Math.max(w, h) >= 3 ? fixtures(3) : 0;
    if (trim && w >= h) { w--; if (trim === 2) x++; }
    else if (trim) { h--; if (trim === 2) y++; }
    pending.push({ kind, tileX: X.left(x, w), tileY: Y.left(y, h),
      width: X.span(x, w), height: Y.span(y, h), blocking: true });
  }
  function patrol(grade, ...points) {
    const r = security(points.length);
    const patrol = points.slice(r).concat(points.slice(0, r));
    guards.push({ guardId: guards.length, position: null, patrol,
      patrolDwell: points.map(() => 0.6 + security(12) / 10), lookAmp: 0.8, grade,
      routeKind: grade === 2 ? 'sentry' : points.length > 4 ? 'loop' : 'beat' });
  }
  function cam(x, y, angle) {
    if (X.reverse) angle = Math.PI - angle;
    if (Y.reverse) angle = -angle;
    cameras.push({ cameraId: cameras.length, position: [x, y], baseAngle: angle,
      angle, sweep: 0, speed: 0, disabledFor: 0, detected: false, awareness: 0,
      sweepCenter: angle, sweepRange: 0.65, sweepMove: 2.5, sweepHold: 0.8, sweepPhase: security(6) });
  }
  // `rnd(n, s)` varies fresh seeds and returns the hand-picked s on a signature map.
  const rnd = (n, signature) => (fixed && signature !== undefined ? signature : layout(n));
  const plan = [offices, concourse, gardens, storage, foundry, core][tier - 1];
  const { start, exit, keys, center, intercept, system } = plan({ room, hall, pipe, mass, block, patrol, cam, rnd });

  // Furniture only lands on clear floor, so curved walls never swallow it.
  for (const p of pending) {
    const tiles = [];
    for (let y = p.tileY; y < p.tileY + p.height; y++) for (let x = p.tileX; x < p.tileX + p.width; x++) tiles.push(y * grid.width + x);
    if (!approved && tiles.some((i) => grid.cells[i] || solid[i])) continue;
    for (const i of tiles) solid[i] = 1;
    props.push(p);
  }
  const free = (x, y) => grid.inside(x, y) && !grid.cells[y * grid.width + x] && !solid[y * grid.width + x];
  // Curves and cuts shift with the seed. Seat each fixed point on the closest
  // clear tile, with open sides where a runner has to stand.
  function seat(x, y, roomy, id) {
    let best = null, bestScore = 99;
    for (let v = y - 6; v <= y + 6; v++) for (let u = x - 6; u <= x + 6; u++) {
      const score = (u - x) ** 2 + (v - y) ** 2;
      if (score >= bestScore || !free(u, v) || (id >= 0 && roomOf[v * grid.width + u] !== id)) continue;
      if (roomy && !(free(u - 1, v) && free(u + 1, v) && free(u, v - 1) && free(u, v + 1))) continue;
      best = [u, v];
      bestScore = score;
    }
    return best || [x, y];
  }
  const point = ([x, y], roomy = false) => tileCenter(...seat(X.at(x), Y.at(y), roomy));
  const spawn = point(start, true), extraction = point(exit, true);
  sealPockets(grid, solid, roomOf, spawn);
  for (const g of guards) {
    g.patrol = g.patrol.map((p) => point(p));
    g.position = g.patrol.at(-1).slice();
  }
  for (const c of cameras) c.position = point(c.position);
  const { missionSeconds, quota } = TIERS[tier];
  function terminal(p, terminalId) {
    const value = p[2] || 1;
    let position = point(p, true);
    if (!fixed && terminalId < keys.length) {
      const [x, y] = worldToTile(position);
      position = tileCenter(...seat(x + objectives(7) - 3, y + objectives(7) - 3, true, roomOf[y * grid.width + x]));
    }
    return { position, value, terminalId, hackSeconds: 0.78 + 0.22 * value, progress: 0,
      completed: false, system: terminalId === system ? design.effect : '' };
  }
  const terminals = keys.map(terminal);
  const vault = terminal([...center, quota - terminals.reduce((sum, t) => sum + t.value, 0)], keys.length);
  // The vault is the stand of the mission: long enough for backup to matter.
  vault.hackSeconds *= [0, 1, 1.2, 1.5, 1.8, 2, 2.2][tier];
  const heist = { design, vault, keys: terminals.slice(), intercept: point(intercept),
    alarmTick: null, responseTick: null, escapeTick: null, beforeAlarm: null,
    effectUntil: 0, effectAt: null, dispatched: false, lockdownSent: false, exhausted: false };
  return { seed, tier, grid, roomOf, worldWidth: grid.width * TILE_SIZE, worldHeight: grid.height * TILE_SIZE,
    props, rooms, spawn, extraction, doors: [], cameras, guards, terminals, missionSeconds, quota,
    pulseCharges: design.pulseCharges, responseDrones: design.drones, droneTraceThreshold: design.droneTrace,
    tactical: true, heist };
}

// A curve can clip a corner off a room. Turn crumbs into wall. Anything larger
// than a crumb stays, so validation rejects the layout.
function sealPockets(grid, solid, roomOf, spawn) {
  const { cells, width: w } = grid;
  const seen = new Uint8Array(cells.length);
  const flood = (from) => {
    const found = [from];
    seen[from] = 1;
    for (const i of found) for (const d of [-1, 1, -w, w]) {
      const j = i + d;
      if (!cells[j] && !solid[j] && !seen[j]) { seen[j] = 1; found.push(j); }
    }
    return found;
  };
  const [x, y] = worldToTile(spawn);
  flood(y * w + x);
  for (let i = 0; i < cells.length; i++) if (!cells[i] && !solid[i] && !seen[i]) {
    const pocket = flood(i);
    if (pocket.length <= 12) for (const j of pocket) { cells[j] = TILE_WALL; roomOf[j] = -1; }
  }
}

function offices({ room, hall, pipe, mass, block, patrol, cam, rnd }) {
  // Two towers and the bridges between them. The vault hangs in the gap.
  const cut = rnd(4, 2) + 5, rise = rnd(5, 2), tip = rnd(3, 1) * 2;
  room('lounge', 'Lobby', [2, 6, 21, 25, cut]);
  room('office', 'Suites', poly([36, 13], [41, 3], [54, 3], [60, 13], [54, 24], [41, 24]));
  room('vault', 'Vault', disc(29, 24, 6 + rnd(2, 0), 5));
  room('extraction', 'Helipad', disc(50, 31, 7, 5));
  mass([10, 14, 6, 9, 1], [45, 10, 6, 7, 1]);
  // Suite walls turn around the lift like a pinwheel, one door each.
  mass([47, 3, 1, 4], [54, 13, 6, 1], [48, 20, 1, 4], [36, 13, 6, 1]);
  hall(3, [18, 8 + rise], [30, 6 + rise], [42, 8]);
  hall(3, [20, 24], [25, 24]);
  hall(3, [33, 23], [42, 19]);
  pipe(3, [29, 27], [29, 31 + (rise >> 1)], [46, 31 + (rise >> 1)]);
  // The far tower drops its own stair to the pad, so the gap bridge is a choice.
  const stair = 51 + rnd(3, 1);
  hall(3, [stair, 22], [stair, 28]);
  if (rnd(2, 0)) hall(2, [29, 8 + rise], [29, 20]);
  block('console', 6, 12, 2, 3);
  block('sofa', 7, 25, 4, 1);
  block('plant', 17, 10, 1, 1);
  block('plant', 17, 26, 1, 1);
  block('desk', 18, 16, 2, 4);
  block('meeting_table', 41, 6, 4, 2);
  block('desk', 51, 6, 3, 2);
  block('locker', 42, 16, 1, 3);
  block('desk', 52, 17, 2, 3);
  block('vault_case', 27, 26, 2, 1);
  block('console', 52, 33, 3, 1);
  block('crate', 46, 29, 2, 1);
  patrol(0, [43, 9], [49, 8], [53, 10], [52, 18], [44, 18]);
  cam(40, 11, 3.5);
  return { start: [4, 18], exit: [52, 30], keys: [[[55, 9], [54, 18], [50, 5]][tip >> 1]],
    center: [29, 23], intercept: [34, 31] };
}

function concourse({ room, hall, mass, block, patrol, cam, rnd }) {
  // A broadcast mast seen from above. Arcs ripple out from the transmitter.
  const x = 35, y = 21, at = polar(x, y), r = 10 + rnd(2, 0), reach = 44 + rnd(12, 4), lean = rnd(16, 8) - 8;
  room('office', 'Check-in', [1, 14, 11, 15, 4]);
  room('corridor', 'Concourse', arc(x, y, r, r + 2.6));
  room('corridor', 'West array', arc(x, y, 19, 21.6, 180, reach));
  room('corridor', 'East array', arc(x, y, 19, 21.6, 0, reach));
  room('security', 'Comms', [27, 2, 17, 8, 3]);
  room('lounge', 'Platform', [26, 33, 19, 8, 3]);
  const [a, b] = [at(20.5, 180 + reach), at(20.5, reach)];
  room('server', 'Uplink', disc(...a, 5, 4));
  room('utility', 'Downlink', disc(...b, 5, 4));
  room('extraction', 'Exit', [59, 14, 11, 15, 4]);
  room('vault', 'Transmitter', disc(x, y, 6));
  hall(3, [10, y], [15, y]);
  hall(3, [56, y], [61, y]);
  for (const d of [180, 180 + (rnd(2, 1) ? 90 : 270), lean]) hall(3, at(4, d), at(r + 1, d));
  // Two outer feeds swing off the loose ends of the arrays: a side way out of
  // check-in past the platform, and a long way round from comms into the exit.
  hall(3, [30, 36], at(20.5, 180 - reach), [13, 36], [7, 33], [6, 26]);
  hall(3, [40, 6], at(20.5, -reach), [57, 6], [63, 9], [64, 16]);
  // Spokes cross between the rings where the cameras sweep.
  hall(3, at(r + 1, 208 + lean), at(20, 204 + lean));
  hall(3, at(r + 1, 152 + lean), at(20, 156 + lean));
  hall(3, at(r + 1, 34 - lean), at(20, 30 - lean));
  hall(2, at(r + 1, 322 - lean), at(20, 326 - lean));
  if (rnd(2, 1)) hall(2, a, [29, 6]);
  if (rnd(2, 1)) hall(2, b, [42, 37]);
  block('desk', 5, 17, 2, 3);
  block('sofa', 5, 24, 3, 1);
  block('desk', 62, 18, 2, 2);
  block('sofa', 62, 24, 3, 1);
  block('console', 32, 4, 7, 2);
  for (const u of [29, 34, 39]) block('sofa', u, 36, 3, 1);
  block('server', a[0] - 1, a[1], 3, 1);
  block('crate', b[0] - 1, b[1] - 1, 2, 2);
  for (const d of [45, 135, 225, 315]) block('vault_case', ...at(4.6, d), 1, 1);
  for (const d of [166, 194]) block('console', ...at(19.4, d), 1, 2);
  for (const d of [14, 346]) block('console', ...at(21, d), 1, 2);
  patrol(0, at(r + 1.3, 230), at(r + 1.3, 320), at(r + 1.3, 50), at(r + 1.3, 130), at(r + 1.3, 180));
  patrol(0, at(20.3, 325), at(20.3, 0), at(20.3, 30), b);
  cam(...at(20.6, 206 + lean), (26 + lean) * RAD);
  cam(...at(r + 1.6, 34 - lean), (34 - lean) * RAD);
  return { start: [3, y], exit: [66, y], keys: [a, b], center: [x, y], intercept: at(20, 326 - lean), system: 0 };
}

function gardens({ room, hall, mass, block, patrol, cam, rnd }) {
  // A flower on a winding stem: greenhouse petals around the seed vault.
  const x = 44, y = 26, at = polar(x, y, 1.12), spin = rnd(30, 14) - 15, long = 7.5 + rnd(2, 1);
  const names = ['Orchid', 'Fern', 'Culture', 'Moss', 'Lily', 'Sedge'];
  const n = 5 + rnd(2, 0), last = n - 1;
  const petal = (i) => 270 + spin + (i * 360) / n;
  // The service path runs outside the beds and skips one petal per seed.
  // The exit side keeps its path, because the second way out runs along it.
  const gap = [0, 1, n - 1][rnd(3, 0)];
  for (let i = 0; i < n; i++) if (i !== gap) fillRing(hall, at, 15, petal(i), petal(i + 1), 2 + (i & 1));
  for (let i = 0; i < n; i++) {
    const d = petal(i);
    room(i === 2 ? 'utility' : 'lab', names[i], disc(...at(16.5, d), long, 5.6 + rnd(2, 0), d));
    hall(3, at(4, d), at(12, d));
    // A planting bed splits each dome into two ways round.
    mass(disc(...at(16.5, d), 2.6 + rnd(2, 1), 1.2, d));
  }
  room('vault', 'Seed vault', disc(x, y, 7));
  room('office', 'Intake', disc(9, 42, 8, 5, -35));
  room('extraction', 'Airlock', disc(71, 41, 8, 5, 35));
  const bend = rnd(6, 3) - 3;
  hall(3, [12, 40], [17, 35 + bend], [22, 37 + bend], [27, 31], [33, 33], [39, 29]);
  hall(3, [67, 39], [64, 34 - bend], [66, 28], at(16, petal(1)));
  hall(3, [68, 43], [61, 47], [55, 43], at(17, petal(2)));
  for (let i = 0; i < n; i++) {
    const d = petal(i);
    for (const [r, o] of [[13, -13], [13, 13], [20, -8], [20, 8]]) if (rnd(5, (i * 3 + r + o) % 4)) block(i & 1 ? 'plant' : 'lab_bench', ...at(r, d + o), 1 + (i & 1), 1);
  }
  block('plant', 7, 41, 1, 2);
  block('lab_bench', 10, 39, 2, 1);
  block('console', 73, 43, 2, 1);
  block('crate', 69, 39, 2, 1);
  for (const d of [45, 165, 285]) block('vault_case', ...at(4.6, d + spin), 2, 1);
  const beat = (i) => [at(12, petal(i) - 8), at(17, petal(i) - 14), at(22, petal(i)), at(17, petal(i) + 14)];
  patrol(0, ...beat(0));
  patrol(0, ...beat(last), at(15, petal(last) - 36));
  patrol(1, ...beat(1), at(15, petal(1) + 36));
  cam(...at(12, petal(0) + 12), (petal(0) + 4) * RAD);
  cam(...at(12, petal(3) - 12), (petal(3) - 4) * RAD);
  cam(...at(10, petal(1)), petal(1) * RAD);
  return { start: [6, 44], exit: [73, 42], keys: [at(21, petal(0)), at(21, petal(last)), at(21, petal(1))],
    center: [x, y], intercept: [64, 34], system: 2 };
}
function fillRing(hall, at, r, from, to, w) {
  const points = [];
  for (let a = from; a <= to; a += 12) points.push(at(r, a));
  hall(w, ...points);
}

function storage({ room, hall, block, patrol, cam, rnd }) {
  // A snowflake. Six arms leave the hexagonal vault, every joint throws two
  // barbs outward, and the four diagonal tips are cold stores.
  const x = 46, y = 31, k = 1.18, at = polar(x, y, k), joint = 14, barb = 5 + rnd(3, 1);
  const arms = [240, 300, 120, 60], tips = arms.map((d) => at(23, d));
  const hex = (u, v, w, h) => poly([u - w, v + 0.5], [u - w / 2, v - h], [u + w / 2 + 1, v - h], [u + w + 1, v + 0.5], [u + w / 2 + 1, v + h + 1], [u - w / 2, v + h + 1]);
  const branch = (r, d, length) => {
    const [u, v] = at(r, d);
    for (const side of [-60, 60]) hall(2.4, [u, v], polar(u, v, k)(length, d + side));
  };
  room('lounge', 'Airlock', hex(6, y, 5, 6));
  tips.forEach(([u, v], i) => room('server', 'Store 0' + (i + 1), hex(u, v, 7 + rnd(3, 1), 5 + rnd(2, 0))));
  room('extraction', 'Exit', hex(86, y, 5, 7));
  for (const d of arms) {
    hall(3, at(4, d), at(20, d));
    branch(joint, d, barb);
  }
  hall(3, [9, y], at(4, 180));
  hall(3, at(10, 0), [83, y]);
  for (const d of [0, 180]) {
    branch(15, d, barb + 2);
    branch(21 + rnd(2, 1), d, barb);
  }
  // A maintenance hexagon jackets the vault. Fresh seeds freeze one side shut.
  const frozen = rnd(7, 6);
  for (let i = 0; i < 6; i++) if (i !== frozen) hall(2, at(10, i * 60), at(10, i * 60 + 60));
  // A west store never has one door. It shares a bridge with its neighbour, or
  // a barb of the entry arm runs on into its back, or both.
  for (const [a, b, s, signature] of [[0, 1, -1, 0], [2, 3, 1, 2]]) {
    const link = rnd(3, signature);
    if (link < 2) hall(2, tips[a], tips[b]);
    if (link) hall(2.4, polar(...at(15, 180), k)(barb + 2, 180 - 60 * s), [22, y + 14 * s], [tips[a][0] - 4, tips[a][1]]);
  }
  // The cold way out skirts the east arm.
  const wide = rnd(3, 1);
  hall(3, tips[1], [75 + wide, 13], [85, 27]);
  hall(3, tips[3], [75 + wide, 49], [85, 35]);
  room('vault', 'Vault', hex(x, y, 8, 6));
  tips.forEach(([u, v], i) => {
    const lift = rnd(2, i & 1);
    for (const o of [-4, 0, 4]) block('locker', u + o, v - 3 + lift, 1, 4);
  });
  for (const d of [0, 120, 240]) block('vault_case', ...at(4.6, d + 60 * rnd(2, 0)), 2, 1);
  block('console', 5, 27, 2, 1);
  block('sofa', 5, 35, 3, 1);
  block('generator', 87, 35, 2, 1);
  block('crate', 86, 26, 2, 2);
  tips.forEach(([u, v], i) => {
    const s = i < 2 ? 1 : -1;
    patrol(i & 1, [u - 6, v], [u, v - 4 * s], [u + 6, v], [u, v + 4 * s], at(joint, arms[i]));
    cam(...at(joint + 3, arms[i]), (arms[i] + 180) * RAD);
  });
  return { start: [4, y], exit: [88, y], keys: tips.map(([u, v], i) => [u + (i & 1 ? 3 : -3), v + (i < 2 ? -4 : 4)]),
    center: [x, y], intercept: [80, 20], system: 0 };
}

function foundry({ room, hall, pipe, mass, block, patrol, cam, rnd }) {
  // Two meshing gears under a sawtooth roof, with loading bays to the east.
  const teeth = 8 + rnd(3, 1), tooth = 7 + rnd(3, 1), slip = rnd(5, 2), bays = 4 + rnd(2, 1);
  const x = 48, y = 31, at = polar(x, y);
  room('lounge', 'Gate', [1, 24, 10, 14, 4]);
  room('utility', 'Smelter', shape(5, 2, 40, 19, (u, v) => u >= 5 && u <= 39 && v <= 18 && v >= 3 + ((u - 5) % tooth) * 0.75));
  room('utility', 'Casting', poly([60 + slip, 3], [101, 3], [93, 21], [57 + slip, 21]));
  room('corridor', 'Loading dock', [61, 41, 39, 8, 1]);
  for (let i = 0; i < bays; i++) room('utility', 'Bay ' + (i + 1), [63 + Math.round(i * 35 / bays), 48, 5, 12 - (i + slip) % 3, 1]);
  room('corridor', 'Freight', [60, 28, 27, 6, 1]);
  room('security', 'Power', gear(22, 48, 8, 7, 3, rnd(50, 10)));
  room('extraction', 'Exit', [93, 24, 12, 14, 4]);
  room('vault', 'Crucible', gear(x, y, 11, teeth, 3, rnd(40, 0)));
  pipe(4, [9, 31], [17, 31]);
  pipe(3, [17, 31], [17, 17]);
  pipe(3, [17, 31], [17, 42]);
  hall(3, [27, 18], [30, 26], [37, 30]);
  hall(3, [30, 47], [36, 44], [41, 38]);
  hall(5, [38, 11], [62, 11]);
  hall(3, at(11, 270), [x, 12]);
  hall(3, at(12, 60), [58, 45], [63, 45]);
  hall(5, [58, y], [64, y]);
  pipe(3, [84, 31], [84, 20]);
  pipe(3, [80, 31], [80, 42]);
  hall(3, [94, 16], [99, 20], [99, 26]);
  hall(3, [97, 44], [99, 41], [99, 35]);
  // The service duct jogs, so nobody can watch its whole length.
  const jog = 38 + rnd(5, 2);
  if (rnd(2, 1)) pipe(3, [30, 50], [jog, 50], [jog, 54], [jog + 12, 54], [jog + 12, 50], [64, 50]);
  else pipe(2, [66, 20], [66, 42]);
  for (const u of [9, 18, 27]) block('generator', u, 11, 4, 4);
  block('crate', 34, 13, 3, 2);
  // Casting lines. Cross between them, or run the length in the open.
  for (const v of [7, 12, 17]) for (const u of [67, 76, 85]) block(v === 12 ? 'generator' : 'crate', u + slip - ((v / 4) | 0), v, 6, 1 + (v === 12));
  block('generator', 20, 46, 4, 4);
  block('console', 15, 50, 2, 2);
  block('generator', x - 2, y - 7, 4, 2);
  block('generator', x - 2, y + 5, 4, 2);
  block('vault_case', x - 7, y - 1, 2, 3);
  block('vault_case', x + 6, y - 1, 2, 3);
  for (const u of [66, 74, 82, 89]) block('crate', u, 44, 3, 2);
  for (const u of [67, 74]) block('crate', u, 30, 3, 1);
  block('crate', 53, 10, 3, 2);
  block('sofa', 6, 27, 2, 1);
  block('sofa', 6, 35, 2, 1);
  block('console', 96, 30, 2, 3);
  block('crate', 100, 27, 3, 1);
  block('crate', 100, 35, 3, 1);
  // Freight waits on alternate sides of the bays, and the keyed bay has a hatch
  // at the back into the one beside it.
  const bayAt = (i) => 63 + Math.round(i * 35 / bays), keyed = bays - 1 - rnd(2, 0);
  for (let i = 0; i < bays; i++) block('crate', bayAt(i) + (i & 1 ? 0 : 3), 52, 2, 1);
  hall(2, [bayAt(keyed - 1) + 2, 55], [bayAt(keyed) + 2, 55]);
  patrol(0, [8, 16], [16, 9], [24, 16], [33, 10], [32, 17]);
  patrol(0, [15, 47], [22, 41], [29, 48], [22, 55]);
  patrol(1, [66, 9], [80, 5], [92, 9], [84, 19], [68, 19]);
  patrol(1, [64, 42], [78, 47], [94, 42], [86, 47]);
  patrol(2, at(8, 45), at(8, 135), at(8, 225), at(8, 315));
  patrol(1, [62, 32], [73, 28], [84, 32], [84, 24]);
  cam(38, 14, 3.3);
  cam(17, 41, 0.9);
  cam(70, 33, -0.35);
  cam(86, 28, 2.5);
  return { start: [4, 31], exit: [101, 31], keys: [[7, 8], [95, 6], [21, 53], [bayAt(keyed) + 2, 56]],
    center: [x, y], intercept: [98, 20], system: 2 };
}

function core({ room, pipe, block, patrol, cam, rnd }) {
  const style = rnd(2), a = 2 + rnd(4), b = rnd(5), c = rnd(4), f = rnd(4);
  room('office', 'Intake', [1, 25, 10, 11, 2]);
  pipe(3, [9, 30], [17, 30], [17, 16]);
  pipe(3, [17, 30], [17, 42], [12, 42]);
  room('security', 'Relay', [14, 24, 9, 11, 1]);
  block('locker', 19, 25, 2, 4);
  room('server', 'Stacks', [5, 5, 20 + a, 14 + b, 2], [10, 2, 10, 5], [24, 12, 9, 8, 1]);
  for (let x = 9; x <= 23; x += 4) block('server', x, 8 + (x % 3), 1, 6 + b);
  pipe(3, [27, 15], [36, 15], [36, 7], [50, 7]);
  pipe(3, [28, 18], [28, 28], [37, 28]);
  room('office', 'Briefing', [40, 3, 18, 9, 2], [51, 9, 7, 7]);
  block('meeting_table', 44, 6, 7, 2);
  block('locker', 55, 8, 2, 4);
  pipe(3, [56, 7], [65, 7], [65, 13], [75, 13]);

  room('utility', 'Freight', [70, 3 + c, 23, 18, 4], [76, 14, 21, 11, 1], [71, 21, 8, 5]);
  block('crate', 73, 10, 4, 3);
  block('generator', 81, 6 + c, 3, 5);
  block('crate', 85, 17, 6, 3);
  block('locker', 77, 20, 2, 3);
  pipe(3, [71, 18], [63, 18], [63, 26]);
  pipe(3, [86, 21], [86, 32], [77, 32]);
  room('corridor', 'Bypass', [73, 29, 10, 6, 1]);
  pipe(3, [77, 33], [77, 44], [88, 44]);
  room('utility', 'Condenser', [68, 40, 25, 19, 5], [80, 51, 16, 9, 2]);
  block('generator', 74, 45, 11, 6);
  block('crate', 89, 50, 3, 5);
  pipe(3, [69, 49], [61, 49], [61, 55], [49, 55]);
  room('lounge', 'Mess', [40, 51, 16, 8, 1], [42, 48, 6, 5]);
  block('sofa', 45, 54, 5, 2);
  pipe(3, [42, 55], [32, 55], [32, 43], [22, 43]);
  room('security', 'Operations', [6, 39, 19, 10 + f, 1], [9, 47, 10, 13, 2], [18, 54, 9, 6]);
  block('console', 12, 43, 6, 2);
  block('desk', 9, 47, 3, 2);
  block('locker', 15, 50, 2, 6);
  pipe(3, [25, 57], [32, 57], [32, 55]);
  room('lab', 'Analysis', [27, 38, 9, 9, 2]);
  pipe(3, [31, 40], [31, 33], [38, 33]);

  room('vault', 'Vault', [37, 18, 27, 26, 5 + rnd(6, 2)], [32, 25, 7, 12, 2], [61, 25, 7, 13, 1]);
  for (const x of [42, 55]) for (const y of [24, 35]) block('vault_case', x, y, 4, 3);
  block('console', 48, 29, 4, 3);
  pipe(3, [45, 49], [45, 41]);
  pipe(3, [56, 40], [56, 46], [61, 46], [61, 50]);
  if (!style) {
    pipe(3, [52, 19], [52, 13], [55, 13]);
    pipe(2, [75, 34], [65, 34]);
    pipe(2, [17, 31], [28, 31], [28, 27]);
  } else {
    pipe(2, [40, 20], [40, 15], [34, 15]);
    pipe(3, [87, 32], [87, 42]);
    pipe(2, [60, 35], [60, 38], [68, 38], [68, 43], [72, 43]);
    pipe(2, [22, 49], [29, 49], [29, 44]);
  }
  pipe(3, [91, 12], [103, 12], [103, 25]);
  pipe(3, [93, 56], [104, 56], [104, 37]);
  room('corridor', 'Service', [100, 43, 8, 8, 2]);
  room('extraction', 'Exit', [99, 24, 12, 14, 3]);
  block('console', 103, 29, 2, 4);
  // Loose cover for the open floors. The walls and fixtures above are the
  // approved plan, so anything new goes here.
  block('desk', 6, 27, 2, 1);
  block('sofa', 6, 33, 2, 1);
  block('crate', 28, 14, 2, 2);
  block('crate', 37, 29, 2, 2);
  block('crate', 63, 28, 2, 2);
  block('vault_case', 46, 20, 3, 1);
  block('vault_case', 48, 40, 3, 1);
  block('crate', 86, 8, 2, 2);
  block('crate', 79, 31, 2, 1);
  block('crate', 73, 54, 3, 2);
  block('crate', 80, 55, 2, 2);
  block('desk', 21, 48, 2, 2);
  block('lab_bench', 33, 41, 2, 1);
  block('crate', 101, 46, 2, 1);

  patrol(0, [7, 11], [14, 7], [25, 8], [26, 17], [12, 17]);
  patrol(0, [13, 41], [22, 45], [20, 56], [12, 53]);
  patrol(1, [78, 7 + c], [89, 13], [93, 21], [82, 16]);
  patrol(1, [71, 50], [79, 42], [87, 47], [83, 54]);
  patrol(2, [47, 24], [57, 30], [51, 38], [40, 31]);
  patrol(0, [34, 28], [28, 20], [31, 41], [35, 32]);
  patrol(1, [65, 31], [77, 31], [81, 24], [70, 18]);
  cam(24, 6, 1.64);
  cam(6, 43, 0.2);
  cam(95, 17, 3.1);
  cam(72, 51, -1.3);
  return { start: [5, 30], exit: [107, 30], keys: [[12, 4], [89, 9], [11, 56, 2], [87, 55]],
    center: [50, 26], intercept: [103, 24], system: 2 };
}

// A chain of cardinal tile centres has at least 16 px clearance for the
// 9 px runner. Check the entire walkable component, including bypasses.
export function checkFacility(level) {
  const { grid, props, guards, cameras, heist, spawn, extraction, roomOf } = level;
  const w = grid.width;
  const cells = grid.cells.slice();
  const idx = (p) => { const [x, y] = worldToTile(p); return y * w + x; };
  for (const p of props) {
    for (let x = p.tileX; x < p.tileX + p.width; x++) for (let y = p.tileY; y < p.tileY + p.height; y++) {
      if (cells[y * w + x] !== 0) return 'obstructed fixture';
      cells[y * w + x] = TILE_WALL;
    }
  }
  const dirs = [-1, 1, -w, w];
  const distance = new Int16Array(cells.length);
  const queue = new Int32Array(cells.length);
  function flood(from) {
    distance.fill(-1);
    distance[from] = 0;
    queue[0] = from;
    let end = 1;
    for (let n = 0; n < end; n++) {
      const i = queue[n];
      for (const d of dirs) {
        const j = i + d;
        if (cells[j] !== 0 || distance[j] !== -1) continue;
        distance[j] = distance[i] + 1;
        queue[end++] = j;
      }
    }
  }
  flood(idx(spawn));
  for (let i = 0; i < cells.length; i++) if (!cells[i] && distance[i] < 0) return 'isolated floor';
  const points = [spawn, extraction, heist.intercept, ...guards.flatMap(g => g.patrol), ...cameras.map(c => c.position)];
  for (const p of points) if (cells[idx(p)] !== 0) return 'blocked post ' + worldToTile(p);
  const blocked = blockedTiles(props);
  const safe = (p) => !cameras.some(c => cameraCanSweepPosition(grid, blocked, c.position, c.sweepCenter, p, c.sweepRange));
  if (!safe(spawn) || !safe(extraction) || guards.some(g => g.patrol.some(p => distance[idx(p)] < 10))) return 'unsafe spawn or exit';
  const posts = guards.map(g => idx(g.position));
  if (new Set(posts).size !== posts.length) return 'duplicate patrol';
  for (const t of [...heist.keys, heist.vault]) {
    const i = idx(t.position);
    if (distance[i] < 12 || roomOf[i] < 0 || posts.includes(i)) return 'invalid terminal ' + worldToTile(t.position);
    const approaches = dirs.filter(d => distance[i + d] >= 0 && safe(tileCenter((i + d) % w, Math.floor((i + d) / w))));
    if (approaches.length < 2) return 'exposed terminal ' + worldToTile(t.position);
  }

  // Walk the shortest escape, wall it off a corridor wide, and require another
  // way out on every level. Both routes may share only the two end rooms.
  const vault = idx(heist.vault.position), exit = idx(extraction);
  flood(exit);
  if (distance[vault] < [0, 20, 30, 38, 52, 64, 72][level.tier]) return 'short escape';
  // Keep both proven routes. The blueprint and the escape markers show them.
  const trace = () => {
    const route = [vault];
    while (route.at(-1) !== exit) route.push(dirs.map((d) => route.at(-1) + d).find((n) => distance[n] === distance[route.at(-1)] - 1));
    return route;
  };
  heist.routes = [trace()];
  for (const i of heist.routes[0].slice(12, -11)) {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const n = i + dy * w + dx;
      if (n >= 0 && n < cells.length) cells[n] = TILE_WALL;
    }
  }
  flood(exit);
  if (distance[vault] < 0) return 'single escape';
  heist.routes.push(trace());
  return null;
}

// Where each room's name belongs: its own floor tile closest to its middle.
export function roomAnchors(level) {
  const w = level.grid.width;
  const tiles = level.rooms.map(() => []);
  level.roomOf.forEach((id, i) => { if (id >= 0) tiles[id].push([i % w, Math.floor(i / w)]); });
  return tiles.map((list, id) => {
    const [x, y] = [0, 1].map((k) => list.reduce((sum, p) => sum + p[k], 0) / list.length);
    let best = null, bestScore = Infinity;
    for (const [u, v] of list) {
      const score = Math.hypot(u - x, v - y) + v / 1000;
      if (score < bestScore) { best = [u + 0.5, v + 0.5]; bestScore = score; }
    }
    return best && { name: level.rooms[id].name, role: level.rooms[id].role, x: best[0], y: best[1] };
  }).filter(Boolean);
}

export function facility(seed, tier) {
  for (let attempt = 0; attempt <= 8; attempt++) {
    const variant = attempt === 8 ? MAPS[tier - 1].seed : (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0;
    const level = draw(seed, tier, variant);
    const issue = checkFacility(level);
    if (!issue) {
      level.attempt = attempt;
      return level;
    }
    if (variant === MAPS[tier - 1].seed) throw new Error('Invalid sector ' + tier + ' / ' + issue);
  }
}
