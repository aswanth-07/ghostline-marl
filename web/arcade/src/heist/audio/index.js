// The heist's sound, seen from the game. This half is tiny: it forwards the
// level, the events and thirty small pictures of the state a second to the
// engine in the audio worklet (worklet.js, a file of its own fetched at unlock).
// With no audio in the browser, or no file to load, it does nothing and never throws.
//
//   const audio = new HeistAudio();        or { context, url }
//   audio.unlock();                        inside the player's first tap or key
//   audio.start(level);
//   audio.ingest(sim.events, listener);    after every tick; listener is { x, y }
//   audio.update(dt, sim);                 every frame, while not paused
//   audio.ui('select');                    move select back slider open count win lose
//   audio.setVolumes(0.8, 0.8); audio.setEnabled(false); audio.pause(true); audio.stop();
const PLAIN = { number: 1, string: 1, boolean: 1 };
const flat = (o) => { const out = {}; for (const k in o) if (PLAIN[typeof o[k]]) out[k] = o[k]; return out; };
const ajar = (d) => (typeof d.open === 'number' ? d.open > 0.35 : d.open === true || d.state === 'open');

export class HeistAudio {
  constructor({ context = null, url } = {}) { this.context = context; this.url = url; this.node = null; this.queue = []; this.events = []; this.wait = 0; this.enabled = true; this.paused = false; this.dead = false; this.ready = null; if (context) this.unlock(); }
  // Call from inside a press or tap; browsers refuse sound before that. Safe to call again.
  unlock() {
    const url = this.url || globalThis.GHOSTLINE_RELEASE?.heistAudio, Context = globalThis.AudioContext || globalThis.webkitAudioContext; if (this.dead) return Promise.resolve();
    if (!this.context && Context && url) { try { this.context = new Context({ latencyHint: 'interactive' }); } catch { this.dead = true; } }
    const c = this.context; if (!c?.audioWorklet || !url || typeof AudioWorkletNode !== 'function' || typeof Worker !== 'function') { this.dead = true; this.queue.length = 0; return Promise.resolve(); }
    if (c.state === 'suspended' && !this.paused) c.resume?.()?.catch?.(() => {}); if (!this.ready) this.ready = this.open(c, url).catch(() => { this.dead = true; this.queue.length = 0; this.worker?.terminate(); }); return this.ready;
  }
  async open(c, url) {
    await c.audioWorklet.addModule(url); if (this.dead) return; const pipe = new MessageChannel(); this.worker = new Worker(url); this.worker.postMessage({ port: pipe.port1, sampleRate: c.sampleRate }, [pipe.port1]);
    this.node = new AudioWorkletNode(c, 'heist-audio', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }); this.node.port.postMessage({ clips: pipe.port2 }, [pipe.port2]); this.node.connect(c.destination); for (const m of this.queue) this.node.port.postMessage(m); this.queue.length = 0;
  }
  send(m) { if (this.dead) return; if (this.node) this.node.port.postMessage(m); else { if (this.queue.length > 60) this.queue = this.queue.filter((q) => !q.state && !q.events); this.queue.push(m); } }
  start(level) {
    const { seed, theme, width, height, floor, glass = [], rooms, doors, props = [], spots = [], cameras = [], exits = [], spawn } = level; this.events.length = 0; this.wait = 0;
    this.send({ level: { seed, theme, width, height, floor, glass, rooms, spawn: flat(spawn), doors: doors.map(({ id, a, b, rooms: r, kind }) => ({ id, a, b, rooms: r, kind })), props: props.map(flat), spots: spots.map(flat), cameras: cameras.map(flat), exits: exits.map(flat) } });
  }
  setLevel(level) { this.start(level); }
  event(e, listener) { if (this.dead || !e) return; this.events.push([flat(e), listener?.x, listener?.y]); if (this.events.length > 90) this.events.shift(); }
  ingest(events, listener) { for (const e of events) this.event(e, listener); }
  update(dt, sim) {
    if (this.dead || !sim?.player) return; if (this.events.length) { this.send({ events: this.events }); this.events = []; } if ((this.wait -= dt) > 0) return; this.wait = 1 / 30;
    const p = sim.player, a = sim.alarm || {}; this.send({ state: { x: p.x, y: p.y, player: { ...flat(p), health: p.maxHealth ? p.health / p.maxHealth : p.health, outcome: sim.outcome || null }, phase: a.phase || 0, since: a.t || 0, outcome: sim.outcome || null, time: sim.time, doors: sim.doors?.map(ajar), actors: (sim.actors || []).filter((q) => !q.gone).map(flat) } });
  }
  ui(name) { this.send({ ui: name }); }
  setVolume(bus, value) { this.send({ set: [[bus, value]] }); } // master sfx ambience voice music ui
  setVolumes(sfx, music) { this.send({ set: [['sfx', sfx], ['ambience', sfx], ['voice', sfx], ['ui', sfx], ['music', music]] }); }
  setEnabled(on) { this.enabled = Boolean(on); this.send({ mute: !this.enabled }); }
  pause(on) { this.paused = Boolean(on); this.send({ pause: this.paused }); }
  stop() { this.events.length = 0; this.send({ stop: true }); } // leave the level; menu sounds still work
  close() { this.dead = true; this.node?.disconnect(); this.worker?.terminate(); this.node = this.worker = null; }
}
