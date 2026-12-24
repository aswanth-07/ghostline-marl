// What does a team do to a runner? The same nights for every team, side by side.
//   node src/heist/rl/team/nights.mjs [difficulty] [nights] [teams] [runner]
//   node src/heist/rl/team/nights.mjs 3 60 none,rule skilled
//   node src/heist/rl/team/nights.mjs 3 60 none,rule hands:expert
// Teams: none (the script), carry (minds that always carry on: the same nights
// as none, to the bit), random, rule, or the path of a module that exports BRAIN.
// Runners: skilled, expert and the rest of rl/bots.js, who run and hide; or
// hands: and a name from sim/bots.js, who also hits back and uses every tool; or
// trained, the agent that watch mode opens with.
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { rng } from '../../contract.js';
import { generateLevel } from '../../level/index.js';
import { HeistSim } from '../../sim/index.js';
import { makeBot } from '../../sim/bots.js';
import { Pilot } from '../pilot.js';
import { Policy } from '../policy.js';
import { plan } from '../tasks.js';
import { TeamMind } from './mind.js';
import { TYPES } from './options.js';
import { RULE } from './rule.js';

const FIRST = 100000; // the check nights, never trained on
async function brainOf(name, seed) {
  if (name === 'carry') return { choose: () => 0 };
  if (name === 'rule') return RULE;
  if (name === 'random') { const r = rng(seed + 7); return { choose: (c, x, m) => { const ok = []; m.forEach((v, i) => { if (v) ok.push(i); }); return ok[Math.floor(r() * ok.length)]; } }; }
  return (await import(pathToFileURL(resolve(name)).href)).BRAIN;
}
async function night(i, difficulty, name, runner) {
  const p = plan({ rung: 3 + difficulty, seed: FIRST + i }), level = generateLevel(p.levelSeed, p.levelDifficulty), sim = new HeistSim(level, { difficulty: p.difficulty, seed: p.simSeed }), pilot = runner.startsWith('hands:') ? hands(runner.slice(6), sim) : new Pilot(runner === 'trained' ? new Policy((await import('../brain.js')).BRAIN) : runner).reset(sim, level);
  const team = name === 'none' ? null : new TeamMind(await brainOf(name, i)).attach(sim), picks = {}; let alarm = 0, ms = 0;
  if (team) { const give = team.give.bind(team); team.give = (id, row) => { const t = TYPES[team.options[row]?.type ?? 0]; picks[t] = (picks[t] || 0) + 1; return give(id, row); }; }
  while (!sim.done) { sim.step(pilot.act(sim)); pilot.after(); if (team) { const t = performance.now(); team.after(); ms += performance.now() - t; } if (sim.alarm.phase >= 1) alarm++; }
  return { name, end: sim.outcome, secs: sim.time, alarm: alarm / 60, seen: sim.stats.seenTicks / 60, asks: team?.asks ?? 0, ms, picks, print: `${pilot.env.checksum()}:${sim.tick}` };
}
function hands(name, sim) { const bot = makeBot(name, sim.seed); bot.reset(sim); return { act: () => bot.act(sim), after() {}, env: { checksum: () => `${sim.player.x}:${sim.player.y}:${sim.stats.blows}` } }; }

if (isMainThread) {
  const [difficulty = 3, nights = 40, teams = 'none,rule', runner = 'skilled'] = process.argv.slice(2), names = teams.split(','), jobs = [], done = [];
  for (let i = 0; i < +nights; i++) for (const name of names) jobs.push([i, +difficulty, name, runner]);
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), jobs.length) }, () => new Promise((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: 1 }), next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else { w.terminate(); ok(); } };
    w.on('message', (r) => { done.push(r); next(); }); w.on('error', no); next();
  })));
  console.log(`difficulty ${difficulty}, runner ${runner}, the same ${nights} nights for each team`);
  for (const name of names) {
    const r = done.filter((d) => d.name === name), n = r.length, sum = (f) => r.reduce((s, d) => s + f(d), 0), pct = (e) => `${Math.round((100 * r.filter((d) => d.end === e).length) / n)}%`, asks = sum((d) => d.asks), picks = {};
    for (const d of r) for (const k in d.picks) picks[k] = (picks[k] || 0) + d.picks[k];
    console.log(`${name.padEnd(8)} got away ${pct('escaped')}, caught ${pct('caught')}, out of time ${pct('timeout')}; ${Math.round(sum((d) => d.secs) / n)} s a night, seen for ${Math.round(sum((d) => d.seen) / n)} s, alarm ${Math.round(sum((d) => d.alarm) / n)} s${asks ? `; ${Math.round(asks / n)} asks, ${(sum((d) => d.ms) / asks).toFixed(2)} ms each` : ''}`);
    if (asks) console.log(`         ${Object.entries(picks).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round((100 * v) / asks)}%`).join(', ')}`);
  }
} else parentPort.on('message', async (j) => parentPort.postMessage(await night(...j)));
