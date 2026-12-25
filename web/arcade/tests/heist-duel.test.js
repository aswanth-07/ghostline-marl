// The players who learned by playing each other, on the page: a person watches the
// runner who finds its own way, or plays against the guards who decide for
// themselves. What they learned is two files; put others in their place and this
// says whether they fit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memory, stubContext } from './heist-stub.js';
import { browser, built, late } from './heist-browser.js';
import '../src/heist/shell/mind.js';
import '../src/heist/shell/brain.js';
import '../src/heist/shell/duel.js';
import '../src/heist/shell/net-runner.js';
import '../src/heist/shell/net-guards.js';
import { App } from '../src/heist/shell/app.js';
import { Store } from '../src/heist/shell/store.js';
import { missionQuery } from '../src/heist/shell/share.js';
import { makeLevel, makeSim } from '../src/heist/shell/parts.js';
import { NO_INPUT } from '../src/heist/contract.js';
import { EARLY } from '../src/heist/shell/nets/early.js';

const { GHOSTLINE_DUEL: DUEL, GHOSTLINE_RUNNER: RUNNER, GHOSTLINE_GUARDS: GUARDS } = globalThis;
function make(query, [W, H] = [1280, 720]) {
  const log = { urls: [], copied: [] }, audio = { unlock() {}, setEnabled() {}, setVolumes() {}, ui() {}, start() {}, stop() {}, pause() {}, ingest() {}, update() {} };
  const { ctx, calls } = stubContext(W, H), app = new App({ store: new Store(memory()), seed: 5, audio, host: { copy: (t) => log.copied.push(t), setUrl: (u) => log.urls.push(u), link: () => 'https://x.test/' } });
  if (query) app.open(query); return { app, log, calls, run: (s) => { for (let i = 0; i < Math.max(1, Math.round(s * 60)); i++) app.frame(ctx, W, H, { dt: 1 / 60, dpr: 1 }); } };
}
// One night without any page around it.
function night(seed, difficulty, ticks) {
  const level = makeLevel(seed, difficulty), sim = makeSim(level, { difficulty, seed }), team = DUEL.team(GUARDS, sim), scout = new DUEL.Scout(RUNNER, seed); scout.reset(sim, level);
  for (let i = 0; i < ticks && !sim.done; i++) { sim.step(scout.act()); scout.after(); team.after(); } return { sim, team, scout };
}
const where = (sim) => [sim.tick, sim.outcome, sim.player.x, sim.player.y, sim.player.health, ...sim.actors.flatMap((a) => [a.x, a.y, a.mode])];

test('what both sides learned fits today\'s game, and the page says "still learning" as long as they do', () => {
  assert.equal(RUNNER.ghostline, 'heist-runner'); assert.equal(GUARDS.ghostline, 'heist-team');
  assert.equal(EARLY, Boolean(RUNNER.early || GUARDS.early), 'nets/early.js does not go with the two files beside it');
  for (const [seed, d] of [[7, 1], [11, 3]]) { const { sim, team, scout } = night(seed, d, 60 * 40); assert.ok(scout.looked.share > 0.1, 'the runner never got to see the place'); assert.ok(sim.actors.every((a) => Number.isFinite(a.x + a.y))); assert.ok(team.log.length > 0, 'no guard ever decided anything'); }
});

test('a night they play comes out the same way twice, and the same with the whole page drawn around it', () => {
  const one = night(12, 2, 60 * 25), two = night(12, 2, 60 * 25); assert.deepEqual(where(one.sim), where(two.sim)); assert.deepEqual(one.team.log, two.team.log);
  const { app, run } = make(missionQuery({ seed: 12, difficulty: 2 }, 'scout', true)); while (!app.ready) run(0); while (app.run.sim.tick < 60 * 6) run(0);
  assert.deepEqual(where(app.run.sim), where(night(12, 2, app.run.sim.tick).sim), 'looking on changed the night');
});

test('the runner who finds its own way is told nothing the screen shows a person', () => {
  const { app, run } = make('?b=2.0-ABC&watch=scout&guards=1'); run(1); assert.ok(app.watching && app.learned); assert.equal(app.run.guide, null, 'no marks while it plays');
  const { data, layout } = app.run.driver.senses, at = (name) => layout.reduce((n, l) => (n.k !== undefined ? n : l.name === name ? { ...n, k: n.i } : { i: n.i + l.columns.length * (l.rows || 1) }), { i: 0 });
  assert.equal(layout.reduce((n, l) => n + l.columns.length * (l.rows || 1), 0), data.length); assert.ok(!layout.some((l) => /route|goal|way|map|guide/.test(l.name)), layout.map((l) => l.name).join()); assert.ok(at('things').k > 0);
  app.press('take'); run(0.5); assert.ok(app.run.guide, 'whoever takes over gets the marks'); assert.ok(app.run.team.mind, 'and the same guards'); assert.ok(app.run.helped);
});

