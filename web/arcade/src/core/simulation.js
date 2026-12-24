// Port of src/ghostline/simulation.py: the deterministic, renderer-free 60 Hz
// Ghostline rules. numpy float32 arrays are Float32Arrays and every float32
// expression is rounded with f32() exactly where numpy would round it.

import {
  CAMERA_VISION_COSINE, CAMERA_VISION_DISTANCE, DAMAGE_INVULNERABILITY_SECONDS, DASH_DRAIN_PER_SECOND,
  DASH_ENERGY_MAX, DASH_RECHARGE_PER_SECOND, DASH_SPEED, DETECTION_GRACE_SECONDS, DRONE_STRIKE_WINDUP_SECONDS,
  GUARD_CHASE_SPEED_RATIOS, GUARD_GRADE_SPEED_MULTIPLIERS, GUARD_MODE, GUARD_PATROL_DWELL_SECONDS,
  GUARD_SEARCH_DURATION_MULTIPLIERS, GUARD_STRIKE_WINDUP_SECONDS, GUARD_VISION_BASE_DISTANCE,
  GUARD_VISION_COSINE, GUARD_VISION_DISTANCE_PER_ALERT, HACK_RADIUS, PLAYER_RADIUS, PLAYER_SPEED,
  PULSE_DISABLE_SECONDS, PULSE_RADIUS, SIM_HZ, TILE_DOOR, TILE_SIZE, TILE_WALL, TRACE_MAX,
} from './config.js';
import { f32, floorDiv, hypot } from './pymath.js';
import { LevelGenerator, tileCenter, worldToTile } from './generation.js';

const { PATROL, SUSPICIOUS, INVESTIGATE, SEARCH, CHASE, RETURN } = GUARD_MODE;
const DT = 1.0 / SIM_HZ;
const DT32 = f32(DT);
const DIAGONAL = f32(0.70710677);
export const MOVE_DIRECTIONS = [
  [0, 0], [0, -1], [DIAGONAL, -DIAGONAL], [1, 0], [DIAGONAL, DIAGONAL],
  [0, 1], [-DIAGONAL, DIAGONAL], [-1, 0], [-DIAGONAL, -DIAGONAL],
];
const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const OCCUPANCY_OFFSETS = (radius) => [[-radius, -radius], [radius, -radius], [-radius, radius], [radius, radius], [0.0, 0.0]];
const OFFSETS = { 7: OCCUPANCY_OFFSETS(7.0), 8: OCCUPANCY_OFFSETS(8.0), 9: OCCUPANCY_OFFSETS(9.0) };

export function decodeAction(value) {
  const v = Math.max(0, Math.min(35, value | 0));
  return { move: v % 9, dash: Math.floor(v / 9) % 2 === 1, pulse: Math.floor(v / 18) === 1 };
}

export function encodeAction(action) {
  return action.move + 9 * (action.dash ? 1 : 0) + 18 * (action.pulse ? 1 : 0);
}

function copy2(source) {
  return new Float32Array([source[0], source[1]]);
}

function unit(x, y) {
  const magnitude = hypot(x, y);
  if (magnitude > 1e-6) {
    const m = f32(magnitude);
    return [f32(x / m), f32(y / m)];
  }
  return [0, 0];
}

export class Simulation {
  constructor(seed = 0, tier = 1) {
    this.generator = new LevelGenerator();
    this.reset(seed, tier);
  }

  reset(seed = this.seed, tier = this.tier, level = null) {
    this.seed = seed | 0;
    this.tier = tier | 0;
    this.level = level || this.generator.generate(this.seed, this.tier);
    const level_ = this.level;
    this.width = level_.grid.width;
    this.height = level_.grid.height;
    this.player = copy2(level_.spawn);
    this.velocity = new Float32Array(2);
    this.heading = new Float32Array([1, 0]);
    this.integrity = 3;
    this.trace = 0.0;
    this.traceFloor = 0.0;
    this.maxTrace = 0.0;
    this.dashEnergy = DASH_ENERGY_MAX;
    this.pulseCharges = level_.pulseCharges;
    this.pulseCooldown = 0.0;
    this.damageCooldown = 0.0;
    this.data = 0;
    this.elapsedTicks = 0;
    this.extracted = false;
    this.terminated = false;
    this.truncated = false;
    this.failReason = 'none';
    this.lockdown = false;
    this.detections = 0;
    this.damageTaken = 0;
    this.damageByGuard = 0;
    this.damageByDrone = 0;
    this.pulsesUsed = 0;
    this.hacksCompleted = 0;
    this.optionalData = 0;
    this.distanceTravelled = 0.0;
    this.events = [];
    this.drones = [];
    this.blocked = new Uint8Array(this.width * this.height);
    for (const prop of level_.props) {
      if (!prop.blocking) continue;
      for (let dx = 0; dx < prop.width; dx++) {
        for (let dy = 0; dy < prop.height; dy++) this.blocked[(prop.tileY + dy) * this.width + prop.tileX + dx] = 1;
      }
    }
    for (const guard of level_.guards) {
      guard.patrolIndex = 0;
      guard.facing = 0.0;
      guard.mode = PATROL;
      guard.modeSeconds = 0.0;
      guard.lastKnown = new Float32Array(2);
      guard.velocity = new Float32Array(2);
      guard.hitCooldown = 0.0;
      guard.radioJammedFor = 0.0;
      guard.awareness = 0.0;
      guard.stuckSeconds = 0.0;
      guard.attackWindup = 0.0;
      guard.patrolPauseSeconds = 0.0;
      guard.stimulus = 'patrol';
    }
    this.activeHack = null;
    this.objectiveTerminalId = null;
    this.wasSeen = false;
    this.pulseLatched = false;
    this.dashLatched = false;
    this.droneWarningEmitted = false;
    this.explored = new Uint8Array(this.width * this.height);
    this.lastRevealTile = null;
    this.seenByGuard = false;
    this.guardWaypoints = new Map();
    this.droneWaypoints = new Map();
    this.navMaps = new Map();
    this.revealNearPlayer();
  }

