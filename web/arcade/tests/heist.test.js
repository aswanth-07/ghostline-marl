// The Tactical heist: keys, alarm, vault, escape, pursuit and records.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GUARD_MODE, PLAYER_SPEED, SIM_HZ, TIERS } from '../src/core/config.js';
import { tileCenter, worldToTile } from '../src/core/generation.js';
import { ObservationEncoder } from '../src/core/observation.js';
import { Store } from '../src/engine/storage.js';
import { bestKey, campaign, missionGoal, missionRank, rankPoints } from '../src/game/experience.js';
import { checkFacility, facility, SECTORS } from '../src/game/facilities.js';
import { recordTrajectory } from '../src/game/ghost.js';
import { MAPS, randomMap } from '../src/game/maps.js';
import { Session } from '../src/game/session.js';
import { createMission, generateTacticalLevel } from '../src/game/tactical.js';
import { canonicalState } from './canonical.js';
import { HERE, sha256 } from './helpers.js';

const { CHASE, INVESTIGATE, SEARCH } = GUARD_MODE;
const IDLE = { move: 0, dash: false, pulse: false };
const TIER_LIST = [1, 2, 3, 4, 5, 6];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function tick(sim, action = IDLE) {
  sim.advance(action, 1);
  return sim.popEvents();
}

const mission = (tier) => createMission(MAPS[tier - 1].seed, tier, true);

// The same mission with nobody on duty, to test one rule at a time.
function empty(tier) {
  const sim = mission(tier);
  sim.level.guards.length = 0;
  sim.level.cameras.length = 0;
  return sim;
}

function place(sim, p) {
  sim.player[0] = p[0];
  sim.player[1] = p[1];
}

// Stand on a terminal until it completes; returns every event on the way.
function link(sim, terminal) {
  place(sim, terminal.position);
  const events = [];
  for (let t = 0; t < 900 && !terminal.completed; t++) events.push(...tick(sim));
  return events;
}

const count = (events, kind) => events.filter((e) => e.kind === kind).length;

function permutations(list) {
  return list.length < 2 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest]));
}

// ------------------------------------------------------------------ layouts
test('Core keeps the approved floor plan tile for tile', () => {
  const want = JSON.parse(readFileSync(join(HERE, 'fixtures', 'core-layout.json'), 'utf8'));
  const level = facility(want.seed, 6);
  const { grid, heist } = level;
  assert.equal(level.attempt, 0);
  assert.deepEqual([grid.width, grid.height], [want.width, want.height]);
  const floor = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (grid.get(x, y)) continue;
      let n = 1;
      while (x + n < grid.width && !grid.get(x + n, y)) n++;
      floor.push([x, y, n]);
      x += n;
    }
  }
  assert.deepEqual(floor, want.floor);
  const props = level.props.map((p) => [p.tileX, p.tileY, p.width, p.height]);
  assert.deepEqual(props.slice(0, want.props.length), want.props, 'later cover is added after the approved fixtures, never in place of them');
  assert.deepEqual(heist.keys.map((t) => worldToTile(t.position)), want.keys);
  assert.deepEqual(worldToTile(heist.vault.position), want.vault);
  assert.deepEqual(worldToTile(level.spawn), want.spawn);
  assert.deepEqual(worldToTile(level.extraction), want.exit);
  assert.deepEqual(level.guards.map((g) => worldToTile(g.position)), want.guards);
  assert.deepEqual(level.cameras.map((c) => worldToTile(c.position)), want.cameras);
  assert.deepEqual(heist.routes.map((r) => r.length - 1), [87, 111]);
});

test('the six signature maps stay as they were approved', () => {
  const want = JSON.parse(readFileSync(join(HERE, 'fixtures', 'signature-maps.json'), 'utf8'));
  for (const map of MAPS) {
    const level = facility(map.seed, map.tier);
    const tiles = (list) => list.map((p) => worldToTile(p).join(',')).join(' ');
    const { keys, vault, routes } = level.heist;
    const got = {
      size: [level.grid.width, level.grid.height],
      rooms: level.rooms.map((r) => r.name),
      spawn: worldToTile(level.spawn),
      exit: worldToTile(level.extraction),
      vault: worldToTile(vault.position),
      keys: keys.map((t) => worldToTile(t.position)),
      escapes: routes.map((r) => r.length - 1),
      floor: sha256(level.grid.cells),
      props: sha256(JSON.stringify(level.props.map((p) => [p.kind, p.tileX, p.tileY, p.width, p.height]))),
      security: sha256(level.guards.map((g) => `${g.grade} ${tiles(g.patrol)}`).join('\n') + level.cameras.map((c) => `\n${tiles([c.position])} ${c.sweepCenter.toFixed(6)}`).join('')),
    };
    assert.deepEqual(got, want[map.id], map.id);
  }
});

