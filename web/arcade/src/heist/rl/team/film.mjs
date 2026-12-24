// A film of one night the network played: the game's own picture beside what its
// eyes have told it so far. The right half draws only floor it has looked at, things
// it has laid eyes on and people in sight at that moment, so it shows what it could
// know; how it keeps that in its memory is its own affair.
//
//   node web/arcade/src/heist/rl/team/film.mjs out.mp4 finds.json --night 17 [--player kept] [--rung 3] [--title "..."] [--speed 2] [--from 0] [--seconds 90] [--size 1280x640]
//   node web/arcade/src/heist/rl/team/film.mjs out.mp4 score.jsonl --night 17 --runner file:... --team file:...
//
// finds.json is what scripts/heist_team_finds.py --out wrote, score.jsonl what
// scripts/heist_team_score.py --keep --out did.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { splitAction } from '../replay.js';
import { INK } from '../overlay.js';
import { canvasKit } from '../render-node.mjs';
import { drawSchematic } from '../schematic.js';
import { loadGame } from '../source.js';
import { HeistRenderer } from '../../render/index.js';
import { TeamBatch } from './batch.js';
import { senseSlot } from './sense.js';

const argv = process.argv.slice(2), [out, file] = argv, opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const speed = +opt('speed', 2), from = +opt('from', 0), limit = +opt('seconds', 600), title = opt('title', 'It has never been in this building'), [W, H] = opt('size', '1280x640').split('x').map(Number), FPS = 30, TOP = 56, CELL = 32, half = W / 2;
const lines = readFileSync(file, 'utf8').trim(), rows = lines[0] === '[' ? JSON.parse(lines).find((t) => t.player === opt('player', 'kept') && t.rung === +opt('rung', 3)).rows // from heist_team_finds.py
  : lines.split('\n').map((l) => JSON.parse(l)).filter((r) => (!opt('runner') || r.runner === opt('runner')) && (!opt('team') || r.team === opt('team'))).map((r) => ({ ...r, ...r.replay, id: r.night })); // from heist_team_score.py --keep
const kept = rows.find((r) => r.id === +opt('night', 0)), game = await loadGame(), { createCanvas } = canvasKit();
const batch = new TeamBatch({ Sim: game.Sim, bank: game.bank(2), envs: 1, judge: false }); batch.add([{ ...kept.night, runner: 0 }]); batch.start();
const s = batch.slots[0], { env, senses, looked } = s, { level } = env, met = new Set(), path = [[env.sim.player.x, env.sim.player.y]];
const look = new HeistRenderer({ createCanvas }); look.setLevel(level, env.sim);
const pic = createCanvas(half - 1, H - TOP), pg = pic.getContext('2d'), plan = createCanvas(half - 1, H - TOP), qg = plan.getContext('2d'), canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-an', '-pix_fmt', 'yuv420p', '-crf', opt('crf', '25'), '-preset', 'medium', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] }), closed = new Promise((r) => ff.on('close', r));

