// One mission: the deterministic simulation, whoever is driving it, smooth
// presentation interpolation snapshots, and read-only neural telemetry logs.
//
// Agent decisions follow the evaluated GhostlineEnv-v1 contract bit-for-bit:
// observations are taken at each 6-tick boundary, masked actions keep only
// their movement, and simulation time waits until the decision arrives.

import { POLICY_REPEAT, SIM_HZ } from '../core/config.js';
import { decodeAction, missionScore } from '../core/simulation.js';
import { ObservationEncoder, createObservation } from '../core/observation.js';
import { SecurityMonitor } from './security.js';
import { createMission } from './tactical.js';

const DT = 1 / SIM_HZ;
const IDLE = { move: 0, dash: false, pulse: false };

export class Session {
  constructor({ seed, tier, controller, agent, mapId = null, tactical = false }) {
    this.seed = seed;
    this.tier = tier;
    this.mapId = mapId;
    this.tactical = Boolean(tactical);
    this.sim = createMission(seed, tier, this.tactical);
    this.agent = agent;
    // Read-only alarm summary and derived presentation events (both modes).
    this.security = new SecurityMonitor(this.sim);
    this.encoder = new ObservationEncoder(this.sim);
    this.encoder.reset();
    this.observation = createObservation();
    this.lastObservation = null;
    this.controller = controller;
    this.runMode = controller;
    this.speed = 1;
    this.accumulator = 0;
    this.paused = false;
    this.agentTick = 0;
    this.decided = false;
    this.requesting = false;
    this.action = 0;
    this.brain = null;
    this.decisions = 0;
    this.actionCounts = new Array(36).fill(0);
    this.humanAction = IDLE;
    this.listeners = [];
    this.result = null;
    this.path = [[this.sim.player[0], this.sim.player[1]]];
    this.traceCurve = [0];
    this.markers = [];
    this.startedAt = performance.now();
    this.generation = 0;
    this.disposed = false;

    // Smooth sub-tick interpolation snapshots (presentation only)
    this.prevPlayer = [this.sim.player[0], this.sim.player[1]];
    this.prevGuards = this.sim.level.guards.map((g) => [g.position[0], g.position[1]]);
    this.prevDrones = [];

    // Smooth ML Inspector telemetry history (read-only derived measurements)
    this.valueHistory = [];
    this.latencyHistory = [];
    this.entropy = 0;
    this.hiddenNorm = 0;
    this.hiddenDrift = 0;
    this.prevHidden = null;
    this.pendingValueEvent = null;

    if (controller === 'agent') this.agent.reset();
  }

  onEvents(listener) {
    this.listeners.push(listener);
  }

  get done() {
    return this.sim.terminated || this.sim.truncated;
  }

  get waitingForAgent() {
    return this.controller === 'agent' && !this.done && (this.agent.state !== 'ready' || this.requesting);
  }

  get interpAlpha() {
    if (this.paused || this.done || this.waitingForAgent) return 1;
    const raw = this.accumulator / DT;
    return raw < 0 ? 0 : raw > 1 ? 1 : raw;
  }

  setController(controller) {
    if (controller === this.controller || this.done || this.disposed) return;
    this.generation += 1;
    this.requesting = false;
    this.decided = false;
    if (this.sim.elapsedTicks > 0) this.runMode = 'hybrid';
    else this.runMode = controller;
    this.controller = controller;
    if (controller === 'agent') {
      this.encoder = new ObservationEncoder(this.sim);
      this.agent.reset();
      this.agentTick = 0;
      this.decided = false;
      this.requesting = false;
      this.prevHidden = null;
    }
  }

  dispose() {
    this.disposed = true;
    this.paused = true;
    this.generation += 1;
    this.listeners.length = 0;
  }

  snapshotPositions() {
    this.prevPlayer[0] = this.sim.player[0];
    this.prevPlayer[1] = this.sim.player[1];
    const guards = this.sim.level.guards;
    for (let i = 0; i < guards.length; i++) {
      this.prevGuards[i][0] = guards[i].position[0];
      this.prevGuards[i][1] = guards[i].position[1];
    }
    this.prevDrones = this.sim.drones.map((d) => [d.position[0], d.position[1]]);
  }

  update(frameSeconds, humanAction) {
    this.humanAction = humanAction || IDLE;
    if (this.paused || this.done || this.disposed) return;
    this.accumulator = Math.min(this.accumulator + Math.min(frameSeconds, 0.1) * this.speed, 0.2 * this.speed + DT);
    this.pump();
  }

