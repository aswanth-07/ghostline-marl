import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { GUARD_MODE } from '../src/core/config.js';
import { tileCenter } from '../src/core/generation.js';
import { Simulation } from '../src/core/simulation.js';
import { PolicyNetwork } from '../src/core/policy.js';
import { packPolicy } from '../tools/onnx.mjs';
import { MAPS } from '../src/game/maps.js';
import { ALARM, ALARM_NAMES, SecurityMonitor } from '../src/game/security.js';
import { Session } from '../src/game/session.js';
import { beforeTacticalTick, generateTacticalLevel, stepTacticalSecurity } from '../src/game/tactical.js';
import { canonicalState } from './canonical.js';
import { REPO, sha256 } from './helpers.js';

const { CHASE } = GUARD_MODE;
const DT = 1 / 60;
const IDLE = { move: 0, dash: false, pulse: false };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function tacticalSim(map) {
  const sim = new Simulation(map.seed, map.tier);
  sim.reset(map.seed, map.tier, generateTacticalLevel(map.seed, map.tier));
  return sim;
}

// Advance one tick the way Session does and let the monitor watch it.
function step(sim, monitor, action = IDLE) {
  beforeTacticalTick(sim);
  sim.advance(action, 1);
  stepTacticalSecurity(sim, DT);
  const events = sim.popEvents();
  monitor.observe(sim, events);
  return events;
}

function openPoint(sim, near, accept) {
  let best = null;
  for (let y = 1; y < sim.height - 1; y++) {
    for (let x = 1; x < sim.width - 1; x++) {
      const p = tileCenter(x, y);
      if (!sim.canOccupy(p[0], p[1], 9, true) || !accept(p)) continue;
      if (!best || dist(p, near) < dist(best, near)) best = p;
    }
  }
  return best;
}

// The runner a short way in front of guard 0, in clear view, while the guard
// stands at its post.
function guardScene(map = MAPS[2]) {
  const sim = tacticalSim(map);
  const guard = sim.level.guards[0];
  guard.patrolPauseSeconds = 3;
  beforeTacticalTick(sim);
  sim.advance(IDLE, 1);
  stepTacticalSecurity(sim, DT);
  sim.popEvents();
  const spot = openPoint(sim, guard.position, (p) => {
    const d = dist(p, guard.position);
    const a = Math.atan2(p[1] - guard.position[1], p[0] - guard.position[0]);
    return d > 50 && d < 90 && Math.cos(a - guard.facing) > 0.97 && sim.lineOfSight(guard.position[0], guard.position[1], p[0], p[1]);
  });
  assert.ok(spot, 'an open spot in front of the guard');
  sim.player[0] = spot[0];
  sim.player[1] = spot[1];
  return { sim, guard, monitor: new SecurityMonitor(sim) };
}

test('alarm constants follow the shared contract', () => {
  assert.deepEqual({ ...ALARM }, { CALM: 0, CAUTION: 1, ALERT: 2, LOCKDOWN: 3 });
  assert.ok(Object.isFrozen(ALARM));
  assert.deepEqual(ALARM_NAMES, ['CALM', 'CAUTION', 'ALERT', 'LOCKDOWN']);
  const session = new Session({ seed: MAPS[2].seed, tier: MAPS[2].tier, controller: 'human', agent: null });
  assert.ok(session.security instanceof SecurityMonitor, 'v1 sessions carry the monitor');
  const tactical = new Session({ seed: MAPS[2].seed, tier: MAPS[2].tier, controller: 'human', agent: null, tactical: true });
  assert.ok(tactical.security instanceof SecurityMonitor, 'Tactical sessions carry the monitor');
  assert.deepEqual(Object.keys(tactical.security.status).sort(), [
    'cameraLocks', 'exposure', 'lastSeenSeconds', 'phase', 'phaseSeconds', 'pursuers', 'searchers', 'threats',
  ]);
  assert.equal(tactical.security.status.phase, ALARM.CALM);
  assert.equal(tactical.security.status.lastSeenSeconds, null);
});