test('every sector has its own building, and fresh seeds change it without losing it', () => {
  const names = new Set();
  for (const map of MAPS) {
    const own = new Set(facility(map.seed, map.tier).rooms.map((r) => r.name));
    for (const name of own) names.add(name);
    const floors = new Set();
    for (let k = 0; k < 40; k++) {
      const level = facility(900_001 + k * 7919, map.tier);
      assert.equal(checkFacility(level), null);
      floors.add(Buffer.from(level.grid.cells).toString('base64'));
      assert.ok(level.rooms.some((r) => r.role === 'vault') && level.rooms.some((r) => r.role === 'extraction'));
      assert.equal(level.heist.routes.length, 2, 'every sector keeps two independent escapes');
    }
    assert.equal(floors.size, 40, `${map.id} fresh seeds are all different buildings`);
  }
  assert.ok(names.size >= 40, 'rooms are named places, not numbers');
});

// A guard five tiles off has a clear view. Count the steps to the nearest tile
// it cannot see, if it stands still, averaged over every floor tile.
function stepsToCover(sim, id) {
  const { grid, roomOf } = sim.level;
  const open = (x, y) => grid.inside(x, y) && !grid.get(x, y) && !sim.isBlocked(x, y);
  const sees = (a, b) => sim.lineOfSight(...tileCenter(...a), ...tileCenter(...b));
  let sum = 0, n = 0;
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) {
    if (!open(x, y) || (id !== undefined && roomOf[y * grid.width + x] !== id)) continue;
    for (const [dx, dy] of [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [4, -4], [-4, 4], [-4, -4]]) {
      const guard = [x + dx, y + dy];
      if (!open(...guard) || !sees([x, y], guard)) continue;
      const queue = [[x, y, 0]], seen = new Set([`${x},${y}`]);
      for (const [u, v, d] of queue) {
        if (!sees(guard, [u, v])) { sum += d; n++; break; }
        for (const [i, j] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) {
          if (open(i, j) && !seen.has(`${i},${j}`)) { seen.add(`${i},${j}`); queue.push([i, j, d + 1]); }
        }
      }
    }
  }
  return sum / n;
}

test('a spotted runner always has cover nearby, above all in the exit room', () => {
  for (const map of MAPS) {
    const sim = mission(map.tier);
    const steps = stepsToCover(sim);
    assert.ok(steps < 4.5, `${map.id} takes ${steps.toFixed(2)} steps to break sight`);
    const exit = stepsToCover(sim, sim.level.rooms.find((r) => r.role === 'extraction').roomId);
    assert.ok(exit < 5, `${map.id} exit takes ${exit.toFixed(2)} steps to break sight`);
  }
});

test('a fresh layout is the same for everybody who enters the seed', () => {
  for (const tier of TIER_LIST) {
    assert.deepEqual(facility(424_242, tier), facility(424_242, tier));
    assert.equal(generateTacticalLevel, facility, 'title, preview, play and ghost share one builder');
  }
});