  // ------------------------------------------------------------ properties
  get elapsedSeconds() {
    return this.elapsedTicks / SIM_HZ;
  }

  get remainingSeconds() {
    return Math.max(0.0, this.level.missionSeconds - this.elapsedSeconds);
  }

  get quotaMet() {
    return this.data >= this.level.quota;
  }

  get alertTier() {
    return Math.min(4, floorDiv(this.trace, 25.0));
  }

  get activeHackProgress() {
    if (this.activeHack === null) return 0.0;
    const terminal = this.level.terminals[this.activeHack];
    const ratio = terminal.progress / terminal.hackSeconds;
    return ratio < 0 ? 0 : ratio > 1 ? 1 : ratio;
  }

  isBlocked(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height && this.blocked[y * this.width + x] === 1;
  }

  tileAt(x, y) {
    return this.level.grid.cells[y * this.width + x];
  }

  // Sticky acquire-phase objective. Mutates like the Python property: the
  // evaluated environment calls it at reset and at every decision boundary.
  objectiveTerminal() {
    if (this.quotaMet) {
      this.objectiveTerminalId = null;
      return null;
    }
    if (this.objectiveTerminalId !== null) {
      for (const terminal of this.level.terminals) {
        if (terminal.terminalId === this.objectiveTerminalId && !terminal.completed) return terminal;
      }
    }
    const selected = this.peekObjectiveCandidate();
    this.objectiveTerminalId = selected ? selected.terminalId : null;
    return selected;
  }

  // Read-only view for presentation; never changes the sticky selection.
  peekObjective() {
    if (this.quotaMet) return null;
    if (this.objectiveTerminalId !== null) {
      for (const terminal of this.level.terminals) {
        if (terminal.terminalId === this.objectiveTerminalId && !terminal.completed) return terminal;
      }
    }
    return this.peekObjectiveCandidate();
  }

  peekObjectiveCandidate() {
    let selected = null;
    let bestScore = 0;
    for (const terminal of this.level.terminals) {
      if (terminal.completed) continue;
      const score = hypot(f32(terminal.position[0] - this.player[0]), f32(terminal.position[1] - this.player[1]))
        / Math.max(1, terminal.value);
      if (selected === null || score < bestScore || (score === bestScore && terminal.terminalId < selected.terminalId)) {
        selected = terminal;
        bestScore = score;
      }
    }
    return selected;
  }

  get contextHint() {
    if (this.quotaMet) return 'QUOTA SECURED // REACH THE GREEN EXTRACTION RELAY';
    if (this.activeHack !== null) return 'LINK ACTIVE // MOVE FREELY INSIDE THE RING';
    if (this.damageCooldown > 0.0) return 'RECOVERING // BREAK LINE OF SIGHT';
    let awareness = 0.0;
    for (const camera of this.level.cameras) awareness = Math.max(awareness, camera.awareness);
    for (const guard of this.level.guards) awareness = Math.max(awareness, guard.awareness);
    if (awareness > 0.05) return 'SURVEILLANCE RISING // CROSS A WALL OR LEAVE THE CONE';
    if (this.hacksCompleted === 0 && this.elapsedSeconds < 22.0) return 'ENTER AN AMBER RING TO LINK DATA';
    return '';
  }

  popEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  emit(kind, position, value = 0.0) {
    this.events.push({ kind, x: position[0], y: position[1], value });
  }

  actionMask(out = new Int8Array(36)) {
    const dashAvailable = this.dashEnergy >= 4.0;
    const pulseAvailable = this.pulseCharges > 0 && this.pulseCooldown <= 0.0;
    for (let value = 0; value < 36; value++) {
      const move = value % 9;
      const dash = Math.floor(value / 9) % 2 === 1;
      const pulse = Math.floor(value / 18) === 1;
      let allowed = 1;
      if (dash && (!dashAvailable || move === 0)) allowed = 0;
      if (pulse && !pulseAvailable) allowed = 0;
      out[value] = allowed;
    }
    return out;
  }

  advance(action, ticks = 1) {
    if (this.terminated || this.truncated) return;
    for (let index = 0; index < ticks; index++) {
      if (this.terminated || this.truncated) break;
      this.tick(action, index === 0);
    }
  }

