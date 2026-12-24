import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, randomMap } from '../src/game/maps.js';
import { Session } from '../src/game/session.js';
import { AgentClient } from '../src/game/agent.js';
import { TIERS } from '../src/core/config.js';
import { TACTICAL_SPECS } from '../src/game/tactical.js';
import { Store } from '../src/engine/storage.js';
import {
  MissionCues, RANKS, aiRecord, bestKey, humanComparison, missionRank, parSeconds, rankPoints, threatIntel,
} from '../src/game/experience.js';

const map = MAPS[1];
const human = { controller: 'human', success: true, seed: map.seed, tier: map.tier, durationSeconds: 16 };
const passive = { state: 'ready', reset() {}, decideSync: () => null };

test('only successful complete human runs on the identical contract receive a comparison', () => {
  assert.equal(humanComparison(human, map).referenceSeconds, 17.4);
  for (const result of [{ ...human, controller: 'hybrid' }, { ...human, controller: 'agent' }, { ...human, success: false }, { ...human, seed: map.seed + 1 }, { ...human, tier: 3 }]) assert.equal(humanComparison(result, map), null);
  assert.equal(humanComparison(human, { ...map, record: null }), null);
});

test('important mission events win captions and expire into the current goal', () => {
  const cues = new MissionCues();
  cues.ingest([{ kind: 'detected' }, { kind: 'quota_met' }, { kind: 'hack_complete' }]);
  assert.match(cues.current.text, /extraction relay is open/);
  cues.ingest([{ kind: 'detected' }]);
  assert.match(cues.current.text, /extraction relay is open/);
  cues.update(4, { quotaMet: true });
  assert.match(cues.current.text, /can now extract/);
});

test('briefing pauses consume neither simulation ticks nor policy decisions', () => {
  let requests = 0;
  const session = new Session({ ...map, controller: 'agent', agent: { ...passive, decide() { requests += 1; return Promise.resolve({ action: 0 }); } } });
  session.paused = true;
  for (let i = 0; i < 120; i++) session.update(1 / 60, null);
  assert.equal(session.sim.elapsedTicks, 0);
  assert.equal(requests, 0);
  assert.equal(session.accumulator, 0);
});

test('human fallback before the first tick remains a pure human run', () => {
  const session = new Session({ ...map, controller: 'agent', agent: passive });
  session.setController('human');
  assert.equal(session.runMode, 'human');
  session.update(1 / 60, { move: 0, dash: false, pulse: false });
  session.setController('agent');
  assert.equal(session.runMode, 'hybrid');
});

test('an old decision cannot enter a new controller generation at the same tick', async () => {
  let resolveOld;
  const session = new Session({ ...map, controller: 'agent', agent: { ...passive, decide: () => new Promise((resolve) => { resolveOld = resolve; }) } });
  session.update(1 / 60, null);
  session.setController('human');
  session.setController('agent');
  resolveOld({ action: 3 });
  await Promise.resolve();
  assert.equal(session.decisions, 0);
  assert.equal(session.sim.elapsedTicks, 0);
});

test('a disposed mission ignores its outstanding policy reply', async () => {
  let resolveOld;
  const session = new Session({ ...map, controller: 'agent', agent: { ...passive, decide: () => new Promise((resolve) => { resolveOld = resolve; }) } });
  session.update(1 / 60, null);
  session.dispose();
  resolveOld({ action: 3 });
  await Promise.resolve();
  assert.equal(session.decisions, 0);
  assert.equal(session.sim.elapsedTicks, 0);
});

test('a failed policy load can be retried instead of reusing a rejected promise', async () => {
  const client = new AgentClient();
  let attempts = 0;
  client.fetchAndStart = async () => { attempts += 1; if (attempts === 1) throw new Error('download interrupted'); client.state = 'ready'; };
  await assert.rejects(client.load(), /download interrupted/);
  assert.equal(client.state, 'failed');
  await client.load();
  assert.equal(attempts, 2);
  assert.equal(client.state, 'ready');
});

test('worker failure rejects pending calls and permits a fresh load', async () => {
  const client = new AgentClient();
  let stopped = false;
  client.worker = { terminate() { stopped = true; } };
  client.readyPromise = Promise.resolve();
  const pending = new Promise((resolve, reject) => client.pending.set(1, { resolve, reject }));
  const rejected = assert.rejects(pending, /worker stopped/);
  client.fail('worker stopped');
  await rejected;
  assert.equal(stopped, true);
  assert.equal(client.readyPromise, null);
  assert.equal(client.pending.size, 0);
});

test('a stalled download fails with retry guidance instead of waiting forever', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (_, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  try {
    const client = new AgentClient({ downloadTimeoutMs: 5 });
    await assert.rejects(client.download({ weights: '/policy.bin', weightsBytes: 4 }), /stopped responding/);
  } finally { globalThis.fetch = originalFetch; }
});