test('a sighting escalates CALM to CAUTION to ALERT with guard barks and phase events', () => {
  const { sim, guard, monitor } = guardScene();
  const kinds = [];
  const phases = [];
  let threat = null;
  for (let t = 0; t < 90 && guard.mode !== CHASE; t++) {
    for (const e of step(sim, monitor)) {
      kinds.push(e.kind);
      assert.deepEqual(Object.keys(e).sort(), ['kind', 'value', 'x', 'y']);
      if (e.kind === 'alarm_phase') phases.push(e.value);
      if (e.kind === 'guard_suspicious' || e.kind === 'guard_alerted') {
        assert.equal(e.value, 0, 'guard events carry the guard index');
        assert.ok(dist([e.x, e.y], guard.position) < 4, 'guard events sit on the guard');
      }
    }
    threat ||= monitor.status.threats.find((x) => x.kind === 'guard' && x.index === 0);
  }
  assert.equal(guard.mode, CHASE);
  assert.ok(kinds.indexOf('guard_suspicious') >= 0 && kinds.indexOf('guard_suspicious') < kinds.indexOf('guard_alerted'));
  assert.deepEqual(phases, [ALARM.CAUTION, ALARM.ALERT]);
  const s = monitor.status;
  assert.equal(s.phase, ALARM.ALERT);
  assert.equal(s.pursuers, 1);
  assert.equal(s.exposure, 1);
  assert.equal(s.lastSeenSeconds, sim.elapsedSeconds);
  assert.ok(threat && s.threats.includes(threat), 'threat entries are reused objects');
  assert.equal(threat.mode, CHASE);
  assert.equal(threat.awareness, 1);
});

test('the alarm steps down after a short hold and LOCKDOWN latches with the simulation', () => {
  const { sim, guard, monitor } = guardScene();
  for (let t = 0; t < 90 && guard.mode !== CHASE; t++) step(sim, monitor);
  const events = step(sim, monitor, { move: 0, dash: false, pulse: true });
  assert.ok(events.some((e) => e.kind === 'guard_searching' && e.value === 0), 'the pulse turns the chase into a search');
  assert.equal(monitor.status.phase, ALARM.ALERT, 'the phase holds instead of flickering');
  let dropped = null;
  for (let t = 1; t < 60 && dropped === null; t++) {
    if (step(sim, monitor).some((e) => e.kind === 'alarm_phase')) dropped = t;
  }
  assert.ok(dropped >= 30 && dropped <= 40, `ALERT holds about 0.6 s before stepping down (${dropped} ticks)`);
  assert.equal(monitor.status.phase, ALARM.CAUTION);
  assert.equal(monitor.status.searchers, 1);
  assert.ok(monitor.status.phaseSeconds < 0.1);

  sim.trace = 100;
  sim.traceFloor = 100;
  const lock = step(sim, monitor);
  assert.ok(lock.some((e) => e.kind === 'alarm_phase' && e.value === ALARM.LOCKDOWN));
  assert.equal(sim.lockdown, true);
  for (let t = 0; t < 120; t++) step(sim, monitor);
  assert.equal(monitor.status.phase, ALARM.LOCKDOWN, 'lockdown stays for the rest of the mission');
  assert.ok(monitor.status.phaseSeconds > 1.9);
});

test('cameras report noticing, lock and going offline', () => {
  const map = MAPS[5];
  const probe = tacticalSim(map);
  let scene = null;
  for (const cam of probe.level.cameras) {
    const spot = openPoint(probe, cam.position, (p) => {
      const d = dist(p, cam.position);
      if (d < 48 || d > 130) return false;
      const a = Math.atan2(p[1] - cam.position[1], p[0] - cam.position[0]);
      return Math.cos(a - cam.angle) > 0.95 && probe.lineOfSight(cam.position[0], cam.position[1], p[0], p[1]);
    });
    if (spot) {
      scene = { index: cam.cameraId, spot };
      break;
    }
  }
  assert.ok(scene, 'a camera with an open view');
  const sim = tacticalSim(map);
  const monitor = new SecurityMonitor(sim);
  sim.player[0] = scene.spot[0];
  sim.player[1] = scene.spot[1];
  const seen = [];
  for (let t = 0; t < 60 && !sim.level.cameras[scene.index].detected; t++) {
    for (const e of step(sim, monitor)) if (e.kind.startsWith('camera_')) seen.push(e);
  }
  assert.deepEqual(seen.map((e) => e.kind), ['camera_noticing', 'camera_lock']);
  assert.ok(seen.every((e) => e.value === scene.index));
  assert.equal(monitor.status.cameraLocks, 1);
  assert.equal(monitor.status.phase, ALARM.ALERT);
  assert.ok(monitor.status.threats.some((x) => x.kind === 'camera' && x.index === scene.index && x.mode === 1));
  const pulse = step(sim, monitor, { move: 0, dash: false, pulse: true });
  assert.ok(pulse.some((e) => e.kind === 'camera_offline' && e.value === scene.index));
  assert.equal(monitor.status.cameraLocks, 0);
  assert.ok(!monitor.status.threats.some((x) => x.kind === 'camera' && x.index === scene.index), 'offline cameras are not threats');
});