// --------------------------------------------------------- objective sequence
test('keys work in any order and only the last one wakes the building', () => {
  for (const tier of TIER_LIST) {
    const orders = permutations(mission(tier).level.heist.keys.map((_, i) => i));
    for (const order of orders) {
      const sim = empty(tier);
      const { heist: h, terminals } = sim.level;
      order.forEach((index, n) => {
        assert.equal(h.alarmTick, null);
        assert.ok(!terminals.includes(h.vault), 'the vault stays locked');
        assert.equal(missionGoal(sim), `Access keys ${n}/${h.keys.length}`);
        const events = link(sim, h.keys[index]);
        assert.ok(h.keys[index].completed);
        assert.equal(count(events, 'vault_open'), n === h.keys.length - 1 ? 1 : 0);
      });
      assert.ok(terminals.includes(h.vault));
      assert.equal(missionGoal(sim), 'Download the central vault');
      assert.equal(sim.quotaMet, false, 'keys alone never open the exit');
      const events = link(sim, h.vault);
      assert.equal(count(events, 'vault_open'), 0, 'the alarm sounds once');
      assert.equal(count(events, 'escape'), 1);
      assert.ok(sim.quotaMet && sim.data === sim.level.quota);
      place(sim, sim.level.extraction);
      for (let t = 0; t < 120 && !sim.extracted; t++) tick(sim);
      assert.ok(sim.extracted, `level ${tier} extracts after ${order}`);
    }
  }
});

test('standing on the locked vault or the closed exit does nothing', () => {
  for (const tier of TIER_LIST) {
    const sim = empty(tier);
    const { heist: h, extraction } = sim.level;
    place(sim, h.vault.position);
    for (let t = 0; t < 600; t++) assert.equal(count(tick(sim), 'hack_tick'), 0);
    assert.equal(h.vault.progress, 0);
    assert.equal(sim.activeHack, null);
    place(sim, extraction);
    for (let t = 0; t < 120; t++) tick(sim);
    assert.equal(sim.extracted, false);
  }
});

test('the vault is the longest stand and its download takes longer in deeper sectors', () => {
  let last = 0;
  for (const tier of TIER_LIST) {
    const { vault, keys } = mission(tier).level.heist;
    assert.ok(vault.hackSeconds >= Math.max(...keys.map((k) => k.hackSeconds)) && vault.hackSeconds > last);
    last = vault.hackSeconds;
  }
});

test('a clean entry buys time: backup leaves after 6, 3 or 0 seconds', () => {
  for (const [detections, seconds] of [[0, 6], [1, 3], [2, 3], [3, 0], [9, 0]]) {
    const sim = mission(6);
    const { heist: h, guards } = sim.level;
    // Keep the watch out of it until the alarm itself calls them.
    const quiet = () => { for (const g of guards) g.awareness = 0; };
    for (const key of h.keys.slice(0, -1)) key.completed = true;
    sim.detections = detections;
    const last = h.keys.at(-1);
    last.completed = true;
    quiet();
    const events = tick(sim);
    assert.equal(count(events, 'vault_open'), 1);
    assert.equal(events.find((e) => e.kind === 'vault_open').value, seconds);
    assert.equal(h.responseTick - h.alarmTick, seconds * SIM_HZ);
    let sent = count(events, 'backup') ? sim.elapsedTicks : null;
    for (let t = 0; t < 7 * SIM_HZ && sent === null; t++) {
      if (count(tick(sim), 'backup')) sent = sim.elapsedTicks;
      else assert.equal(h.dispatched, false);
    }
    assert.equal(sent, h.responseTick);
    const backup = guards.filter((g) => g.mode === INVESTIGATE && g.stimulus === 'radio');
    assert.ok(backup.some((g) => dist(g.lastKnown, h.vault.position) < 1), 'one guard heads for the vault');
    assert.ok(backup.some((g) => dist(g.lastKnown, h.intercept) < 1), 'one covers the way out');
  }
});

test('a chase never cancels a download', () => {
  const sim = mission(6);
  const { heist: h, guards } = sim.level;
  const key = h.keys[0];
  place(sim, key.position);
  const beside = [key.position[0] + 64, key.position[1]];
  guards[0].position[0] = beside[0];
  guards[0].position[1] = beside[1];
  let last = -1;
  let hunted = false;
  for (let t = 0; t < 600 && !key.completed; t++) {
    guards[0].mode = CHASE;
    guards[0].modeSeconds = 3;
    guards[0].lastKnown = new Float32Array(sim.player);
    sim.integrity = 5;
    tick(sim);
    hunted ||= sim.trace > 1;
    assert.ok(key.progress > last, 'progress only goes up');
    last = key.progress;
  }
  assert.ok(key.completed && hunted);
});