test('a worker that never replies rejects the decision and releases the client', async () => {
  const client = new AgentClient({ decisionTimeoutMs: 5 });
  client.state = 'ready';
  let stopped = false;
  client.worker = { postMessage() {}, terminate() { stopped = true; } };
  await assert.rejects(client.decide({ ego: new Float32Array(1) }), /stopped responding/);
  assert.equal(client.state, 'failed');
  assert.equal(client.pending.size, 0);
  assert.equal(stopped, true);
});

// ------------------------------------------------------------ mission rank
const even = { ...map, record: { ...map.record, seconds: 20 } };
const run = (over = {}) => ({
  controller: 'human', success: true, seed: map.seed, tier: map.tier, durationSeconds: 20, remainingSeconds: 100,
  detections: 0, damage: 0, lockdown: false, tactical: false, ...over,
});
const rank = (over, layout = even, tactical = false) => missionRank(run(over), layout, tactical);

test('a failed or missing mission always ranks D', () => {
  assert.equal(missionRank(null, even), 'D');
  assert.equal(missionRank(undefined, even), 'D');
  assert.equal(rank({ success: false }), 'D');
  assert.equal(rank({ success: false, failReason: 'contract_expired', durationSeconds: 1 }), 'D');
  assert.deepEqual(RANKS, ['S', 'A', 'B', 'C', 'D']);
});

test('rank thresholds are inclusive at 90, 75 and 55 points', () => {
  assert.equal(rankPoints(run(), even, false), 100);
  assert.equal(rank({}), 'S');
  assert.equal(rank({ durationSeconds: 24 }), 'S'); // 20% over par: exactly 90
  assert.equal(rank({ durationSeconds: 24.2 }), 'A');
  assert.equal(rank({ durationSeconds: 30 }), 'A'); // 50% over par: exactly 75
  assert.equal(rank({ durationSeconds: 30.2 }), 'B');
  assert.equal(rank({ durationSeconds: 38 }), 'B'); // 90% over par: exactly 55
  assert.equal(rank({ durationSeconds: 38, detections: 1 }), 'C');
  assert.equal(rank({ durationSeconds: 600 }), 'B', 'a clean extraction never ranks below B');
});

test('detections, damage and lockdown cost points, with capped speed and detection penalties', () => {
  assert.equal(rank({ detections: 1 }), 'S');
  assert.equal(rank({ detections: 2 }), 'A');
  assert.equal(rankPoints(run({ detections: 5 }), even, false), rankPoints(run({ detections: 40 }), even, false));
  assert.equal(rank({ damage: 1 }), 'A');
  assert.equal(rank({ damage: 2 }), 'B');
  assert.equal(rank({ lockdown: true }), 'A');
  assert.equal(rankPoints(run({ durationSeconds: 60 }), even, false), rankPoints(run({ durationSeconds: 6000 }), even, false));
  assert.equal(rank({ durationSeconds: 6000 }), 'B');
  assert.equal(rank({ durationSeconds: 6000, detections: 1 }), 'C');
  assert.equal(rank({ durationSeconds: 6000, detections: 40, damage: 2, lockdown: true }), 'C');
  assert.equal(rankPoints(run({ durationSeconds: 5 }), even, false), 100, 'beating par earns no bonus');
});

test('benchmark par is the AI record on the identical layout; Tactical par belongs to people', () => {
  assert.equal(parSeconds(run(), map, false), map.record.seconds);
  const clockPar = (r) => Math.max(10, (r.durationSeconds + r.remainingSeconds) * 0.15);
  const tacticalRun = run({ tactical: true });
  const unmeasured = { ...map, tacticalRecord: undefined };
  const human = TACTICAL_SPECS[tacticalRun.tier].par;
  for (const m of [map, unmeasured, randomMap(tacticalRun.tier, 7)]) assert.equal(parSeconds(tacticalRun, m, true), human, 'Tactical ranks against the sector par for people');
  assert.equal(parSeconds(run({ seed: map.seed + 1 }), map, false), clockPar(run()));
  assert.equal(parSeconds(run({ tier: map.tier + 1 }), map, false), clockPar(run()));
  assert.equal(parSeconds(run({ durationSeconds: 5, remainingSeconds: 10 }), randomMap(2, 7), false), 10);
  assert.equal(missionRank(tacticalRun, map), missionRank(tacticalRun, map, true), 'layout defaults to the result');
});

