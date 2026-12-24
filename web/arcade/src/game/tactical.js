// Browser-only Tactical rules. Keep the published Simulation and its
// ObservationEncoder intact. Every live controller and ghost uses this clock.
import {
  GUARD_CHASE_SPEED_RATIOS, GUARD_GRADE_SPEED_MULTIPLIERS, GUARD_MODE, GUARD_PATROL_DWELL_SECONDS,
  GUARD_SEARCH_DURATION_MULTIPLIERS, PLAYER_RADIUS, PLAYER_SPEED, PULSE_RADIUS, SIM_HZ, TAU,
} from '../core/config.js';
import { cameraCanSweepPosition, tileCenter, worldToTile } from '../core/generation.js';
import { Simulation } from '../core/simulation.js';
import { facility, SECTORS } from './facilities.js';

export const TACTICAL_SPECS = SECTORS;
export const generateTacticalLevel = facility;

const CORNER_SLIDE = 13; // px

class HeistSimulation extends Simulation {
  reset(seed = this.seed, tier = this.tier, level = null) {
    super.reset(seed, tier, level || facility(seed, tier));
  }

  tick(action, allowPulse) {
    beforeTacticalTick(this);
    const h = this.level.heist;
    super.tick(h.exhausted && action.dash ? { ...action, dash: false } : action, allowPulse);
    if (this.dashEnergy <= 0.1) h.exhausted = true;
    if (this.dashEnergy >= 35) h.exhausted = false;
    stepTacticalSecurity(this);
  }

  // Curved rooms are cut from square tiles, so their walls carry small lips.
  // Pushing straight into one slides the runner past it instead of stopping.
  movePlayer(dx, dy) {
    const x = this.player[0], y = this.player[1];
    super.movePlayer(dx, dy);
    if ((dx && dy) || (!dx && !dy) || this.player[0] !== x || this.player[1] !== y) return;
    const step = Math.abs(dx + dy);
    for (let n = 1; n <= CORNER_SLIDE; n++) for (const side of [-n, n]) {
      const u = dx ? 0 : side, v = dx ? side : 0;
      if (!this.canOccupy(x + u + dx, y + v + dy, PLAYER_RADIUS, true)) continue;
      const slide = Math.min(1, step / n);
      if (!this.canOccupy(x + u, y + v, PLAYER_RADIUS, true)) continue;
      this.player[0] = x + u * slide;
      this.player[1] = y + v * slide;
      return;
    }
  }

  // Dashing carries further in the deeper sectors.
  broadcastNoise(radius) {
    super.broadcastNoise(radius * DASH_NOISE[this.tier]);
  }

  // A hit knocks the wind out of the runner. No dash until it recovers.
  damage(source, kind) {
    const before = this.damageTaken;
    super.damage(source, kind);
    if (this.damageTaken > before) {
      this.dashEnergy = 0;
      this.level.heist.exhausted = true;
    }
  }

  actionMask(out) {
    const mask = super.actionMask(out);
    if (this.level.heist.exhausted) {
      mask.fill(0, 9, 18);
      mask.fill(0, 27, 36);
    }
    return mask;
  }

  navigationMap(tile) {
    const map = super.navigationMap(tile);
    if (this.navMaps.size > 64) this.navMaps.delete(this.navMaps.keys().next().value);
    return map;
  }

  updateDrones(dt) {
    const h = this.level.heist;
    if (h.design.effect === 'cooling' && h.effectUntil >= this.elapsedTicks && !this.drones.length) return;
    super.updateDrones(dt);
  }
}

export function createMission(seed, tier, tactical) {
  return tactical ? new HeistSimulation(seed, tier) : new Simulation(seed, tier);
}

