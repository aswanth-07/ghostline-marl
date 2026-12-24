// Films the real game without a browser: the same code draws every frame and
// makes every sound, and ffmpeg joins them.
//   node film.mjs out.mp4 script.mjs [width height fps]
// script.mjs exports { seed, difficulty, seconds, play(app, t, once) }, called
// before each frame; once(name, at, fn) runs fn a single time. Needs a canvas
// for Node (GHOSTLINE_CANVAS, a folder that holds @napi-rs/canvas) and ffmpeg.
import { spawn } from 'node:child_process';
import { once as heard } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { createCanvas } = createRequire(`${process.env.GHOSTLINE_CANVAS || join(process.cwd(), 'node_modules')}/`)('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.OffscreenCanvas ??= class { constructor(w, h) { return createCanvas(w, h); } };
await import('../src/heist/shell/mind.js');
const { App } = await import('../src/heist/shell/app.js'), { Store } = await import('../src/heist/shell/store.js'), { HeistAudio } = await import('../src/heist/audio/index.js');
const { Core } = await import('../src/heist/audio/core.js'), { Life } = await import('../src/heist/audio/life.js'), { Score } = await import('../src/heist/audio/score.js'), { renderClip, variantsOf } = await import('../src/heist/audio/bank.js');

const [out, scriptPath, W = 1280, H = 720, fps = 60] = process.argv.slice(2).map((v, i) => (i > 1 ? Number(v) : v)), SR = 48000;
const film = (await import(pathToFileURL(resolve(scriptPath)).href)).default, dir = mkdtempSync(join(tmpdir(), 'film-'));
const audio = new HeistAudio(), notes = []; let now = 0;
audio.node = { port: { postMessage: (m) => notes.push([now, structuredClone(m)]) } }; audio.ready = Promise.resolve();
audio.unlock = () => {};
const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), app = new App({ store: new Store(null), seed: film.seed, audio }); app.mission.difficulty = film.difficulty;
if (film.touch) app.input.device = 'touch';
const video = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', join(dir, 'v.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Set(), slow = []; let n = 0;
for (; n < film.seconds * fps; n++) {
  now = n / fps; const stop = film.play(app, now, (name, at, fn) => { if (now >= at && !done.has(name)) { done.add(name); fn(); } }); if (stop) break;
  const t = performance.now(); app.frame(ctx, W, H, { dt: 1 / fps, dpr: film.dpr || 1 }); slow.push(performance.now() - t);
  if (!video.stdin.write(Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer))) await heard(video.stdin, 'drain');
}
video.stdin.end(); await heard(video, 'close');
// The sound, from exactly what the game sent to its engine.
const core = new Core(SR).use(new Life()).use(new Score()), first = core.clip.bind(core);
core.clip = (name) => { if (!core.clips.get(name)?.length) for (let v = 0; v < variantsOf(name); v++) core.add(renderClip(name, v, SR)); return first(name); };
const total = Math.ceil(((n / fps) * SR) / 128) * 128, L = new Float32Array(total), R = new Float32Array(total); let k = 0;
for (let at = 0; at < total; at += 128) {
  while (k < notes.length && notes[k][0] <= at / SR) {
    const m = notes[k++][1]; if (m.level) core.setLevel(m.level); if (m.set) for (const [b, v] of m.set) core.setVolume(b, v); if (m.mute !== undefined) core.muted = m.mute; if (m.pause !== undefined) core.pause(m.pause); if (m.stop) core.leave(); if (m.ui) core.ui(m.ui);
    if (m.events) for (const [e, x, y] of m.events) core.event(e, { x, y }); if (m.state) core.state(m.state);
  }
  core.process(L, R, at);
}
const pcm = new Float32Array(total * 2); let peak = 0; for (let i = 0; i < total; i++) { pcm[i * 2] = L[i]; pcm[i * 2 + 1] = R[i]; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
writeFileSync(join(dir, 'a.f32'), Buffer.from(pcm.buffer));
const mux = spawn('ffmpeg', ['-y', '-v', 'error', '-i', join(dir, 'v.mp4'), '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', join(dir, 'a.f32'), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out], { stdio: 'inherit' }); await heard(mux, 'close');
rmSync(dir, { recursive: true }); slow.sort((a, b) => a - b);
console.log(JSON.stringify({ out, seconds: n / fps, frame: { median: +slow[slow.length >> 1].toFixed(1), p99: +slow[Math.floor(slow.length * 0.99)].toFixed(1) }, peak: +peak.toFixed(2), screen: app.screen, result: app.result }));
