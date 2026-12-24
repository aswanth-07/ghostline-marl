import { TIERS } from '../core/config.js';
import { TACTICAL_SPECS } from './tactical.js';

export const SHOWCASE_ID = 'core';
// Rename this whenever the buildings change, so a best time is only ever
// compared with runs through the same floors.
export const HEIST_LAYOUT = 'heist-2';
const EARLIER_HEISTS = ['heist-1'];
// A custom run at the same numeric seed must never advance the campaign. A
// sector cleared in an earlier edition of its building stays cleared.
export function campaign(store, maps) {
  const cleared = maps.filter(m => store.best(bestKey(m, true))
    || EARLIER_HEISTS.some(layout => store.best(`${m.tier}:${m.seed}:${layout}`)));
  return { next: maps.find(m => !cleared.includes(m)) || maps[0], cleared: cleared.length };
}
export const RANKS = ['S', 'A', 'B', 'C', 'D'];

export function humanComparison(result, map) {
  if (!result || result.controller !== 'human' || !result.success || !map.record || result.tactical) return null;
  if (result.seed !== map.seed || result.tier !== map.tier) return null;
  return { referenceSeconds: map.record.seconds, delta: result.durationSeconds - map.record.seconds };
}

export function aiRecord(map, tactical) {
  if (!map) return null;
  if (tactical && !map.tacticalRecord) return null;
  if (tactical) return { ...map.tacticalRecord, layout: 'tactical' };
  return map.record ? { ...map.record, layout: 'v1' } : null;
}

// Personal-best storage key: one entry per sector seed and layout.
export function bestKey(map, tactical) {
  return `${map.tier}:${map.seed}:${tactical ? (map.id === 'random' ? `${HEIST_LAYOUT}-custom` : HEIST_LAYOUT) : 'v1'}`;
}

// Security a sector deploys, from the same spec tables the generators use.
export function threatIntel(tier, tactical) {
  const spec = tactical ? TACTICAL_SPECS[tier] : null;
  const base = TIERS[tier];
  if (!base) return null;
  const drones = spec ? Boolean(spec.drones) && spec.droneTrace <= 100 : Boolean(base.responseDrones);
  return {
    guards: spec ? spec.guards : base.guards,
    cameras: spec ? spec.cameras : base.cameras,
    drones,
    droneTrace: drones ? Math.round(spec ? spec.droneTrace : base.droneTraceThreshold) : null,
    pulses: spec ? spec.pulseCharges : base.pulseCharges,
    seconds: base.missionSeconds,
    quota: base.quota,
  };
}

// Tactical ranks use a human sector par. Benchmark keeps its recorded pace.
export function parSeconds(result, map, tactical) {
  if (tactical) return TACTICAL_SPECS[result.tier].par;
  const record = aiRecord(map, tactical);
  const sameLayout = record && record.layout === (tactical ? 'tactical' : 'v1');
  if (sameLayout && result.seed === map.seed && result.tier === map.tier) return record.seconds;
  return Math.max(10, ((result.durationSeconds || 0) + (result.remainingSeconds || 0)) * 0.15);
}

// Rank points out of 100 for an extraction. Speed against par (at most 45),
// detections (at most 30), integrity lost and a full lockdown cost points;
// finishing under par earns nothing extra, and a clean extraction never
// drops below B. Rounded so thresholds are exact.
export function rankPoints(result, map, tactical = Boolean(result && result.tactical)) {
  const slow = Math.max(0, result.durationSeconds / parSeconds(result, map || {}, tactical) - 1);
  const points = 100
    - Math.min(tactical ? 25 : 45, slow * 50)
    - Math.min(30, (result.detections || 0) * 6)
    - (result.damage || 0) * 15
    - (result.lockdown ? (tactical ? 10 : 12) : 0);
  return Math.round(points * 1000) / 1000;
}

// S (90+), A (75+), B (55+) or C for an extraction; D for a failed mission.
export function missionRank(result, map, tactical = Boolean(result && result.tactical)) {
  if (!result || !result.success) return 'D';
  const points = rankPoints(result, map, tactical);
  return points >= 90 ? 'S' : points >= 75 ? 'A' : points >= 55 ? 'B' : 'C';
}

export function missionGoal(sim) {
  const h = sim.level?.heist;
  if (h) {
    if (sim.quotaMet) return 'Escape to the green pad';
    if (h.alarmTick !== null) return 'Download the central vault';
    return 'Access keys ' + sim.hacksCompleted + '/' + h.keys.length;
  }
  return sim.quotaMet ? 'Reach the green extraction relay' : `Link data: ${sim.data} / ${sim.level.quota}`;
}

