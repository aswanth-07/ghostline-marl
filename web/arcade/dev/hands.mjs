// What the weapons are worth: the same nights played with hands and without.
//   node dev/hands.mjs [--n 40] [--d 1,2,3,4,5,6] [--who person,expert] [--jobs 4]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { generateLevel } from '../src/heist/level/index.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { SKILLS, makeBot, play } from '../src/heist/sim/bots.js';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
if (isMainThread) {
  const n = +arg('n', 40), ds = arg('d', '1,2,3,4,5,6').split(',').map(Number), who = arg('who', 'person,expert').split(','), jobs = +arg('jobs', 4), work = [];
  for (const w of who) for (const d of ds) for (const f of [1, 0]) for (let s = 1; s <= n; s++) work.push([w, d, f, s]);
  const out = new Map(); let next = 0; await Promise.all(Array.from({ length: jobs }, () => new Promise((done) => {
    const t = new Worker(fileURLToPath(import.meta.url)); const feed = () => { if (next < work.length) t.postMessage(work[next++]); else { t.terminate(); done(); } };
    t.on('message', (m) => { if (m) { const k = m.key.join('|'), o = out.get(k) || {}; for (const q in m.v) o[q] = (o[q] || 0) + m.v[q]; out.set(k, o); } feed(); });
  })));
  const show = ['win', 'hits', 'strikes', 'blocks', 'parries', 'floored', 'shots', 'trips', 'smokes', 'dodges', 'secs']; console.log('who      d   hands ' + show.map((s) => s.padStart(8)).join(''));
  for (const w of who) for (const d of ds) for (const f of [1, 0]) { const o = out.get([w, d, f].join('|')); console.log(w.padEnd(9) + d + '   ' + (f ? 'yes  ' : 'no   ') + show.map((q) => (q === 'win' ? Math.round(100 * o.win / n) + '%' : (o[q] / n).toFixed(q === 'secs' ? 0 : 2)).padStart(8)).join('')); }
} else {
  const levels = new Map();
  parentPort.on('message', ([w, d, f, s]) => {
    const k = s + '|' + d; if (!levels.has(k)) levels.set(k, generateLevel(s, d)); const sim = new HeistSim(levels.get(k), { difficulty: d, seed: s * 7 + 1 }), had = sim.player.tools.smoke; play(sim, makeBot(f ? w : { ...SKILLS[w], fight: 0 }, s));
    const q = sim.stats; parentPort.postMessage({ key: [w, d, f], v: { win: sim.outcome === 'escaped' ? 1 : 0, hits: q.hits, strikes: q.strikes, blocks: q.blocks, parries: q.parries, floored: q.floored, shots: q.shots, trips: q.trips, smokes: had - sim.player.tools.smoke, dodges: q.dodges, secs: sim.tick / 60 } });
  });
  parentPort.postMessage(null);
}
