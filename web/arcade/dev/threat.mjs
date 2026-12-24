// How dangerous are the people, as a player meets them? Two questions.
//   Meeting: put the thief in plain view of a calm guard. How long until they
//   react, until they run, until they swing, until it lands? And does someone
//   who only walks away get caught?
//   Nights: whole nights with someone who plays like a person. What is tried and
//   what lands for each minute of being hunted?
//   node web/arcade/dev/threat.mjs [--d 1,2,3,4,5,6] [--n 60] [--nights 24] [--who person] [--src ../src/heist] [--jobs 4]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
if (isMainThread) {
  const D = opt('d', '1,2,3,4,5,6').split(',').map(Number), N = +opt('n', 60), G = +opt('nights', 24), J = +opt('jobs', 4), who = opt('who', 'person'), jobs = [], out = []; let at = 0, live = 0; const t0 = Date.now();
  for (const d of D) { for (const how of ['stand', 'walk', 'run']) for (let s = 1; s <= N; s++) jobs.push(['meet', how, d, s]); for (let s = 1; s <= G; s++) jobs.push(['night', who, d, s]); }
  const feed = (w) => { if (at < jobs.length) w.postMessage(jobs.slice(at, (at += 5))); else { w.terminate(); if (--live === 0) print(); } };
  for (let i = 0; i < J; i++) { const w = new Worker(new URL(import.meta.url), { workerData: { src: opt('src', new URL('../src/heist', import.meta.url).href) } }); live++; w.on('message', (m) => { out.push(...m); feed(w); }); w.on('error', (e) => { console.error(e); process.exit(1); }); feed(w); }
  function print() {
    const med = (l) => { l = l.map((v) => v ?? 99).sort((a, b) => a - b); const v = l[l.length >> 1]; return l.length ? (v > 90 ? '  -- ' : v.toFixed(2).padStart(5)) : '  -- '; }, pc = (l, f) => (l.length ? (100 * l.filter(f).length / l.length).toFixed(0) : '-').padStart(3) + '%', f = (v, n = 1) => v.toFixed(n).padStart(5);
    console.log(`plain view, ${N} meetings each way (median seconds, -- = never); nights: ${G} with '${who}'; ${((Date.now() - t0) / 1000).toFixed(0)} s\n  d | reacts  sure   runs  tries lands | hit by 8 s: standing walking running | walking 15 s: caught out | nights: win  caught  tried/min lands/min hunted/night hits`);
    for (const d of D) {
      const m = (h) => out.filter((o) => o.k === 'meet' && o.how === h && o.d === d && !o.skip), st = m('stand'), wa = m('walk'), ru = m('run'), n = out.filter((o) => o.k === 'night' && o.d === d), hunt = n.reduce((a, o) => a + o.hunt, 0) / 60 || 1;
      console.log(`${d.toFixed(1)} | ${med(st.map((o) => o.react))} ${med(st.map((o) => o.sure))} ${med(st.map((o) => o.run))} ${med(st.map((o) => o.tries))} ${med(st.map((o) => o.lands))} | ${pc(st, (o) => o.lands < 8)}   ${pc(wa, (o) => o.lands < 8)}    ${pc(ru, (o) => o.lands < 8)}  | ${pc(wa, (o) => o.lands < 15)}  ${pc(wa, (o) => o.dead)} | ${pc(n, (o) => o.o === 'escaped')} ${pc(n, (o) => o.o === 'caught')} ${f(n.reduce((a, o) => a + o.tried, 0) / hunt)} ${f(n.reduce((a, o) => a + o.landed, 0) / hunt)} ${f(hunt * 60 / (n.length || 1), 0)} ${f(n.reduce((a, o) => a + o.landed, 0) / (n.length || 1))}`);
    }
  }
} else {
  const { HeistSim } = await import(workerData.src + '/sim/index.js'), { makeBot, play, SKILLS } = await import(workerData.src + '/sim/bots.js'), { generateLevel } = await import(workerData.src + '/level/index.js');
  const none = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0 }, HOT = { pursue: 1, strike: 1, challenge: 1, chase: 1 };
  // Stand the thief in front of somebody who suspects nothing.
  function meet(how, d, seed) {
    const sim = new HeistSim(generateLevel(seed, d), { difficulty: d, seed }), p = sim.player, w = sim.world; let a = null, t = 0;
    for (; t < 60 * 40 && !a; t++) { sim.step(none); if (t < 60 * 5 || t % 7) continue;
      for (const q of sim.actors) if (q.kind === 'guard' && q.mode === 'routine' && q.awareness === 0) for (const off of [0, 0.25, -0.25]) for (const r of [135, 120, 150]) { const x = q.x + Math.cos(q.facing + off) * r, y = q.y + Math.sin(q.facing + off) * r, c = w.cellOf(x, y); if (!a && c >= 0 && sim.nav[c] && w.clear(q.x, q.y, x, y, sim.shut) && w.strideClear(sim.nav, q.x, q.y, x, y)) { a = q; p.x = x; p.y = y; p.facing = q.facing; } } }
    const o = { k: 'meet', how, d, skip: !a }; if (!a) return o; const bot = makeBot({ ...SKILLS.person, hide: 0, tools: 0, dodge: how === 'run' ? 0.4 : 0 }, seed), t0 = sim.tick, h0 = p.health; let since = 0;
    while (!sim.done && sim.tick - t0 < 60 * (how === 'stand' ? 10 : 15)) {
      let hot = false; for (const q of sim.actors) if (HOT[q.mode]) hot = true; since = hot ? since + 1 : since; const b = bot.act(sim); let i = none; if (how !== 'stand' && since > 0) { i = b; i.interact = false; if (how === 'walk') { i.dash = false; } } if (p.duct || p.hide >= 0) i.interact = true;
      sim.step(i); const s = (sim.tick - t0) / 60; if (o.react === undefined && a.mode !== 'routine' && a.mode !== 'chat') o.react = s;
      for (const q of sim.actors) { if (o.sure === undefined && q.awareness >= 1) o.sure = s; if (o.run === undefined && (q.mode === 'pursue' || q.mode === 'strike' || q.mode === 'chase') && Math.hypot(q.vx, q.vy) > 80) o.run = s; if (o.tries === undefined && q.mode === 'strike') o.tries = s; } if (o.lands === undefined && p.health < h0) o.lands = s;
    } o.dead = sim.outcome === 'caught'; return o;
  }
  function night(who, d, seed) {
    const sim = new HeistSim(generateLevel(seed, d), { difficulty: d, seed }), bot = makeBot(who, seed); bot.reset(sim); let tried = 0; while (!sim.done) { sim.step(bot.act(sim)); for (const e of sim.events) if (e.type === 'strike') tried++; }
    return { k: 'night', d, o: sim.outcome, tried, landed: sim.stats.hits, hunt: sim.stats.huntTicks / 60, t: sim.time };
  }
  parentPort.on('message', (list) => parentPort.postMessage(list.map(([k, how, d, s]) => (k === 'meet' ? meet(how, d, s) : night(how, d, s)))));
}
