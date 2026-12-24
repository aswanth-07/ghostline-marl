// Restrained espionage soundscape synthesised entirely with WebAudio, no audio
// files. Every cue is a short enveloped voice (oscillator or shared noise
// buffer -> biquad -> gain) that disconnects itself when it ends.
//
//   cue voices -> [per-cue stereo panner] -> sfx bus ------------------------\
//   music voices -> layer gains -> session gate -> lowpass -> duck -> music bus -> master
//   pad + siren layers -> echo send -> dotted-eighth delay -> (lowpass)        |
//   master -> glue compressor -> limiter -> speakers  <-----------------------/
//
// Music is a lookahead step sequencer over the sector theme ({ root, tempo,
// mode }) with five layers crossfaded by the alarm phase.

const NOTE = (midi) => 440 * 2 ** ((midi - 69) / 12);
const unit = (value, fallback) => {
  const v = Number(value);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
};

const MODES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};
const PROGRESSION = [0, 5, 2, 6]; // scale degrees, two bars each
const PULSE = [0.2, 0.11, 0.16, 0.11]; // soft quarter-note pulse accents
const OSTINATO = [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 7, 0, 10, 12]; // ALERT bass, semitones over chord root
// Layer levels per alarm phase:  pad  pulse tick drive siren
const MIX = [
  [1, 1, 0, 0, 0], // CALM: sparse ambient pad + soft pulse
  [0.9, 1, 1, 0, 0], // CAUTION: + muted hat tick and b6-5 tension figure
  [0.6, 0.3, 0.8, 1, 0], // ALERT: + ostinato bass and kit
  [0.5, 0.3, 0.8, 1, 1], // LOCKDOWN: + slow two-tone siren
];
const CUTOFF = [850, 1150, 1800, 2300];
const LOOKAHEAD = 0.2;
const MASTER = 0.9;
const SFX_LEVEL = 0.6;
const MUSIC_LEVEL = 0.7;

// Minimum seconds between two plays of the same cue (or shared slot).
const GAP = {
  step: 0.085, hack_tick: 0.06, ui_move: 0.04, dash: 0.1, pulse: 0.2, countdown: 0.15,
  detected: 0.15, damage: 0.12, guard_alerted: 0.1, guard_suspicious: 0.12, guard_investigating: 0.15,
  guard_searching: 0.2, guard_clear: 0.3, camera_noticing: 0.15, camera_lock: 0.15, camera_offline: 0.08,
  radio: 0.2, alarm_phase: 0.08, drone_warning: 0.5, lockdown: 0.5,
};
// Cues that describe the same moment share one rate-limit slot.
const SLOT = { guard_returning: 'guard_clear', dash_noise: 'dash' };
// Player-centred and interface cues ignore distance attenuation.
const CENTRED = new Set(('ui_select ui_move ui_back ui_open ui_close countdown rank_reveal step dash dash_noise pulse '
  + 'hack_tick hack_complete quota_met detected damage drone_warning lockdown extracted failure alarm_phase').split(' '));
// Cues allowed past the soft voice cap.
const URGENT = new Set(('detected damage guard_alerted camera_lock lockdown alarm_phase extracted failure quota_met '
  + 'hack_complete pulse drone_warning drone_deployed countdown rank_reveal ui_select ui_back').split(' '));
const FLOOR = { guard_alerted: 0.5, camera_lock: 0.5, drone_deployed: 0.6 };
const SOFT_CAP = 40;
const HARD_CAP = 72;

function amp(ctx, value, to) {
  const node = ctx.createGain();
  node.gain.value = value;
  if (to) node.connect(to);
  return node;
}

function squash(ctx, threshold, knee, ratio, attack, release, to) {
  const node = ctx.createDynamicsCompressor();
  node.threshold.value = threshold;
  node.knee.value = knee;
  node.ratio.value = ratio;
  node.attack.value = attack;
  node.release.value = release;
  node.connect(to);
  return node;
}

export class AudioEngine {
  constructor() {
    this.context = null;
    this.enabled = true;
    this.sfxVolume = 0.65;
    this.musicVolume = 0.25;
    this.music = null;
    this.pendingMusic = null;
    this.timer = null;
    this.intensity = 0;
    this.targetIntensity = 0;
    this.phase = 0;
    this.wantPhase = 0;
    this.wantSeen = 0;
    this.wantSince = 0;
    this.phaseDriven = false;
    this.lastPlayed = new Map();
    this.voices = 0;
    this.level = 1;
    this.group = null;
    this.out = null;
    this.dashAt = -9;
    this.foot = false;
  }

  get ready() {
    return Boolean(this.context) && this.context.state === 'running';
  }

  // Root of the current sector theme, so musical stings sit in key.
  get key() {
    const root = Number((this.music?.theme || this.pendingMusic)?.root);
    return Number.isFinite(root) ? root : 45;
  }

