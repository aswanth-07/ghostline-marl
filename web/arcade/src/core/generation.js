// Port of src/ghostline/generation.py: the deterministic modular facility
// generator with validation and retry. Iteration orders, tie-breaks and RNG
// call sites follow the Python source line for line.

import {
  CAMERA_HALF_ANGLE, CAMERA_SWEEP_RADIANS, CAMERA_VISION_DISTANCE, HACK_RADIUS,
  ROOM_HEIGHT_TILES, ROOM_WIDTH_TILES, TAU, TIERS, TILE_DOOR, TILE_FLOOR, TILE_SIZE, TILE_WALL,
} from './config.js';
import { f32, floorDiv, hypot, pyMod } from './pymath.js';
import { Generator, SeedSequence } from './pcg64.js';

export const ROOM_ROLES = ['office', 'lounge', 'lab', 'server', 'security', 'vault', 'utility', 'corridor'];
const MODULAR_PROP_KINDS = new Set(['server', 'locker']);
const CAMERA_OBJECTIVE_CLEARANCE = 5;
const GUARD_OBJECTIVE_CLEARANCE = 4;
const DOOR_SECURITY_CLEARANCE = 2;
const MIN_GRAPH_LOOPS = { 1: 0, 2: 1, 3: 1, 4: 2, 5: 2, 6: 3 };
const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const PROP_VARIANTS = {
  office: [
    [['desk', 2, 2, 2, 1], ['chair', 2, 3, 1, 1], ['desk', 6, 5, 2, 1], ['plant', 8, 1, 1, 1]],
    [['meeting_table', 3, 3, 4, 2], ['tv', 8, 3, 1, 2], ['plant', 1, 6, 1, 1]],
    [['desk', 2, 5, 2, 1], ['chair', 3, 4, 1, 1], ['desk', 7, 2, 2, 1], ['plant', 8, 6, 1, 1]],
  ],
  lounge: [
    [['sofa', 2, 2, 3, 1], ['coffee_table', 3, 4, 2, 1], ['tv', 8, 2, 1, 2], ['plant', 1, 6, 1, 1]],
    [['sofa', 2, 5, 3, 1], ['sofa', 6, 2, 1, 3], ['coffee_table', 4, 3, 2, 2]],
    [['sofa', 1, 3, 1, 3], ['coffee_table', 3, 3, 2, 2], ['tv', 8, 4, 1, 2], ['plant', 7, 1, 1, 1]],
  ],
  lab: [
    [['lab_bench', 2, 2, 2, 2], ['lab_bench', 6, 4, 2, 2], ['monitor', 7, 2, 1, 1]],
    [['lab_bench', 2, 5, 3, 1], ['cabinet', 7, 2, 1, 3], ['monitor', 3, 2, 1, 1]],
    [['cabinet', 1, 2, 1, 3], ['lab_bench', 3, 2, 3, 1], ['lab_bench', 6, 5, 3, 1], ['monitor', 8, 2, 1, 1]],
  ],
  server: [
    [['server', 2, 2, 1, 4], ['server', 5, 2, 1, 4], ['server', 8, 2, 1, 4]],
    [['server', 2, 2, 3, 1], ['server', 6, 2, 3, 1], ['server', 2, 5, 3, 1], ['server', 6, 5, 3, 1]],
    [['server', 1, 2, 1, 4], ['server', 4, 1, 3, 1], ['server', 8, 2, 1, 4], ['console', 4, 6, 3, 1]],
  ],
  security: [
    [['console', 2, 2, 3, 1], ['console', 6, 2, 3, 1], ['locker', 8, 5, 1, 2]],
    [['console', 4, 3, 3, 2], ['locker', 1, 2, 1, 3], ['locker', 8, 2, 1, 3]],
    [['locker', 2, 1, 3, 1], ['console', 2, 5, 3, 1], ['console', 7, 3, 2, 2]],
  ],
  vault: [
    [['vault_case', 3, 2, 4, 2], ['server', 2, 5, 1, 2], ['server', 8, 5, 1, 2]],
    [['vault_case', 3, 4, 4, 2], ['console', 3, 2, 4, 1]],
    [['vault_case', 2, 2, 2, 2], ['vault_case', 7, 4, 2, 2], ['console', 4, 6, 3, 1]],
  ],
  utility: [
    [['crate', 2, 2, 2, 2], ['generator', 7, 4, 2, 2]],
    [['generator', 2, 4, 2, 2], ['crate', 6, 2, 2, 2], ['locker', 8, 5, 1, 2]],
    [['locker', 1, 2, 1, 3], ['generator', 4, 2, 2, 2], ['crate', 7, 5, 2, 2]],
  ],
  corridor: [[]],
  extraction: [[['console', 2, 2, 2, 1]]],
};