const KIND = { key: 0, vault: 1, loot: 3 }, fit = 0.25, frames = [], view = { x: env.sim.player.x, y: env.sim.player.y, z: 0.6 }; let ticks = 0, shown = 0;
const bare = { zoom: 2, reducedMotion: false, prompt: false, way: { floor() {}, over() {} } }; // without the marks that show a person the way: it gets none
function known() { // the building as far as it has been looked at
  const { sim } = env, { floor, done } = looked, goals = env.mission.goals.filter((g) => met.has(g.kind === 'exit' ? 200 + sim.exits[g.id].id : KIND[g.kind] * 100 + sim.objectives[g.id].id));
  const part = Object.create(sim, { actors: { value: sim.actors.filter((a) => senses.seen.has(a.id)) }, cameras: { value: sim.cameras.filter((c) => senses.camSeen.has(c.id)) } });
  let l = Infinity, t = Infinity, r = 0, b = 0; const cells = []; for (let y = 0; y < floor.h; y++) for (let x = 0; x < floor.w; x++) { const c = y * floor.w + x; if (done[c]) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); } if (done[c] || done[c - 1] || done[c + 1] || done[c - floor.w] || done[c + floor.w]) cells.push([x * CELL, y * CELL]); }
  const w = plan.width, h = plan.height, k = shown ? 0.04 : 1; view.x += ((l + r) * CELL / 2 - view.x) * k; view.y += ((t + b) * CELL / 2 - view.y) * k; view.z += (Math.min(1.1, (w - 50) / ((r - l) * CELL), (h - 50) / ((b - t) * CELL)) - view.z) * k;
  qg.fillStyle = '#0a0e16'; qg.fillRect(0, 0, w, h); qg.save(); qg.translate(w / 2, h / 2); qg.scale(view.z, view.z); qg.translate(-view.x, -view.y); qg.save(); qg.beginPath(); for (const [x, y] of cells) qg.rect(x - 0.5, y - 0.5, CELL + 1, CELL + 1); qg.clip();
  qg.save(); qg.scale(1 / fit, 1 / fit); const pad = 20 * fit; drawSchematic(qg, { sim: part, level, geo: env.geo, mission: { goals: [] } }, { x: -pad, y: -pad, w: level.width * fit + 2 * pad, h: level.height * fit + 2 * pad, zoom: fit, dark: false }).done(); qg.restore();
  qg.globalCompositeOperation = 'screen'; qg.fillStyle = 'rgba(96,120,156,0.38)'; qg.beginPath(); for (const loop of level.floor) { loop.forEach(([x, y], i) => (i ? qg.lineTo(x, y) : qg.moveTo(x, y))); qg.closePath(); } qg.fill('evenodd'); qg.globalCompositeOperation = 'source-over'; qg.restore();
  const u = 1 / view.z, p = sim.player, dot = (x, y, r) => { qg.beginPath(); qg.arc(x, y, r * u, 0, 7); }; qg.lineJoin = 'round'; qg.strokeStyle = 'rgba(124,246,196,0.7)'; qg.lineWidth = 2 * u; qg.beginPath(); path.forEach(([a, c], i) => (i ? qg.lineTo(a, c) : qg.moveTo(a, c))); qg.stroke();
  qg.beginPath(); for (let i = 0; i < senses.far.length; i++) { const a = (i / senses.far.length) * Math.PI * 2; qg.lineTo(p.x + Math.cos(a) * senses.far[i], p.y + Math.sin(a) * senses.far[i]); } qg.closePath(); qg.fillStyle = 'rgba(124,246,196,0.16)'; qg.fill();
  for (const g of goals) { qg.globalAlpha = g.done ? 0.3 : 1; qg.fillStyle = qg.strokeStyle = { key: INK.route, vault: '#ff9ef0', exit: '#8ab4ff', loot: '#d9c9a0' }[g.kind]; qg.lineWidth = 2 * u; dot(g.x, g.y, g.kind === 'loot' ? 2.5 : 5); qg.fill(); if (g.kind !== 'loot') { dot(g.x, g.y, 9); qg.stroke(); qg.font = `600 ${13 * u}px sans-serif`; qg.fillText({ key: 'key', vault: 'vault', exit: 'way out' }[g.kind], g.x + 13 * u, g.y + 5 * u); } qg.globalAlpha = 1; }
  qg.restore();
}
function draw() {
  const { sim } = env, g = sim.goal, over = env.done; ctx.fillStyle = '#0a0e16'; ctx.fillRect(0, 0, W, H);
  pg.setTransform(1, 0, 0, 1, 0, 0); look.draw(pg, half - 1, H - TOP, sim, bare); ctx.drawImage(pic, 0, TOP); qg.setTransform(1, 0, 0, 1, 0, 0); known(); ctx.drawImage(plan, half + 1, TOP);
  ctx.fillStyle = INK.text; ctx.textBaseline = 'alphabetic'; ctx.font = '600 20px sans-serif'; ctx.fillText(title, 16, 26); ctx.fillText('What it has seen so far', half + 16, 26);
  ctx.fillStyle = INK.dim; ctx.font = '14px sans-serif'; ctx.fillText(`${(sim.time - env.startTime).toFixed(0)} s${speed > 1 ? `, shown ${speed} times as fast` : ''}   keys ${g.keys}${told ? ` of ${g.need}` : ', and it does not know how many it needs'}`, 16, 46); ctx.fillText(`${Math.round(looked.share * 100)}% of the building`, half + 16, 46);
  if (over) { const won = env.outcome === 'escaped', text = won ? 'Got away' : env.outcome === 'caught' ? 'Caught' : 'Out of time'; ctx.fillStyle = INK.panel; ctx.fillRect(half / 2 - 130, H / 2 - 36, 260, 64); ctx.fillStyle = won ? INK.agent : INK.threat; ctx.font = '600 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(text, half / 2, H / 2 + 6); ctx.textAlign = 'left'; }
  frames.push(Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer)); shown++;
}
const holes = [0, 1, 2, 3, 4, 5].map((row) => senseSlot('doors', 'has a keyhole', row)), watch = env.onTick; let told = false; // the number of keys is written on the vault's door
env.onTick = (e) => { if (watch) watch(e); look.ingest(e.sim.events, e.sim); ticks++; if (ticks % 2 === 0) look.update(1 / 30, e.sim, bare); if (ticks % (2 * speed) === 0 && ticks / 60 >= from && ticks / 60 < from + limit) draw(); };
const write = (b) => new Promise((r) => (ff.stdin.write(b) ? r() : ff.stdin.once('drain', r)));
const answers = (kept.answers || []).slice(); // what the guards who were asked chose
for (const a of kept.pads) {
  for (const m of senses.met) met.add(m);
  told ||= holes.some((k) => batch.obs[k] > 0) || [...met].some((m) => m >= 100 && m < 200); const p = env.sim.player, l = path.at(-1); if (Math.hypot(p.x - l[0], p.y - l[1]) > 8) path.push([p.x, p.y]);
  batch.step(Uint8Array.from(splitAction(a)), [s.ask < 0 ? 0 : answers.shift()]); while (frames.length) await write(frames.shift()); if (batch.ends.length) break;
}
for (let i = 0; i < 2 * FPS; i++) { draw(); await write(frames.shift()); }
ff.stdin.end(); await closed; const end = batch.ends[0]; if (from + limit >= 600 && (end?.outcome !== kept.outcome || Math.abs(end.seconds - kept.seconds) > 0.02)) { console.error(`this is not the night that was kept: ${end?.outcome} after ${end?.seconds} s, not ${kept.outcome} after ${kept.seconds} s`); process.exitCode = 1; }
console.log(JSON.stringify({ out, seconds: shown / FPS, end: end && { outcome: end.outcome, seconds: end.seconds, searched: end.life.searched } }));
