// Port of GhostlineEnv._observation (src/ghostline/env.py): the structured,
// player-equivalent observation the released policy was trained on, plus the
// step semantics of the evaluated environment.

import {
  DASH_ENERGY_MAX, GUARD_MODE_MAX, LOCAL_GRID_SIZE, MAX_ENTITIES, MAX_PULSE_CHARGES, MAX_TARGETS,
  PLAYER_PERCEPTION_DISTANCE, POLICY_REPEAT, RAY_COUNT, TAU, TILE_DOOR, TILE_SIZE, TILE_WALL, TRACE_MAX,
} from './config.js';
import { f32, hypot } from './pymath.js';
import { tileCenter, worldToTile } from './generation.js';
import { decodeAction } from './simulation.js';

const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const RAY_DIRECTIONS = Array.from({ length: RAY_COUNT }, (_, index) => {
  const angle = index * (TAU / RAY_COUNT);
  return [f32(Math.cos(angle)), f32(Math.sin(angle))];
});
const clip = (value, low, high) => (value < low ? low : value > high ? high : value);

export function createObservation() {
  return {
    ego: new Float32Array(24),
    objective: new Float32Array(8),
    local_grid: new Float32Array(8 * LOCAL_GRID_SIZE * LOCAL_GRID_SIZE),
    targets: new Float32Array(MAX_TARGETS * 10),
    target_mask: new Int8Array(MAX_TARGETS),
    entities: new Float32Array(MAX_ENTITIES * 13),
    entity_mask: new Int8Array(MAX_ENTITIES),
    rays: new Float32Array(RAY_COUNT * 3),
    action_mask: new Int8Array(36),
  };
}

export class ObservationEncoder {
  constructor(sim) {
    this.sim = sim;
    this.distanceCache = new Map();
    this.cacheLevel = null;
  }

  // Environment reset semantics: the sticky objective is chosen at spawn.
  reset() {
    this.distanceCache.clear();
    this.cacheLevel = this.sim.level;
    this.sim.objectiveTerminal();
  }

  // Environment step semantics: masked actions keep only their movement.
  static sanitize(sim, value) {
    const mask = sim.actionMask();
    const decoded = decodeAction(value);
    const invalid = !(value >= 0 && value < 36) || mask[Math.max(0, Math.min(35, value))] === 0;
    return invalid ? { move: decoded.move, dash: false, pulse: false } : decoded;
  }

  step(value, out = createObservation()) {
    this.sim.advance(ObservationEncoder.sanitize(this.sim, value), POLICY_REPEAT);
    this.sim.objectiveTerminal();
    return this.observe(out);
  }

  observe(out = createObservation()) {
    if (this.cacheLevel !== this.sim.level) {
      this.distanceCache.clear();
      this.cacheLevel = this.sim.level;
    }
    const percepts = this.securityPercepts();
    this.ego(out.ego);
    this.objective(out.objective);
    this.localGrid(out.local_grid, percepts);
    this.targets(out.targets, out.target_mask);
    this.entities(out.entities, out.entity_mask, percepts);
    this.rays(out.rays, percepts);
    this.sim.actionMask(out.action_mask);
    return out;
  }

  ego(out) {
    const sim = this.sim;
    const level = sim.level;
    const W = level.worldWidth;
    const H = level.worldHeight;
    const values = [
      f32(sim.velocity[0] / 230.0),
      f32(sim.velocity[1] / 230.0),
      sim.heading[0],
      sim.heading[1],
      sim.integrity / 3.0 * 2.0 - 1.0,
      sim.trace / TRACE_MAX * 2.0 - 1.0,
      sim.traceFloor / TRACE_MAX * 2.0 - 1.0,
      sim.maxTrace / TRACE_MAX * 2.0 - 1.0,
      sim.dashEnergy / DASH_ENERGY_MAX * 2.0 - 1.0,
      sim.pulseCharges / MAX_PULSE_CHARGES * 2.0 - 1.0,
      Math.min(1.0, sim.pulseCooldown) * 2.0 - 1.0,
      Math.min(1.0, sim.data / Math.max(1, level.quota)) * 2.0 - 1.0,
      Math.min(1.0, sim.optionalData / 4.0) * 2.0 - 1.0,
      sim.remainingSeconds / level.missionSeconds * 2.0 - 1.0,
      sim.tier / 6.0 * 2.0 - 1.0,
      sim.alertTier / 4.0 * 2.0 - 1.0,
      (sim.lockdown ? 1.0 : 0.0) * 2.0 - 1.0,
      (sim.quotaMet ? 1.0 : 0.0) * 2.0 - 1.0,
      sim.activeHackProgress * 2.0 - 1.0,
      f32(f32(f32(sim.player[0] / W) * 2.0) - 1.0),
      f32(f32(f32(sim.player[1] / H) * 2.0) - 1.0),
      f32(f32(f32(level.extraction[0] / W) * 2.0) - 1.0),
      f32(f32(f32(level.extraction[1] / H) * 2.0) - 1.0),
      Math.min(1.0, sim.damageTaken / 3.0) * 2.0 - 1.0,
    ];
    for (let i = 0; i < 24; i++) out[i] = clip(f32(values[i]), -1.0, 1.0);
  }