const key = (x, y) => `${x},${y}`;

export function tileCenter(x, y) {
  return new Float32Array([(x + 0.5) * TILE_SIZE, (y + 0.5) * TILE_SIZE]);
}

export function worldToTile(position) {
  return [Math.floor(position[0] / TILE_SIZE), Math.floor(position[1] / TILE_SIZE)];
}

export class Grid {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.cells = new Int8Array(width * height).fill(TILE_WALL);
  }
  get(x, y) {
    return this.cells[y * this.width + x];
  }
  set(x, y, value) {
    this.cells[y * this.width + x] = value;
  }
  inside(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }
}

function walkable(grid, blocked, x, y) {
  return grid.inside(x, y) && !blocked.has(key(x, y)) && grid.get(x, y) !== TILE_WALL;
}

function angleDifference(first, second) {
  return Math.abs(pyMod(first - second + Math.PI, TAU) - Math.PI);
}

function gridLineOfSight(grid, blocked, origin, target) {
  const dx = f32(target[0] - origin[0]);
  const dy = f32(target[1] - origin[1]);
  const distance = hypot(dx, dy);
  if (distance <= 1e-6) return true;
  const d32 = f32(distance);
  const ux = f32(dx / d32);
  const uy = f32(dy / d32);
  const steps = floorDiv(distance, 12.0);
  for (let step = 1; step <= steps; step++) {
    const along = f32(step * 12.0);
    const sx = f32(origin[0] + f32(ux * along));
    const sy = f32(origin[1] + f32(uy * along));
    const tx = Math.floor(sx / TILE_SIZE);
    const ty = Math.floor(sy / TILE_SIZE);
    if (blocked.has(key(tx, ty)) || grid.get(tx, ty) === TILE_WALL) return false;
  }
  return true;
}

export function cameraCanSweepPosition(grid, blocked, origin, baseAngle, target, sweep = CAMERA_SWEEP_RADIANS) {
  const dx = f32(target[0] - origin[0]);
  const dy = f32(target[1] - origin[1]);
  const distance = hypot(dx, dy);
  if (distance > CAMERA_VISION_DISTANCE || distance <= 1e-6) return false;
  const angle = Math.atan2(dy, dx);
  if (angleDifference(angle, baseAngle) > sweep + CAMERA_HALF_ANGLE) return false;
  return gridLineOfSight(grid, blocked, origin, target);
}

function rayDistance(grid, blocked, origin, angle, limit) {
  const cx = f32(Math.cos(angle));
  const cy = f32(Math.sin(angle));
  let distance = 0.0;
  while (distance < limit) {
    distance += 12.0;
    const d32 = f32(distance);
    const sx = f32(origin[0] + f32(cx * d32));
    const sy = f32(origin[1] + f32(cy * d32));
    const tx = Math.floor(sx / TILE_SIZE);
    const ty = Math.floor(sy / TILE_SIZE);
    if (!grid.inside(tx, ty)) break;
    if (blocked.has(key(tx, ty)) || grid.get(tx, ty) === TILE_WALL) break;
  }
  return Math.min(distance, limit);
}

