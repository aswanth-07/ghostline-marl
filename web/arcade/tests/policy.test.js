import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadFixture, hexToF32, REPO } from './helpers.js';
import { packPolicy } from '../tools/onnx.mjs';
import { PolicyNetwork } from '../src/core/policy.js';
import { Simulation } from '../src/core/simulation.js';
import { ObservationEncoder, createObservation } from '../src/core/observation.js';

const episodes = loadFixture('policy-episodes').episodes;
const { blob, manifest } = packPolicy(join(REPO, 'models', 'ghostline-policy.onnx'));

test('packed policy carries the released contract metadata', () => {
  assert.equal(manifest.parameters, 1452839);
  assert.equal(manifest.hidden, 384);
  assert.equal(manifest.contract, 'GhostlineEnv-v2');
  assert.equal(manifest.fingerprint, '521c449a8bd9a540977a918f5b094dd3aeff44cc579a55f75e22a74bab20e129');
});

test('JavaScript policy reproduces ONNX Runtime decisions', () => {
  const network = new PolicyNetwork(blob.buffer, manifest);
  let decisions = 0;
  let agreements = 0;
  let maxLogitError = 0;
  let maxValueError = 0;
  let elapsed = 0;
  for (const episode of episodes) {
    const sim = new Simulation(episode.seed, episode.tier);
    const encoder = new ObservationEncoder(sim);
    const observation = createObservation();
    encoder.reset();
    encoder.observe(observation);
    network.reset();
    episode.actions.forEach((recorded, index) => {
      const started = performance.now();
      const action = network.step(observation);
      elapsed += performance.now() - started;
      decisions += 1;
      if (action === recorded) agreements += 1;
      if (index < episode.logits.length) {
        episode.logits[index].forEach((hex, a) => {
          const expected = hexToF32(hex);
          if (expected > -1e8) maxLogitError = Math.max(maxLogitError, Math.abs(network.logits[a] - expected));
        });
        maxValueError = Math.max(maxValueError, Math.abs(network.value - hexToF32(episode.values[index])));
      }
      // Teacher forcing keeps the trajectory on the recorded path.
      encoder.step(recorded, observation);
    });
  }
  console.log(`policy parity: ${agreements}/${decisions} actions, max |dlogit| ${maxLogitError.toExponential(2)}, `
    + `max |dvalue| ${maxValueError.toExponential(2)}, ${(elapsed / decisions).toFixed(2)} ms/decision`);
  assert.equal(agreements, decisions);
  assert.ok(maxLogitError < 1e-3);
  assert.ok(maxValueError < 1e-3);
});

test('closed-loop JavaScript agent completes the showcase contracts', () => {
  const network = new PolicyNetwork(blob.buffer, manifest);
  for (const episode of episodes.slice(0, 7)) {
    const sim = new Simulation(episode.seed, episode.tier);
    const encoder = new ObservationEncoder(sim);
    const observation = createObservation();
    encoder.reset();
    encoder.observe(observation);
    network.reset();
    const actions = [];
    while (!sim.terminated && !sim.truncated) {
      const action = network.step(observation);
      actions.push(action);
      encoder.step(action, observation);
    }
    assert.equal(sim.extracted, episode.success, `${episode.seed}/${episode.tier}`);
    assert.deepEqual(actions, episode.actions, `${episode.seed}/${episode.tier} action sequence`);
  }
});