// Backup follows fixed facility reports using actual walking distance.
// The building PA carries it, so a radio outage never cancels the alarm.
function sendBackup(sim, targets) {
  const available = sim.level.guards.filter(g => g.mode !== CHASE && !isRadioed(g.mode, g.stimulus));
  for (const point of targets) {
    if (!available.length) break;
    const distance = sim.navigationMap(worldToTile(point));
    const steps = (g) => {
      const [x, y] = worldToTile(g.position);
      return distance[y * sim.width + x];
    };
    available.sort((a, b) => steps(a) - steps(b) || a.guardId - b.guardId);
    const g = available.shift();
    dispatch(sim, g, g.guardId, point);
    g.modeSeconds = Math.min(28, Math.max(10, steps(g) * 0.48 + 2));
  }
}

function updateHeist(sim) {
  const { heist: h, terminals, cameras } = sim.level;
  const tick = sim.elapsedTicks;
  if (!h.effectAt) {
    const key = h.keys.find(t => t.completed && t.system);
    if (key) {
      h.effectAt = key.position;
      h.effectUntil = tick + 12 * SIM_HZ;
      if (key.system === 'signal' || key.system === 'power') {
        for (const c of cameras) if (key.system === 'signal' || c.cameraId >= 2) {
          c.disabledFor = 12;
          c.detected = false;
          c.awareness = 0;
        }
      }
      sim.emit('system_offline', key.position);
    }
  }
  if (h.alarmTick === null && h.keys.every(t => t.completed)) {
    h.alarmTick = tick;
    h.beforeAlarm = sim.detections;
    const grace = sim.detections === 0 ? 6 : sim.detections <= 2 ? 3 : 0;
    h.responseTick = tick + grace * SIM_HZ;
    terminals.push(h.vault);
    sim.emit('vault_open', sim.player, grace);
  }
  if (!h.dispatched && h.responseTick !== null && tick >= h.responseTick) {
    h.dispatched = true;
    sendBackup(sim, sim.tier >= 4 ? [h.vault.position, h.intercept] : [h.vault.position]);
    sim.emit('backup', sim.player);
  }
  if (sim.lockdown && !h.lockdownSent) {
    h.lockdownSent = true;
    sendBackup(sim, [h.alarmTick === null ? h.vault.position : h.intercept]);
  }
  if (sim.quotaMet && h.escapeTick === null) {
    h.escapeTick = tick;
    sim.emit('escape', sim.player);
  }
}

function bursting(sim, g) {
  return g.burstAt > 0 && sim.elapsedTicks >= g.burstAt && sim.elapsedTicks < g.burstAt + BURST_TICKS;
}

function burstPace(sim, g, seen, pace) {
  const tick = sim.elapsedTicks;
  if (!seen || !BURST_PACE[sim.tier]) {
    g.burstAt = 0;
    return pace;
  }
  if (tick >= (g.nextBurst || 0) && Math.hypot(g.position[0] - sim.player[0], g.position[1] - sim.player[1]) <= BURST_RANGE) {
    g.burstAt = tick + BURST_WARNING;
    g.nextBurst = g.burstAt + BURST_TICKS + BURST_RECOVERY;
    sim.emit('pursuit', g.position, g.guardId);
  }
  if (!bursting(sim, g)) return pace;
  return BURST_PACE[sim.tier] / GUARD_CHASE_SPEED_RATIOS[g.grade];
}

// Guards who may answer one report. Deeper sectors commit another once the
// trace runs hot, and everyone left keeps a territory.
function responderCap(sim, spec) {
  return spec.responders + (sim.tier >= 5 && sim.trace >= 50 ? 1 : 0);
}

