// A clip of agents playing, side by side if you name several players:
//
//   node web/arcade/src/heist/rl/clip.mjs out.mp4 --players policy.json,careful --rung 4 --seed 7
//        [--titles "After 5 minutes,Scripted"] [--zoom 0] [--seconds 40] [--size 1280x720, or as tall as the building needs] [--game heist] [--look game, the real picture, or plan, the bare floor plan] [--senses 0] [--replay run.json]
//
// A player is a scripted player's name, an exported policy (.json) or a replay.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { rng } from '../contract.js';
import { BOTS } from './bots.js';
import { ACTS, HeistEnv, PACES } from './env.js';
import { OBS_SIZE, slot } from './observe.js';
import { drawChoice, drawSenses, INK } from './overlay.js';
import { Policy } from './policy.js';
import { canvasKit } from './render-node.mjs';
import { replayActions, saveReplay } from './replay.js';
import { drawSchematic } from './schematic.js';
import { loadGame } from './source.js';

const argv = process.argv.slice(2), out = argv[0], opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const SUS = slot('mission', 'strongest suspicion of me');
const names = opt('players', 'careful').split(','), titles = opt('titles', '').split(','), rung = +opt('rung', 4), seed = +opt('seed', 7), zoom = +opt('zoom', 0), limit = +opt('seconds', 40), senses = opt('senses', '1') !== '0', real = opt('look', 'plan') === 'game', hold = 1.6;
const game = await loadGame(opt('game', 'heist')), bank = game.bank(8), { createCanvas } = canvasKit();
const Renderer = real ? (await import('../render/index.js')).HeistRenderer : null;

