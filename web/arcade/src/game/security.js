// Facility alarm state for presentation. The monitor watches the simulation
// once per tick, summarises who is aware of the runner, and turns guard and
// camera state changes into presentation events (barks, rings, sounds).
// It only reads the simulation, so it runs identically in v1 and Tactical.

import { GUARD_MODE, SIM_HZ, TRACE_MAX } from '../core/config.js';

export const ALARM = Object.freeze({ CALM: 0, CAUTION: 1, ALERT: 2, LOCKDOWN: 3 });
export const ALARM_NAMES = ['CALM', 'CAUTION', 'ALERT', 'LOCKDOWN'];

const { SUSPICIOUS, INVESTIGATE, SEARCH, CHASE, RETURN } = GUARD_MODE;
const NOTICE = 0.05;
const TRACKED = 0.02;
// A lower phase must hold this long before the alarm steps down, so a cone
// brushing past the runner does not flicker the music and HUD.
const STEP_DOWN_SECONDS = 0.6;

const GUARD_EVENTS = {
  [SUSPICIOUS]: 'guard_suspicious',
  [INVESTIGATE]: 'guard_investigating',
  [CHASE]: 'guard_alerted',
  [RETURN]: 'guard_returning',
};

function push(events, kind, position, value) {
  events.push({ kind, x: position[0], y: position[1], value });
}

export class SecurityMonitor {
  constructor(sim) {
    this.status = {
      phase: ALARM.CALM,
      phaseSeconds: 0,
      pursuers: 0,
      searchers: 0,
      cameraLocks: 0,
      exposure: 0,
      threats: [],
      lastSeenSeconds: null,
    };
    this.pool = [];
    this.bind(sim);
  }

  // Track a (new) level: previous-tick sensor state starts from the live state.
  bind(sim) {
    const { guards, cameras } = sim.level;
    this.level = sim.level;
    this.ticks = sim.elapsedTicks;
    this.stepDown = 0;
    this.guardMode = Int8Array.from(guards, (g) => g.mode);
    this.guardAware = Float64Array.from(guards, (g) => g.awareness);
    this.camAware = Float64Array.from(cameras, (c) => c.awareness);
    this.camLocked = Uint8Array.from(cameras, (c) => (c.detected ? 1 : 0));
    this.camOff = Float64Array.from(cameras, (c) => c.disabledFor);
    const s = this.status;
    s.phase = ALARM.CALM;
    s.phaseSeconds = 0;
    s.lastSeenSeconds = null;
  }

  threat(n, kind, index, position, awareness, mode) {
    const t = this.pool[n] || (this.pool[n] = { kind, index, x: 0, y: 0, awareness: 0, mode: 0 });
    t.kind = kind;
    t.index = index;
    t.x = position[0];
    t.y = position[1];
    t.awareness = awareness;
    t.mode = mode;
    this.status.threats[n] = t;
    return n + 1;
  }

  // Called once per simulation tick with that tick's events. Never writes to
  // `sim`; appends derived presentation events to `events`.
  observe(sim, events = []) {
    const level = sim.level;
    if (level !== this.level || level.guards.length !== this.guardMode.length || level.cameras.length !== this.camAware.length) {
      this.bind(sim);
    }
    const s = this.status;
    const dt = Math.max(0, sim.elapsedTicks - this.ticks) / SIM_HZ;
    this.ticks = sim.elapsedTicks;
    let pursuers = 0;
    let searchers = 0;
    let locks = 0;
    let noticing = false;
    let seen = false;
    let exposure = 0;
    let n = 0;

    const guards = level.guards;
    for (let i = 0; i < guards.length; i++) {
      const g = guards[i];
      const mode = g.mode;
      const before = this.guardMode[i];
      if (mode !== before) {
        const kind = mode === SEARCH ? (before === CHASE ? 'guard_searching' : null) : GUARD_EVENTS[mode];
        if (kind) push(events, kind, g.position, i);
      }
      if (mode === CHASE) pursuers += 1;
      else if (mode === SUSPICIOUS || mode === INVESTIGATE || mode === SEARCH) searchers += 1;
      if (g.awareness > NOTICE) noticing = true;
      if (g.awareness > this.guardAware[i] || g.awareness >= 1) seen = true;
      if (g.awareness > exposure) exposure = g.awareness;
      if (g.awareness > TRACKED || mode === CHASE) n = this.threat(n, 'guard', i, g.position, g.awareness, mode);
      this.guardMode[i] = mode;
      this.guardAware[i] = g.awareness;
    }

    const cameras = level.cameras;
    for (let i = 0; i < cameras.length; i++) {
      const c = cameras[i];
      const live = !(c.disabledFor > 0);
      if (!live && !(this.camOff[i] > 0)) push(events, 'camera_offline', c.position, i);
      if (live) {
        if (c.awareness > NOTICE && !(this.camAware[i] > NOTICE)) push(events, 'camera_noticing', c.position, i);
        if (c.detected && !this.camLocked[i]) push(events, 'camera_lock', c.position, i);
        if (c.detected) locks += 1;
        else if (c.awareness > NOTICE) noticing = true;
        if (c.awareness > this.camAware[i] || c.detected) seen = true;
        if (c.awareness > exposure) exposure = c.awareness;
        if (c.awareness > TRACKED || c.detected) n = this.threat(n, 'camera', i, c.position, c.awareness, c.detected ? 1 : 0);
      }
      this.camAware[i] = c.awareness;
      this.camLocked[i] = c.detected ? 1 : 0;
      this.camOff[i] = c.disabledFor;
    }

    for (let i = 0; i < sim.drones.length; i++) {
      const d = sim.drones[i];
      n = this.threat(n, 'drone', i, d.position, d.disabledFor > 0 ? 0 : 1, d.disabledFor > 0 ? 0 : 1);
    }
    s.threats.length = n;

    let target = ALARM.CALM;
    if (sim.lockdown || sim.trace >= TRACE_MAX) target = ALARM.LOCKDOWN;
    else if (pursuers || locks || level.heist?.alarmTick != null) target = ALARM.ALERT;
    else if (searchers || noticing) target = ALARM.CAUTION;

    let phase = s.phase;
    if (target > phase) {
      phase = target;
    } else if (target < phase) {
      this.stepDown += dt;
      if (this.stepDown >= STEP_DOWN_SECONDS) phase = target;
    }
    if (target >= phase) this.stepDown = 0;
    if (phase !== s.phase) {
      s.phase = phase;
      s.phaseSeconds = 0;
      this.stepDown = 0;
      push(events, 'alarm_phase', sim.player, phase);
    } else {
      s.phaseSeconds += dt;
    }

    s.pursuers = pursuers;
    s.searchers = searchers;
    s.cameraLocks = locks;
    s.exposure = exposure > 1 ? 1 : exposure;
    if (seen) s.lastSeenSeconds = sim.elapsedSeconds;
  }
}
