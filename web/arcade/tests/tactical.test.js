import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { GUARD_CHASE_SPEED_RATIOS, GUARD_MODE, PLAYER_SPEED, PULSE_RADIUS, TIERS } from '../src/core/config.js';
import { LevelGenerator, blockedTiles, floodFill, tileCenter, worldToTile } from '../src/core/generation.js';
import { ObservationEncoder } from '../src/core/observation.js';
import { PolicyNetwork } from '../src/core/policy.js';
import { packPolicy } from '../tools/onnx.mjs';
import { MAPS } from '../src/game/maps.js';
import { Session } from '../src/game/session.js';
import {
  TACTICAL_SPECS, cameraSweepCovers, cameraSweepOffset, chasePace, createMission, generateTacticalLevel,
} from '../src/game/tactical.js';
import { canonicalState } from './canonical.js';
import { REPO, sha256 } from './helpers.js';

const { SEARCH, CHASE, INVESTIGATE } = GUARD_MODE;
const IDLE = { move: 0, dash: false, pulse: false };
const DT = 1 / 60;

const tacticalSim = (seed, tier) => createMission(seed, tier, true);

// One tick exactly as Session and the ghost worker run it; returns the events.
function tick(sim, action = IDLE) {
  sim.advance(action, 1);
  return sim.popEvents();
}

// Curated sectors plus a spread of fresh seeds on every level.
function* layouts(perTier) {
  for (const map of MAPS) yield { label: map.id, seed: map.seed, tier: map.tier };
  for (let tier = 1; tier <= 6; tier++) {
    for (let k = 0; k < perTier; k++) yield { label: `#${tier}/${k}`, seed: 5_000_000 + tier * 7_919 + k * 211, tier };
  }
}