// An interceptor does not run to where the runner was seen. From that fixed
// report it heads for the stretch leading to whatever is still worth guarding.
function cutOff(sim, g) {
  const open = sim.quotaMet ? [sim.level.extraction] : sim.level.terminals.filter((t) => !t.completed).map((t) => t.position);
  const [x, y] = worldToTile(g.lastKnown);
  let i = y * sim.width + x, map = null;
  for (const goal of open) {
    const m = sim.navigationMap(worldToTile(goal));
    if (m[i] >= 0 && (!map || m[i] < map[i])) map = m;
  }
  if (!map) return;
  for (let n = 0; n < CUTOFF_TILES && map[i] > 0; n++) {
    i = [1, -1, sim.width, -sim.width].map((d) => i + d).find((j) => map[j] === map[i] - 1);
  }
  g.lastKnown = new Float32Array(tileCenter(i % sim.width, Math.floor(i / sim.width)));
  const [u, v] = worldToTile(g.position);
  g.modeSeconds = Math.min(12, Math.max(g.modeSeconds, sim.navigationMap(worldToTile(g.lastKnown))[v * sim.width + u] * 0.42 + 1.5));
}

const { PATROL, INVESTIGATE, SEARCH, CHASE, RETURN } = GUARD_MODE;
const DT = 1 / SIM_HZ;
const CAMERA_NOTICE_FREEZE = 0.35;
const DISPATCH_RADIUS = 440;
const GUARD_SPACING = 22;
const SPACING_STEP = 2.0;
// Core walking paces (px/s) before the grade multiplier.
const PATROL_SPEED = 54.0;
const SEARCH_SPEED = 69.0;
// Share of the core chase pace (always below the runner's walk) at the start
// of a pursuit, and once a chaser tires between 2 s and 6 s into it. Early
// sectors forgive a sighting. Core guards keep coming until sight is broken.
const CHASE_PACE = [0, 0.9, 0.9, 0.92, 0.95, 0.98, 1.0];
const TIRED_PACE = [0, 0.54, 0.58, 0.68, 0.8, 0.92, 1.0];
const FATIGUE_START = 2.0;
const FATIGUE_END = 6.0;
// Burst speed over the runner's walk, by sector. Zero never bursts.
const BURST_PACE = [0, 0, 0, 1.08, 1.16, 1.22, 1.26];
const BURST_RANGE = 145;
const BURST_WARNING = 27; // ticks
const BURST_TICKS = 84;
const BURST_RECOVERY = 270;
// Once the building alarm sounds, guards answering it run and patrols quicken.
const ALARM_HUSTLE = 1.4;
const ALARM_PATROL = 1.3;
// A guard in full burst tackles in less than half the usual windup.
const TACKLE_RANGE = 22;
const TACKLE_RATE = 1.6;
const DASH_NOISE = [0, 1, 1, 1.1, 1.3, 1.5, 1.7];
// How far ahead of a reported runner an interceptor sets up, in tiles.
const CUTOFF_TILES = 9;
// A pulse dazzles guards within its radius for this long; a chaser it breaks
// searches for the core pulse time.
const GUARD_DAZZLE_SECONDS = 1.5;
const PULSE_SEARCH_SECONDS = 2.5;
// A chaser that reaches the last sighting without seeing the runner turns on
// the spot like a core search (radius px, turn rad/s).
const LOST_RADIUS = 18;
const LOST_TURN_SPEED = 1.45;
const ease = (u) => u * u * (3 - 2 * u);
const wrapAngle = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

// Camera sweep position in [-1, 1] after t seconds: ease across, hold, ease back, hold.
export function cameraSweepOffset(t, move, hold) {
  const period = 2 * (move + hold);
  let u = t - period * Math.floor(t / period);
  if (u < move) return -1 + 2 * ease(u / move);
  u -= move;
  if (u < hold) return 1;
  u -= hold;
  if (u < move) return 1 - 2 * ease(u / move);
  return -1;
}

// Whether any angle of the camera's full sweep can see `point`.
export function cameraSweepCovers(level, blocked, camera, point) {
  const center = camera.sweepCenter ?? camera.baseAngle;
  const range = camera.sweepRange ?? camera.sweep;
  return cameraCanSweepPosition(level.grid, blocked, camera.position, center, point, range);
}