  // Call from a user gesture: creates or resumes the context (autoplay policy).
  unlock() {
    try {
      if (this.context?.state === 'closed') {
        const theme = this.music?.theme || this.pendingMusic;
        this.stopMusic();
        this.context = null;
        this.pendingMusic = theme;
      }
      if (!this.context) {
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Context) return;
        this.build(new Context());
      }
      if (this.context.state !== 'running') this.context.resume?.()?.catch?.(() => {});
      if (this.pendingMusic) this.playMusic(this.pendingMusic);
    } catch {
      // Audio is optional; the game runs silently without it.
    }
  }

  build(ctx) {
    try {
      const now = ctx.currentTime;
      const limiter = squash(ctx, -3, 0, 20, 0.001, 0.08, ctx.destination);
      const glue = squash(ctx, -14, 10, 3, 0.004, 0.2, limiter);
      this.master = amp(ctx, 0, glue);
      this.master.gain.setTargetAtTime(this.enabled ? MASTER : 0, now, 0.08);
      this.sfx = this.out = amp(ctx, this.sfxVolume * SFX_LEVEL, this.master);
      this.musicBus = amp(ctx, this.musicVolume * MUSIC_LEVEL, this.master);
      this.duckGain = amp(ctx, 1, this.musicBus);
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.frequency.value = CUTOFF[0];
      this.musicFilter.connect(this.duckGain);
      this.echo = ctx.createDelay(1);
      this.echo.delayTime.value = 0.45;
      const dark = ctx.createBiquadFilter();
      dark.frequency.value = 1700;
      this.echo.connect(dark);
      dark.connect(amp(ctx, 0.32, this.echo));
      dark.connect(this.musicFilter);
      const length = ctx.sampleRate;
      this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.voices = 0;
      this.lastPlayed.clear();
      this.context = ctx;
    } catch {
      ctx.close?.()?.catch?.(() => {});
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.ramp(this.master, this.enabled ? MASTER : 0, 0.08);
  }

  setVolumes(sfx, music) {
    this.sfxVolume = unit(sfx, this.sfxVolume);
    this.musicVolume = unit(music, this.musicVolume);
    this.ramp(this.sfx, this.sfxVolume * SFX_LEVEL, 0.05);
    this.ramp(this.musicBus, this.musicVolume * MUSIC_LEVEL, 0.05);
  }

  ramp(node, value, tau) {
    if (!node || !this.context) return;
    try {
      const now = this.context.currentTime;
      node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(value, now, tau);
    } catch {
      // A closed context ignores mix changes.
    }
  }

  // play(name, value, { pan: -1..1, gain: 0..1 }); unknown names are ignored.
  play(name, value = 0, opts = {}) {
    const fn = SOUNDS[name];
    if (!fn || !this.enabled || !this.ready) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const o = opts || {};
    const centred = CENTRED.has(name);
    const level = centred ? 1 : Math.max(FLOOR[name] || 0, unit(o.gain, 1));
    if (level < 0.03) return;
    const slot = SLOT[name] || name;
    if (now - (this.lastPlayed.get(slot) ?? -9) < (GAP[slot] ?? 0.035)) return;
    if (this.voices >= (URGENT.has(name) ? HARD_CAP : SOFT_CAP)) return;
    this.lastPlayed.set(slot, now);
    const pan = Math.max(-1, Math.min(1, Number(o.pan) || 0)) * (centred ? 0.5 : 0.85);
    let group = null;
    try {
      if (Math.abs(pan) > 0.04 && ctx.createStereoPanner) {
        group = ctx.createStereoPanner();
        group.pan.value = pan;
        group.users = 0;
        group.connect(this.sfx);
      }
      this.group = group;
      this.out = group || this.sfx;
      this.level = level;
      fn.call(this, Number(value) || 0);
    } catch {
      // A failed cue must never break the frame.
    } finally {
      this.out = this.sfx;
      this.level = 1;
      this.group = null;
      if (group && !group.users) group.disconnect();
    }
  }

  recent(name, seconds) {
    return this.context.currentTime - (this.lastPlayed.get(name) ?? -9) < seconds;
  }

  tone(o) {
    this.voice(o, false);
  }

  noise(o) {
    this.voice(o, true);
  }

  // One enveloped voice: linear attack, optional hold, exponential release.
  voice(o, isNoise) {
    const ctx = this.context;
    const peak = (o.volume ?? 0.1) * this.level;
    if (peak < 0.0005) return;
    const t = ctx.currentTime + Math.max(0, o.time || 0);
    const d = Math.max(0.03, o.duration || 0.1);
    const a = Math.min(o.attack ?? (isNoise ? 0.002 : 0.005), d * 0.5);
    const hold = Math.min(o.hold || 0, d - a - 0.03);
    let src;
    if (isNoise) {
      src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
    } else {
      src = ctx.createOscillator();
      src.type = o.type || 'sine';
      src.frequency.setValueAtTime(o.freq || 440, t);
      if (o.to) src.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + (o.glide || d));
      if (o.detune) src.detune.setValueAtTime(o.detune, t);
    }
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter || (isNoise ? 'bandpass' : 'lowpass');
    filter.frequency.setValueAtTime(o.cutoff || (isNoise ? 1400 : 2400), t);
    if (o.cutTo) filter.frequency.exponentialRampToValueAtTime(Math.max(30, o.cutTo), t + d);
    filter.Q.value = o.q ?? (isNoise ? 1.2 : 0.7);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + a);
    if (hold > 0) env.gain.setValueAtTime(peak, t + a + hold);
    env.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(filter);
    filter.connect(env);
    env.connect(o.bus || this.out);
    const counted = !o.bus;
    const group = counted ? this.group : null;
    if (counted) this.voices += 1;
    if (group) group.users += 1;
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      env.disconnect();
      if (counted) this.voices = Math.max(0, this.voices - 1);
      if (group && --group.users <= 0) group.disconnect();
    };
    if (isNoise) src.start(t, Math.random() * 0.9);
    else src.start(t);
    src.stop(t + d + 0.03);
  }

  arp(notes, gap, o) {
    notes.forEach((n, i) => this.tone({ ...o, freq: NOTE(n), time: (o.time || 0) + i * gap }));
  }

  // Briefly pull the music down under a big cue.
  duck(depth, hold) {
    const gain = this.duckGain?.gain;
    if (!gain) return;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(1 - depth, now, 0.03);
    gain.setTargetAtTime(1, now + hold, 0.5);
  }

  sting(s) {
    this.tone({ type: 'sawtooth', freq: 1109, duration: 0.09, volume: 0.07 * s, cutoff: 3800 });
    this.tone({ type: 'sawtooth', freq: 1480, time: 0.055, duration: 0.22, volume: 0.075 * s, cutoff: 4200, cutTo: 1500 });
    this.tone({ type: 'triangle', freq: 2960, time: 0.055, duration: 0.35, volume: 0.022 * s, cutoff: 6000 });
    this.noise({ filter: 'highpass', cutoff: 2500, duration: 0.04, volume: 0.06 * s });
  }

  impact(s) {
    this.tone({ freq: 150, to: 44, glide: 0.2, attack: 0.003, duration: 0.38, volume: 0.32 * s, cutoff: 420 });
    this.noise({ filter: 'lowpass', cutoff: 1600, cutTo: 120, duration: 0.2, volume: 0.32 * s });
  }

  squelch(freq, duration, volume) {
    this.noise({ filter: 'highpass', cutoff: 3000, duration: 0.012, volume: volume * 0.3 });
    this.noise({ cutoff: freq, q: 1.2, attack: 0.004, duration, volume });
    this.noise({ filter: 'highpass', cutoff: 2400, time: duration - 0.02, duration: 0.06, volume: volume * 0.45 });
  }

  klaxon(time) {
    for (const detune of [-9, 9]) {
      this.tone({ type: 'sawtooth', freq: 233, to: 207, glide: 0.3, detune, time, attack: 0.02, hold: 0.18, duration: 0.38, volume: 0.07, cutoff: 1500, q: 4 });
    }
  }

  resolve() {
    const k = this.key + 24;
    this.tone({ freq: NOTE(k + 7), attack: 0.015, duration: 0.22, volume: 0.04, cutoff: 2000 });
    this.tone({ freq: NOTE(k), time: 0.1, attack: 0.015, duration: 0.4, volume: 0.04, cutoff: 1800 });
  }

  // ---------------------------------------------------------------- music
  playMusic(theme) {
    if (!theme) return;
    const ctx = this.context;
    if (!ctx || ctx.state === 'closed') {
      this.pendingMusic = theme;
      return;
    }
    const id = `${theme.root}:${theme.tempo}:${theme.mode}`;
    if (this.music?.id === id) return;
    this.stopMusic();
    try {
      const now = ctx.currentTime;
      const gate = amp(ctx, 0, this.musicFilter);
      gate.gain.setTargetAtTime(1, now, 0.5);
      const wet = amp(ctx, 0.3, this.echo);
      const mix = MIX[this.phase].slice();
      const layers = mix.map((v, i) => {
        const layer = amp(ctx, v, gate);
        if (i === 0 || i === 4) layer.connect(wet);
        return layer;
      });
      const spb = 60 / (Number(theme.tempo) || 96) / 4;
      this.echo.delayTime.setValueAtTime(Math.min(0.9, spb * 3), now);
      this.wantSeen = this.phaseDriven ? this.wantPhase : this.phase;
      this.wantSince = now;
      this.music = {
        id, theme, spb, gate, wet, layers, mix,
        root: Number(theme.root) || 45,
        scale: MODES[theme.mode] || MODES.minor,
        step: 0,
        next: now + 0.06,
        live: mix.map((v) => (v > 0 ? Infinity : 0)),
        cut: 0,
      };
      this.timer = setInterval(() => this.schedule(), 40);
      this.schedule();
    } catch {
      this.music = null;
    }
  }

  stopMusic() {
    this.pendingMusic = null;
    clearInterval(this.timer);
    this.timer = null;
    const m = this.music;
    this.music = null;
    if (!m) return;
    try {
      const now = this.context.currentTime;
      for (const node of [m.gate, m.wet]) {
        node.gain.cancelScheduledValues(now);
        node.gain.setTargetAtTime(0, now, 0.25);
      }
    } catch {
      // Context already closed.
    }
    setTimeout(() => {
      try {
        for (const node of [m.gate, m.wet, ...m.layers]) node.disconnect();
      } catch {
        // Nothing left to release.
      }
    }, 2000);
  }

  setIntensity(value) {
    this.targetIntensity = Math.max(0, Number(value) || 0);
  }

  // 0 CALM, 1 CAUTION, 2 ALERT, 3 LOCKDOWN. Cheap to call every frame:
  // escalation is immediate, de-escalation waits until the lower phase holds.
  setAlarmPhase(phase) {
    const p = Math.max(0, Math.min(3, Math.round(Number(phase)) || 0));
    this.phaseDriven = true;
    if (p === this.wantPhase) return;
    this.wantPhase = p;
    if (!this.music) this.phase = this.wantSeen = p;
    else if (p > this.phase) this.refreshPhase();
  }

  refreshPhase() {
    const now = this.context.currentTime;
    const want = this.phaseDriven ? this.wantPhase : Math.min(3, Math.floor(this.intensity * 2));
    if (want !== this.wantSeen) {
      this.wantSeen = want;
      this.wantSince = now;
    }
    if (want > this.phase || (want < this.phase && now - this.wantSince >= 1.5)) this.applyPhase(want);
  }

  applyPhase(p) {
    this.phase = p;
    const m = this.music;
    if (!m) return;
    const now = this.context.currentTime;
    m.layers.forEach((layer, i) => {
      const v = MIX[p][i];
      if (v === m.mix[i]) return;
      layer.gain.cancelScheduledValues(now);
      layer.gain.setTargetAtTime(v, now, v > m.mix[i] ? 0.2 : 1);
      m.mix[i] = v;
      m.live[i] = v > 0 ? Infinity : now + 5;
    });
  }

  schedule() {
    const m = this.music;
    const ctx = this.context;
    if (!m || !ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      this.intensity += (this.targetIntensity - this.intensity) * 0.1;
      this.refreshPhase();
      const cut = CUTOFF[this.phase] + Math.min(1, this.intensity) * 500;
      if (Math.abs(cut - m.cut) > 40) {
        this.musicFilter.frequency.setTargetAtTime(cut, now, 0.5);
        m.cut = cut;
      }
      if (m.next < now - 0.25) {
        // Throttled timer: skip missed steps but keep the bar phase.
        const skip = Math.ceil((now - m.next) / m.spb);
        m.step += skip;
        m.next += skip * m.spb;
      }
      const audible = this.enabled && this.musicVolume > 0.001;
      while (m.next < now + LOOKAHEAD) {
        if (audible) this.musicStep(m, m.step, m.next - now);
        m.step += 1;
        m.next += m.spb;
      }
    } catch {
      // Keep the timer alive; a dropped step is inaudible.
    }
  }

  musicStep(m, step, time) {
    const { root, scale, spb } = m;
    const beat = step % 16;
    const degree = PROGRESSION[Math.floor(step / 32) % PROGRESSION.length];
    const pitch = (i) => root + scale[i % 7] + 12 * Math.floor(i / 7);
    const chord = [pitch(degree), pitch(degree + 2), pitch(degree + 4)];
    const bass = chord[0] - 12 < 31 ? chord[0] : chord[0] - 12;
    const [pad, pulse, tick, drive, siren] = m.layers;
    const now = this.context.currentTime;
    const on = (i) => m.live[i] > now;

    // Pad: slow-attack chord per two bars, plus a rare high glint into the echo.
    if (on(0)) {
      if (step % 32 === 0) {
        chord.forEach((n, i) => this.tone({ type: 'sawtooth', freq: NOTE(n + 12), detune: (i - 1) * 7, time, attack: 1.4, hold: spb * 32 - 1.4, duration: spb * 32 + 1.8, volume: 0.045, cutoff: 820, bus: pad }));
      }
      if (step % 64 === 40) this.tone({ freq: NOTE(chord[Math.floor(step / 64) % 3] + 24), time, attack: 0.01, duration: 1.8, volume: 0.022, cutoff: 3000, bus: pad });
    }
    // Soft pulse: low quarter-note heartbeat and a sparse muted arpeggio.
    if (on(1)) {
      if (beat % 4 === 0) this.tone({ type: 'triangle', freq: NOTE(bass), time, attack: 0.012, duration: spb * 3, volume: PULSE[beat / 4], cutoff: 260, bus: pulse });
      if (beat % 4 === 2 && (beat % 8 === 6 || this.phase > 0 || this.intensity > 0.35)) {
        this.tone({ type: 'triangle', freq: NOTE(chord[Math.floor(step / 2) % 3] + 12), time, duration: spb * 1.8, volume: 0.04, cutoff: 1300, bus: pulse });
      }
    }
    // Caution: muted offbeat hat and a quiet flat-six to five figure.
    if (on(2)) {
      if (beat % 4 === 2) this.noise({ filter: 'highpass', cutoff: 7200, time, duration: 0.035, volume: 0.05, bus: tick });
      if (beat === 0 || beat === 8) this.tone({ type: 'triangle', freq: NOTE(root + 32), time, attack: 0.006, duration: 0.45, volume: 0.028, cutoff: 1800, bus: tick });
      if (beat === 3 || beat === 11) this.tone({ type: 'triangle', freq: NOTE(root + 31), time, attack: 0.006, duration: 0.6, volume: 0.024, cutoff: 1800, bus: tick });
    }
    // Alert: sixteenth-note ostinato bass, kick, rim and sixteenth hats.
    if (on(3)) {
      this.tone({ type: 'sawtooth', freq: NOTE(bass + OSTINATO[beat]), time, attack: 0.004, duration: 0.15, volume: beat % 4 ? 0.07 : 0.1, cutoff: 1200, cutTo: 220, q: 6, bus: drive });
      if (beat % 8 === 0 || (this.phase > 2 && beat % 8 === 6)) this.tone({ freq: 140, to: 42, glide: 0.09, time, attack: 0.002, duration: 0.24, volume: 0.34, cutoff: 500, bus: drive });
      if (beat === 4 || beat === 12) {
        this.noise({ cutoff: 1900, q: 0.8, time, duration: 0.11, volume: 0.24, bus: drive });
        this.tone({ type: 'triangle', freq: 210, to: 160, time, duration: 0.07, volume: 0.05, cutoff: 900, bus: drive });
      }
      if (beat % 2) this.noise({ filter: 'highpass', cutoff: 8600, time, duration: 0.02, volume: beat % 4 === 3 ? 0.03 : 0.02, bus: drive });
    }
    // Lockdown: slow hi-lo siren; each tone glides in from the previous pitch.
    if (on(4) && beat % 8 === 0) {
      const low = NOTE(root + 24);
      const high = NOTE(root + 29);
      const up = beat === 0;
      this.tone({ type: 'triangle', freq: up ? low : high, to: up ? high : low, glide: 0.22, time, attack: 0.1, hold: spb * 8, duration: spb * 8 + 0.45, volume: 0.06, cutoff: 1500, bus: siren });
    }
  }
}