// ------------------------------------------------------------------ movement
test('an empty dash stays empty until it recovers to 35 percent', () => {
  const sim = empty(6);
  const dash = { move: 3, dash: true, pulse: false };
  const h = sim.level.heist;
  let t = 0;
  while (!h.exhausted && t++ < 600) tick(sim, dash);
  assert.ok(h.exhausted && sim.dashEnergy < 1);
  const mask = sim.actionMask(new Uint8Array(36));
  for (const i of [9, 13, 17, 27, 35]) assert.equal(mask[i], 0, 'the policy cannot pick a dash it does not have');
  for (const i of [0, 4, 8]) assert.equal(mask[i], 1);
  for (let n = 0; n < 20; n++) tick(sim, dash); // momentum runs out
  while (h.exhausted && t++ < 2000) {
    const before = [...sim.player];
    const energy = sim.dashEnergy;
    tick(sim, dash);
    assert.ok(sim.dashEnergy >= energy, 'holding dash does not stop recovery');
    assert.ok(dist(before, sim.player) <= PLAYER_SPEED / SIM_HZ + 0.01, 'walking pace while winded');
  }
  assert.ok(sim.dashEnergy >= 35);
  const energy = sim.dashEnergy;
  tick(sim, dash);
  assert.ok(sim.dashEnergy < energy, 'dash is back');
});

test('a hit empties the dash', () => {
  const sim = empty(4);
  assert.ok(sim.dashEnergy > 90);
  sim.damage(sim.player, 'guard');
  assert.equal(sim.dashEnergy, 0);
  assert.equal(sim.level.heist.exhausted, true);
});

test('the runner slips past small wall lips but never through a wall', () => {
  let slid = 0;
  for (const map of MAPS) {
    const sim = empty(map.tier);
    for (let y = 2; y < sim.height - 2; y++) {
      for (let x = 2; x < sim.width - 2; x++) {
        for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
          for (const off of [-7, 0, 7]) {
            const [cx, cy] = tileCenter(x, y);
            const p = [cx + (dx ? 0 : off), cy + (dx ? off : 0)];
            if (!sim.canOccupy(p[0], p[1], 9, true)) continue;
            place(sim, p);
            for (let n = 0; n < 24; n++) sim.movePlayer(dx, dy);
            assert.ok(sim.canOccupy(sim.player[0], sim.player[1], 9, true), `${map.id} runner inside a wall at ${x},${y}`);
            const aside = dx ? Math.abs(sim.player[1] - p[1]) : Math.abs(sim.player[0] - p[0]);
            assert.ok(aside <= 26, 'a slide only clears the lip');
            slid += Number(aside > 0);
          }
        }
      }
    }
  }
  assert.ok(slid > 100, `lips let the runner by (${slid})`);
});

// ------------------------------------------------------------------- pursuit
// One guard with a clear view of a runner at `gap` pixels.
function duel(tier, gap) {
  const sim = mission(tier);
  sim.level.cameras.length = 0;
  const [g] = sim.level.guards;
  sim.level.guards.length = 1;
  g.grade = 1;
  for (let y = 2; y < sim.height - 2; y++) {
    for (let x = 2; x < sim.width - 14; x++) {
      const a = tileCenter(x, y);
      let clear = true;
      for (let n = 0; n <= 12 && clear; n++) clear = sim.canOccupy(a[0] + n * 32, a[1], 9, true);
      if (!clear) continue;
      g.position[0] = a[0];
      g.position[1] = a[1];
      place(sim, [a[0] + gap, a[1]]);
      return { sim, g };
    }
  }
  throw new Error('no straight corridor');
}

// Hold the guard in a live chase and report its speed each tick.
function chase(sim, g, ticks) {
  const log = [];
  for (let t = 0; t < ticks; t++) {
    g.mode = CHASE;
    g.modeSeconds = 3;
    g.awareness = 1;
    g.facing = Math.atan2(sim.player[1] - g.position[1], sim.player[0] - g.position[0]);
    g.hitCooldown = 1;
    const from = [...g.position];
    const events = tick(sim);
    log.push({ t, speed: dist(from, g.position) * SIM_HZ, rush: count(events, 'pursuit') });
  }
  return log;
}

