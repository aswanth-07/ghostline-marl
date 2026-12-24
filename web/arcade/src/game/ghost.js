// Record on an independent recurrent state. Yield on the main thread so a
// long heist never freezes manual controls when workers are unavailable.
import { POLICY_REPEAT } from '../core/config.js';
import { ObservationEncoder, createObservation } from '../core/observation.js';
import { createMission } from './tactical.js';

export async function recordTrajectory(ghostNet, seed, tier, tactical, background = false) {
  const sim = createMission(seed, tier, tactical);
  const encoder = new ObservationEncoder(sim);
  encoder.reset();
  const obsBuf = createObservation();
  const samples = [];
  const sampleStride = 3; // 20 Hz ghost keyframes (smoothly interpolated at 60-144 Hz)
  let tick = 0;

  samples.push(sim.player[0], sim.player[1], sim.heading[0], sim.heading[1], 0, sim.data, 0);

  let slice = performance.now();
  while (!sim.terminated && !sim.truncated) {
    if (!background && performance.now() - slice >= 8) {
      await new Promise(resolve => setTimeout(resolve, 0));
      slice = performance.now();
    }
    const obs = encoder.observe(obsBuf);
    const action = ghostNet.step(obs);
    const decoded = ObservationEncoder.sanitize(sim, action);
    for (let step = 0; step < POLICY_REPEAT && !sim.terminated && !sim.truncated; step++) {
      sim.advance(decoded, 1);
      sim.popEvents();
      tick += 1;
      if (tick % sampleStride === 0 || sim.terminated || sim.truncated) {
        const dashing = sim.dashLatched ? 1 : 0;
        const done = sim.terminated || sim.truncated ? 1 : 0;
        samples.push(sim.player[0], sim.player[1], sim.heading[0], sim.heading[1], dashing, sim.data, done);
      }
    }
  }

  return {
    stride: sampleStride,
    ticks: sim.elapsedTicks,
    durationSeconds: sim.elapsedSeconds,
    success: sim.extracted,
    detections: sim.detections,
    damage: sim.damageTaken,
    data: sim.data,
    quota: sim.level.quota,
    samples: new Float32Array(samples),
  };
}