  // ------------------------------------------------------------------ tick
  tick(action, allowPulse) {
    const dt = DT;
    this.elapsedTicks += 1;
    if (this.pulseCooldown > 0.0) this.pulseCooldown = Math.max(0.0, this.pulseCooldown - dt);
    this.damageCooldown = Math.max(0.0, this.damageCooldown - dt);

    const [mx, my] = MOVE_DIRECTIONS[action.move];
    const dashing = action.dash && action.move !== 0 && this.dashEnergy > 0.0;
    const targetSpeed = f32(dashing ? DASH_SPEED : PLAYER_SPEED);
    const v = this.velocity;
    if (action.move) {
      this.heading = new Float32Array([mx, my]);
      const desiredX = f32(mx * targetSpeed);
      const desiredY = f32(my * targetSpeed);
      const blend = f32(dashing ? 0.32 : 0.24);
      v[0] = f32(v[0] + f32(f32(desiredX - v[0]) * blend));
      v[1] = f32(v[1] + f32(f32(desiredY - v[1]) * blend));
    } else {
      const damping = f32(0.68);
      v[0] = f32(v[0] * damping);
      v[1] = f32(v[1] * damping);
      if (hypot(v[0], v[1]) < 1.0) {
        v[0] = 0;
        v[1] = 0;
      }
    }

    if (dashing) {
      this.dashEnergy = Math.max(0.0, this.dashEnergy - DASH_DRAIN_PER_SECOND * dt);
      if (!this.dashLatched) this.emit('dash_noise', this.player, 185.0);
      this.dashLatched = true;
      if (this.elapsedTicks % 15 === 0) this.emit('dash', this.player);
      this.broadcastNoise(185.0);
    } else {
      this.dashLatched = false;
      this.dashEnergy = Math.min(DASH_ENERGY_MAX, this.dashEnergy + DASH_RECHARGE_PER_SECOND * dt);
    }

    const previousX = this.player[0];
    const previousY = this.player[1];
    this.movePlayer(f32(v[0] * DT32), f32(v[1] * DT32));
    this.distanceTravelled += hypot(f32(this.player[0] - previousX), f32(this.player[1] - previousY));
    const [tx, ty] = worldToTile(this.player);
    const last = this.lastRevealTile;
    if (!last || last[0] !== tx || last[1] !== ty || this.elapsedTicks % 6 === 0) this.revealNearPlayer();

    if (allowPulse && action.pulse && !this.pulseLatched) {
      this.activatePulse();
      this.pulseLatched = true;
    }
    if (!action.pulse) this.pulseLatched = false;

    this.updateCameras(dt);
    this.updateGuards(dt);
    this.updateDrones(dt);
    this.updateHacking(dt);
    this.updateTrace(dt);
    this.checkExtraction();

    if (this.remainingSeconds <= 0.0 && !this.extracted) {
      this.truncated = true;
      this.failReason = 'contract_expired';
      this.emit('failure', this.player);
    }
    if (this.integrity <= 0) {
      this.terminated = true;
      this.failReason = 'integrity_lost';
      this.emit('failure', this.player);
    }
  }

  movePlayer(dx, dy) {
    const cx = f32(this.player[0] + dx);
    if (this.canOccupy(cx, this.player[1], PLAYER_RADIUS, true)) this.player[0] = cx;
    else this.velocity[0] = 0;
    const cy = f32(this.player[1] + dy);
    if (this.canOccupy(this.player[0], cy, PLAYER_RADIUS, true)) this.player[1] = cy;
    else this.velocity[1] = 0;
  }

  // `single` marks a numpy float32 position; float64 positions add in double.
  canOccupy(px, py, radius, single) {
    if (!(radius <= px && px < this.level.worldWidth - radius && radius <= py && py < this.level.worldHeight - radius)) {
      return false;
    }
    for (const [ox, oy] of OFFSETS[radius]) {
      const sx = single ? f32(px + ox) : px + ox;
      const sy = single ? f32(py + oy) : py + oy;
      const tx = Math.floor(sx / TILE_SIZE);
      const ty = Math.floor(sy / TILE_SIZE);
      if (this.isBlocked(tx, ty)) return false;
      if (!(ty >= 0 && ty < this.height && tx >= 0 && tx < this.width)) return false;
      if (this.tileAt(tx, ty) === TILE_WALL) return false;
    }
    return true;
  }

  revealNearPlayer() {
    const [px, py] = worldToTile(this.player);
    this.lastRevealTile = [px, py];
    for (let y = Math.max(0, py - 7); y < Math.min(this.height, py + 8); y++) {
      for (let x = Math.max(0, px - 7); x < Math.min(this.width, px + 8); x++) {
        const index = y * this.width + x;
        if (this.explored[index]) continue;
        if ((x - px) ** 2 + (y - py) ** 2 > 49) continue;
        if (this.tileReachedByPlayerSight(x, y)) this.explored[index] = 1;
      }
    }
  }