const panes = names.map((name, i) => {
  const env = new HeistEnv({ Sim: game.Sim, bank }), file = name.endsWith('.json') ? JSON.parse(readFileSync(name)) : null; let choose, policy = null, setup = { rung, seed };
  if (file?.ghostline === 'heist-replay') { const list = replayActions(file); let n = 0; setup = file.setup; Object.assign(env.opt, file.options); choose = () => list[n++] || [0, 0, 0]; }
  else if (file) { policy = new Policy(file); const R = rng(seed + 11); choose = (e) => policy.act(e, opt('greedy', '0') === '1' ? null : R); }
  else { const bot = BOTS[name](seed); choose = (e) => bot(e); }
  env.reset(setup); const look = real ? new Renderer({ createCanvas }) : null; look?.setLevel(env.level, env.sim);
  return { env, look, choose, policy, title: titles[i] || name, path: [[env.sim.player.x, env.sim.player.y]], o: new Float32Array(OBS_SIZE), action: [0, 0, 0]};
});
// as tall as the building needs, unless a size is given
const lv = panes[0].env.level, [W, H] = opt('size', '') ? opt('size', '').split('x').map(Number) : real ? [1280, 720] : [1280, Math.min(720, 2 * Math.round((76 + ((1280 / panes.length - 20) * lv.height) / lv.width) / 2))];
const pic = real ? createCanvas(W / panes.length, H - 56) : null, pg = pic?.getContext('2d'), Z = zoom || 2;
const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), FPS = 30, w = W / panes.length;
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-an', '-pix_fmt', 'yuv420p', '-crf', opt('crf', '24'), '-preset', 'medium', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const closed = new Promise((r) => ff.on('close', r));

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0a0e16'; ctx.fillRect(0, 0, W, H);
  panes.forEach((p, i) => {
    const { env } = p, s = env.sim, z = zoom || Math.min((w - 20) / env.level.width, (H - 90) / env.level.height), x = i * w;
    env.observe(p.o);
    if (real) {
      p.look.update(1 / FPS, s, { zoom: Z, reducedMotion: false, prompt: false }); pg.setTransform(1, 0, 0, 1, 0, 0); p.look.draw(pg, w, H - 56, s, { zoom: Z, prompt: false }); ctx.drawImage(pic, x, 56);
      if (senses && !env.done) { const c = p.look.view; ctx.save(); ctx.beginPath(); ctx.rect(x, 56, w, H - 56); ctx.clip(); ctx.translate(x, 56); ctx.scale(c.Z, c.Z); ctx.translate(-c.X, -c.Y); drawSenses(ctx, p.o, s.player.x, s.player.y, { line: 1.1, blows: false }); ctx.restore(); }
    } else { const v = drawSchematic(ctx, env, { x, y: 56, w, h: H - 56, zoom: z, path: p.path }); if (senses && !env.done) drawSenses(ctx, p.o, s.player.x, s.player.y, { line: Math.max(1.5, 1.2 / z) }); v.done(); }
    ctx.fillStyle = '#0a0e16'; ctx.fillRect(x, 0, w, 56); ctx.fillStyle = INK.text; ctx.font = '600 20px sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.fillText(p.title, x + 16, 26);
    ctx.font = '14px sans-serif'; ctx.fillStyle = INK.dim; const g = env.summary(), left = Math.max(0, env.limit - g.seconds); ctx.fillText(`${env.plan.name}   ${left.toFixed(0)} s left   ${g.goals_total ? `goals ${g.goals} of ${g.goals_total}` : `${g.left} units to go`}`, x + 16, 46);
    // suspicion meter
    const sus = p.o[SUS]; ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x + w - 176, 20, 160, 8); ctx.fillStyle = sus > 0.6 ? INK.threat : sus > 0.2 ? INK.route : INK.person; ctx.fillRect(x + w - 176, 20, 160 * sus, 8); ctx.fillStyle = INK.dim; ctx.font = '12px sans-serif'; ctx.fillText('suspicion', x + w - 176, 44);
    if (p.policy && !env.done) { const r = 44, bx = x + w - r - 24, by = H - r - 40; ctx.fillStyle = INK.panel; ctx.beginPath(); ctx.arc(bx, by, r + 12, 0, 7); ctx.fill(); drawChoice(ctx, bx, by, r, { move: p.policy.probs[0] }); ctx.fillStyle = INK.text; ctx.textAlign = 'center'; ctx.font = '13px sans-serif'; ctx.fillText([PACES[p.action[1]], ACTS[p.action[2]] !== 'nothing' ? ACTS[p.action[2]] : ''].filter(Boolean).join(' + '), bx, H - 14); ctx.textAlign = 'left'; }
    if (env.done) { const won = env.outcome === 'escaped', text = won ? (env.plan.task === 'reach' ? 'Reached it' : 'Got away') : env.outcome === 'caught' ? 'Caught' : 'Out of time'; ctx.fillStyle = INK.panel; ctx.fillRect(x + w / 2 - 130, H / 2 - 36, 260, 64); ctx.fillStyle = won ? INK.agent : INK.threat; ctx.font = '600 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(text, x + w / 2, H / 2 + 6); ctx.textAlign = 'left'; }
    if (i) { ctx.fillStyle = '#2a3549'; ctx.fillRect(x - 1, 0, 2, H); }
  });
  return Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer);
}
const write = (b) => new Promise((r) => (ff.stdin.write(b) ? r() : ff.stdin.once('drain', r)));
let tail = hold * FPS;
for (let f = 0; f < limit * FPS && tail > 0; f++) {
  // a frame is two ticks of the rules; the agent decides whenever its last decision has played out
  for (const p of panes) for (let i = 0; i < 2 && !p.env.done; i++) {
    if (!p.busy) { p.action = p.choose(p.env); p.env.decide(...p.action); p.busy = true; }
    const over = p.env.tick(); p.look?.ingest(p.env.sim.events, p.env.sim); if (over) { p.env.settle(); p.busy = false; }
    const s = p.env.sim.player, l = p.path.at(-1); if (Math.hypot(s.x - l[0], s.y - l[1]) > 8) p.path.push([s.x, s.y]);
  }
  await write(draw()); if (panes.every((p) => p.env.done)) tail--;
}
ff.stdin.end(); await closed;
if (opt('save', '')) writeFileSync(opt('save', ''), JSON.stringify(saveReplay(panes[0].env, { player: names[0] })));
for (const p of panes) console.log(p.title, JSON.stringify(p.env.summary()));