test('you play against the guards who learned: marks for you, none of it in your records', () => {
  const { app, run, log } = make('?b=2.0-ABC&guards=1'); run(0.2); assert.equal(app.screen, 'lineup'); assert.equal(app.run, null, 'it waits for you to say go');
  app.press('go'); run(1); assert.equal(app.watching, false); assert.ok(app.run.guide); assert.ok(app.run.team.mind); assert.equal(log.urls.at(-1), '?b=2.0-000ABC&guards=1');
  app.finish(); run(0.1); assert.equal(app.store.get('runs'), 0); app.press('share'); assert.equal(log.copied[0], 'https://x.test/?b=2.0-000ABC&guards=1');
  app.press('again'); run(0.1); assert.ok(app.run.team, 'again is against them again'); app.press('title'); app.press('play'); run(0.1); assert.equal(app.run.team, null, 'and Play on the title is the usual game'); app.finish(); assert.equal(app.store.get('runs'), 1);
});

test('the line-up: every pair can be picked, and what you picked is what plays', () => {
  const { app, run, log } = make(); run(0.1); app.press('watch'); run(0.1); assert.equal(app.screen, 'lineup');
  for (const [runner, guards, url] of [['trained', 'usual', '&watch=1'], ['scout', 'usual', '&watch=scout'], ['skilled', 'learned', '&watch=skilled&guards=1'], ['me', 'usual', '']]) {
    app.press(`runner-${runner}`); app.press(`guards-${guards}`); run(0.02); app.press('go'); run(0.1); assert.equal(app.watching ? app.run.driver.id : 'me', runner); assert.equal(Boolean(app.run.team), guards === 'learned'); assert.equal(log.urls.at(-1).slice(13), url);
    const again = make(log.urls.at(-1)); again.run(0.1); if (runner !== 'me') assert.equal(again.app.run.driver.id, runner); else assert.equal(again.app.screen, 'title'); app.press('title'); run(0.1); app.press('watch'); run(0.1);
  }
  app.press('back'); run(0.1); assert.equal(app.screen, 'title');
});

test('the radio tells what the guards say and decide, never more than four lines, and lets it go', () => {
  const { app, run, calls } = make('?b=3.0-00000B&watch=scout&guards=1'); run(1); const seen = new Set(); let most = 0;
  for (let i = 0; i < 60 && !app.run.sim.done; i++) { app.run.sim.player.health = 3; run(0.5); const { lines } = app.run.feed; most = Math.max(most, lines.length); for (const l of lines) { seen.add(l.loud ? 'said' : 'decided'); assert.ok(l.name && l.text); } }
  assert.deepEqual([...seen].sort(), ['decided', 'said']); assert.ok(most <= 4); assert.equal(calls.bad, 0);
});

const out = mkdtempSync(join(tmpdir(), 'ghostline-duel-')), script = built(out); rmSync(out, { recursive: true, force: true });
test('on the built page their files are fetched when picked, and it waits for them', () => {
  const b = browser(), asked = []; b.doc.head.append = (n) => asked.push(n); script.runInContext(b.g); const here = (n) => { late.get(n.src).runInContext(b.g); n.onload(); }; b.run(0.2); b.settle(); assert.equal(asked.length, 1); here(asked[0]); b.run(1);
  assert.equal(asked.length, 1, 'nobody asked for them yet'); b.control('Watch').fire('click'); b.run(0.1); b.control('Scout').fire('click'); b.control('Learning').fire('click'); b.run(0.1); b.control('Watch').fire('click'); b.run(0.5);
  const app = b.g.ghostline; assert.deepEqual(asked.slice(1).map((n) => /heist-(\w+)/.exec(n.src)[1]).sort(), ['duel', 'guards', 'runner']); b.run(1); assert.equal(app.ready, false); assert.equal(app.run.sim.tick, 0);
  for (const n of asked.slice(1)) here(n); b.settle(); b.run(1); assert.ok(app.run.sim.tick > 30); assert.ok(app.watching && app.run.team.mind && app.run.driver.pilot); assert.deepEqual(b.bad, []);
});

test('on the built page a file that never comes leaves you the usual game', async () => {
  for (const [missing, search] of [['guards', '?b=2.0-ABC&watch=skilled&guards=1'], ['runner', '?b=2.0-ABC&watch=scout']]) {
    const b = browser({ search }), own = b.doc.head.append; b.doc.head.append = (n) => { if (n.src.includes(missing)) n.onerror(new Error('offline')); else own.call(b.doc.head, n); }; script.runInContext(b.g); await new Promise((r) => { setTimeout(r, 5); });
    b.run(0.2); b.settle(); b.run(0.5); const app = b.g.ghostline; assert.equal(app.screen, 'play'); assert.equal(app.run.team, null); assert.equal(app.watching, missing === 'guards'); assert.ok(app.run.sim.tick > 5, `stuck without the ${missing}`);
  }
});
