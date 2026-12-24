import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, sha256, sha256Bytes } from './helpers.js';
import { canonicalState, observationBytes } from './canonical.js';
import { Simulation, decodeAction } from '../src/core/simulation.js';
import { ObservationEncoder, createObservation } from '../src/core/observation.js';

const policyEpisodes = loadFixture('policy-episodes');
const humanEpisodes = loadFixture('human-episodes');

const stateDigest = (sim) => sha256(canonicalState(sim), 16);
const obsDigest = (obs) => sha256Bytes(observationBytes(obs), 16);

export function replayPolicyEpisode(episode) {
  const sim = new Simulation(episode.seed, episode.tier);
  const encoder = new ObservationEncoder(sim);
  encoder.reset();
  const observation = createObservation();
  encoder.observe(observation);
  const failures = [];
  if (obsDigest(observation) !== episode.obs[0]) failures.push('obs@0');
  if (stateDigest(sim) !== episode.state[0]) failures.push('state@0');
  episode.actions.forEach((action, index) => {
    if (failures.length) return;
    encoder.step(action, observation);
    if (stateDigest(sim) !== episode.state[index + 1]) failures.push(`state@${index + 1}`);
    if (obsDigest(observation) !== episode.obs[index + 1]) failures.push(`obs@${index + 1}`);
  });
  return { sim, failures };
}

test('policy episodes replay with identical observations and states', () => {
  const report = [];
  for (const episode of policyEpisodes.episodes) {
    const { sim, failures } = replayPolicyEpisode(episode);
    if (failures.length) report.push(`${episode.seed}/${episode.tier}: first divergence ${failures[0]}`);
    else {
      assert.equal(sim.extracted, episode.success);
      assert.equal(sim.failReason, episode.fail_reason);
      assert.equal(sim.elapsedTicks, episode.ticks);
    }
  }
  assert.deepEqual(report, []);
});

test('human-style episodes replay tick for tick', () => {
  const report = [];
  for (const episode of humanEpisodes.episodes) {
    const sim = new Simulation(episode.seed, episode.tier);
    const checkpoints = new Map(episode.state.map(([tick, digest]) => [tick, digest]));
    let ticks = 0;
    let failure = null;
    if (stateDigest(sim) !== checkpoints.get(0)) failure = 'tick 0';
    for (const [value, hold] of episode.runs) {
      if (failure) break;
      const action = decodeAction(value);
      for (let i = 0; i < hold; i++) {
        if (sim.terminated || sim.truncated || ticks >= episode.max_ticks) break;
        sim.advance(action, 1);
        ticks += 1;
        if (ticks % 15 === 0 && checkpoints.has(ticks) && stateDigest(sim) !== checkpoints.get(ticks)) {
          failure = `tick ${ticks}`;
          break;
        }
      }
    }
    const final = episode.state[episode.state.length - 1];
    if (!failure && (ticks !== final[0] || stateDigest(sim) !== final[1])) failure = `final tick ${ticks}`;
    if (failure) report.push(`${episode.seed}/${episode.tier}: ${failure}`);
  }
  assert.deepEqual(report, []);
});