  pump() {
    while (this.accumulator >= DT && !this.done && !this.paused && !this.disposed) {
      let action;
      if (this.controller === 'agent') {
        if (this.agent.state !== 'ready') return;
        if (this.agentTick % POLICY_REPEAT === 0 && !this.decided) {
          this.requestDecision();
          if (!this.decided) return;
        }
        action = this.decoded;
      } else {
        action = this.humanAction;
      }
      this.snapshotPositions();
      this.sim.advance(action, 1);
      this.accumulator -= DT;
      if (this.controller === 'agent') {
        this.agentTick += 1;
        if (this.agentTick % POLICY_REPEAT === 0) this.decided = false;
      }
      this.afterTick();
    }
  }

  requestDecision() {
    if (this.requesting) return;
    this.requesting = true;
    const observation = this.encoder.observe(this.observation);
    this.lastObservation = {
      ego: observation.ego.slice(),
      objective: observation.objective.slice(),
      local_grid: observation.local_grid.slice(),
      rays: observation.rays.slice(),
      targets: observation.targets.slice(),
      target_mask: observation.target_mask.slice(),
      entities: observation.entities.slice(),
      entity_mask: observation.entity_mask.slice(),
      action_mask: observation.action_mask.slice(),
    };
    const immediate = this.agent.decideSync(observation);
    if (immediate) {
      this.accept(immediate);
      return;
    }
    const tickAtRequest = this.sim.elapsedTicks;
    const generation = this.generation;
    this.agent.decide(observation).then((result) => {
      if (this.disposed || generation !== this.generation || this.controller !== 'agent' || this.sim.elapsedTicks !== tickAtRequest) return;
      this.accept(result);
      this.pump();
    }).catch(() => {
      if (generation === this.generation && !this.disposed) this.requesting = false;
    });
  }

  accept(result) {
    this.requesting = false;
    this.action = result.action;
    this.decoded = ObservationEncoder.sanitize(this.sim, result.action);
    this.brain = result;
    this.decided = true;
    this.decisions += 1;
    this.actionCounts[result.action] += 1;

    // Derived live ML telemetry for the Neural Policy Inspector
    if (typeof result.value === 'number') {
      this.valueHistory.push({ v: result.value, event: this.pendingValueEvent });
      this.pendingValueEvent = null;
      if (this.valueHistory.length > 84) this.valueHistory.shift();
    }
    if (typeof result.ms === 'number') {
      this.latencyHistory.push(result.ms);
      if (this.latencyHistory.length > 36) this.latencyHistory.shift();
    }
    if (result.probabilities) {
      let h = 0;
      const probs = result.probabilities;
      for (let i = 0; i < probs.length; i++) {
        const p = probs[i];
        if (p > 1e-7) h -= p * Math.log(p);
      }
      this.entropy = h;
    }
    if (result.hidden) {
      const hidden = result.hidden;
      let normSq = 0;
      let driftSq = 0;
      const prev = this.prevHidden;
      for (let i = 0; i < hidden.length; i++) {
        const v = hidden[i];
        normSq += v * v;
        if (prev) {
          const d = v - prev[i];
          driftSq += d * d;
        }
      }
      this.hiddenNorm = Math.sqrt(normSq);
      this.hiddenDrift = prev ? Math.sqrt(driftSq) : 0;
      this.prevHidden = hidden.slice();
    }
  }

  afterTick() {
    const sim = this.sim;
    const events = sim.popEvents();
    this.security.observe(sim, events);
    for (const event of events) {
      if (event.kind === 'detected' || event.kind === 'damage' || event.kind === 'pulse' || ['hack_complete', 'vault_open', 'escape', 'drone_deployed'].includes(event.kind)) {
        this.markers.push({ kind: event.kind, x: event.x, y: event.y, tick: sim.elapsedTicks });
        this.pendingValueEvent = event.kind;
      }
    }
    if (sim.elapsedTicks % 10 === 0) this.path.push([sim.player[0], sim.player[1]]);
    if (sim.elapsedTicks % 30 === 0) this.traceCurve.push(sim.trace);
    for (const listener of this.listeners) listener(events, this);
    if (this.done && !this.result) this.finish();
  }

  finish() {
    const sim = this.sim;
    this.path.push([sim.player[0], sim.player[1]]);
    this.traceCurve.push(sim.trace);
    const h = sim.level.heist;
    this.result = {
      ...sim.terminalInfo(),
      ...(h ? {
        keys: h.keys.filter(t => t.completed).length, beforeAlarm: h.beforeAlarm ?? sim.detections,
        alarmSeconds: h.alarmTick === null ? null : h.alarmTick / SIM_HZ,
        vaultSeconds: h.escapeTick === null ? null : (h.escapeTick - h.alarmTick) / SIM_HZ,
        escapeSeconds: h.escapeTick === null ? null : (sim.elapsedTicks - h.escapeTick) / SIM_HZ,
      } : {}),
      controller: this.runMode,
      score: missionScore(sim),
      decisions: this.decisions,
      mapId: this.mapId,
      tactical: this.tactical,
    };
  }

  static decode(value) {
    return decodeAction(value);
  }
}
