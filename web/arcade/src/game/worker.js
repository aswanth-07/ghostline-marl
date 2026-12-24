// Policy worker: owns the FP32 network weights and recurrent memory so live
// inference and parallel AI Ghost trajectory simulation never block rendering.

import { PolicyNetwork } from '../core/policy.js';
import { recordTrajectory } from './ghost.js';

let network = null;
let sharedBuffer = null;
let sharedManifest = null;

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === 'init') {
    sharedBuffer = message.buffer;
    sharedManifest = message.manifest?.tensors ? message.manifest : globalThis.GHOSTLINE_WORKER_MANIFEST;
    network = new PolicyNetwork(sharedBuffer, sharedManifest);
    self.postMessage({ type: 'ready', parameters: network.parameters });
  } else if (message.type === 'reset') {
    if (network) network.reset();
  } else if (message.type === 'step' && network) {
    const started = performance.now();
    const action = network.step(message.obs);
    self.postMessage({
      type: 'action',
      id: message.id,
      action,
      value: network.value,
      probabilities: network.probabilities.slice(),
      hidden: network.hidden.slice(),
      ms: performance.now() - started,
    });
  } else if (message.type === 'ghost' && sharedBuffer && sharedManifest) {
    const ghost = await recordTrajectory(new PolicyNetwork(sharedBuffer, sharedManifest), message.seed, message.tier, Boolean(message.tactical), true);
    self.postMessage({ type: 'ghost', id: message.id, ghost }, [ghost.samples.buffer]);
  }
};