export function playHint(sim) {
  if (sim.quotaMet) return 'Quota secured. Follow the green extraction cue and get out.';
  if (sim.activeHack !== null) return 'Linking data. Stay inside the amber ring until the download finishes.';
  if (sim.damageCooldown > 0) return 'You took damage. Move behind a wall and break line of sight.';
  if (sim.trace > 65) return 'Trace is high. Leave vision cones and break line of sight to recover.';
  if (sim.level.heist) return 'Hold inside each key ring. The last key sounds the alarm and opens the vault.';
  return 'Enter an amber terminal ring to link data automatically. Dash is fast, but noisy.';
}

const EVENTS = {
  vault_open: { text: 'Vault open. Alarm triggered. Get the central download.', tone: 'danger', priority: 9 },
  backup: { text: 'Backup moving in. Break sight before the next corner.', tone: 'danger', priority: 5 },
  system_offline: { text: 'System key linked. Override active for 12 seconds.', tone: 'pulse', priority: 6 },
  pursuit: { text: 'Guard rushing. Turn a corner or pulse now.', tone: 'danger', priority: 6 },
  escape: { text: 'Vault secured. Get to the green pad.', tone: 'success', priority: 9 },
  hack_complete: { text: 'Data linked. The quota is getting closer.', tone: 'data', priority: 3 },
  detected: { text: 'Detected. Security is raising the runner’s trace.', tone: 'danger', priority: 5 },
  pulse: { text: 'Disruption pulse. Nearby electronics are temporarily disabled.', tone: 'pulse', priority: 4 },
  quota_met: { text: 'Quota secured. The green extraction relay is open.', tone: 'success', priority: 8 },
  damage: { text: 'Integrity lost. The runner has a brief recovery window.', tone: 'danger', priority: 7 },
  drone_warning: { text: 'Trace critical. A response drone is coming.', tone: 'danger', priority: 6 },
  drone_deployed: { text: 'A response drone has joined the pursuit.', tone: 'danger', priority: 6 },
  lockdown: { text: 'Lockdown. Every sensor in the facility is hunting the runner.', tone: 'danger', priority: 7 },
  guard_alerted: { text: 'A guard has eyes on the runner. Break line of sight.', tone: 'danger', priority: 4 },
  guard_searching: { text: 'Contact lost. Guards are sweeping the last known position.', tone: 'danger', priority: 3 },
  guard_investigating: { text: 'A guard heard something and is moving to check it.', tone: 'danger', priority: 2 },
  camera_lock: { text: 'Camera lock. Security is being dispatched to the feed.', tone: 'danger', priority: 4 },
  radio: { text: 'Radio chatter. A guard is moving to the last report.', tone: 'danger', priority: 2 },
  extracted: { text: 'Extracted. The mission is complete.', tone: 'success', priority: 10 },
  failure: { text: 'The mission ended before extraction.', tone: 'danger', priority: 10 },
};

export class MissionCues {
  constructor(sim) {
    this.current = { text: 'Steal the data quota, then reach the green extraction relay.', tone: 'data', priority: 0 };
    this.heist = sim?.level.heist;
    if (this.heist) this.current.text = 'Collect every key. The last one opens the vault and sounds the alarm.';
    this.remaining = 4;
  }

  ingest(events) {
    let cue = null;
    for (const event of events) {
      const candidate = this.heist && event.kind === 'hack_complete'
        ? { text: 'Key linked. Check the map for your next approach.', tone: 'data', priority: 3 }
        : EVENTS[event.kind];
      if (candidate && (!cue || candidate.priority > cue.priority)) cue = candidate;
    }
    if (cue && (this.remaining <= 0 || cue.priority >= this.current.priority)) {
      this.current = cue;
      this.remaining = 3.5;
    }
  }

  update(dt, sim) {
    this.remaining -= dt;
    if (this.remaining > 0) return;
    const text = this.heist ? missionGoal(sim) : sim.quotaMet ? 'The quota is secured. The runner can now extract.' : sim.activeHack !== null ? 'Inside a terminal ring: data is downloading automatically.' : 'The runner is moving through the facility toward the data quota.';
    if (this.current.priority > 0 || this.current.text !== text) this.current = { text, tone: sim.quotaMet ? 'success' : 'data', priority: 0 };
  }
}
