// JavaScript mirror of the canonical serialisations in
// scripts/export_web_parity.py. Any drift between the two breaks every test.

const view = new DataView(new ArrayBuffer(8));

export function f64(value) {
  view.setFloat64(0, value, true);
  let out = '';
  for (let i = 0; i < 8; i++) out += view.getUint8(i).toString(16).padStart(2, '0');
  return out;
}

export function f32(value) {
  view.setFloat32(0, value, true);
  let out = '';
  for (let i = 0; i < 4; i++) out += view.getUint8(i).toString(16).padStart(2, '0');
  return out;
}

const point = (p) => `${f32(p[0])},${f32(p[1])}`;
const bool = (v) => (v ? 1 : 0);

export function canonicalLevel(level) {
  const lines = [
    ['L', level.seed, level.tier, level.grid.height, level.grid.width, level.quota, level.missionSeconds,
      level.pulseCharges, bool(level.responseDrones), f64(level.droneTraceThreshold)].join(' '),
  ];
  const rows = [];
  for (let y = 0; y < level.grid.height; y++) {
    let row = '';
    for (let x = 0; x < level.grid.width; x++) row += String(level.grid.get(x, y));
    rows.push(row);
  }
  lines.push(`G ${rows.join('/')}`);
  for (const r of level.rooms) {
    lines.push(`R ${r.roomId} ${r.column} ${r.row} ${r.role} ${r.x} ${r.y} ${r.width} ${r.height} ${r.variant}`);
  }
  for (const d of level.doors) lines.push(`D ${d.tile[0]} ${d.tile[1]} ${d.roomA} ${d.roomB}`);
  for (const p of level.props) lines.push(`P ${p.kind} ${p.tileX} ${p.tileY} ${p.width} ${p.height} ${bool(p.blocking)}`);
  for (const t of level.terminals) lines.push(`T ${t.terminalId} ${point(t.position)} ${t.value} ${f64(t.hackSeconds)}`);
  for (const c of level.cameras) {
    lines.push(`C ${c.cameraId} ${point(c.position)} ${f64(c.angle)} ${f64(c.baseAngle)} ${f64(c.sweep)} ${f64(c.speed)}`);
  }
  for (const g of level.guards) lines.push(`U ${g.guardId} ${point(g.position)} ${g.grade} ${g.patrol.map(point).join(';')}`);
  lines.push(`S ${point(level.spawn)}`);
  lines.push(`E ${point(level.extraction)}`);
  for (const roomId of [...level.adjacency.keys()].sort((a, b) => a - b)) {
    lines.push(`A ${roomId}:${level.adjacency.get(roomId).join(',')}`);
  }
  return lines.join('\n');
}

export function canonicalState(sim) {
  const scalars = [
    't', sim.elapsedTicks, point(sim.player), point(sim.velocity), point(sim.heading), sim.integrity,
    f64(sim.trace), f64(sim.traceFloor), f64(sim.maxTrace), f64(sim.dashEnergy), sim.pulseCharges,
    f64(sim.pulseCooldown), f64(sim.damageCooldown), sim.data, bool(sim.extracted), bool(sim.terminated),
    bool(sim.truncated), sim.failReason, bool(sim.lockdown), sim.detections, sim.damageTaken, sim.damageByGuard,
    sim.damageByDrone, sim.pulsesUsed, sim.hacksCompleted, sim.optionalData, f64(sim.distanceTravelled),
    sim.activeHack === null ? -1 : sim.activeHack,
    sim.objectiveTerminalId === null ? -1 : sim.objectiveTerminalId,
    bool(sim.wasSeen), bool(sim.pulseLatched), bool(sim.dashLatched), bool(sim.droneWarningEmitted),
    bool(sim.seenByGuard),
  ];
  const lines = [scalars.join(' ')];
  let explored = '';
  for (const v of sim.explored) explored += v ? '1' : '0';
  lines.push(`x ${explored}`);
  for (const c of sim.level.cameras) {
    lines.push(`c ${c.cameraId} ${f32(c.angle)} ${f64(c.disabledFor)} ${bool(c.detected)} ${f64(c.awareness)}`);
  }
  for (const g of sim.level.guards) {
    lines.push(['g', g.guardId, point(g.position), g.patrolIndex, f32(g.facing), g.mode, f64(g.modeSeconds),
      point(g.lastKnown), point(g.velocity), f64(g.hitCooldown), f64(g.radioJammedFor), f64(g.awareness),
      f64(g.stuckSeconds), f64(g.attackWindup), f64(g.patrolPauseSeconds), g.stimulus].join(' '));
  }
  for (const d of sim.drones) {
    lines.push(`d ${d.droneId} ${point(d.position)} ${f32(d.facing)} ${f64(d.disabledFor)} ${f64(d.hitCooldown)} ${f64(d.attackWindup)}`);
  }
  for (const t of sim.level.terminals) lines.push(`m ${t.terminalId} ${f64(t.progress)} ${bool(t.completed)}`);
  for (const id of [...sim.guardWaypoints.keys()].sort((a, b) => a - b)) {
    const [goal, target] = sim.guardWaypoints.get(id);
    lines.push(`w ${id} ${goal[0]},${goal[1]} ${point(target)}`);
  }
  for (const id of [...sim.droneWaypoints.keys()].sort((a, b) => a - b)) {
    const [goal, target] = sim.droneWaypoints.get(id);
    lines.push(`v ${id} ${goal[0]},${goal[1]} ${point(target)}`);
  }
  return lines.join('\n');
}

export const OBSERVATION_KEYS = ['ego', 'objective', 'local_grid', 'targets', 'target_mask', 'entities', 'entity_mask', 'rays', 'action_mask'];

export function observationBytes(observation) {
  const parts = OBSERVATION_KEYS.map((name) => {
    const value = observation[name];
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  });
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