  objective(out) {
    const sim = this.sim;
    const level = sim.level;
    const selected = sim.objectiveTerminal();
    const goal = selected === null ? level.extraction : selected.position;
    const [pathDistance, waypoint] = this.pathFeatures(goal);
    const dx = f32(goal[0] - sim.player[0]);
    const dy = f32(goal[1] - sim.player[1]);
    const diagonal = Math.max(1.0, hypot(level.worldWidth, level.worldHeight));
    const values = [
      selected === null ? 1.0 : -1.0,
      clip(f32(dx / level.worldWidth), -1.0, 1.0),
      clip(f32(dy / level.worldHeight), -1.0, 1.0),
      Math.min(1.0, pathDistance / diagonal) * 2.0 - 1.0,
      clip(f32(waypoint[0] / (TILE_SIZE * 2)), -1.0, 1.0),
      clip(f32(waypoint[1] / (TILE_SIZE * 2)), -1.0, 1.0),
      sim.activeHackProgress,
      selected !== null ? (selected.value / 3.0) * 2.0 - 1.0 : 1.0,
    ];
    for (let i = 0; i < 8; i++) out[i] = clip(f32(values[i]), -1.0, 1.0);
  }

  localGrid(out, percepts) {
    const sim = this.sim;
    const size = LOCAL_GRID_SIZE;
    const half = size >> 1;
    const plane = size * size;
    out.fill(0);
    const [px, py] = worldToTile(sim.player);
    const terminalTiles = new Set();
    for (const terminal of sim.level.terminals) {
      if (terminal.completed) continue;
      const [tx, ty] = worldToTile(terminal.position);
      terminalTiles.add(ty * sim.width + tx);
    }
    const [ex, ey] = worldToTile(sim.level.extraction);
    for (let ly = 0; ly < size; ly++) {
      for (let lx = 0; lx < size; lx++) {
        const tx = px + lx - half;
        const ty = py + ly - half;
        const cell = ly * size + lx;
        if (!(ty >= 0 && ty < sim.height && tx >= 0 && tx < sim.width)) {
          out[plane + cell] = 1.0;
          continue;
        }
        const index = ty * sim.width + tx;
        out[3 * plane + cell] = sim.explored[index] ? 1.0 : 0.0;
        const tile = sim.level.grid.cells[index];
        out[cell] = tile !== TILE_WALL ? 1.0 : 0.0;
        out[plane + cell] = tile === TILE_WALL || sim.blocked[index] === 1 ? 1.0 : 0.0;
        out[2 * plane + cell] = tile === TILE_DOOR ? 1.0 : 0.0;
        out[4 * plane + cell] = terminalTiles.has(index) ? 1.0 : 0.0;
        out[5 * plane + cell] = tx === ex && ty === ey && sim.quotaMet ? 1.0 : 0.0;
      }
    }
    out[7 * plane + half * size + half] = 1.0;
    for (const percept of percepts) {
      const [tx, ty] = worldToTile(percept.position);
      const lx = tx - px + half;
      const ly = ty - py + half;
      if (lx >= 0 && lx < size && ly >= 0 && ly < size) {
        const cell = 6 * plane + ly * size + lx;
        if (f32(percept.pressure) > out[cell]) out[cell] = f32(percept.pressure);
      }
    }
  }