  tileReachedByPlayerSight(x, y) {
    const target = tileCenter(x, y);
    if (this.lineOfSight(this.player[0], this.player[1], target[0], target[1])) return true;
    const occluding = this.isBlocked(x, y) || this.tileAt(x, y) === TILE_WALL;
    if (!occluding) return false;
    const targetDistance = hypot(f32(target[0] - this.player[0]), f32(target[1] - this.player[1]));
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const ax = x + dx;
      const ay = y + dy;
      if (!(ay >= 0 && ay < this.height && ax >= 0 && ax < this.width)) continue;
      if (this.isBlocked(ax, ay)) continue;
      if (this.tileAt(ax, ay) === TILE_WALL) continue;
      const adjacent = tileCenter(ax, ay);
      if (hypot(f32(adjacent[0] - this.player[0]), f32(adjacent[1] - this.player[1])) > targetDistance + TILE_SIZE * 0.25) continue;
      if (this.lineOfSight(this.player[0], this.player[1], adjacent[0], adjacent[1])) return true;
    }
    return false;
  }

  lineOfSight(ox, oy, tx, ty) {
    const dx = tx - ox;
    const dy = ty - oy;
    const distance = hypot(dx, dy);
    if (distance <= 1e-6) return true;
    const inverse = 1.0 / distance;
    const ux = dx * inverse;
    const uy = dy * inverse;
    const steps = floorDiv(distance, 12.0);
    for (let index = 1; index <= steps; index++) {
      const along = index * 12.0;
      const sx = Math.floor((ox + ux * along) / TILE_SIZE);
      const sy = Math.floor((oy + uy * along) / TILE_SIZE);
      if (this.isBlocked(sx, sy) || this.tileAt(sx, sy) === TILE_WALL) return false;
    }
    return true;
  }

  visible(origin, facing, target, distance, cosine) {
    const dx = f32(target[0] - origin[0]);
    const dy = f32(target[1] - origin[1]);
    const magnitude = hypot(dx, dy);
    if (magnitude > distance || magnitude <= 1e-6) return false;
    if ((Math.cos(facing) * dx + Math.sin(facing) * dy) / magnitude < cosine) return false;
    return this.lineOfSight(origin[0], origin[1], target[0], target[1]);
  }

  // --------------------------------------------------------------- security
  updateCameras(dt) {
    for (const camera of this.level.cameras) {
      if (camera.disabledFor > 0.0) {
        camera.disabledFor = Math.max(0.0, camera.disabledFor - dt);
        camera.detected = false;
        camera.awareness = Math.max(0.0, camera.awareness - 3.0 * dt);
        continue;
      }
      camera.angle = camera.baseAngle + Math.sin(this.elapsedSeconds * camera.speed + camera.cameraId) * camera.sweep;
      const sight = this.visible(camera.position, camera.angle, this.player, CAMERA_VISION_DISTANCE, CAMERA_VISION_COSINE);
      camera.awareness = sight ? Math.min(1.0, camera.awareness + dt / 0.45) : Math.max(0.0, camera.awareness - 2.8 * dt);
      camera.detected = camera.awareness >= 1.0;
    }
  }

  updateGuards(dt) {
    this.seenByGuard = false;
    for (const guard of this.level.guards) {
      guard.hitCooldown = Math.max(0.0, guard.hitCooldown - dt);
      guard.radioJammedFor = Math.max(0.0, guard.radioJammedFor - dt);
      const alertTier = this.alertTier;
      const sight = this.visible(
        guard.position, guard.facing, this.player,
        GUARD_VISION_BASE_DISTANCE + GUARD_VISION_DISTANCE_PER_ALERT * alertTier, GUARD_VISION_COSINE,
      );
      if (sight) {
        const grace = Math.max(0.38, DETECTION_GRACE_SECONDS - 0.05 * alertTier);
        guard.awareness = Math.min(1.0, guard.awareness + dt / grace);
        guard.lastKnown = copy2(this.player);
        if (guard.awareness >= 0.18 && (guard.mode === PATROL || guard.mode === RETURN)) {
          guard.mode = SUSPICIOUS;
          guard.modeSeconds = Math.max(guard.modeSeconds, 0.7);
          guard.stimulus = 'eye';
        }
      } else {
        guard.awareness = Math.max(0.0, guard.awareness - 1.8 * dt);
      }
      const multiplier = GUARD_SEARCH_DURATION_MULTIPLIERS[guard.grade];
      if (guard.awareness >= 1.0) {
        this.seenByGuard = true;
        if (guard.mode !== CHASE) {
          this.detections += 1;
          this.emit('detected', this.player);
        }
        guard.mode = CHASE;
        guard.modeSeconds = 2.6 * multiplier;
        guard.lastKnown = copy2(this.player);
        guard.stimulus = 'eye';
        if (guard.radioJammedFor <= 0.0) this.shareAlert(guard);
      } else if (guard.mode === CHASE) {
        guard.modeSeconds -= dt;
        if (guard.modeSeconds <= 0.0) {
          guard.mode = SEARCH;
          guard.modeSeconds = 3.5 * multiplier;
        }
      } else if (guard.mode === SUSPICIOUS || guard.mode === INVESTIGATE || guard.mode === SEARCH) {
        guard.modeSeconds -= dt;
        if (guard.modeSeconds <= 0.0) {
          guard.mode = RETURN;
          guard.stimulus = 'patrol';
          this.emit('guard_clear', guard.position);
        }
      }

      let target;
      let speed;
      if (guard.mode === CHASE) {
        target = this.player;
        speed = PLAYER_SPEED * GUARD_CHASE_SPEED_RATIOS[guard.grade];
      } else if (guard.mode === SUSPICIOUS) {
        target = guard.lastKnown;
        speed = 0.0;
      } else if (guard.mode === INVESTIGATE || guard.mode === SEARCH) {
        target = guard.lastKnown;
        speed = 69.0;
      } else {
        target = guard.patrol[guard.patrolIndex];
        speed = 54.0;
        if (guard.patrolPauseSeconds > 0.0) {
          guard.patrolPauseSeconds = Math.max(0.0, guard.patrolPauseSeconds - dt);
          speed = 0.0;
          const scan = (guard.guardId + guard.patrolIndex) % 2 === 0 ? 1.0 : -1.0;
          guard.facing += scan * 0.72 * dt;
          if (guard.patrolPauseSeconds <= 0.0) {
            guard.patrolIndex = (guard.patrolIndex + 1) % guard.patrol.length;
            target = guard.patrol[guard.patrolIndex];
          }
        } else if (hypot(f32(target[0] - guard.position[0]), f32(target[1] - guard.position[1])) < 14.0) {
          guard.patrolPauseSeconds = GUARD_PATROL_DWELL_SECONDS[guard.grade];
          speed = 0.0;
        }
      }

      if (guard.mode !== CHASE) speed *= GUARD_GRADE_SPEED_MULTIPLIERS[guard.grade];
      this.moveAgent(guard, target, speed, dt);
      if (guard.mode === SEARCH
        && hypot(f32(guard.lastKnown[0] - guard.position[0]), f32(guard.lastKnown[1] - guard.position[1])) < 18.0) {
        const turn = guard.guardId % 2 === 0 ? 1.0 : -1.0;
        guard.facing += turn * 1.45 * dt;
      }
      const inRange = guard.mode === CHASE
        && hypot(f32(guard.position[0] - this.player[0]), f32(guard.position[1] - this.player[1])) <= 20.0;
      if (inRange && guard.hitCooldown <= 0.0 && this.damageCooldown <= 0.0) {
        guard.attackWindup += dt;
        if (guard.attackWindup >= GUARD_STRIKE_WINDUP_SECONDS) {
          guard.hitCooldown = 1.8;
          guard.attackWindup = 0.0;
          this.damage(guard.position, 'guard');
          guard.mode = SEARCH;
          guard.modeSeconds = 1.8 * GUARD_SEARCH_DURATION_MULTIPLIERS[guard.grade];
          guard.awareness = 0.0;
          guard.lastKnown = copy2(this.player);
          guard.stimulus = 'eye';
        }
      } else {
        guard.attackWindup = Math.max(0.0, guard.attackWindup - 2.5 * dt);
      }
    }
  }

  moveAgent(guard, target, speed, dt) {
    const goal = worldToTile(target);
    const cached = this.guardWaypoints.get(guard.guardId);
    let next;
    if (!cached || cached[0][0] !== goal[0] || cached[0][1] !== goal[1]) {
      next = this.nextPathPoint(guard.position, target);
      this.guardWaypoints.set(guard.guardId, [goal, copy2(next)]);
    } else {
      next = cached[1];
    }
    let [dx, dy] = unit(f32(next[0] - guard.position[0]), f32(next[1] - guard.position[1]));
    let sepX = 0;
    let sepY = 0;
    if (!this.isNavigationChoke(worldToTile(guard.position)) && !this.isNavigationChoke(worldToTile(next))) {
      for (const other of this.level.guards) {
        if (other === guard) continue;
        const ox = f32(guard.position[0] - other.position[0]);
        const oy = f32(guard.position[1] - other.position[1]);
        const distance = hypot(ox, oy);
        if (distance > 0.01 && distance < 25.0) {
          const [ux, uy] = unit(ox, oy);
          const weight = f32((25.0 - distance) / 25.0);
          sepX = f32(sepX + f32(ux * weight));
          sepY = f32(sepY + f32(uy * weight));
        }
      }
    }
    if (hypot(sepX, sepY) > 0.0) {
      const k = f32(0.55);
      [dx, dy] = unit(f32(dx + f32(sepX * k)), f32(dy + f32(sepY * k)));
    }
    if (hypot(dx, dy) > 0.0) guard.facing = Math.atan2(dy, dx);
    const s32 = f32(speed);
    guard.velocity = new Float32Array([f32(dx * s32), f32(dy * s32)]);
    const previousX = guard.position[0];
    const previousY = guard.position[1];
    this.moveMobile(guard.position, f32(guard.velocity[0] * DT32), f32(guard.velocity[1] * DT32), 7);
    const moved = hypot(f32(guard.position[0] - previousX), f32(guard.position[1] - previousY));
    const expected = speed * dt;
    guard.stuckSeconds = expected > 0.0 && moved < expected * 0.2 ? guard.stuckSeconds + dt : 0.0;
    if (hypot(f32(next[0] - guard.position[0]), f32(next[1] - guard.position[1])) < 5.0 || guard.stuckSeconds > 0.22) {
      this.guardWaypoints.delete(guard.guardId);
      if (guard.stuckSeconds > 0.45) {
        const [ctx, cty] = worldToTile(guard.position);
        const center = tileCenter(ctx, cty);
        const cx = f32(center[0] - guard.position[0]);
        const cy = f32(center[1] - guard.position[1]);
        const [ux, uy] = unit(cx, cy);
        const amount = f32(Math.min(3.0, hypot(cx, cy)));
        this.moveMobile(guard.position, f32(ux * amount), f32(uy * amount), 7);
        guard.stuckSeconds = 0.0;
      }
    }
  }

  navigationMap(targetTile) {
    const k = targetTile[1] * this.width + targetTile[0];
    let map = this.navMaps.get(k);
    if (map) return map;
    map = new Int16Array(this.width * this.height).fill(-1);
    map[k] = 0;
    const queue = [targetTile];
    for (let head = 0; head < queue.length; head++) {
      const [x, y] = queue[head];
      const distance = map[y * this.width + x];
      for (const [dx, dy] of CARDINALS) {
        const nx = x + dx;
        const ny = y + dy;
        if (this.isBlocked(nx, ny) || !(ny >= 0 && ny < this.height && nx >= 0 && nx < this.width)) continue;
        const index = ny * this.width + nx;
        if (map[index] >= 0 || this.tileAt(nx, ny) === TILE_WALL) continue;
        map[index] = distance + 1;
        queue.push([nx, ny]);
      }
    }
    this.navMaps.set(k, map);
    return map;
  }

  nextPathPoint(start, target) {
    const [sx, sy] = worldToTile(start);
    const [gx, gy] = worldToTile(target);
    if ((sx === gx && sy === gy) || this.segmentNavigable(start, target, 7)) return target;
    const map = this.navigationMap([gx, gy]);
    const W = this.width;
    if (map[sy * W + sx] < 0) return target;
    let current = [sx, sy];
    let best = tileCenter(sx, sy);
    const visited = new Set([sy * W + sx]);
    for (let step = 0; step < 4; step++) {
      let chosen = null;
      let chosenKey = null;
      const here = map[current[1] * W + current[0]];
      for (const [dx, dy] of CARDINALS) {
        const nx = current[0] + dx;
        const ny = current[1] + dy;
        if (visited.has(ny * W + nx) || !(ny >= 0 && ny < this.height && nx >= 0 && nx < W)) continue;
        const d = map[ny * W + nx];
        if (!(d >= 0 && d < here)) continue;
        const candidateKey = [d, (nx - gx) ** 2 + (ny - gy) ** 2, ny, nx];
        if (chosen === null || lessThan(candidateKey, chosenKey)) {
          chosen = [nx, ny];
          chosenKey = candidateKey;
        }
      }
      if (chosen === null) break;
      current = chosen;
      visited.add(current[1] * W + current[0]);
      const point = tileCenter(current[0], current[1]);
      if (!this.segmentNavigable(start, point, 7)) break;
      best = point;
    }
    return best;
  }

  segmentNavigable(start, target, radius) {
    const dx = f32(target[0] - start[0]);
    const dy = f32(target[1] - start[1]);
    const distance = hypot(dx, dy);
    if (distance <= 1e-6) return true;
    const d32 = f32(distance);
    const ux = f32(dx / d32);
    const uy = f32(dy / d32);
    // np.arange(12.0, distance + 0.1, 12.0) yields numpy float64 scalars, so
    // these samples are computed in double precision, not float32.
    const count = Math.ceil((distance + 0.1 - 12.0) / 12.0);
    for (let i = 0; i < count; i++) {
      const along = 12.0 + i * 12.0;
      if (!this.canOccupy(start[0] + ux * along, start[1] + uy * along, radius, false)) return false;
    }
    return this.canOccupy(target[0], target[1], radius, true);
  }

  moveMobile(position, dx, dy, radius) {
    const cx = f32(position[0] + dx);
    const cy = f32(position[1] + dy);
    if (this.canOccupy(cx, cy, radius, true)) {
      position[0] = cx;
      position[1] = cy;
      return true;
    }
    let moved = false;
    const axes = Math.abs(dx) >= Math.abs(dy) ? [0, 1] : [1, 0];
    for (const axis of axes) {
      const ax = axis === 0 ? f32(position[0] + dx) : position[0];
      const ay = axis === 1 ? f32(position[1] + dy) : position[1];
      if (this.canOccupy(ax, ay, radius, true)) {
        position[axis] = axis === 0 ? ax : ay;
        moved = true;
      }
    }
    return moved;
  }

  isNavigationChoke([x, y]) {
    if (!(y >= 0 && y < this.height && x >= 0 && x < this.width)) return true;
    if (this.tileAt(x, y) === TILE_DOOR) return true;
    let neighbours = 0;
    for (const [dx, dy] of CARDINALS) {
      const nx = x + dx;
      const ny = y + dy;
      if (ny >= 0 && ny < this.height && nx >= 0 && nx < this.width && !this.isBlocked(nx, ny) && this.tileAt(nx, ny) !== TILE_WALL) {
        neighbours += 1;
      }
    }
    return neighbours <= 2;
  }

  updateDrones(dt) {
    const level = this.level;
    const warning = level.droneTraceThreshold - 10.0;
    if (level.responseDrones && !this.droneWarningEmitted && this.trace >= warning && !this.drones.length) {
      this.droneWarningEmitted = true;
      this.emit('drone_warning', level.extraction, level.droneTraceThreshold);
    }
    if (level.responseDrones && this.trace >= level.droneTraceThreshold && !this.drones.length) {
      const position = copy2(level.extraction);
      this.drones.push({ droneId: 0, position, facing: 0.0, disabledFor: 0.0, hitCooldown: 0.0, attackWindup: 0.0 });
      this.emit('drone_deployed', position);
    }
    for (const drone of this.drones) {
      drone.hitCooldown = Math.max(0.0, drone.hitCooldown - dt);
      if (drone.disabledFor > 0.0) {
        drone.disabledFor = Math.max(0.0, drone.disabledFor - dt);
        drone.attackWindup = 0.0;
        continue;
      }
      const goal = worldToTile(this.player);
      const cached = this.droneWaypoints.get(drone.droneId);
      let target;
      if (!cached || cached[0][0] !== goal[0] || cached[0][1] !== goal[1]) {
        target = this.nextPathPoint(drone.position, this.player);
        this.droneWaypoints.set(drone.droneId, [goal, copy2(target)]);
      } else {
        target = cached[1];
      }
      const [dx, dy] = unit(f32(target[0] - drone.position[0]), f32(target[1] - drone.position[1]));
      if (hypot(dx, dy) > 0.0) drone.facing = Math.atan2(dy, dx);
      const speed = f32(102.0 + 6.0 * this.alertTier);
      this.moveMobile(drone.position, f32(f32(dx * speed) * DT32), f32(f32(dy * speed) * DT32), 8);
      const inRange = hypot(f32(drone.position[0] - this.player[0]), f32(drone.position[1] - this.player[1])) <= 18.0;
      if (inRange && drone.hitCooldown <= 0.0) {
        drone.attackWindup += dt;
        if (drone.attackWindup >= DRONE_STRIKE_WINDUP_SECONDS) {
          drone.hitCooldown = 1.8;
          drone.attackWindup = 0.0;
          this.damage(drone.position, 'drone');
          drone.disabledFor = Math.max(drone.disabledFor, 1.0);
        }
      } else {
        drone.attackWindup = Math.max(0.0, drone.attackWindup - 2.5 * dt);
      }
    }
  }

  damage(source, kind) {
    if (this.damageCooldown > 0.0) return;
    this.damageCooldown = DAMAGE_INVULNERABILITY_SECONDS;
    this.integrity -= 1;
    this.damageTaken += 1;
    if (kind === 'guard') this.damageByGuard += 1;
    if (kind === 'drone') this.damageByDrone += 1;
    this.trace = Math.min(TRACE_MAX, this.trace + 12.0);
    const [ux, uy] = unit(f32(this.player[0] - source[0]), f32(this.player[1] - source[1]));
    const push = f32(18.0);
    const cx = f32(this.player[0] + f32(ux * push));
    const cy = f32(this.player[1] + f32(uy * push));
    if (this.canOccupy(cx, cy, PLAYER_RADIUS, true)) {
      this.player[0] = cx;
      this.player[1] = cy;
    }
    this.velocity[0] = 0;
    this.velocity[1] = 0;
    this.activeHack = null;
    for (const guard of this.level.guards) {
      const near = hypot(f32(guard.position[0] - this.player[0]), f32(guard.position[1] - this.player[1])) <= 150.0;
      if (near && guard.mode === CHASE) {
        guard.mode = SEARCH;
        guard.modeSeconds = Math.max(guard.modeSeconds, 1.55 * GUARD_SEARCH_DURATION_MULTIPLIERS[guard.grade]);
        guard.lastKnown = copy2(this.player);
        guard.awareness = 0.0;
        guard.attackWindup = 0.0;
        guard.hitCooldown = Math.max(guard.hitCooldown, 1.75);
        guard.stimulus = 'eye';
      }
    }
    this.emit('damage', this.player, 1.0);
  }

  broadcastNoise(radius) {
    for (const guard of this.level.guards) {
      if (guard.mode === CHASE) continue;
      if (hypot(f32(guard.position[0] - this.player[0]), f32(guard.position[1] - this.player[1])) > radius) continue;
      guard.mode = INVESTIGATE;
      guard.modeSeconds = 2.6 * GUARD_SEARCH_DURATION_MULTIPLIERS[guard.grade];
      guard.lastKnown = copy2(this.player);
      guard.patrolPauseSeconds = 0.0;
      guard.stimulus = 'sound';
    }
  }

  shareAlert(source) {
    const distanceTo = (guard) => hypot(f32(guard.position[0] - source.position[0]), f32(guard.position[1] - source.position[1]));
    const eligible = this.level.guards
      .filter((guard) => guard !== source && guard.radioJammedFor <= 0.0 && guard.mode !== CHASE && distanceTo(guard) <= 380.0)
      .map((guard) => [distanceTo(guard), guard])
      .sort((a, b) => a[0] - b[0]);
    for (const [, guard] of eligible.slice(0, 2)) {
      guard.mode = INVESTIGATE;
      guard.modeSeconds = 3.0 * GUARD_SEARCH_DURATION_MULTIPLIERS[guard.grade];
      guard.lastKnown = copy2(source.lastKnown);
      guard.patrolPauseSeconds = 0.0;
      guard.stimulus = 'radio';
    }
  }

  activatePulse() {
    if (this.pulseCharges <= 0 || this.pulseCooldown > 0.0) return;
    this.pulseCharges -= 1;
    this.pulsesUsed += 1;
    this.pulseCooldown = 0.8;
    let affected = 0;
    const near = (position) => hypot(f32(position[0] - this.player[0]), f32(position[1] - this.player[1])) <= PULSE_RADIUS;
    for (const camera of this.level.cameras) {
      if (near(camera.position)) {
        camera.disabledFor = PULSE_DISABLE_SECONDS;
        affected += 1;
      }
    }
    for (const drone of this.drones) {
      if (near(drone.position)) {
        drone.disabledFor = PULSE_DISABLE_SECONDS;
        drone.attackWindup = 0.0;
        affected += 1;
      }
    }
    for (const guard of this.level.guards) {
      if (near(guard.position)) {
        guard.radioJammedFor = PULSE_DISABLE_SECONDS;
        if (guard.mode === CHASE) {
          guard.mode = SEARCH;
          guard.modeSeconds = 2.5;
        }
        affected += 1;
      }
    }
    this.trace = Math.max(this.traceFloor, this.trace - 14.0);
    this.emit('pulse', this.player, affected);
  }

  updateHacking(dt) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const terminal of this.level.terminals) {
      if (terminal.completed) continue;
      const distance = hypot(f32(terminal.position[0] - this.player[0]), f32(terminal.position[1] - this.player[1]));
      if (distance < nearestDistance) {
        nearest = terminal;
        nearestDistance = distance;
      }
    }
    if (nearest === null || nearestDistance > HACK_RADIUS) {
      this.activeHack = null;
      return;
    }
    this.activeHack = nearest.terminalId;
    this.objectiveTerminalId = nearest.terminalId;
    nearest.progress += dt;
    if (this.elapsedTicks % 20 === 0) this.emit('hack_tick', nearest.position, nearest.progress / nearest.hackSeconds);
    if (nearest.progress + 1e-6 < nearest.hackSeconds) return;
    nearest.completed = true;
    nearest.progress = nearest.hackSeconds;
    const previousData = this.data;
    this.data += nearest.value;
    this.hacksCompleted += 1;
    this.optionalData = Math.max(0, this.data - this.level.quota);
    const quotaRatio = Math.min(1.0, this.data / Math.max(1, this.level.quota));
    this.traceFloor = Math.min(62.0, 8.0 + 48.0 * quotaRatio);
    this.trace = Math.max(this.trace, this.traceFloor + 4.0);
    this.emit('hack_complete', nearest.position, nearest.value);
    this.objectiveTerminalId = null;
    if (previousData < this.level.quota && this.level.quota <= this.data) this.emit('quota_met', this.level.extraction, this.data);
    this.activeHack = null;
  }

  updateTrace(dt) {
    const seenByCamera = this.level.cameras.some((camera) => camera.detected);
    const seen = seenByCamera || this.seenByGuard;
    if (seen) {
      const gain = 11.5 + 3.0 * this.alertTier;
      this.trace = Math.min(TRACE_MAX, this.trace + gain * dt);
      if (!this.wasSeen) this.detections += seenByCamera ? 1 : 0;
    } else {
      this.trace = Math.max(this.traceFloor, this.trace - 5.2 * dt);
    }
    this.wasSeen = seen;
    this.maxTrace = Math.max(this.maxTrace, this.trace);
    if (this.trace >= TRACE_MAX && !this.lockdown) {
      this.lockdown = true;
      this.emit('lockdown', this.player);
    }
  }

  checkExtraction() {
    if (this.quotaMet && hypot(f32(this.level.extraction[0] - this.player[0]), f32(this.level.extraction[1] - this.player[1])) <= 25.0) {
      this.extracted = true;
      this.terminated = true;
      this.failReason = 'none';
      this.emit('extracted', this.player, this.data);
    }
  }

  terminalInfo() {
    return {
      success: this.extracted, failReason: this.failReason, tier: this.tier, seed: this.seed,
      quota: this.level.quota, data: this.data, optionalData: this.optionalData,
      durationSeconds: this.elapsedSeconds, remainingSeconds: this.remainingSeconds,
      trace: this.trace, maxTrace: this.maxTrace, detections: this.detections, integrity: this.integrity,
      damage: this.damageTaken, pulseUses: this.pulsesUsed, hacksCompleted: this.hacksCompleted,
      distanceTravelled: this.distanceTravelled, lockdown: this.lockdown,
    };
  }
}

function lessThan(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return true;
    if (a[i] > b[i]) return false;
  }
  return false;
}

export function missionScore(sim) {
  if (!sim.extracted) return 0;
  let score = sim.data * 900 + Math.trunc(sim.remainingSeconds * 18);
  score += sim.integrity * 700;
  score += Math.max(0, 2500 - Math.trunc(sim.maxTrace * 20));
  score -= sim.damageTaken * 500 + sim.detections * 80;
  return Math.max(0, score);
}
