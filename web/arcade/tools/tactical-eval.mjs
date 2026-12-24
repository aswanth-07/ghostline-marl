// Headless evaluation of the released policy on Tactical layouts.
//
//   node web/arcade/tools/tactical-eval.mjs                 6 curated sectors
//   node web/arcade/tools/tactical-eval.mjs --seeds 8       + 8 random seeds per level
//   node web/arcade/tools/tactical-eval.mjs --v1            v1 Benchmark layouts instead
//
// Options that do not change the default report:
//   --jobs N        run episodes on N worker threads (same numbers, faster)
//   --offset K      start the random seed series at index K (fresh seeds)
//   --tiers 4,5,6   limit random seeds to these levels
//   --detail        print one line per random seed as well
//   --json          print every row as JSON instead of the report
//
// Runs the exact browser Session (Tactical security layer included) with the
// policy evaluated in-process, and reports outcome, time, detections, damage,
// peak trace and how long the trace sat at the lockdown ceiling.

import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { packPolicy } from './onnx.mjs';
import { PolicyNetwork } from '../src/core/policy.js';
import { Session } from '../src/game/session.js';
import { MAPS } from '../src/game/maps.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const seedsPerLevel = Number(option('--seeds', 0));
const seedOffset = Number(option('--offset', 0));
const jobs = Math.max(1, Number(option('--jobs', 1)));
const tierFilter = option('--tiers', '1,2,3,4,5,6').split(',').map(Number);
const tactical = !args.includes('--v1');
const json = args.includes('--json');
const detail = args.includes('--detail');

let agent = null;
function policyAgent() {
  if (agent) return agent;
  const { blob, manifest } = packPolicy(join(REPO, 'models', 'ghostline-policy.onnx'));
  const network = new PolicyNetwork(blob.buffer.slice(0), manifest);
  agent = {
    state: 'ready',
    reset: () => network.reset(),
    decideSync(observation) {
      const action = network.step(observation);
      return { action, value: network.value, probabilities: network.probabilities, hidden: network.hidden, ms: 0 };
    },
    decide: () => Promise.reject(new Error('unused')),
  };
  return agent;
}

export function runEpisode(seed, tier, { tacticalMode = tactical, mapId = null } = {}) {
  const session = new Session({ seed, tier, controller: 'agent', agent: policyAgent(), mapId, tactical: tacticalMode });
  let ceilingTicks = 0;
  let pursuitPeak = 0;
  session.onEvents(() => {
    if (session.sim.trace >= 99.5) ceilingTicks += 1;
    let chasing = 0;
    for (const g of session.sim.level.guards) if (g.mode === 4) chasing += 1;
    pursuitPeak = Math.max(pursuitPeak, chasing);
  });
  for (let i = 0; !session.done && i < 400000; i++) session.update(1 / 60, null);
  const r = session.result;
  return {
    seed, tier, mapId,
    success: r.success, fail: r.failReason, seconds: +r.durationSeconds.toFixed(1),
    detections: r.detections, damage: r.damage, maxTrace: +r.maxTrace.toFixed(0),
    ceilingSeconds: +(ceilingTicks / 60).toFixed(1), pursuitPeak,
    guards: session.sim.level.guards.length, cameras: session.sim.level.cameras.length,
  };
}

function summarize(rows, label) {
  const n = rows.length;
  const ok = rows.filter((r) => r.success).length;
  const mean = (k) => (rows.reduce((s, r) => s + r[k], 0) / Math.max(1, n)).toFixed(1);
  console.log(`${label}: ${ok}/${n} extracted · mean ${mean('seconds')}s · det ${mean('detections')} · dmg ${mean('damage')} · ceiling ${mean('ceilingSeconds')}s · pursuers ${mean('pursuitPeak')}`);
}

function rowLine(label, row) {
  return `${label.padEnd(10)} L${row.tier} ${row.success ? 'EXTRACT' : `FAIL(${row.fail})`} ${row.seconds}s  G${row.guards}/C${row.cameras}  det ${row.detections}  dmg ${row.damage}  maxTrace ${row.maxTrace}  ceiling ${row.ceilingSeconds}s  pursuers ${row.pursuitPeak}`;
}

function plan() {
  const tasks = MAPS.map((map) => ({ seed: map.seed, tier: map.tier, mapId: map.id }));
  if (seedsPerLevel > 0) {
    for (let tier = 1; tier <= 6; tier++) {
      if (!tierFilter.includes(tier)) continue;
      for (let k = seedOffset; k < seedOffset + seedsPerLevel; k++) {
        tasks.push({ seed: 2_000_000 + tier * 10_007 + k * 97, tier, mapId: null });
      }
    }
  }
  return tasks;
}

async function runAll(tasks) {
  if (jobs <= 1) return tasks.map((t) => runEpisode(t.seed, t.tier, { mapId: t.mapId }));
  const results = new Array(tasks.length);
  const lanes = Array.from({ length: Math.min(jobs, tasks.length) }, () => []);
  tasks.forEach((task, index) => lanes[index % lanes.length].push({ ...task, index }));
  await Promise.all(lanes.map((lane) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { lane, tactical }, argv: [] });
    worker.on('message', (rows) => {
      for (const row of rows) results[row.index] = row.result;
    });
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
  return results;
}

async function main() {
  const t0 = Date.now();
  const tasks = plan();
  const rows = await runAll(tasks);
  const curated = rows.slice(0, MAPS.length);
  if (!json) {
    curated.forEach((row) => console.log(rowLine(row.mapId, row)));
    summarize(curated, 'curated');
  }
  if (seedsPerLevel > 0) {
    const extra = rows.slice(MAPS.length);
    for (let tier = 1; tier <= 6; tier++) {
      const tierRows = extra.filter((r) => r.tier === tier);
      if (!tierRows.length || json) continue;
      if (detail) tierRows.forEach((row) => console.log(rowLine(`#${row.seed}`, row)));
      summarize(tierRows, `random L${tier}`);
    }
    if (!json) summarize(extra, 'random all');
  }
  if (json) console.log(JSON.stringify(rows));
  else console.log(`(${((Date.now() - t0) / 1000).toFixed(1)}s, ${tactical ? 'tactical' : 'v1'})`);
}

if (isMainThread) {
  await main();
} else {
  const { lane, tactical: tacticalMode } = workerData;
  parentPort.postMessage(lane.map((task) => ({
    index: task.index,
    result: runEpisode(task.seed, task.tier, { tacticalMode, mapId: task.mapId }),
  })));
}