  targets(out, mask) {
    const sim = this.sim;
    out.fill(0);
    mask.fill(0);
    const terminals = sim.level.terminals.slice(0, 5);
    terminals.forEach((terminal, index) => {
      const dx = f32(terminal.position[0] - sim.player[0]);
      const dy = f32(terminal.position[1] - sim.player[1]);
      const [pathDistance, next] = this.pathFeatures(terminal.position);
      const values = [
        terminal.value / 3.0 * 2.0 - 1.0,
        (terminal.completed ? 1.0 : 0.0) * 2.0 - 1.0,
        Math.min(1.0, terminal.progress / terminal.hackSeconds) * 2.0 - 1.0,
        clip(f32(dx / sim.level.worldWidth), -1.0, 1.0),
        clip(f32(dy / sim.level.worldHeight), -1.0, 1.0),
        Math.min(1.0, hypot(dx, dy) / 900.0) * 2.0 - 1.0,
        Math.min(1.0, pathDistance / 1400.0) * 2.0 - 1.0,
        clip(f32(next[0] / (TILE_SIZE * 2)), -1.0, 1.0),
        clip(f32(next[1] / (TILE_SIZE * 2)), -1.0, 1.0),
        Math.min(1.0, terminal.hackSeconds / 3.0) * 2.0 - 1.0,
      ];
      for (let i = 0; i < 10; i++) out[index * 10 + i] = clip(f32(values[i]), -1.0, 1.0);
      mask[index] = 1;
    });
  }

  // Every guard, camera and drone is live telemetry for the runner, so each
  // percept is the actor's current state (see player_can_track_security).
  securityPercepts() {
    const sim = this.sim;
    const percepts = [];
    for (const guard of sim.level.guards) {
      percepts.push({
        kind: 0, position: guard.position, velocity: guard.velocity, facing: guard.facing,
        alert: guard.mode / GUARD_MODE_MAX, confidence: 1.0, grade: guard.grade,
      });
    }
    for (const camera of sim.level.cameras) {
      percepts.push({
        kind: 1, position: camera.position, velocity: [0, 0], facing: camera.angle,
        alert: camera.detected ? 1.0 : 0.0, confidence: 1.0, grade: 0,
      });
    }
    for (const drone of sim.drones) {
      percepts.push({
        kind: 2, position: drone.position, velocity: [0, 0], facing: drone.facing,
        alert: 1.0, confidence: 1.0, grade: 0,
      });
    }
    for (const percept of percepts) {
      const base = [1.0, 0.8, 1.0][percept.kind];
      percept.pressure = Math.max(base * 0.45, percept.alert) * percept.confidence;
    }
    return percepts;
  }

  entities(out, mask, percepts) {
    const sim = this.sim;
    out.fill(0);
    mask.fill(0);
    const records = percepts.map((percept) => {
      const dx = f32(percept.position[0] - sim.player[0]);
      const dy = f32(percept.position[1] - sim.player[1]);
      const distance = hypot(dx, dy);
      const types = [-1.0, -1.0, -1.0];
      types[percept.kind] = 1.0;
      const alert = clip(percept.alert, 0.0, 1.0);
      const values = [
        ...types,
        clip(f32(dx / f32(PLAYER_PERCEPTION_DISTANCE)), -1.0, 1.0),
        clip(f32(dy / f32(PLAYER_PERCEPTION_DISTANCE)), -1.0, 1.0),
        Math.min(1.0, distance / PLAYER_PERCEPTION_DISTANCE) * 2.0 - 1.0,
        clip(f32(percept.velocity[0] / 120.0), -1.0, 1.0),
        clip(f32(percept.velocity[1] / 120.0), -1.0, 1.0),
        Math.sin(percept.facing),
        Math.cos(percept.facing),
        alert * 2.0 - 1.0,
        percept.confidence * 2.0 - 1.0,
        percept.kind === 0 ? percept.grade - 1.0 : -1.0,
      ];
      return { distance, values };
    });
    records.sort((a, b) => a.distance - b.distance);
    records.slice(0, MAX_ENTITIES).forEach((record, index) => {
      for (let i = 0; i < 13; i++) out[index * 13 + i] = clip(f32(record.values[i]), -1.0, 1.0);
      mask[index] = 1;
    });
  }