test('close pursuit warns, sprints past walking pace, then has to recover', () => {
  for (const tier of [3, 4, 5, 6]) {
    const { sim, g } = duel(tier, 130);
    const start = sim.player[0];
    const log = [];
    // The runner walks away at walking pace: a burst has to gain ground.
    for (let t = 0; t < 110; t++) {
      log.push(...chase(sim, g, 1));
      place(sim, [Math.min(start + 190, sim.player[0] + PLAYER_SPEED / SIM_HZ * 0.6), sim.player[1]]);
    }
    const first = log.findIndex((e) => e.rush);
    assert.ok(first >= 0, `level ${tier} telegraphs the burst`);
    const windup = log.slice(first, first + 24);
    assert.ok(windup.every((e) => e.speed < PLAYER_SPEED), 'the warning comes before the speed');
    const sprint = log.slice(first + 30, first + 50);
    assert.ok(sprint.some((e) => e.speed > PLAYER_SPEED * 1.05), `level ${tier} burst outruns a walk`);
    assert.equal(log.filter((e) => e.rush).length, 1, 'no second burst without a recovery');
  }
});

test('levels 1 and 2 never burst', () => {
  for (const tier of [1, 2]) {
    const { sim, g } = duel(tier, 120);
    assert.equal(chase(sim, g, 240).some((e) => e.rush || e.speed > PLAYER_SPEED), false);
  }
});

test('losing sight or a pulse cancels a burst', () => {
  const { sim, g } = duel(6, 130);
  for (let t = 0; t < 60 && !g.burstAt; t++) chase(sim, g, 1);
  assert.ok(g.burstAt > 0);
  g.awareness = 0;
  g.facing += Math.PI;
  tick(sim);
  assert.equal(g.burstAt, 0, 'no line of sight, no burst');

  const again = duel(6, 130);
  for (let t = 0; t < 60 && !again.g.burstAt; t++) chase(again.sim, again.g, 1);
  tick(again.sim, { move: 0, dash: false, pulse: true });
  assert.equal(again.g.mode, SEARCH);
  tick(again.sim);
  assert.equal(again.g.burstAt, 0, 'a pulse ends it');
});

test('a chase cannot follow through walls', () => {
  const { sim, g } = duel(6, 130);
  chase(sim, g, 30);
  const last = [...g.lastKnown];
  place(sim, sim.level.spawn);
  for (let t = 0; t < 120; t++) tick(sim);
  assert.ok(dist(g.lastKnown, last) < 64, 'the report stays where the runner was last seen');
  assert.ok(g.mode !== CHASE || dist(g.position, last) < 96);
});

// ------------------------------------------------------------------- effects
test('each starred key does exactly what its card says, for twelve seconds', () => {
  for (const tier of [2, 3, 4, 5, 6]) {
    const sim = mission(tier);
    const { heist: h, cameras, guards } = sim.level;
    const key = h.keys.find((k) => k.system);
    assert.equal(key.system, SECTORS[tier].effect);
    assert.ok(SECTORS[tier].label && SECTORS[tier].detail);
    key.completed = true;
    assert.equal(count(tick(sim), 'system_offline'), 1);
    const start = sim.elapsedTicks;
    assert.ok(Math.abs(h.effectUntil - start - 12 * SIM_HZ) <= 1);
    const dark = cameras.filter((c) => c.disabledFor > 0).length;
    const jammed = guards.filter((g) => g.radioJammedFor > 0).length;
    tick(sim);
    if (key.system === 'signal') assert.equal(dark, cameras.length);
    else if (key.system === 'power') assert.equal(dark, cameras.filter((c) => c.cameraId >= 2).length);
    else assert.equal(dark, 0);
    if (key.system === 'security') assert.ok(guards.every((g) => g.radioJammedFor > 0));
    if (key.system === 'jam') {
      const near = guards.filter((g) => dist(g.position, key.position) < 470);
      assert.ok(near.every((g) => g.radioJammedFor > 0));
    }
    if (['signal', 'power', 'cooling'].includes(key.system)) assert.equal(jammed, 0);
    let again = 0;
    while (sim.elapsedTicks < h.effectUntil + 4) again += count(tick(sim), 'system_offline');
    assert.equal(again, 0, 'one use');
    assert.ok(cameras.every((c) => c.disabledFor <= 0), 'cameras come back');
    assert.ok(guards.every((g) => g.radioJammedFor <= 0), 'radios come back');
  }
});