function clearTile(candidate, grid, blocked) {
  const [cx, cy] = candidate;
  if (grid.get(cx, cy) !== TILE_WALL && !blocked.has(key(cx, cy))) return candidate;
  const queue = [candidate];
  const seen = new Set([key(cx, cy)]);
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of CARDINALS) {
      const nx = x + dx;
      const ny = y + dy;
      if (seen.has(key(nx, ny)) || !grid.inside(nx, ny)) continue;
      if (grid.get(nx, ny) !== TILE_WALL && !blocked.has(key(nx, ny))) return [nx, ny];
      seen.add(key(nx, ny));
      queue.push([nx, ny]);
    }
  }
  throw new Error('level has no clear tile');
}

export function roomAtTile(rooms, x, y) {
  for (const room of rooms) {
    if (room.x <= x && x <= room.x + ROOM_WIDTH_TILES && room.y <= y && y <= room.y + ROOM_HEIGHT_TILES) {
      return room.roomId;
    }
  }
  return 0;
}

export function floodFill(grid, start, blocked) {
  const seen = new Set();
  const [sx, sy] = start;
  if (blocked.has(key(sx, sy)) || grid.get(sx, sy) === TILE_WALL) return seen;
  seen.add(key(sx, sy));
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of CARDINALS) {
      const nx = x + dx;
      const ny = y + dy;
      const k = key(nx, ny);
      if (seen.has(k) || blocked.has(k) || !grid.inside(nx, ny)) continue;
      if (grid.get(nx, ny) === TILE_WALL) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

function expandVisibleFixture(kind, tileX, tileY, width, height) {
  const split = MODULAR_PROP_KINDS.has(kind)
    || (kind === 'sofa' && height > width)
    || (kind === 'console' && height === 1 && width >= 3);
  if (!split) return [{ kind, tileX, tileY, width, height, blocking: true }];
  const modules = [];
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      modules.push({ kind, tileX: tileX + dx, tileY: tileY + dy, width: 1, height: 1, blocking: true });
    }
  }
  return modules;
}

export function blockedTiles(props) {
  const blocked = new Set();
  for (const prop of props) {
    if (!prop.blocking) continue;
    for (let dx = 0; dx < prop.width; dx++) {
      for (let dy = 0; dy < prop.height; dy++) blocked.add(key(prop.tileX + dx, prop.tileY + dy));
    }
  }
  return blocked;
}

function guardGrade(tier, index, count) {
  if (tier <= 3) return 0;
  if (tier === 4) return index === count - 1 ? 1 : 0;
  if (tier === 5) return [0, 1, 2][index % 3];
  const distribution = [0, 0, 0, 1, 2];
  return distribution[Math.min(distribution.length - 1, index)];
}