test('the AI record and personal-best key follow the layout', () => {
  assert.deepEqual(aiRecord(map, false), { ...map.record, layout: 'v1' });
  assert.deepEqual(aiRecord(map, true), { ...map.tacticalRecord, layout: 'tactical' });
  const unmeasured = { ...map, tacticalRecord: undefined };
  assert.equal(aiRecord(unmeasured, true), null, 'a benchmark time never stands in for a Tactical record');
  const measured = { ...map, tacticalRecord: { seconds: 31, detections: 1, damage: 0 } };
  assert.deepEqual(aiRecord(measured, true), { seconds: 31, detections: 1, damage: 0, layout: 'tactical' });
  assert.equal(aiRecord(measured, false).layout, 'v1');
  assert.equal(aiRecord(randomMap(3, 11), true), null);
  assert.equal(aiRecord(null, true), null);
  assert.equal(bestKey(map, true), `${map.tier}:${map.seed}:heist-2`);
  assert.notEqual(bestKey(randomMap(map.tier, map.seed), true), bestKey(map, true), 'a custom run never counts as a campaign clear');
  assert.equal(bestKey(map, false), `${map.tier}:${map.seed}:v1`);
});

test('threat intel is derived from the spec tables, never hardcoded', () => {
  for (const tier of [1, 2, 3, 4, 5, 6]) {
    const spec = TACTICAL_SPECS[tier];
    const tactical = threatIntel(tier, true);
    assert.equal(tactical.guards, spec.guards);
    assert.equal(tactical.cameras, spec.cameras);
    assert.equal(tactical.drones, Boolean(spec.drones) && spec.droneTrace <= 100);
    assert.equal(tactical.droneTrace, tactical.drones ? Math.round(spec.droneTrace) : null);
    const v1 = threatIntel(tier, false);
    assert.equal(v1.guards, TIERS[tier].guards);
    assert.equal(v1.cameras, TIERS[tier].cameras);
    assert.equal(v1.drones, Boolean(TIERS[tier].responseDrones));
    assert.equal(v1.seconds, TIERS[tier].missionSeconds);
  }
  assert.equal(threatIntel(99, true), null);
});

// ------------------------------------------------------------ storage
function withStorage(initial, fn) {
  const items = new Map(initial === undefined ? [] : [['ghostline.studio.v2', initial]]);
  const stub = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, String(v)) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: stub, configurable: true, writable: true });
  try { return fn(items); } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
}

test('saved data from earlier releases still loads and is never rewritten', () => {
  const legacy = JSON.stringify({ settings: { sound: false, sfx: 0.3 }, best: { '5:1032013': { seconds: 30.1, score: 9000 }, '2:7:v1': { seconds: 'bad' } }, runs: 4 });
  withStorage(legacy, (items) => {
    const store = new Store();
    assert.equal(store.settings.sound, false);
    assert.equal(store.settings.sfx, 0.3);
    assert.equal(store.settings.music, 0.25, 'new settings take their defaults');
    assert.deepEqual(store.best('5:1032013'), { seconds: 30.1, score: 9000, rank: null });
    assert.equal(store.best('2:7:v1'), null, 'an unreadable entry is ignored');
    assert.equal(store.best('5:1032013:tactical'), null);
    store.recordRun('5:1032013:tactical', { success: true, durationSeconds: 40, score: 100 }, 'B');
    const saved = JSON.parse(items.get('ghostline.studio.v2'));
    assert.deepEqual(saved.best['5:1032013'], { seconds: 30.1, score: 9000 });
    assert.equal(saved.runs, 5);
  });
  for (const broken of ['{not json', 'null', '7', undefined]) {
    withStorage(broken, () => {
      const store = new Store();
      assert.equal(store.settings.sound, true);
      assert.deepEqual(store.data.best, {});
    });
  }
});

test('personal bests keep the faster time and the better rank independently', () => {
  withStorage(undefined, () => {
    const store = new Store();
    const key = bestKey(map, true);
    const win = (durationSeconds, score = 0) => ({ success: true, durationSeconds, score });
    assert.deepEqual(store.recordRun(key, { success: false, durationSeconds: 9 }, 'D'), { time: false, rank: false, first: true });
    assert.equal(store.best(key), null, 'a failed run sets no best');
    assert.deepEqual(store.recordRun(key, win(25, 500), 'B'), { time: true, rank: true, first: true });
    assert.deepEqual(store.recordRun(key, win(27, 400), 'A'), { time: false, rank: true, first: false });
    assert.deepEqual(store.best(key), { seconds: 25, score: 500, rank: 'A' });
    assert.deepEqual(store.recordRun(key, win(25, 900), 'C'), { time: false, rank: false, first: false }, 'a tie is not a new best');
    assert.deepEqual(store.recordRun(key, win(21.5), 'S'), { time: true, rank: true, first: false });
    assert.deepEqual(store.best(key), { seconds: 21.5, score: 900, rank: 'S' });
    assert.equal(store.data.runs, 5);
  });
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: throwing, configurable: true, writable: true });
  try {
    const store = new Store();
    assert.doesNotThrow(() => store.recordRun('k', { success: true, durationSeconds: 3 }, 'S'));
    assert.equal(store.best('k').seconds, 3, 'bests still work for the session');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