test('the response drone launches at its trace threshold, once, and cooling holds it', () => {
  for (const tier of TIER_LIST) {
    const { droneTrace, drones } = SECTORS[tier];
    const sim = empty(tier);
    for (let t = 0; t < 240; t++) {
      sim.trace = Math.min(100, droneTrace - 2);
      tick(sim);
    }
    assert.equal(sim.drones.length, 0, `level ${tier} holds the drone below its threshold`);
    let launches = 0;
    for (let t = 0; t < 240; t++) {
      sim.trace = 100;
      sim.integrity = 5;
      launches += count(tick(sim), 'drone_deployed');
    }
    assert.equal(launches, drones ? 1 : 0);
  }
  const sim = empty(4);
  const { heist: h } = sim.level;
  h.keys.find((k) => k.system === 'cooling').completed = true;
  tick(sim);
  while (sim.elapsedTicks < h.effectUntil - 1) {
    sim.trace = 100;
    tick(sim);
    assert.equal(sim.drones.length, 0, 'cooling keeps the bay shut');
  }
  for (let t = 0; t < 5; t++) {
    sim.trace = 100;
    tick(sim);
  }
  assert.equal(sim.drones.length, 1, 'then it launches');
});

test('a lockdown sends one more guard, once', () => {
  const sim = mission(5);
  const answering = () => sim.level.guards.filter((g) => g.mode === INVESTIGATE && g.stimulus === 'radio').length;
  for (let t = 0; t < 60; t++) tick(sim);
  assert.equal(answering(), 0);
  sim.traceFloor = 100;
  assert.equal(count(tick(sim), 'lockdown'), 1);
  assert.equal(answering(), 1);
  for (let t = 0; t < 30; t++) assert.equal(count(tick(sim), 'lockdown'), 0);
  assert.equal(answering(), 1);
});

test('taking the starred key last never cancels the alarm', () => {
  for (const tier of [2, 3, 4, 5, 6]) {
    const sim = mission(tier);
    const { heist: h, guards } = sim.level;
    for (const k of h.keys) k.completed = true;
    let answered = 0;
    while (!h.dispatched) tick(sim);
    for (const g of guards) answered += Number(g.mode === INVESTIGATE && g.stimulus === 'radio');
    assert.ok(sim.elapsedTicks < h.effectUntil, 'the override is still running');
    assert.equal(answered, tier >= 4 ? 2 : 1, `level ${tier} backup still comes`);
  }
});

// ------------------------------------------------------- restart and consumers
test('restarting a seed restores the same mission', () => {
  for (const tier of [1, 4, 6]) {
    const seed = 77_003 + tier;
    const sim = createMission(seed, tier, true);
    const script = (t) => ({ move: [3, 5, 1, 7][Math.floor(t / 70) % 4], dash: t % 200 > 150, pulse: t === 90 });
    const play = () => {
      for (let t = 0; t < 700; t++) tick(sim, script(t));
      return canonicalState(sim);
    };
    const first = play();
    sim.reset(seed, tier);
    assert.equal(sim.level.heist.alarmTick, null);
    assert.equal(sim.level.heist.exhausted, false);
    assert.equal(play(), first);
  }
});

test('the ghost replays the mission people play, and reports a failure as one', async () => {
  // A stand-in policy: pushes one way, so it cannot finish.
  const pushy = { step: () => 3 };
  const map = MAPS[3];
  const ghost = await recordTrajectory(pushy, map.seed, map.tier, true, true);
  const sim = createMission(map.seed, map.tier, true);
  while (!sim.terminated && !sim.truncated) tick(sim, { move: 3, dash: false, pulse: false });
  assert.equal(ghost.success, false);
  assert.equal(ghost.ticks, sim.elapsedTicks);
  assert.deepEqual([...ghost.samples.slice(-7, -5)], [sim.player[0], sim.player[1]]);
  assert.equal(ghost.quota, TIERS[map.tier].quota);
});

