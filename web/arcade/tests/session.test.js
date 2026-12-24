import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadFixture, REPO } from './helpers.js';
import { packPolicy } from '../tools/onnx.mjs';
import { PolicyNetwork } from '../src/core/policy.js';
import { Session } from '../src/game/session.js';
import { MAPS } from '../src/game/maps.js';

const episodes = loadFixture('policy-episodes').episodes;
const { blob, manifest } = packPolicy(join(REPO, 'models', 'ghostline-policy.onnx'));

// The browser agent client with inference in the page (no worker).
function inPageAgent() {
  const network = new PolicyNetwork(blob.buffer.slice(0), manifest);
  return {
    state: 'ready',
    reset: () => network.reset(),
    decideSync(observation) {
      const action = network.step(observation);
      return { action, value: network.value, probabilities: network.probabilities, hidden: network.hidden, ms: 0 };
    },
    decide: () => Promise.reject(new Error('unused')),
  };
}

test('the frame-driven browser session reproduces the recorded runs on every map', () => {
  for (const map of MAPS) {
    const episode = episodes.find((e) => e.seed === map.seed && e.tier === map.tier);
    assert.ok(episode, `fixture missing for ${map.id}`);
    const session = new Session({ seed: map.seed, tier: map.tier, controller: 'agent', agent: inPageAgent(), mapId: map.id });
    const actions = [];
    const original = session.accept.bind(session);
    session.accept = (result) => {
      actions.push(result.action);
      original(result);
    };
    // Uneven frame times, as in a real browser.
    const frames = [1 / 60, 1 / 144, 1 / 30, 1 / 75, 0.05];
    for (let i = 0; !session.done && i < 100000; i++) session.update(frames[i % frames.length], null);
    assert.deepEqual(actions, episode.actions, `${map.id} action sequence`);
    assert.equal(session.result.success, episode.success, `${map.id} outcome`);
    assert.equal(session.sim.elapsedTicks, episode.ticks, `${map.id} duration`);
    assert.ok(Math.abs(session.sim.elapsedSeconds - map.record.seconds) < 0.05, `${map.id} record ${map.record.seconds}s`);
  }
});

test('takeover mid-run hands the same simulation to the policy', () => {
  const map = MAPS[3];
  const session = new Session({ seed: map.seed, tier: map.tier, controller: 'human', agent: inPageAgent(), mapId: map.id });
  for (let i = 0; i < 90; i++) session.update(1 / 60, { move: 3, dash: false, pulse: false });
  const tick = session.sim.elapsedTicks;
  session.setController('agent');
  for (let i = 0; !session.done && i < 20000; i++) session.update(1 / 60, null);
  assert.ok(session.sim.elapsedTicks > tick);
  assert.equal(session.runMode, 'hybrid');
});