test('dash noise sends a guard to investigate', () => {
  const { sim, guard, monitor } = guardScene();
  guard.facing += Math.PI;
  const dash = { move: 3, dash: true, pulse: false };
  const events = step(sim, monitor, dash);
  assert.ok(events.some((e) => e.kind === 'guard_investigating' && e.value === 0));
  assert.equal(monitor.status.searchers >= 1, true);
  assert.equal(monitor.status.phase, ALARM.CAUTION);
});

// Read-only proxy: any write through it throws.
function frozenView(target, seen = new WeakMap()) {
  if (target === null || typeof target !== 'object') return target;
  if (seen.has(target)) return seen.get(target);
  const proxy = new Proxy(target, {
    get(obj, key) {
      const value = Reflect.get(obj, key, obj);
      return typeof value === 'function' ? value : frozenView(value, seen);
    },
    set(obj, key) {
      throw new Error(`monitor wrote ${String(key)}`);
    },
    defineProperty(obj, key) {
      throw new Error(`monitor defined ${String(key)}`);
    },
    deleteProperty(obj, key) {
      throw new Error(`monitor deleted ${String(key)}`);
    },
  });
  seen.set(target, proxy);
  return proxy;
}

const { blob, manifest } = packPolicy(join(REPO, 'models', 'ghostline-policy.onnx'));

function inPageAgent() {
  const network = new PolicyNetwork(blob.buffer.slice(0), manifest);
  return {
    state: 'ready',
    reset: () => network.reset(),
    decideSync(observation) {
      return { action: network.step(observation), value: network.value, ms: 0 };
    },
    decide: () => Promise.reject(new Error('unused')),
  };
}

function policyRun(map, { tactical = false, monitored = true, readOnly = false } = {}) {
  const session = new Session({ seed: map.seed, tier: map.tier, controller: 'agent', agent: inPageAgent(), mapId: map.id, tactical });
  if (!monitored) session.security = { status: session.security.status, observe() {} };
  if (readOnly) {
    const view = frozenView(session.sim);
    const monitor = new SecurityMonitor(view);
    session.security = { status: monitor.status, observe: (sim, events) => monitor.observe(view, events) };
  }
  const actions = [];
  const accept = session.accept.bind(session);
  session.accept = (result) => {
    actions.push(result.action);
    accept(result);
  };
  const digests = [];
  const kinds = new Set();
  session.onEvents((events) => {
    for (const e of events) kinds.add(e.kind);
    if (session.sim.elapsedTicks % 30 === 0) digests.push(sha256(canonicalState(session.sim)));
  });
  for (let i = 0; !session.done && i < 100000; i++) session.update(DT, null);
  return { actions, digests, kinds, result: session.result };
}

test('the monitor never changes a v1 run: identical actions and state digests with and without it', () => {
  const map = MAPS[2];
  const probe = frozenView(new Simulation(map.seed, map.tier));
  assert.throws(() => { probe.trace = 1; }, /monitor wrote/);
  assert.throws(() => { probe.level.guards[0].position[0] = 1; }, /monitor wrote/);
  const watched = policyRun(map, { readOnly: true });
  const bare = policyRun(map, { monitored: false });
  assert.deepEqual(watched.actions, bare.actions);
  assert.deepEqual(watched.digests, bare.digests);
  assert.ok(Math.abs(watched.result.durationSeconds - map.record.seconds) < 0.05, 'v1 record unchanged');
  for (const kind of ['guard_alerted', 'alarm_phase']) assert.ok(watched.kinds.has(kind), `v1 runs still get ${kind}`);
  assert.ok(!bare.kinds.has('alarm_phase'));
});

test('the monitor is read-only in Tactical too', () => {
  const map = MAPS[3];
  const watched = policyRun(map, { tactical: true, readOnly: true });
  const bare = policyRun(map, { tactical: true, monitored: false });
  assert.deepEqual(watched.actions, bare.actions);
  assert.deepEqual(watched.digests, bare.digests);
  assert.equal(watched.result.success, true);
});