// ------------------------------------------------------------------- runtime
function tacticalState(sim) {
  const level = sim.level;
  let state = sim._tac;
  if (state && state.level === level) return state;
  const cams = level.cameras.length;
  const n = level.guards.length;
  state = {
    level,
    spec: SECTORS[level.tier],
    camAw: new Float64Array(cams),
    camDet: new Uint8Array(cams),
    camT: Float64Array.from(level.cameras, (c) => c.sweepPhase || 0),
    camFreeze: new Float64Array(cams),
    camNoticed: new Uint8Array(cams),
    mode: new Int8Array(n),
    modeSeconds: new Float64Array(n),
    lastX: new Float64Array(n),
    lastY: new Float64Array(n),
    pause: new Float64Array(n),
    index: new Int16Array(n),
    awareness: new Float64Array(n),
    facing: new Float64Array(n),
    x: new Float64Array(n),
    y: new Float64Array(n),
    stimulus: new Array(n).fill('patrol'),
    dwell: new Float64Array(n),
    lookFrom: new Float64Array(n),
    lookTo: new Float64Array(n),
    chaseTime: new Float64Array(n),
    fresh: [],
    pulses: sim.pulsesUsed,
    dazzle: new Float64Array(n),
  };
  sim._tac = state;
  return state;
}

// Snapshot sensor state right before the core tick and steer every camera.
export function beforeTacticalTick(sim) {
  if (!sim.level.tactical) return;
  const state = tacticalState(sim);
  const h = sim.level.heist;
  const cams = sim.level.cameras;
  if (h.effectUntil > sim.elapsedTicks && ['security', 'jam'].includes(h.design.effect)) {
    for (const g of sim.level.guards) {
      if (h.design.effect === 'security' || Math.hypot(g.position[0] - h.effectAt[0], g.position[1] - h.effectAt[1]) < 480) {
        g.radioJammedFor = Math.max(g.radioJammedFor, 2 * DT);
      }
    }
  }
  for (let i = 0; i < cams.length; i++) {
    const cam = cams[i];
    state.camAw[i] = cam.awareness;
    state.camDet[i] = cam.detected ? 1 : 0;
    if (cam.sweepRange === undefined || cam.disabledFor > 0) continue;
    if (state.camFreeze[i] > 0) state.camFreeze[i] = Math.max(0, state.camFreeze[i] - DT);
    else state.camT[i] += DT;
    cam.baseAngle = cam.sweepCenter + cam.sweepRange * cameraSweepOffset(state.camT[i], cam.sweepMove, cam.sweepHold);
  }
  const guards = sim.level.guards;
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    state.mode[i] = g.mode;
    state.modeSeconds[i] = g.modeSeconds;
    state.lastX[i] = g.lastKnown[0];
    state.lastY[i] = g.lastKnown[1];
    state.pause[i] = g.patrolPauseSeconds;
    state.index[i] = g.patrolIndex;
    state.awareness[i] = g.awareness;
    state.facing[i] = g.facing;
    state.x[i] = g.position[0];
    state.y[i] = g.position[1];
    state.stimulus[i] = g.stimulus;
  }
}

const isRadioed = (mode, stimulus) => mode === INVESTIGATE && stimulus === 'radio';

// Walk `g` one step toward `target` (walls respected), facing the step.
function stepToward(sim, g, target, speed) {
  const next = sim.nextPathPoint(g.position, target);
  let dx = next[0] - g.position[0];
  let dy = next[1] - g.position[1];
  const d = Math.hypot(dx, dy);
  if (d < 0.5 || speed <= 0) {
    g.velocity[0] = 0;
    g.velocity[1] = 0;
    return;
  }
  dx /= d;
  dy /= d;
  const move = Math.min(d, speed * DT);
  sim.moveMobile(g.position, dx * move, dy * move, 7);
  g.facing = Math.atan2(dy, dx);
  g.velocity[0] = dx * speed;
  g.velocity[1] = dy * speed;
}

