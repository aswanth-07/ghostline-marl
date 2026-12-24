// Loads the released FP32 policy weights lazily and serves live decisions
// plus background AI Ghost Race trajectories from a Web Worker, with an
// in-page fallback when workers are unavailable.

import { PolicyNetwork } from '../core/policy.js';
import { recordTrajectory } from './ghost.js';

const release = () => globalThis.GHOSTLINE_RELEASE || null;

export class AgentClient {
  constructor({ inPage = false, downloadTimeoutMs = 30000, decisionTimeoutMs = 15000 } = {}) {
    this.inPage = inPage;
    this.downloadTimeoutMs = downloadTimeoutMs;
    this.decisionTimeoutMs = decisionTimeoutMs;
    this.state = 'idle'; // idle | loading | ready | failed
    this.progress = 0;
    this.error = '';
    this.worker = null;
    this.network = null;
    this.buffer = null;
    this.manifest = null;
    this.pending = new Map();
    this.ghostPending = new Map();
    this.ghostCache = new Map();
    this.nextId = 1;
    this.listeners = new Set();
    this.readyPromise = null;
    this.lastLatency = 0;
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this);
  }

  get parameters() {
    return release()?.manifest.parameters || 0;
  }

  load() {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this.fetchAndStart().catch((error) => {
      this.readyPromise = null;
      this.state = 'failed';
      this.error = String(error && error.message ? error.message : error);
      this.emit();
      throw error;
    });
    return this.readyPromise;
  }

  async fetchAndStart() {
    const info = release();
    if (!info) throw new Error('no policy in this build');
    this.state = 'loading';
    this.progress = 0;
    this.error = '';
    this.emit();
    const buffer = await this.download(info);
    this.progress = 1;
    await this.start(buffer, info.manifest, info.worker);
    this.state = 'ready';
    this.emit();
  }

  async download(info) {
    const controller = new AbortController();
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), this.downloadTimeoutMs);
    };
    arm();
    try {
      const response = await fetch(info.weights, { priority: 'low', signal: controller.signal });
      if (!response.ok) throw new Error(`policy download failed (${response.status})`);
      const total = info.weightsBytes;
      let buffer;
      if (response.body && response.body.getReader) {
        const reader = response.body.getReader();
        const bytes = new Uint8Array(total);
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (received + value.length > total) throw new Error('policy is larger than the release manifest');
          bytes.set(value, received);
          received += value.length;
          arm();
          this.progress = received / total;
          this.emit();
        }
        if (received !== total) throw new Error('policy download was truncated');
        buffer = bytes.buffer;
      } else {
        buffer = await response.arrayBuffer();
        if (buffer.byteLength !== total) throw new Error('policy download was truncated');
      }
      return buffer;
    } catch (error) {
      if (controller.signal.aborted) throw new Error('The download stopped responding. Check your connection and retry.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  async start(buffer, manifest, workerUrl) {
    this.manifest = manifest;
    if (!this.inPage && typeof Worker !== 'undefined' && workerUrl) {
      let worker;
      try {
        worker = new Worker(workerUrl);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('policy worker timed out')), 15000);
          worker.onmessage = (event) => {
            if (event.data.type === 'ready') {
              clearTimeout(timer);
              resolve();
            }
          };
          worker.onerror = (error) => {
            clearTimeout(timer);
            reject(error);
          };
          worker.postMessage({ type: 'init', buffer, manifest }, [buffer]);
        });
        worker.onmessage = (event) => this.receive(event.data);
        worker.onerror = () => this.fail('policy worker stopped');
        this.worker = worker;
        return;
      } catch (error) {
        if (worker) worker.terminate();
        buffer = await this.download(release());
      }
    }
    if (!manifest?.tensors && release()?.manifestUrl) {
      const resp = await fetch(release().manifestUrl);
      if (resp.ok) manifest = await resp.json();
    }
    if (typeof document !== 'undefined' && !globalThis.GHOSTLINE_POLICY_NETWORK && release()?.policyRuntime) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = release().policyRuntime;
        script.onload = resolve;
        script.onerror = () => reject(new Error('policy runtime failed to load'));
        document.head.appendChild(script);
      });
    }
    this.manifest = manifest;
    this.buffer = buffer;
    this.network = new PolicyNetwork(buffer, manifest);
  }

  fail(message) {
    this.state = 'failed';
    this.error = message;
    this.readyPromise = null;
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.network = null;
    this.buffer = null;
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(new Error(message)); }
    this.pending.clear();
    for (const { reject, timer } of this.ghostPending.values()) { clearTimeout(timer); reject(new Error(message)); }
    this.ghostPending.clear();
    this.emit();
  }

  receive(message) {
    if (message.type === 'action') {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      this.lastLatency = message.ms;
      entry.resolve(message);
    } else if (message.type === 'ghost') {
      const entry = this.ghostPending.get(message.id);
      if (!entry) return;
      this.ghostPending.delete(message.id);
      clearTimeout(entry.timer);
      entry.resolve(message.ghost);
    }
  }

  reset() {
    if (this.worker) this.worker.postMessage({ type: 'reset' });
    if (this.network) this.network.reset();
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(new Error('reset')); }
    this.pending.clear();
  }

  decideSync(observation) {
    if (this.state !== 'ready' || !this.network) return null;
    const started = performance.now();
    const action = this.network.step(observation);
    this.lastLatency = performance.now() - started;
    return {
      action, value: this.network.value, probabilities: this.network.probabilities.slice(),
      hidden: this.network.hidden.slice(), ms: this.lastLatency,
    };
  }

  decide(observation) {
    if (this.state !== 'ready') return Promise.reject(new Error('policy not ready'));
    if (this.worker) {
      const id = this.nextId++;
      const obs = {};
      for (const [key, value] of Object.entries(observation)) obs[key] = value.slice();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => this.fail('The AI stopped responding. Restart its run or continue yourself.'), this.decisionTimeoutMs);
        this.pending.set(id, { resolve, reject, timer });
        this.worker.postMessage({ type: 'step', id, obs });
      });
    }
    const started = performance.now();
    const action = this.network.step(observation);
    this.lastLatency = performance.now() - started;
    return Promise.resolve({
      action, value: this.network.value, probabilities: this.network.probabilities.slice(),
      hidden: this.network.hidden.slice(), ms: this.lastLatency,
    });
  }

  // Record a complete deterministic AI Ghost trajectory for the given (seed, tier)
  // in the background worker so human players can race the neural policy live.
  async recordGhost(seed, tier, tactical = false) {
    const key = `${tier}:${seed}:${tactical ? 't' : 'v1'}`;
    if (this.ghostCache.has(key)) return this.ghostCache.get(key);
    await this.load();
    if (this.ghostCache.has(key)) return this.ghostCache.get(key);

    let ghost;
    if (this.worker) {
      const id = this.nextId++;
      ghost = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.ghostPending.delete(id);
          reject(new Error('ghost simulation timed out'));
        }, 90000);
        this.ghostPending.set(id, { resolve, reject, timer });
        this.worker.postMessage({ type: 'ghost', id, seed, tier, tactical });
      });
    } else if (this.buffer && this.manifest) {
      const ghostNet = new PolicyNetwork(this.buffer, this.manifest);
      ghost = await recordTrajectory(ghostNet, seed, tier, tactical);
    } else {
      throw new Error('policy unavailable for ghost race');
    }

    if (this.ghostCache.size > 12) {
      const first = this.ghostCache.keys().next().value;
      this.ghostCache.delete(first);
    }
    this.ghostCache.set(key, ghost);
    return ghost;
  }
}
