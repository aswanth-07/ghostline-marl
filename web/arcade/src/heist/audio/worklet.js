// One file, two lives. As an audio worklet it runs the whole soundtrack off the
// main thread; as a worker it draws the clips and hands them over a port. It is
// fetched only when a heist starts, so it costs nothing at first load.
import { renderClip, variantsOf } from './bank.js';
import { Core } from './core.js';
import { BLOCK } from './mixer.js';
import { Life } from './life.js';
import { Score } from './score.js';

const scope = globalThis;

if (typeof scope.registerProcessor === 'function') {
  class Heist extends scope.AudioWorkletProcessor {
    constructor() {
      super(); this.core = new Core(scope.sampleRate, { want: (names) => this.ask(names) }).use(new Life()).use(new Score()); this.asked = []; this.clips = null;
      this.port.onmessage = ({ data }) => this.hear(data);
    }
    ask(names) { if (this.clips) this.clips.postMessage(names); else this.asked.push(...names); }
    hear(m) {
      const { core } = this;
      if (m.clips) { this.clips = m.clips; this.clips.onmessage = ({ data }) => core.add(data); if (this.asked.length) this.clips.postMessage(this.asked); this.asked = []; }
      if (m.level) core.setLevel(m.level); if (m.set) for (const [k, v] of m.set) core.setVolume(k, v); if (m.mute !== undefined) core.muted = m.mute;
      if (m.pause !== undefined) core.pause(m.pause); if (m.stop) core.leave(); if (m.ui) core.ui(m.ui);
      if (m.events) for (const [e, x, y] of m.events) core.event(e, { x, y }); if (m.state) core.state(m.state);
    }
    process(inputs, [out]) { const L = out[0], R = out[1] || out[0]; for (let at = 0; at + BLOCK <= L.length; at += BLOCK) this.core.process(L, R, at); return true; }
  }
  scope.registerProcessor('heist-audio', Heist);
} else if (typeof scope.postMessage === 'function') {
  let port = null, sr = 48000, busy = false; const jobs = [];
  const step = () => {
    const job = jobs[0]; if (!job) { busy = false; return; } const clip = renderClip(job.name, job.v, sr); if (++job.v >= variantsOf(job.name)) jobs.splice(jobs.indexOf(job), 1);
    port.postMessage(clip, clip.R ? [clip.L.buffer, clip.R.buffer] : [clip.L.buffer]); setTimeout(step, 0);
  };
  scope.onmessage = ({ data }) => {
    port = data.port; sr = data.sampleRate > 50000 ? data.sampleRate / 2 : data.sampleRate;
    // A short list is something the game needs now; long lists are a level's worth and can wait their turn.
    port.onmessage = ({ data: names }) => { const list = names.filter((n) => variantsOf(n)).map((name) => ({ name, v: 0 })); if (names.length < 4) jobs.unshift(...list); else jobs.push(...list); if (!busy) { busy = true; step(); } };
  };
}