// Undo a radio call this tick: the guard keeps doing what it was doing (its
// route, or its own search) instead of joining the incident.
function holdPost(sim, state, g, i) {
  g.mode = state.mode[i];
  g.modeSeconds = state.modeSeconds[i];
  g.lastKnown = new Float32Array([state.lastX[i], state.lastY[i]]);
  g.patrolPauseSeconds = state.pause[i];
  g.patrolIndex = state.index[i];
  g.stimulus = state.stimulus[i];
  g.facing = state.facing[i];
  g.position[0] = state.x[i];
  g.position[1] = state.y[i];
  g.velocity = new Float32Array(2);
  const pace = GUARD_GRADE_SPEED_MULTIPLIERS[g.grade];
  if (g.mode === PATROL || g.mode === RETURN) {
    if (g.patrolPauseSeconds > 0) {
      g.patrolPauseSeconds = Math.max(0, g.patrolPauseSeconds - DT);
      if (g.patrolPauseSeconds <= 0) g.patrolIndex = (g.patrolIndex + 1) % g.patrol.length;
      return;
    }
    const target = g.patrol[g.patrolIndex];
    if (Math.hypot(target[0] - g.position[0], target[1] - g.position[1]) < 14) {
      g.patrolPauseSeconds = GUARD_PATROL_DWELL_SECONDS[g.grade];
      return;
    }
    stepToward(sim, g, target, PATROL_SPEED * pace);
    return;
  }
  if (g.mode === CHASE) return;
  g.modeSeconds -= DT;
  if (g.modeSeconds <= 0) {
    g.mode = RETURN;
    g.stimulus = 'patrol';
    return;
  }
  if (g.mode === INVESTIGATE || g.mode === SEARCH) stepToward(sim, g, g.lastKnown, SEARCH_SPEED * pace);
}

function dispatch(sim, g, index, point) {
  g.mode = INVESTIGATE;
  g.modeSeconds = 3.0 * GUARD_SEARCH_DURATION_MULTIPLIERS[g.grade];
  g.lastKnown = new Float32Array([point[0], point[1]]);
  g.patrolPauseSeconds = 0.0;
  g.stimulus = 'radio';
  sim.emit('radio', g.position, index);
}

// Chase speed relative to the core pace.
export function chasePace(seconds, tier) {
  const k = Math.min(1, Math.max(0, (seconds - FATIGUE_START) / (FATIGUE_END - FATIGUE_START)));
  return CHASE_PACE[tier] + (TIRED_PACE[tier] - CHASE_PACE[tier]) * k;
}