// Open tile centres (player-sized) that satisfy `accept`, nearest first to `near`.
function openPoints(sim, near, accept) {
  const out = [];
  for (let y = 1; y < sim.height - 1; y++) {
    for (let x = 1; x < sim.width - 1; x++) {
      const p = tileCenter(x, y);
      if (sim.canOccupy(p[0], p[1], 9, true) && accept(p)) out.push(p);
    }
  }
  return out.sort((a, b) => Math.hypot(a[0] - near[0], a[1] - near[1]) - Math.hypot(b[0] - near[0], b[1] - near[1]));
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('tactical layouts are fair on every curated sector and on fresh seeds of every level', () => {
  const gen = new LevelGenerator();
  for (const { label, seed, tier } of layouts(30)) {
    const level = generateTacticalLevel(seed, tier);
    const spec = TACTICAL_SPECS[tier];
    const { keys, vault } = level.heist;

    assert.equal(level.quota, TIERS[tier].quota, `${label} keeps the contract quota`);
    assert.equal(keys.reduce((sum, t) => sum + t.value, vault.value), level.quota, `${label} exact-quota terminals`);
    assert.equal(keys.length, spec.keys, `${label} key count`);
    assert.ok(keys.length + 1 <= 5 && level.guards.length + level.cameras.length + Number(level.responseDrones) <= 12, `${label} fits the policy's slots`);
    assert.equal(level.guards.length, spec.guards, `${label} guard count`);
    assert.equal(level.cameras.length, spec.cameras, `${label} camera count`);

    const blocked = blockedTiles(level.props);
    const reachable = floodFill(level.grid, worldToTile(level.spawn), blocked);
    for (const cam of level.cameras) {
      assert.ok(cam.sweepRange > 0 && Number.isFinite(cam.sweepCenter), `${label} camera ${cam.cameraId} stores its sweep arc`);
      assert.equal(cameraSweepCovers(level, blocked, cam, level.spawn), false, `${label} camera ${cam.cameraId} sweeps spawn`);
      assert.equal(cameraSweepCovers(level, blocked, cam, level.extraction), false, `${label} camera ${cam.cameraId} sweeps extraction`);
    }
    for (const terminal of [...keys, vault]) {
      const safe = gen.terminalApproachTiles(level, terminal, false, blocked)
        .filter(([x, y]) => !level.cameras.some((cam) => cameraSweepCovers(level, blocked, cam, tileCenter(x, y))));
      assert.ok(safe.length >= 2, `${label} terminal ${terminal.terminalId} needs two approaches outside every sweep`);
    }
    const roomAt = ([x, y]) => level.roomOf[y * level.grid.width + x];
    const spawnRoom = roomAt(worldToTile(level.spawn));
    const exitRoom = roomAt(worldToTile(level.extraction));
    assert.ok(spawnRoom >= 0 && exitRoom >= 0 && spawnRoom !== exitRoom, `${label} starts and ends in named rooms`);
    for (const guard of level.guards) {
      const tiles = guard.patrol.map((p) => worldToTile(p));
      assert.ok(new Set(tiles.map(([x, y]) => `${x},${y}`)).size >= 3, `${label} guard ${guard.guardId} needs three waypoints`);
      for (const [x, y] of [...tiles, worldToTile(guard.position)]) {
        assert.ok(reachable.has(`${x},${y}`), `${label} guard ${guard.guardId} waypoint unreachable`);
        const room = roomAt([x, y]);
        assert.ok(room !== spawnRoom && room !== exitRoom, `${label} guard ${guard.guardId} posted in spawn or extraction`);
      }
    }
  }
});

test('patrol routes are distinct and guards start spread out', () => {
  for (const { label, seed, tier } of layouts(20)) {
    const { guards } = generateTacticalLevel(seed, tier);
    for (let i = 0; i < guards.length; i++) {
      for (let j = i + 1; j < guards.length; j++) {
        const a = new Set(guards[i].patrol.map((p) => `${p[0]},${p[1]}`));
        const shared = guards[j].patrol.filter((p) => a.has(`${p[0]},${p[1]}`)).length;
        assert.ok(shared < 2, `${label} guards ${i} and ${j} walk the same line`);
        assert.ok(dist(guards[i].position, guards[j].position) >= 64, `${label} guards ${i} and ${j} start bunched`);
      }
    }
  }
});

test('tactical levels run in the simulation and keep the observation finite', () => {
  for (const map of MAPS) {
    const sim = tacticalSim(map.seed, map.tier);
    const encoder = new ObservationEncoder(sim);
    encoder.reset();
    for (let t = 0; t < 30; t++) tick(sim, { move: 3, dash: false, pulse: false });
    const obs = encoder.observe();
    for (const arr of [obs.ego, obs.objective, obs.local_grid, obs.targets, obs.entities, obs.rays]) {
      for (let i = 0; i < arr.length; i++) assert.ok(Number.isFinite(arr[i]), `${map.id} non-finite observation`);
    }
    assert.equal(sim.elapsedTicks, 30);
  }
});

test('cameras ease across their stored arc and hold at each end', () => {
  const move = 2.8;
  const hold = 1.1;
  assert.equal(cameraSweepOffset(0, move, hold), -1);
  assert.equal(cameraSweepOffset(move + hold * 0.5, move, hold), 1);
  assert.equal(cameraSweepOffset(2 * move + hold * 1.5, move, hold), -1);
  let last = cameraSweepOffset(0, move, hold);
  for (let t = DT; t < 2 * (move + hold) * 2; t += DT) {
    const now = cameraSweepOffset(t, move, hold);
    assert.ok(Math.abs(now - last) < 0.02, 'the sweep never jumps');
    last = now;
  }

  const map = MAPS[5];
  const sim = tacticalSim(map.seed, map.tier);
  const seen = sim.level.cameras.map(() => [Infinity, -Infinity]);
  for (let t = 0; t < 60 * 10; t++) {
    tick(sim);
    sim.level.cameras.forEach((cam, i) => {
      const offset = cam.angle - cam.sweepCenter;
      assert.ok(Math.abs(offset) <= cam.sweepRange + 1e-9, `camera ${i} left its arc`);
      seen[i][0] = Math.min(seen[i][0], offset);
      seen[i][1] = Math.max(seen[i][1], offset);
    });
  }
  sim.level.cameras.forEach((cam, i) => {
    assert.ok(seen[i][0] < -cam.sweepRange * 0.98 && seen[i][1] > cam.sweepRange * 0.98, `camera ${i} reaches both ends`);
  });
});

test('a camera lock alarms without a trace spike and sends one free guard to the reported point', () => {
  let checked = 0;
  for (const map of MAPS.slice(3)) {
    const sim = tacticalSim(map.seed, map.tier);
    const spec = TACTICAL_SPECS[map.tier];
    for (const cam of sim.level.cameras) {
      const spot = openPoints(sim, cam.position, (p) => {
        const d = dist(p, cam.position);
        if (d < 48 || d > 150) return false;
        const a = Math.atan2(p[1] - cam.position[1], p[0] - cam.position[0]);
        return Math.cos(a - cam.angle) > 0.95 && sim.lineOfSight(cam.position[0], cam.position[1], p[0], p[1]);
      })[0];
      if (!spot) continue;
      const trial = tacticalSim(map.seed, map.tier);
      const camera = trial.level.cameras[cam.cameraId];
      trial.player[0] = spot[0];
      trial.player[1] = spot[1];
      let lockEvents = null;
      let traceAtLock = 0;
      for (let t = 0; t < 90 && !lockEvents; t++) {
        const events = tick(trial);
        if (camera.detected) {
          lockEvents = events;
          traceAtLock = trial.trace;
        }
      }
      assert.ok(lockEvents, `${map.id} camera ${cam.cameraId} locks onto a runner standing in its cone`);
      assert.ok(lockEvents.some((e) => e.kind === 'detected' && e.value === 1.0), 'camera lock raises the alarm');
      assert.ok(traceAtLock < 2, `no trace spike on lock (trace ${traceAtLock})`);
      const radios = lockEvents.filter((e) => e.kind === 'radio');
      assert.ok(radios.length <= spec.cameraDispatch, 'dispatch stays within the level cap');
      const free = trial.level.guards.some((g) => g.mode !== CHASE && dist(g.position, trial.player) < 440);
      if (free) assert.equal(radios.length, Math.min(spec.cameraDispatch, spec.responders), `${map.id} dispatches a nearby guard`);
      for (const r of radios) {
        const g = trial.level.guards[r.value];
        assert.equal(g.mode, INVESTIGATE);
        assert.equal(g.stimulus, 'radio');
        assert.ok(dist(g.lastKnown, trial.player) < 1, 'the dispatched guard heads for the reported point');
      }
      checked += 1;
    }
  }
  assert.ok(checked >= 3, 'enough cameras exercised');
});

test('guards never overlap and separation respects walls', () => {
  const map = MAPS[5];
  const sim = tacticalSim(map.seed, map.tier);
  const [a, b] = sim.level.guards;
  b.position[0] = a.position[0];
  b.position[1] = a.position[1];
  for (let t = 0; t < 60 * 20; t++) {
    tick(sim);
    const guards = sim.level.guards;
    for (const g of guards) assert.ok(sim.canOccupy(g.position[0], g.position[1], 7, true), 'a guard was pushed into a wall');
    if (t < 30) continue;
    for (let i = 0; i < guards.length; i++) {
      for (let j = i + 1; j < guards.length; j++) assert.ok(dist(guards[i].position, guards[j].position) >= 14, `guards ${i}/${j} overlap at tick ${t}`);
    }
  }
});

test('patrols keep moving and look around at their posts while the runner hides at spawn', () => {
  for (const map of MAPS) {
    const sim = tacticalSim(map.seed, map.tier);
    const visits = sim.level.guards.map(() => 0);
    const last = sim.level.guards.map((g) => g.patrolIndex);
    const facing = sim.level.guards.map(() => [Infinity, -Infinity]);
    for (let t = 0; t < 60 * 75; t++) {
      tick(sim);
      sim.level.guards.forEach((g, i) => {
        if (g.patrolIndex !== last[i]) {
          visits[i] += 1;
          last[i] = g.patrolIndex;
        }
        if (g.patrolPauseSeconds > 0) {
          facing[i][0] = Math.min(facing[i][0], g.facing);
          facing[i][1] = Math.max(facing[i][1], g.facing);
        }
      });
    }
    assert.equal(sim.detections, 0, `${map.id} spawn stays out of sight`);
    sim.level.guards.forEach((g, i) => {
      assert.ok(visits[i] >= g.patrol.length, `${map.id} guard ${i} completes its route`);
      assert.ok(facing[i][1] - facing[i][0] > 0.8, `${map.id} guard ${i} glances around while dwelling`);
    });
  }
});

test('steady pursuit stays below the runner walk, and only early sectors let it tire', () => {
  let pace = 0;
  let tired = 0;
  for (let tier = 1; tier <= 6; tier++) {
    assert.ok(PLAYER_SPEED * Math.max(...GUARD_CHASE_SPEED_RATIOS) * chasePace(0, tier) < PLAYER_SPEED, `level ${tier} walk outpaces a steady chase`);
    assert.ok(chasePace(6, tier) <= chasePace(2, tier));
    assert.ok(chasePace(0, tier) >= pace && chasePace(10, tier) >= tired, `level ${tier} never chases softer than the one before`);
    pace = chasePace(0, tier);
    tired = chasePace(10, tier);
  }
  assert.ok(chasePace(10, 1) < 0.6, 'the first sector forgives a sighting');
  assert.equal(chasePace(10, 6), chasePace(0, 6), 'Core guards do not tire');
});

// A runner standing on guard 0's way, with guard 1 out of sight range but
// inside guard 0's radio range: the level cap decides whether guard 1 answers.
function pursuitScene(map) {
  const sim = tacticalSim(map.seed, map.tier);
  const [source, other] = sim.level.guards;
  for (let t = 0; t < 600 && (source.patrolPauseSeconds > 0 || !source.velocity[0] && !source.velocity[1]); t++) tick(sim);
  const runner = openPoints(sim, source.position, (p) => {
    const d = dist(p, source.position);
    const a = Math.atan2(p[1] - source.position[1], p[0] - source.position[0]);
    return d > 40 && d < 70 && Math.cos(a - source.facing) > 0.9 && sim.lineOfSight(source.position[0], source.position[1], p[0], p[1]);
  })[0];
  const post = openPoints(sim, source.position, (p) => dist(p, runner) > 300 && dist(p, source.position) < 360)[0];
  assert.ok(runner && post, `${map.id} scene fits`);
  sim.player[0] = runner[0];
  sim.player[1] = runner[1];
  other.position[0] = post[0];
  other.position[1] = post[1];
  return { sim, source, other };
}

test('the pursuit cap keeps radioed guards on their route on levels 1-3', () => {
  const map = MAPS[2];
  assert.equal(TACTICAL_SPECS[map.tier].responders, 1);
  const { sim, source, other } = pursuitScene(map);
  let chased = false;
  const start = [other.position[0], other.position[1]];
  for (let t = 0; t < 120; t++) {
    const events = tick(sim);
    chased ||= source.mode === CHASE;
    assert.ok(!events.some((e) => e.kind === 'radio'), 'no backup is radioed past the cap');
    assert.ok(!(other.mode === INVESTIGATE && other.stimulus === 'radio'), 'the second guard holds its route');
  }
  assert.ok(chased, 'the source guard gave chase');
  assert.ok(dist(other.position, start) > 20, 'the held guard keeps walking its route');
});

test('above the cap, one backup guard answers a sighting on levels 4-6', () => {
  const map = MAPS[3];
  assert.equal(TACTICAL_SPECS[map.tier].responders, 2);
  const { sim, source, other } = pursuitScene(map);
  let radioed = 0;
  for (let t = 0; t < 120; t++) {
    const events = tick(sim);
    radioed += events.filter((e) => e.kind === 'radio').length;
    let responders = 0;
    for (const g of sim.level.guards) if (g.mode === CHASE || (g.mode === INVESTIGATE && g.stimulus === 'radio')) responders += 1;
    if (events.some((e) => e.kind === 'radio')) assert.ok(responders <= 2, 'radio never pushes the incident past the cap');
  }
  assert.equal(source.mode === CHASE || source.mode === SEARCH, true);
  assert.equal(radioed, 1, 'exactly one backup is radioed');
  assert.ok(other.mode === INVESTIGATE || other.mode === SEARCH || other.mode === CHASE, 'the backup answers');
});

test('a pulse breaks a chase and dazzles nearby guards for a moment', () => {
  const map = MAPS[2];
  const { sim, source } = pursuitScene(map);
  for (let t = 0; t < 120 && source.mode !== CHASE; t++) tick(sim);
  assert.equal(source.mode, CHASE);
  assert.ok(dist(source.position, sim.player) <= PULSE_RADIUS);
  tick(sim, { move: 0, dash: false, pulse: true });
  assert.equal(source.mode, SEARCH, 'the pulse breaks the chase');
  assert.equal(source.awareness, 0);
  for (let t = 0; t < 80; t++) {
    tick(sim);
    assert.notEqual(source.mode, CHASE, `dazzled guard re-acquired at tick ${t}`);
    assert.equal(source.awareness, 0);
  }
});

test('Tactical runs are deterministic and match the ghost-worker loop bit for bit', () => {
  const map = MAPS[4];
  const script = (t) => ({ move: [3, 5, 4, 3, 2, 0][Math.floor(t / 90) % 6], dash: t % 240 > 200, pulse: t === 400 });
  const digests = () => {
    const session = new Session({ seed: map.seed, tier: map.tier, controller: 'human', agent: null, tactical: true });
    const out = [];
    for (let t = 0; t < 1200 && !session.done; t++) {
      session.humanAction = script(t);
      session.accumulator = DT;
      session.pump();
      if (session.sim.elapsedTicks % 60 === 0) out.push(sha256(canonicalState(session.sim)));
    }
    assert.equal(out.length, 20);
    return out;
  };
  const first = digests();
  assert.deepEqual(digests(), first, 'two Tactical sessions agree');
  const sim = tacticalSim(map.seed, map.tier);
  new ObservationEncoder(sim).reset();
  const ghost = [];
  for (let t = 0; t < 1200 && !sim.terminated && !sim.truncated; t++) {
    tick(sim, script(sim.elapsedTicks));
    if (sim.elapsedTicks % 60 === 0) ghost.push(sha256(canonicalState(sim)));
  }
  assert.deepEqual(ghost, first, 'the ghost loop runs the same rules as the session');
});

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

// The policy may lose a Tactical sector. What the page shows must be a run it won.
test('every Tactical AI record is a successful run the policy repeats, and radio calls respect the cap', () => {
  for (const map of MAPS) {
    const session = new Session({ seed: map.seed, tier: map.tier, controller: 'agent', agent: inPageAgent(), mapId: map.id, tactical: true });
    const { sim } = session;
    const spec = TACTICAL_SPECS[map.tier];
    session.onEvents((events) => {
      // The vault alarm and a lockdown call extra guards on purpose.
      if (sim.level.heist.alarmTick !== null || sim.lockdown || !events.some((e) => e.kind === 'radio')) return;
      const radioed = sim.level.guards.filter((g) => g.mode === INVESTIGATE && g.stimulus === 'radio').length;
      assert.ok(radioed <= spec.responders + (map.tier >= 5 ? 1 : 0), `${map.id} radio dispatch past the cap`);
    });
    for (let i = 0; !session.done && i < 100000; i++) session.update(DT, null);
    const { result } = session;
    const record = map.tacticalRecord;
    assert.equal(Boolean(record), result.success, `${map.id} shows a record only when the policy extracts`);
    if (!record) continue;
    assert.ok(Math.abs(result.durationSeconds - record.seconds) < 0.06, `${map.id} Tactical record ${record.seconds}s, ran ${result.durationSeconds}s`);
    assert.equal(result.detections, record.detections, `${map.id} Tactical detections`);
    assert.equal(result.damage, record.damage, `${map.id} Tactical damage`);
  }
});