  rays(out, percepts) {
    const sim = this.sim;
    const maxDistance = PLAYER_PERCEPTION_DISTANCE;
    for (let index = 0; index < RAY_COUNT; index++) {
      const [cx, cy] = RAY_DIRECTIONS[index];
      let geometry = maxDistance;
      let explored = 1.0;
      for (let step = 1; step < 41; step++) {
        const distance = step * 8.0;
        const d32 = f32(distance);
        const x = f32(sim.player[0] + f32(cx * d32));
        const y = f32(sim.player[1] + f32(cy * d32));
        const tx = Math.floor(x / TILE_SIZE);
        const ty = Math.floor(y / TILE_SIZE);
        if (!(ty >= 0 && ty < sim.height && tx >= 0 && tx < sim.width)) {
          geometry = distance;
          break;
        }
        const cell = ty * sim.width + tx;
        if (!sim.explored[cell]) explored = Math.min(explored, distance / maxDistance);
        if (sim.blocked[cell] === 1 || sim.level.grid.cells[cell] === TILE_WALL) {
          geometry = distance;
          break;
        }
      }
      let danger = 0.0;
      for (const percept of percepts) {
        const dx = f32(percept.position[0] - sim.player[0]);
        const dy = f32(percept.position[1] - sim.player[1]);
        const distance = hypot(dx, dy);
        if (distance) {
          const d32 = f32(distance);
          const dot = f32(f32(f32(dx / d32) * cx) + f32(f32(dy / d32) * cy));
          if (dot > 0.94) danger = Math.max(danger, percept.pressure * (1.0 - Math.min(1.0, distance / maxDistance)));
        }
      }
      out[index * 3] = f32(geometry / maxDistance);
      out[index * 3 + 1] = f32(danger);
      out[index * 3 + 2] = f32(explored);
    }
  }

  distanceMap(target) {
    const sim = this.sim;
    const k = target[1] * sim.width + target[0];
    let map = this.distanceCache.get(k);
    if (map) return map;
    map = new Int32Array(sim.width * sim.height).fill(-1);
    map[k] = 0;
    const queue = [target];
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      const distance = map[y * sim.width + x];
      for (const [dx, dy] of CARDINALS) {
        const nx = x + dx;
        const ny = y + dy;
        if (sim.isBlocked(nx, ny)) continue;
        if (!(ny >= 0 && ny < sim.height && nx >= 0 && nx < sim.width)) continue;
        const index = ny * sim.width + nx;
        if (map[index] >= 0 || sim.level.grid.cells[index] === TILE_WALL) continue;
        map[index] = distance + 1;
        queue.push([nx, ny]);
      }
    }
    this.distanceCache.set(k, map);
    return map;
  }

  // Returns [path distance, float32 look-ahead offset from the runner].
  pathFeatures(goal) {
    const sim = this.sim;
    const player = sim.player;
    const direct = () => {
      const dx = f32(goal[0] - player[0]);
      const dy = f32(goal[1] - player[1]);
      return [hypot(dx, dy), [dx, dy]];
    };
    const start = worldToTile(player);
    const target = worldToTile(goal);
    if (start[0] === target[0] && start[1] === target[1]) return direct();
    if (sim.lineOfSight(player[0], player[1], goal[0], goal[1])) return direct();
    const map = this.distanceMap(target);
    const W = sim.width;
    const startDistance = map[start[1] * W + start[0]];
    if (startDistance < 0) return direct();
    let current = start;
    let currentDistance = startDistance;
    let waypoint = tileCenter(start[0], start[1]);
    for (let step = 0; step < 6; step++) {
      let following = null;
      let followingKey = null;
      for (const [dx, dy] of CARDINALS) {
        const nx = current[0] + dx;
        const ny = current[1] + dy;
        if (!(ny >= 0 && ny < sim.height && nx >= 0 && nx < W)) continue;
        const distance = map[ny * W + nx];
        if (!(distance >= 0 && distance < currentDistance)) continue;
        const candidateKey = [distance, ny, nx];
        if (following === null || lexLess(candidateKey, followingKey)) {
          following = [nx, ny];
          followingKey = candidateKey;
        }
      }
      if (following === null) break;
      const candidate = tileCenter(following[0], following[1]);
      if (!sim.lineOfSight(player[0], player[1], candidate[0], candidate[1])) break;
      waypoint = candidate;
      current = following;
      currentDistance = map[current[1] * W + current[0]];
      if (current[0] === target[0] && current[1] === target[1]) {
        waypoint = goal;
        break;
      }
    }
    return [startDistance * TILE_SIZE, [f32(waypoint[0] - player[0]), f32(waypoint[1] - player[1])]];
  }
}

function lexLess(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return true;
    if (a[i] > b[i]) return false;
  }
  return false;
}