// Tactical rules pass, applied identically for Watch AI, Play and ghost runs.
// `dt` is the fixed core step; the rules here run once per core tick.
export function stepTacticalSecurity(sim, dt = DT) {
  const state = sim._tac;
  if (!sim.level.tactical || !state || state.level !== sim.level || sim.terminated || sim.truncated) return;
  const spec = state.spec;
  const guards = sim.level.guards;
  const cams = sim.level.cameras;

  // 0. A pulse dazzles the guards around the runner for a moment: a chase it
  //    breaks stays broken, and a dazzled guard neither builds awareness nor
  //    updates where it last saw the runner.
  const pulsed = sim.pulsesUsed !== state.pulses;
  state.pulses = sim.pulsesUsed;
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    if (pulsed && Math.hypot(g.position[0] - sim.player[0], g.position[1] - sim.player[1]) <= PULSE_RADIUS) {
      state.dazzle[i] = GUARD_DAZZLE_SECONDS;
      g.attackWindup = 0;
      if (g.mode === CHASE) {
        g.mode = SEARCH;
        g.modeSeconds = PULSE_SEARCH_SECONDS;
      }
    } else if (state.dazzle[i] > 0) {
      state.dazzle[i] = Math.max(0, state.dazzle[i] - DT);
      g.lastKnown = new Float32Array([state.lastX[i], state.lastY[i]]);
    } else {
      continue;
    }
    g.awareness = 0;
  }

  // 1. Pursuit coordination: cap the guards answering one incident. Guards
  //    radioed past the cap keep to their own route or search.
  let responders = 0;
  const cap = responderCap(sim, spec);
  const fresh = state.fresh;
  fresh.length = 0;
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    const radioed = isRadioed(g.mode, g.stimulus);
    if (radioed && !isRadioed(state.mode[i], state.stimulus[i])) {
      fresh.push(i);
    } else if (g.mode === CHASE || radioed) {
      responders += 1;
      // A radio report is a fixed point: only the guard's own eyes update it.
      if (radioed && g.awareness <= state.awareness[i] && (g.lastKnown[0] !== state.lastX[i] || g.lastKnown[1] !== state.lastY[i])) {
        g.lastKnown = new Float32Array([state.lastX[i], state.lastY[i]]);
      }
    }
  }
  if (fresh.length > 1) {
    const reach = (i) => Math.hypot(guards[i].position[0] - guards[i].lastKnown[0], guards[i].position[1] - guards[i].lastKnown[1]);
    fresh.sort((a, b) => reach(a) - reach(b) || a - b);
  }
  for (const i of fresh) {
    if (responders < cap) {
      responders += 1;
      if (guards[i].grade === 1 && sim.tier >= 4) cutOff(sim, guards[i]);
      sim.emit('radio', guards[i].position, i);
    } else {
      holdPost(sim, state, guards[i], i);
    }
  }

  // 2. Cameras: a brief freeze when they start noticing; a lock alarms and
  //    sends the nearest free guard to the reported point.
  for (let i = 0; i < cams.length; i++) {
    const cam = cams[i];
    if (cam.disabledFor > 0) {
      state.camNoticed[i] = 0;
      continue;
    }
    if (cam.awareness > state.camAw[i]) {
      if (!state.camNoticed[i]) {
        state.camNoticed[i] = 1;
        state.camFreeze[i] = CAMERA_NOTICE_FREEZE;
      }
    } else if (cam.awareness <= 0) {
      state.camNoticed[i] = 0;
    }
    if (!cam.detected || state.camDet[i]) continue;
    sim.emit('detected', cam.position, 1.0);
    if (sim.level.heist.design.effect === 'security' && sim.level.heist.effectUntil >= sim.elapsedTicks) continue;
    let sends = Math.min(spec.cameraDispatch, cap - responders);
    while (sends > 0) {
      let best = -1;
      let bestDistance = DISPATCH_RADIUS;
      for (let j = 0; j < guards.length; j++) {
        const g = guards[j];
        if (g.mode === CHASE || g.radioJammedFor > 0 || isRadioed(g.mode, g.stimulus)) continue;
        const d = Math.hypot(g.position[0] - sim.player[0], g.position[1] - sim.player[1]);
        if (d < bestDistance) {
          best = j;
          bestDistance = d;
        }
      }
      if (best < 0) break;
      dispatch(sim, guards[best], best, sim.player);
      responders += 1;
      sends -= 1;
    }
  }

  // 3. Chases: no tracking through walls (out of sight, a chaser runs to
  //    where it last saw the runner) and a telegraphed burst at close range.
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    if (g.mode !== CHASE) {
      g.burstAt = 0;
      state.chaseTime[i] = 0;
      if (sim.level.heist.alarmTick !== null) {
        const extra = (isRadioed(g.mode, g.stimulus) ? ALARM_HUSTLE : ALARM_PATROL) - 1;
        sim.moveMobile(g.position, (g.position[0] - state.x[i]) * extra, (g.position[1] - state.y[i]) * extra, 7);
      }
      continue;
    }
    state.chaseTime[i] += DT;
    const reach = Math.hypot(g.position[0] - sim.player[0], g.position[1] - sim.player[1]);
    if (g.attackWindup > 0 && reach <= TACKLE_RANGE && bursting(sim, g)) g.attackWindup += TACKLE_RATE * DT;
    const seen = g.awareness > state.awareness[i] || (g.awareness >= 1 && state.awareness[i] >= 1);
    const pace = burstPace(sim, g, seen, chasePace(state.chaseTime[i], sim.tier));
    if (!seen && state.mode[i] === CHASE) {
      g.position[0] = state.x[i];
      g.position[1] = state.y[i];
      // At the spot and still no runner: look around until the chase lapses.
      if (Math.hypot(g.lastKnown[0] - g.position[0], g.lastKnown[1] - g.position[1]) < LOST_RADIUS) {
        g.facing = state.facing[i] + (i % 2 === 0 ? LOST_TURN_SPEED : -LOST_TURN_SPEED) * DT;
        g.velocity = new Float32Array(2);
        continue;
      }
      stepToward(sim, g, g.lastKnown, PLAYER_SPEED * GUARD_CHASE_SPEED_RATIOS[g.grade] * pace);
      continue;
    }
    const dx = g.position[0] - state.x[i];
    const dy = g.position[1] - state.y[i];
    if (dx * dx + dy * dy < 1e-6) continue;
    g.position[0] = state.x[i];
    g.position[1] = state.y[i];
    sim.moveMobile(g.position, dx * pace, dy * pace, 7);
    g.velocity[0] *= pace;
    g.velocity[1] *= pace;
  }

  updateHeist(sim);

  // 4. Patrol dwells: glance left and right, then turn toward the next leg.
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    if ((g.mode !== PATROL && g.mode !== RETURN) || g.patrolPauseSeconds <= 0) continue;
    if (state.pause[i] <= 0) {
      const index = g.patrolIndex;
      g.patrolPauseSeconds = Math.max(g.patrolDwell ? g.patrolDwell[index] : g.patrolPauseSeconds, DT * 0.5);
      state.dwell[i] = g.patrolPauseSeconds;
      state.lookFrom[i] = state.facing[i];
      const step = sim.nextPathPoint(g.position, g.patrol[(index + 1) % g.patrol.length]);
      const dx = step[0] - g.position[0];
      const dy = step[1] - g.position[1];
      state.lookTo[i] = dx * dx + dy * dy > 1 ? Math.atan2(dy, dx) : state.lookFrom[i];
      if (g.mode === RETURN) {
        g.mode = PATROL;
        g.stimulus = 'patrol';
      }
    }
    const total = state.dwell[i];
    if (total < 0.2) continue;
    const u = Math.min(1, Math.max(0, 1 - g.patrolPauseSeconds / total));
    const side = (i + g.patrolIndex) % 2 === 0 ? 1 : -1;
    g.facing = state.lookFrom[i] + wrapAngle(state.lookTo[i] - state.lookFrom[i]) * ease(u)
      + side * (g.lookAmp ?? 0.8) * Math.sin(TAU * u);
  }

  // 5. Separation: guards never overlap, and walls still hold.
  for (let i = 0; i < guards.length; i++) {
    const a = guards[i].position;
    for (let j = i + 1; j < guards.length; j++) {
      const b = guards[j].position;
      let dx = b[0] - a[0];
      let dy = b[1] - a[1];
      const d = Math.hypot(dx, dy);
      if (d >= GUARD_SPACING) continue;
      if (d < 1e-3) {
        const angle = i * 2.399 + j;
        dx = Math.cos(angle);
        dy = Math.sin(angle);
      } else {
        dx /= d;
        dy /= d;
      }
      const push = Math.min(SPACING_STEP, (GUARD_SPACING - d) * 0.5);
      sim.moveMobile(a, -dx * push, -dy * push, 7);
      sim.moveMobile(b, dx * push, dy * push, 7);
    }
  }
}