test('the observation handles every stage of the heist', () => {
  for (const tier of TIER_LIST) {
    const sim = mission(tier);
    const encoder = new ObservationEncoder(sim);
    encoder.reset();
    const finite = () => {
      const obs = encoder.observe();
      for (const arr of Object.values(obs)) for (const v of arr) assert.ok(Number.isFinite(v));
    };
    finite();
    for (const k of sim.level.heist.keys) k.completed = true;
    tick(sim);
    finite();
    sim.level.heist.vault.completed = true;
    sim.data = sim.level.quota;
    tick(sim);
    finite();
  }
});

// --------------------------------------------------------- records and ranking
test('the result splits the heist into entry, vault and escape', () => {
  const session = new Session({ seed: MAPS[1].seed, tier: 2, controller: 'human', agent: null, tactical: true, mapId: 'neon' });
  const { sim } = session;
  sim.level.guards.length = 0;
  sim.level.cameras.length = 0;
  session.prevGuards.length = 0;
  const hold = (p, done) => {
    place(sim, p);
    for (let t = 0; t < 900 && !done(); t++) session.update(1 / SIM_HZ, IDLE);
  };
  const { heist: h } = sim.level;
  for (const k of h.keys) hold(k.position, () => k.completed);
  hold(h.vault.position, () => h.vault.completed);
  hold(sim.level.extraction, () => session.done);
  const r = session.result;
  assert.ok(r.success);
  assert.equal(r.keys, h.keys.length);
  assert.equal(r.beforeAlarm, 0);
  assert.ok(Math.abs(r.alarmSeconds + r.vaultSeconds + r.escapeSeconds - r.durationSeconds) < 1e-9);
  const kinds = session.markers.map((m) => m.kind).filter((k) => k !== 'detected');
  assert.deepEqual(kinds.filter((k) => k === 'vault_open' || k === 'escape'), ['vault_open', 'escape']);
  assert.ok(session.markers.every((m, i, all) => !i || m.tick >= all[i - 1].tick), 'the replay runs in order');
});

test('ranking: pace, sightings, hits and lockdown cost points', () => {
  const map = MAPS[5];
  const par = SECTORS[6].par;
  const run = (over) => ({ success: true, tactical: true, tier: 6, seed: map.seed, durationSeconds: par, detections: 0, damage: 0, lockdown: false, ...over });
  assert.equal(rankPoints(run({}), map), 100);
  assert.equal(missionRank(run({}), map), 'S');
  assert.equal(missionRank(run({ durationSeconds: par * 3 }), map), 'A', 'slow and unseen is still good work');
  assert.equal(missionRank(run({ detections: 3 }), map), 'A');
  assert.equal(missionRank(run({ detections: 5, damage: 1 }), map), 'B');
  assert.equal(missionRank(run({ detections: 9, damage: 2, lockdown: true }), map), 'C');
  assert.equal(missionRank(run({ success: false }), map), 'D');
});

test('the campaign moves on only for signature clears and survives a reload', () => {
  const saved = {};
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
  try {
    const win = { success: true, durationSeconds: 80, score: 900 };
    const store = new Store();
    assert.deepEqual(campaign(store, MAPS), { next: MAPS[0], cleared: 0 });
    store.recordRun(bestKey(MAPS[0], true), { ...win, success: false }, 'D');
    assert.equal(campaign(store, MAPS).cleared, 0, 'a failure is not a clear');
    store.recordRun(bestKey(randomMap(1, MAPS[0].seed), true), win, 'A');
    store.recordRun(bestKey(MAPS[0], false), win, 'A');
    assert.equal(campaign(store, MAPS).cleared, 0, 'custom and benchmark runs do not count');
    store.recordRun(`${MAPS[0].tier}:${MAPS[0].seed}:heist-1`, win, 'A');
    assert.deepEqual(campaign(new Store(), MAPS), { next: MAPS[1], cleared: 1 }, 'a clear of the earlier building still counts');
    assert.equal(store.best(bestKey(MAPS[0], true)), null, 'but its time is not compared with the new one');
    store.recordRun(bestKey(MAPS[0], true), win, 'A');
    assert.deepEqual(campaign(new Store(), MAPS), { next: MAPS[1], cleared: 1 });
    for (const m of MAPS) store.recordRun(bestKey(m, true), win, 'B');
    assert.deepEqual(campaign(new Store(), MAPS), { next: MAPS[0], cleared: 6 }, 'a finished campaign starts over');
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