// Cue library; `this` is the engine. Levels are pre-bus peak amplitudes.
const SOUNDS = {
  __proto__: null,
  ui_move() {
    this.tone({ type: 'triangle', freq: 1180, duration: 0.035, volume: 0.035, cutoff: 3200 });
  },
  ui_select() {
    this.tone({ type: 'triangle', freq: 784, duration: 0.06, volume: 0.07, cutoff: 3000 });
    this.tone({ type: 'triangle', freq: 1175, time: 0.045, duration: 0.09, volume: 0.06, cutoff: 3200 });
    this.noise({ filter: 'highpass', cutoff: 4500, duration: 0.015, volume: 0.03 });
  },
  ui_back() {
    this.tone({ type: 'triangle', freq: 880, to: 587, duration: 0.11, volume: 0.06, cutoff: 2200 });
  },
  ui_open() {
    this.noise({ cutoff: 700, cutTo: 2800, q: 0.9, attack: 0.05, duration: 0.16, volume: 0.12 });
    this.tone({ freq: 523, to: 784, glide: 0.08, duration: 0.14, volume: 0.045, cutoff: 2600 });
  },
  ui_close() {
    this.noise({ cutoff: 2600, cutTo: 700, q: 0.9, attack: 0.02, duration: 0.14, volume: 0.1 });
    this.tone({ freq: 784, to: 523, glide: 0.08, duration: 0.12, volume: 0.04, cutoff: 2200 });
  },
  countdown(n) {
    const go = n <= 0;
    this.tone({ type: 'triangle', freq: go ? 1319 : 880, duration: go ? 0.42 : 0.14, volume: 0.09, cutoff: 3000 });
    this.tone({ freq: go ? 659 : 440, duration: go ? 0.4 : 0.12, volume: 0.06, cutoff: 1500 });
  },
  rank_reveal(rank) {
    const r = Math.max(0, Math.min(4, Math.round(rank)));
    const k = this.key + 24 - (r > 2 ? 5 : 0);
    const steps = [[0, 4, 7, 12, 16, 19], [0, 4, 7, 12, 16], [0, 7, 12, 14], [0, 3, 7, 10], [0, 3, 7]][r];
    const gap = 0.06 + r * 0.012;
    this.arp(steps.map((n) => k + n), gap, { type: 'triangle', attack: 0.006, duration: 0.45, volume: 0.075, cutoff: 4800 - r * 750 });
    const top = NOTE(k + steps[steps.length - 1]);
    const at = steps.length * gap;
    this.tone({ freq: top, detune: -6, time: at, attack: 0.02, duration: 1.4 - r * 0.2, volume: 0.035, cutoff: 6000 });
    if (r < 2) this.tone({ freq: top, detune: 6, time: at, attack: 0.02, duration: 1.4, volume: 0.035, cutoff: 6000 });
    this.tone({ freq: NOTE(k - 12), attack: 0.01, duration: 0.6, volume: 0.1, cutoff: 500 });
  },
  step(fast) {
    this.foot = !this.foot;
    this.noise({ filter: 'lowpass', cutoff: (this.foot ? 520 : 440) + Math.random() * 120, q: 1.1, attack: 0.003, duration: 0.05 + fast * 0.015, volume: 0.16 + fast * 0.08 });
    this.tone({ freq: this.foot ? 95 : 85, to: 55, duration: 0.05, volume: 0.035 + fast * 0.02, cutoff: 300 });
  },
  dash_noise() {
    this.noise({ cutoff: 320, cutTo: 2400, q: 1.3, attack: 0.035, duration: 0.22, volume: 0.35 });
    this.tone({ type: 'triangle', freq: 120, to: 240, duration: 0.14, volume: 0.05, cutoff: 900 });
    this.dashAt = this.context.currentTime;
  },
  dash() {
    // Start of a dash gets the whoosh; repeats while held become soft air.
    if (this.context.currentTime - this.dashAt > 0.6) return SOUNDS.dash_noise.call(this);
    this.noise({ cutoff: 1100, cutTo: 1700, q: 0.8, attack: 0.08, duration: 0.3, volume: 0.12 });
    this.dashAt = this.context.currentTime;
  },
  pulse(affected) {
    this.tone({ freq: 170, to: 36, duration: 0.65, volume: 0.42, cutoff: 500 });
    this.tone({ type: 'sawtooth', freq: 2200, to: 140, glide: 0.3, duration: 0.38, volume: 0.05, cutoff: 3400, cutTo: 400 });
    this.noise({ filter: 'lowpass', cutoff: 4200, cutTo: 180, q: 0.8, duration: 0.45, volume: 0.4 });
    for (let i = 0; i < Math.min(4, affected); i++) {
      this.noise({ filter: 'highpass', cutoff: 3000 + i * 700, time: 0.08 + i * 0.055 + Math.random() * 0.02, duration: 0.03, volume: 0.06 });
    }
    this.duck(0.35, 0.3);
  },
  hack_tick(progress) {
    const n = this.key + 24 + Math.round(Math.max(0, Math.min(1, progress)) * 12);
    this.tone({ type: 'triangle', freq: NOTE(n), duration: 0.045, volume: 0.045, cutoff: 3600 });
    this.tone({ freq: NOTE(n + 12), time: 0.012, duration: 0.03, volume: 0.015, cutoff: 5000 });
  },
  hack_complete() {
    const k = this.key + 24;
    this.arp([k, k + 7, k + 12], 0.055, { type: 'triangle', duration: 0.16, volume: 0.07, cutoff: 3600 });
    this.tone({ freq: NOTE(k + 19), time: 0.15, duration: 0.6, volume: 0.035, cutoff: 5000 });
    this.noise({ filter: 'highpass', cutoff: 5000, duration: 0.03, volume: 0.03 });
  },
  // Heist beats. The alarm is the loudest thing in the building.
  vault_open() {
    const k = this.key;
    this.impact(1.2);
    for (let i = 0; i < 4; i++) this.klaxon(0.1 + i * 0.46);
    this.tone({ type: 'sawtooth', freq: NOTE(k), to: NOTE(k + 12), glide: 1.6, attack: 0.2, duration: 1.9, volume: 0.08, cutoff: 400, cutTo: 2600 });
    this.noise({ filter: 'lowpass', cutoff: 200, cutTo: 2200, attack: 0.5, duration: 1.4, volume: 0.2, time: 0.2 });
    this.tone({ freq: 62, to: 40, time: 0.05, duration: 0.9, volume: 0.3, cutoff: 220 });
    this.duck(0.6, 1.6);
  },
  system_offline() {
    this.noise({ filter: 'highpass', cutoff: 2600, duration: 0.08, volume: 0.14 });
    [0, -3, -7, -12].forEach((n, i) => this.tone({ type: 'triangle', freq: NOTE(this.key + 36 + n), time: 0.05 + i * 0.07, duration: 0.14, volume: 0.06, cutoff: 3200 - i * 600 }));
    this.tone({ type: 'sawtooth', freq: 320, to: 45, glide: 0.5, time: 0.1, duration: 0.6, volume: 0.06, cutoff: 1400, cutTo: 160 });
  },
  backup() {
    for (let i = 0; i < 3; i++) this.squelch(1500 - i * 200, 0.1, 0.22);
    for (let i = 0; i < 5; i++) this.noise({ filter: 'lowpass', cutoff: 480, time: 0.18 + i * 0.12, duration: 0.07, volume: 0.22 });
    this.klaxon(0.1);
  },
  pursuit() {
    // Under half a second of warning: two hard rising knocks.
    for (let i = 0; i < 2; i++) this.tone({ type: 'sawtooth', freq: 330 + i * 165, to: 495 + i * 165, glide: 0.1, time: i * 0.14, attack: 0.004, duration: 0.13, volume: 0.1, cutoff: 2600 });
    this.impact(0.6);
  },
  escape() {
    const k = this.key + 24;
    this.arp([k, k + 5, k + 7, k + 12], 0.06, { type: 'sawtooth', duration: 0.2, volume: 0.05, cutoff: 2800 });
    this.tone({ freq: NOTE(k - 12), attack: 0.01, duration: 0.7, volume: 0.14, cutoff: 500 });
  },
  quota_met() {
    const k = this.key + 24;
    this.arp([k, k + 7, k + 12, k + 14, k + 19], 0.07, { type: 'triangle', duration: 0.4, volume: 0.075, cutoff: 3000 });
    this.tone({ freq: NOTE(k - 12), attack: 0.01, duration: 0.6, volume: 0.12, cutoff: 600 });
    this.duck(0.3, 0.5);
  },
  detected(source) {
    // value 1 = camera lock: the camera_lock cue carries the beeps.
    if (source < 1) this.sting(1);
    this.impact(source < 1 ? 1 : 0.8);
    this.duck(0.5, 0.6);
  },
  damage() {
    this.impact(1.1);
    this.tone({ type: 'sawtooth', freq: 110, to: 55, duration: 0.18, volume: 0.09, cutoff: 900, cutTo: 200 });
    this.noise({ cutoff: 2600, q: 2, duration: 0.07, volume: 0.25 });
    this.duck(0.55, 0.45);
  },
  guard_clear() {
    this.resolve();
  },
  guard_returning() {
    this.resolve();
  },
  guard_suspicious() {
    this.tone({ freq: 587, to: 880, glide: 0.11, attack: 0.012, duration: 0.17, volume: 0.06, cutoff: 2600 });
    this.tone({ type: 'triangle', freq: 1175, time: 0.13, duration: 0.07, volume: 0.022, cutoff: 3000 });
  },
  guard_alerted() {
    // The core 'detected' sting usually lands on the same tick.
    if (this.recent('detected', 0.3)) this.tone({ type: 'triangle', freq: 1760, duration: 0.05, volume: 0.03, cutoff: 4000 });
    else this.sting(0.75);
  },
  guard_investigating() {
    this.squelch(900, 0.16, 0.3);
    this.tone({ type: 'triangle', freq: 240, to: 200, time: 0.03, duration: 0.12, volume: 0.03, cutoff: 900 });
  },
  guard_searching() {
    this.tone({ type: 'triangle', freq: 740, to: 622, glide: 0.14, attack: 0.01, duration: 0.2, volume: 0.05, cutoff: 2200 });
    this.tone({ type: 'triangle', freq: 659, to: 466, glide: 0.25, time: 0.17, attack: 0.01, duration: 0.32, volume: 0.04, cutoff: 1800 });
  },
  camera_noticing() {
    this.noise({ cutoff: 1700, cutTo: 2600, q: 5, attack: 0.03, duration: 0.2, volume: 0.25 });
    this.tone({ type: 'sawtooth', freq: 130, to: 175, attack: 0.03, duration: 0.2, volume: 0.03, cutoff: 700 });
    this.tone({ freq: 1661, time: 0.18, duration: 0.07, volume: 0.045, cutoff: 4000 });
  },
  camera_lock() {
    for (let i = 0; i < 2; i++) this.tone({ type: 'triangle', freq: 1661, time: i * 0.1, duration: 0.07, volume: 0.075, cutoff: 4200 });
    for (let i = 0; i < 4; i++) this.tone({ type: 'sawtooth', freq: i % 2 ? 784 : 988, time: 0.22 + i * 0.075, attack: 0.004, duration: 0.07, volume: 0.04, cutoff: 2200 });
    this.duck(0.35, 0.5);
  },
  camera_offline() {
    this.noise({ filter: 'highpass', cutoff: 2800, duration: 0.07, volume: 0.12 });
    this.noise({ filter: 'highpass', cutoff: 4000, time: 0.05, duration: 0.04, volume: 0.08 });
    this.tone({ type: 'sawtooth', freq: 1400, to: 55, glide: 0.4, duration: 0.45, volume: 0.05, cutoff: 2400, cutTo: 160 });
    this.tone({ freq: 220, to: 40, glide: 0.3, duration: 0.35, volume: 0.07, cutoff: 400 });
  },
  radio() {
    this.squelch(1700, 0.1, 0.24);
    this.tone({ type: 'triangle', freq: 1975, to: 2637, glide: 0.04, time: 0.04, duration: 0.07, volume: 0.03, cutoff: 4200 });
  },
  alarm_phase(phase) {
    const k = this.key;
    if (phase <= 0) {
      // CALM: soft resolve to the tonic.
      this.tone({ type: 'triangle', freq: NOTE(k + 31), attack: 0.02, duration: 0.35, volume: 0.04, cutoff: 2000 });
      this.tone({ type: 'triangle', freq: NOTE(k + 24), time: 0.16, attack: 0.02, duration: 0.7, volume: 0.045, cutoff: 1800 });
      this.tone({ freq: NOTE(k + 12), time: 0.16, attack: 0.08, duration: 0.9, volume: 0.05, cutoff: 800 });
    } else if (phase === 1) {
      // CAUTION: muted double tick over a soft low thud.
      for (let i = 0; i < 2; i++) this.tone({ type: 'triangle', freq: 1320, time: i * 0.11, duration: 0.035, volume: 0.04 - i * 0.01, cutoff: 3000 });
      this.tone({ freq: 98, to: 70, duration: 0.2, volume: 0.12, cutoff: 300 });
    } else if (phase === 2) {
      // ALERT: low brass stab; the sub hit only when no sting already landed.
      [0, 7, 12].forEach((n, i) => this.tone({ type: 'sawtooth', freq: NOTE(k + n), detune: (i - 1) * 8, attack: 0.008, duration: 0.5, volume: 0.06, cutoff: 2400, cutTo: 320, q: 1.4 }));
      if (!this.recent('detected', 0.3) && !this.recent('camera_lock', 0.3) && !this.recent('guard_alerted', 0.3)) this.impact(0.8);
      this.duck(0.4, 0.5);
    } else if (!this.recent('lockdown', 0.5)) {
      // LOCKDOWN: one klaxon hit, unless the core lockdown cue just played.
      this.impact(1);
      this.klaxon(0);
      this.duck(0.5, 0.8);
    }
  },
  drone_warning() {
    for (let i = 0; i < 3; i++) this.tone({ type: 'triangle', freq: 988, time: i * 0.17, duration: 0.1, volume: 0.08, cutoff: 3000 });
    this.tone({ freq: 110, attack: 0.2, duration: 0.7, volume: 0.08, cutoff: 400 });
  },
  drone_deployed() {
    this.tone({ type: 'sawtooth', freq: 60, to: 210, glide: 0.6, attack: 0.1, duration: 0.75, volume: 0.08, cutoff: 300, cutTo: 1400 });
    this.noise({ cutoff: 400, cutTo: 1800, q: 1.4, attack: 0.25, duration: 0.7, volume: 0.28 });
    this.tone({ type: 'triangle', freq: 1319, time: 0.62, duration: 0.08, volume: 0.05, cutoff: 3000 });
    this.tone({ type: 'triangle', freq: 1760, time: 0.72, duration: 0.1, volume: 0.045, cutoff: 3200 });
  },
  lockdown() {
    this.impact(1.1);
    for (let i = 0; i < 3; i++) this.klaxon(i * 0.42);
    this.duck(0.5, 1.2);
  },
  extracted() {
    const k = this.key + 24;
    this.arp([k, k + 7, k + 12, k + 14, k + 19], 0.08, { type: 'triangle', duration: 0.5, volume: 0.07, cutoff: 3400 });
    for (const n of [12, 16, 19]) this.tone({ freq: NOTE(k + n), time: 0.36, attack: 0.06, hold: 0.3, duration: 1.5, volume: 0.04, cutoff: 3000 });
    this.tone({ freq: NOTE(k - 12), attack: 0.03, duration: 1, volume: 0.12, cutoff: 500 });
    this.duck(0.6, 1.4);
  },
  failure() {
    const k = this.key + 24;
    this.arp([k + 7, k + 3, k, k - 5], 0.17, { type: 'triangle', duration: 0.45, volume: 0.075, cutoff: 1500 });
    this.tone({ type: 'sawtooth', freq: NOTE(k - 24), attack: 0.05, duration: 1.4, volume: 0.06, cutoff: 500, cutTo: 120 });
    this.noise({ filter: 'lowpass', cutoff: 1800, cutTo: 120, attack: 0.05, duration: 0.9, volume: 0.25 });
    this.duck(0.7, 1.6);
  },
};

export const SOUND_NAMES = Object.keys(SOUNDS);