function compareTuples(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

// Python max(): the first maximal element in iteration order.
function maxBy(items, score) {
  let best = items[0];
  let bestScore = score(best);
  for (let i = 1; i < items.length; i++) {
    const s = score(items[i]);
    if (compareTuples(s, bestScore) > 0) {
      best = items[i];
      bestScore = s;
    }
  }
  return best;
}

export class LevelGenerator {
  generate(seed, tier) {
    if (!TIERS[tier]) throw new RangeError(`tier must be 1..6, got ${tier}`);
    for (let attempt = 0; attempt < 32; attempt++) {
      const attemptSeed = new SeedSequence([seed, tier, attempt]).generateState32(1)[0];
      const level = this.build(seed, tier, new Generator(attemptSeed));
      if (this.validate(level)) {
        level.attempt = attempt;
        return level;
      }
    }
    throw new Error(`could not generate a valid tier ${tier} level for seed ${seed}`);
  }

  build(seed, tier, rng) {
    const spec = TIERS[tier];
    const cols = spec.roomColumns;
    const rows = spec.roomRows;
    const grid = new Grid(cols * ROOM_WIDTH_TILES + 1, rows * ROOM_HEIGHT_TILES + 1);
    const rooms = [];

    const roleDeck = [...ROOM_ROLES];
    rng.shuffle(roleDeck);
    let interiorIndex = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const roomId = row * cols + col;
        let role;
        if (roomId === 0) role = 'office';
        else if (roomId === cols * rows - 1) role = 'extraction';
        else {
          if (interiorIndex && interiorIndex % roleDeck.length === 0) rng.shuffle(roleDeck);
          role = roleDeck[interiorIndex % roleDeck.length];
          interiorIndex += 1;
        }
        const x = col * ROOM_WIDTH_TILES;
        const y = row * ROOM_HEIGHT_TILES;
        const variant = rng.integers(0, PROP_VARIANTS[role].length);
        rooms.push({
          roomId, column: col, row, role, x, y,
          width: ROOM_WIDTH_TILES + 1, height: ROOM_HEIGHT_TILES + 1, variant,
          centerTile: [x + Math.floor((ROOM_WIDTH_TILES + 1) / 2), y + Math.floor((ROOM_HEIGHT_TILES + 1) / 2)],
        });
        for (let ty = y + 1; ty < y + ROOM_HEIGHT_TILES; ty++) {
          for (let tx = x + 1; tx < x + ROOM_WIDTH_TILES; tx++) grid.set(tx, ty, TILE_FLOOR);
        }
      }
    }

    const candidates = [];
    for (const room of rooms) {
      if (room.column + 1 < cols) candidates.push([room.roomId, room.roomId + 1]);
      if (room.row + 1 < rows) candidates.push([room.roomId, room.roomId + cols]);
    }
    rng.shuffle(candidates);

    const parent = rooms.map((_, index) => index);
    const root = (value) => {
      while (parent[value] !== value) {
        parent[value] = parent[parent[value]];
        value = parent[value];
      }
      return value;
    };
    const edges = [];
    const leftovers = [];
    for (const [a, b] of candidates) {
      const ra = root(a);
      const rb = root(b);
      if (ra !== rb) {
        parent[rb] = ra;
        edges.push([a, b]);
      } else {
        leftovers.push([a, b]);
      }
    }
    let selectedLoops = 0;
    const deferredLoops = [];
    for (const edge of leftovers) {
      if (rng.random() < spec.loopChance) {
        edges.push(edge);
        selectedLoops += 1;
      } else {
        deferredLoops.push(edge);
      }
    }
    const requiredLoops = Math.min(MIN_GRAPH_LOOPS[tier], leftovers.length);
    if (selectedLoops < requiredLoops) edges.push(...deferredLoops.slice(0, requiredLoops - selectedLoops));

    const doors = [];
    const adjacency = new Map(rooms.map((room) => [room.roomId, []]));
    for (const [a, b] of edges) {
      const roomA = rooms[a];
      const roomB = rooms[b];
      let x;
      let y;
      if (roomA.row === roomB.row) {
        x = Math.max(roomA.x, roomB.x);
        y = roomA.y + Math.floor(ROOM_HEIGHT_TILES / 2);
      } else {
        x = roomA.x + Math.floor(ROOM_WIDTH_TILES / 2);
        y = Math.max(roomA.y, roomB.y);
      }
      grid.set(x, y, TILE_DOOR);
      doors.push({ tile: [x, y], roomA: a, roomB: b });
      adjacency.get(a).push(b);
      adjacency.get(b).push(a);
    }

    const props = this.placeProps(rooms, grid);
    const blocked = blockedTiles(props);

    const spawnTile = clearTile(rooms[0].centerTile, grid, blocked);
    const extractionTile = clearTile(rooms[rooms.length - 1].centerTile, grid, blocked);
    const interior = rooms.slice(1, -1);
    const preferred = interior.filter((room) => room.role !== 'corridor');
    const fallback = interior.filter((room) => room.role === 'corridor');
    rng.shuffle(preferred);
    rng.shuffle(fallback);
    const eligible = [...preferred, ...fallback];
    const terminals = [];
    for (let index = 0; index < spec.terminalCount; index++) {
      const room = eligible[index];
      const tile = this.terminalTile(room, grid, blocked, index);
      const highValue = room.role === 'server' || room.role === 'security' || room.role === 'vault';
      let value = 1 + ((highValue || rng.random() > 0.58) ? 1 : 0);
      value += (tier >= 5 && highValue && rng.random() > 0.62) ? 1 : 0;
      terminals.push({
        terminalId: index, position: tileCenter(tile[0], tile[1]), value: Math.min(3, value),
        hackSeconds: 0.0, progress: 0.0, completed: false,
      });
    }

    const specialist = (terminal) => {
      const [tx, ty] = worldToTile(terminal.position);
      const role = rooms[roomAtTile(rooms, tx, ty)].role;
      return role === 'vault' || role === 'server' || role === 'security' ? 0 : 1;
    };
    const promotionOrder = [...terminals].sort((a, b) => compareTuples(
      [specialist(a), a.terminalId], [specialist(b), b.terminalId],
    ));
    const totalValue = () => terminals.reduce((sum, terminal) => sum + terminal.value, 0);
    while (totalValue() < spec.quota) {
      const promotable = promotionOrder.find((terminal) => terminal.value < 3);
      if (!promotable) break;
      promotable.value += 1;
    }
    for (const terminal of terminals) terminal.hackSeconds = 0.78 + 0.22 * terminal.value;

    const objectiveTiles = [];
    const objectiveKeys = new Set();
    const addObjective = (tile) => {
      const k = key(tile[0], tile[1]);
      if (!objectiveKeys.has(k)) {
        objectiveKeys.add(k);
        objectiveTiles.push(tile);
      }
    };
    for (const terminal of terminals) addObjective(worldToTile(terminal.position));
    addObjective(spawnTile);
    addObjective(extractionTile);
    const doorTiles = doors.map((door) => door.tile);

    const cameraPositions = this.sampleSecurityTiles(rooms, grid, blocked, spec.cameras, rng, {
      avoid: objectiveTiles, avoidRadius: CAMERA_OBJECTIVE_CLEARANCE, doors: doorTiles, preferPerimeter: true,
    });
    const cameras = cameraPositions.map((tile, index) => {
      const phase = rng.uniform(0.0, TAU);
      const baseAngle = this.cameraBaseAngle(tile, grid, blocked, objectiveTiles, phase);
      return {
        cameraId: index, position: tileCenter(tile[0], tile[1]), angle: baseAngle, baseAngle,
        sweep: CAMERA_SWEEP_RADIANS, speed: 0.72, disabledFor: 0.0, detected: false, awareness: 0.0,
      };
    });
    const guardBlocked = new Set(blocked);
    for (const [x, y] of cameraPositions) guardBlocked.add(key(x, y));
    const guardTiles = this.sampleSecurityTiles(rooms, grid, guardBlocked, spec.guards, rng, {
      avoid: objectiveTiles, avoidRadius: GUARD_OBJECTIVE_CLEARANCE, doors: doorTiles, preferPerimeter: false,
    });
    const guards = guardTiles.map((tile, index) => {
      const roomId = roomAtTile(rooms, tile[0], tile[1]);
      const patrolTiles = this.patrolRoute(tile, roomId, rooms, doors, adjacency, grid, blocked, index);
      return {
        guardId: index,
        position: tileCenter(tile[0], tile[1]),
        patrol: patrolTiles.map(([x, y]) => tileCenter(x, y)),
        grade: guardGrade(tier, index, spec.guards),
      };
    });

    return {
      seed, tier, grid, rooms, doors, props, terminals, cameras, guards,
      spawn: tileCenter(spawnTile[0], spawnTile[1]),
      extraction: tileCenter(extractionTile[0], extractionTile[1]),
      quota: spec.quota,
      missionSeconds: spec.missionSeconds,
      pulseCharges: spec.pulseCharges,
      responseDrones: spec.responseDrones,
      droneTraceThreshold: spec.droneTraceThreshold,
      adjacency,
      worldWidth: grid.width * TILE_SIZE,
      worldHeight: grid.height * TILE_SIZE,
    };
  }

  placeProps(rooms, grid) {
    const props = [];
    const doorBuffer = [];
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) if (grid.get(x, y) === TILE_DOOR) doorBuffer.push([x, y]);
    }
    for (const room of rooms) {
      if (room.roomId === 0 || room.roomId === rooms.length - 1) continue;
      const layout = PROP_VARIANTS[room.role][room.variant];
      for (const [kind, ox, oy, width, height] of layout) {
        let nearDoor = false;
        for (let dx = 0; dx < width && !nearDoor; dx++) {
          for (let dy = 0; dy < height && !nearDoor; dy++) {
            const x = room.x + ox + dx;
            const y = room.y + oy + dy;
            for (const [bx, by] of doorBuffer) {
              if (Math.abs(x - bx) + Math.abs(y - by) <= 1) {
                nearDoor = true;
                break;
              }
            }
          }
        }
        if (nearDoor) continue;
        props.push(...expandVisibleFixture(kind, room.x + ox, room.y + oy, width, height));
      }
    }
    return props;
  }

  terminalTile(room, grid, blocked, index) {
    let offsets = [[2, 2], [8, 6], [2, 6], [8, 2], [5, 4], [5, 2], [5, 6]];
    const rotation = index % offsets.length;
    offsets = [...offsets.slice(rotation), ...offsets.slice(0, rotation)];
    const doorTiles = [];
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) if (grid.get(x, y) === TILE_DOOR) doorTiles.push([x, y]);
    }
    const ranked = [];
    offsets.forEach(([ox, oy], order) => {
      const tile = [room.x + ox, room.y + oy];
      if (!walkable(grid, blocked, tile[0], tile[1])) return;
      let open = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (walkable(grid, blocked, tile[0] + dx, tile[1] + dy)) open += 1;
      }
      let doorDistance = 20;
      if (doorTiles.length) {
        doorDistance = Infinity;
        for (const [x, y] of doorTiles) doorDistance = Math.min(doorDistance, Math.abs(tile[0] - x) + Math.abs(tile[1] - y));
      }
      ranked.push([open, Math.min(doorDistance, 6), -order, tile]);
    });
    if (!ranked.length) return clearTile(room.centerTile, grid, blocked);
    let best = ranked[0];
    for (const entry of ranked.slice(1)) {
      if (compareTuples(entry.slice(0, 3), best.slice(0, 3)) > 0) best = entry;
    }
    return best[3];
  }

  sampleSecurityTiles(rooms, grid, blocked, count, rng, { avoid, avoidRadius, doors, preferPerimeter }) {
    const interior = rooms.slice(1, -1);
    const priorityRoles = new Set(['security', 'server', 'vault', 'lab']);
    const priorities = interior.filter((room) => priorityRoles.has(room.role));
    const others = interior.filter((room) => !priorityRoles.has(room.role));
    rng.shuffle(priorities);
    rng.shuffle(others);
    const pool = [...priorities, ...others];
    const results = [];
    const usedRooms = new Set();
    for (let pass = 0; pass < 2; pass++) {
      if (results.length >= count) break;
      for (const room of pool) {
        if (results.length >= count) break;
        if (pass === 0 && usedRooms.has(room.roomId)) continue;
        let candidates = [];
        for (let y = room.y + 1; y < room.y + ROOM_HEIGHT_TILES; y++) {
          for (let x = room.x + 1; x < room.x + ROOM_WIDTH_TILES; x++) {
            if (grid.get(x, y) !== TILE_FLOOR || blocked.has(key(x, y))) continue;
            if (!avoid.every(([ax, ay]) => Math.abs(x - ax) + Math.abs(y - ay) > avoidRadius)) continue;
            if (!doors.every(([dx, dy]) => Math.abs(x - dx) + Math.abs(y - dy) > DOOR_SECURITY_CLEARANCE)) continue;
            if (!results.every(([px, py]) => Math.abs(x - px) + Math.abs(y - py) > 3)) continue;
            candidates.push([x, y]);
          }
        }
        if (!candidates.length) continue;
        if (preferPerimeter) {
          const score = (tile) => {
            let walls = 0;
            for (const [dx, dy] of CARDINALS) {
              const nx = tile[0] + dx;
              const ny = tile[1] + dy;
              if (ny >= 0 && ny < grid.height && nx >= 0 && nx < grid.width && grid.get(nx, ny) === TILE_WALL) walls++;
            }
            return walls;
          };
          const scores = candidates.map(score);
          const best = Math.max(...scores);
          candidates = candidates.filter((_, i) => scores[i] === best);
        }
        results.push(candidates[rng.integers(0, candidates.length)]);
        usedRooms.add(room.roomId);
      }
    }
    return results;
  }

  cameraBaseAngle(tile, grid, blocked, objectives, phase) {
    const origin = tileCenter(tile[0], tile[1]);
    let best = null;
    for (let index = 0; index < 8; index++) {
      const angle = phase + index * TAU / 8.0;
      let exposure = 0;
      for (const [ox, oy] of objectives) {
        if (cameraCanSweepPosition(grid, blocked, origin, angle, tileCenter(ox, oy))) exposure++;
      }
      const openDistance = rayDistance(grid, blocked, origin, angle, CAMERA_VISION_DISTANCE);
      const entry = [-exposure, openDistance, -index, angle];
      if (!best || compareTuples(entry.slice(0, 3), best.slice(0, 3)) > 0) best = entry;
    }
    return best[3];
  }

  patrolRoute(start, roomId, rooms, doors, adjacency, grid, blocked, routeIndex) {
    const room = rooms[roomId];
    const local = this.roomAnchor(room, grid, blocked, start, true);
    const route = [start];
    if (local[0] !== start[0] || local[1] !== start[1]) route.push(local);
    const neighbours = [...(adjacency.get(roomId) || [])].sort((a, b) => a - b);
    if (neighbours.length) {
      const neighbourId = neighbours[routeIndex % neighbours.length];
      const door = doors.find((d) => (d.roomA === roomId && d.roomB === neighbourId) || (d.roomA === neighbourId && d.roomB === roomId));
      const doorway = door.tile;
      const neighbour = this.roomAnchor(rooms[neighbourId], grid, blocked, doorway, false);
      route.push(doorway, neighbour);
    }
    const unique = [];
    const has = (tile) => unique.some((u) => u[0] === tile[0] && u[1] === tile[1]);
    for (const tile of route) if (!has(tile)) unique.push(tile);
    if (unique.length < 3) {
      const fallback = this.roomAnchor(room, grid, blocked, local, true);
      if (!has(fallback)) unique.push(fallback);
    }
    return unique;
  }

  roomAnchor(room, grid, blocked, awayFrom, preferFar) {
    const candidates = [];
    for (let y = room.y + 1; y < room.y + ROOM_HEIGHT_TILES; y++) {
      for (let x = room.x + 1; x < room.x + ROOM_WIDTH_TILES; x++) {
        if (walkable(grid, blocked, x, y)) candidates.push([x, y]);
      }
    }
    if (!candidates.length) return awayFrom;
    return maxBy(candidates, (tile) => {
      const distance = Math.abs(tile[0] - awayFrom[0]) + Math.abs(tile[1] - awayFrom[1]);
      let clearance = 0;
      for (const [dx, dy] of CARDINALS) if (walkable(grid, blocked, tile[0] + dx, tile[1] + dy)) clearance++;
      const preferred = preferFar ? distance : -Math.abs(distance - 3);
      return [preferred, clearance, -tile[1], -tile[0]];
    });
  }

  terminalApproachTiles(level, terminal, cameraSafeOnly = false, blocked = blockedTiles(level.props)) {
    const [tx, ty] = worldToTile(terminal.position);
    const candidates = [];
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (walkable(level.grid, blocked, tx + dx, ty + dy) && hypot(dx * TILE_SIZE, dy * TILE_SIZE) <= HACK_RADIUS) {
        candidates.push([tx + dx, ty + dy]);
      }
    }
    if (!cameraSafeOnly) return candidates;
    return candidates.filter(([x, y]) => !level.cameras.some((camera) => cameraCanSweepPosition(
      level.grid, blocked, camera.position, camera.baseAngle, tileCenter(x, y), camera.sweep,
    )));
  }

  validate(level) {
    const spec = TIERS[level.tier];
    if (level.cameras.length !== spec.cameras || level.guards.length !== spec.guards) return false;
    if (level.terminals.reduce((sum, t) => sum + t.value, 0) < level.quota) return false;
    if (level.doors.length - (level.rooms.length - 1) < MIN_GRAPH_LOOPS[level.tier]) return false;
    const blocked = blockedTiles(level.props);
    const start = worldToTile(level.spawn);
    const reachable = floodFill(level.grid, start, blocked);
    const required = [worldToTile(level.extraction), ...level.terminals.map((t) => worldToTile(t.position))];
    let open = 0;
    for (const cell of level.grid.cells) if (cell !== TILE_WALL) open++;
    if (!required.every(([x, y]) => reachable.has(key(x, y)))) return false;
    if (reachable.size < Math.max(12, Math.trunc(open * 0.72))) return false;
    for (const door of level.doors) {
      const roomA = level.rooms[door.roomA];
      const roomB = level.rooms[door.roomB];
      const [x, y] = door.tile;
      const approaches = roomA.row === roomB.row ? [[x - 1, y], [x + 1, y]] : [[x, y - 1], [x, y + 1]];
      if (![door.tile, ...approaches].every(([ax, ay]) => walkable(level.grid, blocked, ax, ay))) return false;
    }
    const objectives = [...required, start];
    const cameraTiles = level.cameras.map((camera) => worldToTile(camera.position));
    const guardTiles = level.guards.map((guard) => worldToTile(guard.position));
    const security = [...cameraTiles, ...guardTiles];
    if (new Set(security.map(([x, y]) => key(x, y))).size !== security.length) return false;
    if (security.some(([x, y]) => !reachable.has(key(x, y)))) return false;
    const nearest = (tiles, x, y) => tiles.reduce((m, [sx, sy]) => Math.min(m, Math.abs(x - sx) + Math.abs(y - sy)), 99);
    if (objectives.some(([x, y]) => nearest(cameraTiles, x, y) <= CAMERA_OBJECTIVE_CLEARANCE)) return false;
    if (objectives.some(([x, y]) => nearest(guardTiles, x, y) <= GUARD_OBJECTIVE_CLEARANCE)) return false;
    if (level.terminals.some((t) => this.terminalApproachTiles(level, t, false, blocked).length < 3)) return false;
    if (level.terminals.some((t) => !this.terminalApproachTiles(level, t, true, blocked).length)) return false;
    for (const camera of level.cameras) {
      for (const objective of [level.spawn, level.extraction]) {
        if (cameraCanSweepPosition(level.grid, blocked, camera.position, camera.baseAngle, objective, camera.sweep)) return false;
      }
    }
    for (const guard of level.guards) {
      const tiles = guard.patrol.map((p) => worldToTile(p));
      if (new Set(tiles.map(([x, y]) => key(x, y))).size < 3) return false;
      if (tiles.some(([x, y]) => !reachable.has(key(x, y)))) return false;
    }
    return true;
  }
}
