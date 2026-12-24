// How hard is a night? Plays many nights with scripted players of different skill.
//   node web/arcade/dev/measure.mjs [--d 1,2,3,4,5,6] [--skills rusher,novice,average,expert] [--n 40] [--jobs 4] [--level sample|gen]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
if (isMainThread) {
  const D = opt('d', '1,2,3,4,5,6').split(',').map(Number), K = opt('skills', 'rusher,novice,average,expert').split(','), N = +opt('n', 40), J = +opt('jobs', 4), level = opt('level', 'sample');
  const jobs = []; for (const k of K) for (const d of D) for (let s = 1; s <= N; s++) jobs.push([k, d, s]); const out = []; let at = 0, live = 0; const t0 = Date.now();
  const feed = (w) => { if (at < jobs.length) w.postMessage(jobs.slice(at, (at += 6))); else { w.terminate(); if (--live === 0) print(); } };
  for (let i = 0; i < J; i++) { const w = new Worker(new URL(import.meta.url), { workerData: { level }, argv: process.argv.slice(2) }); live++; w.on('message', (m) => { out.push(...m); feed(w); }); w.on('error', (e) => { console.error(e); process.exit(1); }); feed(w); }
  function print() {
    const f = (v, n = 0) => v.toFixed(n).padStart(5); console.log(`${N} nights each, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    for (const k of K) { console.log(`\n${k}\n   d   win caught  late |  time  seen% hunt% | spot scream rep  cam | hits dodge  esc near hides tools down | score`);
      for (const d of D) { const r = out.filter((o) => o.k === k && o.d === d), m = (g) => r.reduce((a, o) => a + g(o), 0) / r.length; console.log(`${d.toFixed(1)} ${f(100 * m((o) => o.o === 'escaped'))}% ${f(100 * m((o) => o.o === 'caught'))}% ${f(100 * m((o) => o.o === 'timeout' || !o.o))}% | ${f(m((o) => o.t))} ${f(100 * m((o) => o.s.seenTicks / o.t / 60))} ${f(100 * m((o) => o.s.huntTicks / o.t / 60))} | ${f(m((o) => o.s.spotted), 1)} ${f(m((o) => o.s.screams), 1)} ${f(m((o) => o.s.reports), 1)} ${f(m((o) => o.s.cameraLocks), 1)} | ${f(m((o) => o.s.hits), 1)} ${f(m((o) => o.s.dodges), 1)} ${f(m((o) => o.s.escapes), 1)} ${f(m((o) => o.s.nearMisses), 1)} ${f(m((o) => o.s.hides), 1)} ${f(m((o) => o.s.tools), 1)} ${f(m((o) => o.s.takedowns), 1)} | ${f(m((o) => o.p))}`); } }
  }
} else {
  const { HeistSim } = await import('../src/heist/sim/index.js'), { makeBot, play } = await import('../src/heist/sim/bots.js');
  let make; if (workerData.level === 'sample') { const { sampleLevel } = await import('../src/heist/sample-level.js'); const L = sampleLevel(1, 3); make = () => L; } else { const { generateLevel } = await import('../src/heist/level/index.js'); make = (s, d) => generateLevel(s, d); }
  parentPort.on('message', (list) => parentPort.postMessage(list.map(([k, d, s]) => { const sim = new HeistSim(make(s, d), { difficulty: d, seed: s }); play(sim, makeBot(k, s)); return { k, d, seed: s, o: sim.outcome, t: sim.time, s: { ...sim.stats }, p: sim.score }; })));
}
