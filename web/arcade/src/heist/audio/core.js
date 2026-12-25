// Decides what is heard. Takes the level, the simulation's events and a small
// picture of its state; answers with voices on the mixer. The same object runs
// in the audio worklet and in Node, so a run can be rendered to a file exactly
// as it is heard.
import { clamp, dB, hash, random, taper } from './dsp.js';
import { wayOf } from '../art/ways.js';
import { FLOORS, FOLEY, floorKind } from './foley.js';
import { BLOCK, Mixer } from './mixer.js';
import { Space } from './space.js';

export const KEYS = { skyline: 45, neon: 48, greenhouse: 43, cryo: 50, foundry: 40, core: 38 };
const SHOE = { player: 'soft', guard: 'boot', captain: 'heel', worker: 'heel', cleaner: 'soft' };
const TREAD = { player: -7, guard: -6, captain: -4, worker: -12, cleaner: -14, sentry: -6, hound: -12 };
const GAIT = { sneak: -13, walk: -3.5, run: 1.5 };
const CUES = new Set(['notice', 'spot', 'lost', 'search', 'give_up', 'windup', 'camera_notice', 'camera_lock', 'bark']); // carry at least this far whatever the walls do
// These carry the id of the locker, vent or console, so being within reach is what makes them the player's.
const AT_HAND = { hide: 1, unhide: 1, vent: 1, throw: 1 };
const isPlayer = (e) => e.id === undefined || e.id === null || e.id === 'player' || e.id === -1 || e.who === 'player' || e.kind === 'player';

export class Core {
  constructor(sr, { want = () => {} } = {}) {
    this.sr = sr; this.mix = new Mixer(sr); this.clips = new Map(); this.want = want; this.space = null; this.key = 45; this.theme = 'skyline'; this.rand = random(1); this.time = 0; this.last = new Map(); this.turn = new Map(); this.h = {}; this.s = null; this.people = new Map(); this.quiet = 9; this.tension = 0; this.heat = 0; this.escape = this.owed = false; this.over = null; this.muted = false; this.volumes = { master: 0.8, sfx: 0.8, ambience: 0.8, voice: 0.8, music: 0.8, ui: 0.8 }; this.parts = [];
    this.mix.buses.voice.trim = dB(-4.5); this.mix.buses.amb.trim = dB(-1.5);
  }
  use(part) { this.parts.push(part); part.core = this; return this; } // life and score attach here
  add(clip) { let list = this.clips.get(clip.name); if (!list) this.clips.set(clip.name, (list = [])); list[clip.variant] = clip; }
  need(names) { const fresh = names.filter((n) => !this.clips.has(n)); for (const n of fresh) this.clips.set(n, []); if (fresh.length) this.want(fresh); }
  // Clips tuned to a theme carry its root in their name.
  sig(name) { return `${name}@${this.key}`; }
  clip(name) {
    const list = this.clips.get(name); if (!list || !list.length) { this.need([name]); const now = this.clips.get(name); if (!now.length) return null; return this.clip(name); }
    let i = Math.floor(this.rand() * list.length); const before = this.turn.get(name); if (list.length > 1 && i === before) i = (i + 1) % list.length; this.turn.set(name, i); return list[i] || list.find(Boolean) || null;
  }
  setLevel(level) {
    this.level = level; this.theme = KEYS[level.theme] ? level.theme : 'skyline'; this.key = KEYS[this.theme]; this.rand = random((level.seed || 0) ^ 0x5bd1); this.space = new Space(level); this.people.clear(); this.last.clear(); this.escape = this.owed = false; this.over = null; this.seenAt = this.ductAt = -99; this.tension = this.heat = 0; this.s = null; this.air = null;
    for (const v of this.mix.voices) if (v.on) v.stop(0.25, this.sr);
    const floors = [...new Set([...this.space.rooms.map((r) => r.floor), this.space.hall.floor])], feet = [];
    for (const f of floors) for (const g of ['sneak', 'walk', 'run']) feet.push(`foot/${f}/soft/${g}`);
    for (const f of floors) for (const g of ['walk', 'run']) feet.push(`foot/${f}/boot/${g}`); for (const f of floors) for (const g of ['walk', 'run']) feet.push(`foot/${f}/heel/${g}`);
    const sigs = ['sig/notice', 'sig/spot', 'sig/lost', 'sig/wary', 'sig/search', 'sig/calm', 'gain/key', 'gain/loot', 'hack/tick', 'hack/done', 'cam/notice', 'cam/lock', 'end/start', 'alarm/1', 'alarm/2', 'alarm/3', 'alarm/down', 'siren', 'vault', 'gain/exit', 'end/caught', 'end/escape', 'end/timeout', 'sig/near', 'tick', 'radio/on', 'radio/off'].map((n) => this.sig(n));
    this.need([this.sig('end/start'), ...feet, 'cloth', 'jingle', 'dash', 'hide', 'unhide', 'dump/deep', 'dump/shut', 'dump/chute', 'dump/seat', 'pick', 'hack/start', 'hack/cancel', 'bump', 'throw', 'clink', 'door/slide_open', 'door/slide_close', 'door/swing_open', 'door/swing_close', 'door/locked', ...sigs, 'coins', 'paper', 'land', 'glass', 'switch', 'light/off', 'light/on', 'vent', 'vent/out', 'whack', 'clack', 'hiss', 'splat', 'takedown', 'windup', 'strike', 'hit', 'cuffs', 'shutter', 'pulse', 'spark', 'servo', 'bark', 'collar', 'foot/claw', 'foot/servo', 'impact/clunk', 'exit/key', 'exit/turn', 'exit/bolt', 'exit/burst', 'exit/slam', 'exit/bang', ...new Set((level.exits || []).flatMap((q) => ['come', 'go'].map((n) => `ride/${wayOf(q.kind).ride}/${n}`).filter((n) => FOLEY[n])))]);
    for (const p of this.parts) p.setLevel?.(level);
  }
  gate(key, gap) { if (this.time - (this.last.get(key) ?? -99) < gap) return false; this.last.set(key, this.time); return true; }
  // Sound at a place. vol in dB; floor (dB) keeps a cue audible however far or walled off it is.
  at(name, x, y, vol = 0, { loud, reach = 1, floor = -90, rate = 1, vary = 0.03, bus = 'sfx', prio = 1, delay = 0, send = 0, tag = null, attack = 0 } = {}) {
    const clip = this.clip(name); if (!clip || !this.space) return null; const h = this.space.hear(x, y, this.h, reach * (loud === undefined ? 1 : 0.55 + 0.9 * clamp(loud)));
    const g = Math.max(h.gain, dB(floor)); if (g * dB(vol) < 0.0016) return null; const lift = h.gain < g ? Math.max(h.cut, 1800) : h.cut;
    return this.mix.play(clip, { gain: g * dB(vol + this.rand.s() * 0.9), pan: h.pan, bright: this.mix.brightness(lift), send: clamp(h.send + send), itd: h.itd * this.sr, rate: rate * (1 + this.rand.s() * vary), bus, prio, delay, tag, attack });
  }
  // Sound that belongs to the listener or the screen.
  me(name, vol = 0, { rate = 1, vary = 0.02, bus = 'sfx', prio = 2, delay = 0, send = 0.12, pan = 0, tag = null, attack = 0 } = {}) { const clip = this.clip(name); return clip ? this.mix.play(clip, { gain: dB(vol + this.rand.s() * 0.6), pan, send, rate: rate * (1 + this.rand.s() * vary), bus, prio, delay, tag, attack }) : null; }
  floorAt(x, y) { return this.space ? this.space.room(x, y).floor : 'concrete'; }
  foot(who, kind, x, y, gait, floor, loud) {
    const mine = kind === 'player', key = `step${who}`; if (!this.gate(key, gait === 'run' ? 0.1 : 0.14)) return; const f = floorKind(floor || this.floorAt(x, y)), build = 0.95 + (hash(String(who)) % 100) / 900; let shoe = SHOE[kind] || 'boot', g = gait;
    if (kind === 'hound') { for (let i = 0; i < 2; i++) this.at('foot/claw', x, y, TREAD.hound + (FLOORS[f].carry > -3 ? 3 : -5), { delay: i * 0.07, vary: 0.08 }); if (this.rand() < 0.4) this.at('collar', x, y, -2); return; }
    if (kind === 'sentry') { this.at('foot/servo', x, y, TREAD.sentry, { reach: 1.2 }); return; } if (kind === 'drone') return;
    if (kind === 'worker' && hash(String(who)) % 2) shoe = 'soft'; if (shoe !== 'soft' && g === 'sneak') g = 'walk';
    const vol = (TREAD[kind] ?? -8) + GAIT[gait] + FLOORS[f].carry, foot = this.last.get(`foot${who}`) ? 0 : 1; this.last.set(`foot${who}`, foot);
    const o = { rate: build * (foot ? 1.02 : 0.985), vary: 0.035, prio: mine ? 2 : 1, reach: gait === 'run' ? 1.6 : 1.15 };
    if (mine) this.me(`foot/${f}/${shoe}/${g}`, vol, { ...o, send: 0.2, pan: foot ? 0.05 : -0.05 }); else this.at(`foot/${f}/${shoe}/${g}`, x, y, vol + 3, { ...o, loud });
    if (mine) { if (this.rand() < 0.65) this.me('cloth', GAIT[gait] * 0.6 - 1, { delay: 0.03, vary: 0.1 }); } else if ((kind === 'guard' || kind === 'captain') && this.rand() < 0.6) this.at('jingle', x, y, gait === 'run' ? 3 : -2, { delay: 0.05, vary: 0.12 });
  }
  // ---------------------------------------------------------------- events
  event(e, listener) {
    if (!this.space) return; const n = e.type, x = e.x ?? this.space.x, y = e.y ?? this.space.y; if (listener && Number.isFinite(listener.x)) this.space.listen(listener.x, listener.y);
    const fn = EVENTS_HEARD[n]; if (!fn) return; const mine = isPlayer(e) || (AT_HAND[n] && Math.hypot(x - this.space.x, y - this.space.y) < 34), slot = `${n}${n === 'step' ? '' : (e.id ?? '')}`; if (n !== 'step' && !this.gate(slot, GAPS[n] ?? 0.08)) return;
    fn.call(this, e, x, y, mine); for (const p of this.parts) p.event?.(e, x, y, mine);
  }
  actor(e) { return this.people.get(e.id); }
  won() { if (!this.owed) return false; this.owed = false; this.me(this.sig('end/escape'), 0, { prio: 3, vary: 0, send: 0.3 }); this.mix.duck([...SONG, 'amb'], 30, 4.5, 3); return true; }
  // ----------------------------------------------------------------- state
  // s: { x, y, player, actors, doors, alarm, outcome, time }, as HeistAudio sends it.
  state(s) {
    if (!this.space) return; const dt = clamp(this.time - (this.seen ?? this.time), 0, 0.25); this.seen = this.time; this.quiet = 0; this.s = s; this.space.listen(s.x, s.y); if (s.doors) for (let i = 0; i < s.doors.length; i++) this.space.setDoor(i, s.doors[i]);
    let heat = [0, 0.36, 0.55, 0.9][s.phase] || 0, watch = 0; const live = new Set();
    for (const a of s.actors) {
      live.add(a.id); let p = this.people.get(a.id); if (!p) this.people.set(a.id, (p = { x: a.x, y: a.y, run: 0, mood: a.mood, pose: a.pose, born: this.time, stepAt: -9, dose: 0 }));
      const v = Math.hypot(a.vx || 0, a.vy || 0); p.run += v * dt; const stride = v > 95 ? 46 : 30;
      if (v > 8 && this.time - p.stepAt > 0.9 && p.run > stride) { p.run = 0; this.foot(a.id, a.kind, a.x, a.y, v > 95 ? 'run' : 'walk'); } // the simulation may not send every step
      const d = Math.hypot(a.x - s.x, a.y - s.y), near = 1 / (1 + (d / 260) ** 2), m = { curious: 0.4, wary: 0.52, alarmed: 0.7, hunting: 0.92 }[a.mood] || 0; heat = Math.max(heat, m * (0.45 + 0.55 * near), a.kind === 'worker' || a.kind === 'cleaner' ? 0 : near * 0.26); if (a.sees || a.awareness > 0.02) watch = Math.max(watch, a.awareness || 0);
      Object.assign(p, { x: a.x, y: a.y, v, kind: a.kind, room: a.room, awareness: a.awareness }); p.was = p.pose; p.pose = a.pose; p.wasMood = p.mood; p.mood = a.mood;
    }
    for (const id of this.people.keys()) if (!live.has(id)) this.people.delete(id);
    const w = s.player; if (w && !w.outcome) { const v = Math.hypot(w.vx || 0, w.vy || 0); this.strode = (this.strode || 0) + v * dt; if (v > 12 && this.time - (this.mineAt ?? -9) > 0.9 && this.strode > (v > 95 ? 46 : 28)) { this.strode = 0; this.foot('player', 'player', s.x, s.y, w.pose === 'sneak' ? 'sneak' : v > 120 ? 'run' : 'walk'); } }
    this.watch = watch; this.heat = Math.max(heat, watch * 0.6); if (this.escape) this.heat = Math.max(this.heat, 0.8); if (s.outcome) this.heat = 0;
    const room = this.space.room(s.x, s.y); if (room !== this.air) { this.air = room; this.mix.room.set(room.decay, room.damp, room.size); this.mix.room.wet = room.wet; }
    if ((s.phase || 0) >= 3 && !s.outcome) { if (!this.siren) this.siren = this.me(this.sig('siren'), -7, { bus: 'amb', attack: 1.2, send: 0.5, vary: 0, tag: 'siren' }); } else if (this.siren) { this.siren.stop(1.5, this.sr); this.siren = null; }
    for (const p of this.parts) p.state?.(s, dt);
  }
  // Menus. win and lose are the results screen's own small stings.
  ui(name) { this.need(UI); if (name === 'win' && this.won()) return; this.me(name === 'win' ? this.sig('gain/exit') : name === 'lose' ? this.sig('alarm/down') : `ui/${UI.includes(`ui/${name}`) ? name : 'move'}`, name === 'move' || name === 'slider' ? -3 : 0, { bus: 'ui', prio: 3, vary: name === 'move' ? 0.02 : 0, send: 0.15 }); }
  pause(on) { this.paused = on; if (on) this.quiet = 9; }
  leave() { this.space = null; this.level = null; this.s = null; this.heat = 0; this.escape = this.owed = false; this.over = null; this.siren = null; this.people.clear(); for (const v of this.mix.voices) if (v.on && v.bus !== this.mix.buses.ui) v.stop(0.6, this.sr); for (const p of this.parts) p.leave?.(); }
  setVolume(bus, v) { this.volumes[bus] = clamp(v, 0, 1.5); }
  process(L, R, at = 0) {
    const dt = BLOCK / this.sr, { mix, volumes: V } = this; this.time += dt; this.quiet += dt; const asleep = this.paused || this.quiet > 0.5, b = mix.buses;
    this.space?.work(260); this.tension += (this.heat - this.tension) * (1 - Math.exp(-dt / (this.heat > this.tension ? 0.7 : 5)));
    mix.wantMaster = this.muted ? 0 : taper(V.master); b.sfx.want = asleep && !this.over ? 0 : taper(V.sfx); b.voice.want = asleep && !this.over ? 0 : taper(V.voice); b.amb.want = taper(V.ambience) * (asleep ? 0.35 : 1); b.ui.want = taper(V.ui);
    for (const p of this.parts) p.tick?.(dt); mix.process(L, R, at);
  }
}

const GAPS = { hack_tick: 0.045, notice: 0.5, spot: 0.7, lost: 0.6, search: 0.7, give_up: 0.7, camera_notice: 0.4, camera_lock: 0.6, radio: 0.4, bump: 0.18, clink: 0.1, dash: 0.2, near_miss: 0.6, vault_open: 4, alarm_up: 0.4, lockdown: 3, say: 0.3, key: 0.2, loot: 0.08 };
const UI = ['ui/move', 'ui/select', 'ui/back', 'ui/slider', 'ui/open', 'ui/count'];
const SONG = ['pad', 'low', 'keys', 'lead', 'drums', 'tense'], LIFE = ['amb', 'voice'];
const door = (e, core) => { const d = core.level.doors.find((v) => v.id === e.id) || core.level.doors[e.id]; return (e.kind || d?.kind) === 'swing' ? 'swing' : 'slide'; };

const push = (e) => (e.loud === undefined ? 0 : clamp(e.loud < 0.2 ? -5 + 25 * e.loud : (e.loud - 0.3) * 8, -5, 5)); // eased shut, or slammed
// One entry for every event in the contract. `this` is the core.
const EVENTS_HEARD = {
  step(e, x, y, mine) { const p = mine ? null : this.actor(e), v = mine ? Math.hypot(this.s?.player?.vx || 0, this.s?.player?.vy || 0) : p?.v || 0, pose = mine ? this.s?.player?.pose : p?.pose; const gait = e.gait || (pose === 'sneak' ? 'sneak' : pose === 'run' || pose === 'dash' || v > 95 ? 'run' : 'walk'); if (mine) this.mineAt = this.time; else if (p) p.stepAt = this.time; this.foot(mine ? 'player' : e.id, mine ? 'player' : e.kind && TREAD[e.kind] !== undefined ? e.kind : p?.kind || 'guard', x, y, GAIT[gait] === undefined ? 'walk' : gait, e.floor, e.loud); },
  dash(e, x, y, mine) { if (mine) this.me('dash', -1); else this.at('dash', x, y, 0); },
  land(e, x, y, mine) { if (mine) this.me('land', -4); else this.at('land', x, y, 0); },
  bump(e, x, y, mine) { if (mine) this.me('bump', -3); else this.at('bump', x, y, 0); },
  hide(e, x, y, mine) { if (mine) { this.me('hide', 0); this.mix.duck(['amb'], 5, 0.8, 1.5); } else this.at('hide', x, y, 0); },
  unhide(e, x, y, mine) { if (mine) this.me('unhide', 0); else this.at('unhide', x, y, 0); },
  stash(e, x, y) { this.at(e.text === 'deep' ? 'dump/deep' : 'dump/shut', x, y, 1, { prio: 2, reach: 1.3 }); this.mix.duck(LIFE, 4, 0.5); },
  chute(e, x, y) { this.at('dump/chute', x, y, 2, { prio: 3, reach: 2, floor: -16 }); this.mix.duck([...SONG, ...LIFE], 5, 1.2); },
  seat(e, x, y) { this.at('dump/seat', x, y, 1, { prio: 2, reach: 1.2 }); },
  dunk(e, x, y) { this.at('whack', x, y, -3, { prio: 2, reach: 1.4 }); this.me(this.sig('gain/loot'), -2, { delay: 0.16, vary: 0, send: 0.25 }); },
  throw(e, x, y, mine) { if (mine) this.me('throw', 0); else this.at('throw', x, y, 0); },
  clink(e, x, y) { this.at('clink', x, y, 2, { loud: e.loud, reach: 1.7, floor: -16, prio: 2 }); },
  distract(e, x, y) { this.at('clink', x, y, 1, { reach: 1.7, floor: -16, prio: 2, rate: 0.84 }); this.at('spark', x, y, -2, { delay: 0.1 }); },
  pulse(e, x, y) { this.at('pulse', x, y, 0, { reach: 2.4, floor: -8, prio: 3, vary: 0 }); this.mix.duck([...SONG, ...LIFE], 8, 0.5, 1.2); },
  takedown(e, x, y) { this.at('takedown', x, y, 0, { prio: 2, reach: 1.4 }); this.mix.duck(LIFE, 5, 0.4); },
  door_open(e, x, y) { if (this.gate(`door${e.id}`, 0.3)) this.at(`door/${door(e, this)}_open`, x, y, push(e) - 2.5, { reach: 1.5 }); const i = this.level.doors.findIndex((v) => v.id === e.id); if (i >= 0) this.space.setDoor(i, true); },
  door_close(e, x, y) { if (this.gate(`door${e.id}`, 0.3)) this.at(`door/${door(e, this)}_close`, x, y, push(e) - 3.5, { reach: 1.6 }); const i = this.level.doors.findIndex((v) => v.id === e.id); if (i >= 0) this.space.setDoor(i, false); },
  door_locked(e, x, y) { this.at('door/locked', x, y, -2, { prio: 2 }); },
  vault_open(e, x, y) { this.me(this.sig('vault'), 2, { prio: 3, vary: 0, send: 0.35 }); this.mix.duck(LIFE, 12, 2.6, 1.6); this.escape = true; },
  glass_break(e, x, y) { this.at('glass', x, y, 1, { reach: 2.2, floor: -14, prio: 3 }); this.mix.duck([...SONG, ...LIFE], 5, 0.3); },
  light_off(e, x, y) { this.at('switch', x, y, 0); this.at('light/off', x, y, 0, { delay: 0.02, reach: 1.3 }); },
  light_on(e, x, y) { this.at('switch', x, y, 0); this.at('light/on', x, y, 0, { delay: 0.02, reach: 1.3 }); },
  vent(e, x, y, mine) { const out = this.time - this.ductAt < 5; this.ductAt = out ? -99 : this.time; const name = out ? 'vent/out' : 'vent'; if (mine) this.me(name, 0); else this.at(name, x, y, 1); }, // only the runner takes them: once going in, once coming out, five seconds at the most
  key() { this.me(this.sig('gain/key'), -1.5, { prio: 3, vary: 0, send: 0.3 }); this.mix.duck(SONG, 6, 0.7, 0.9); },
  loot() { this.me('coins', 0); this.me('paper', -3, { delay: 0.05 }); this.me(this.sig('gain/loot'), -1, { vary: 0, send: 0.25 }); },
  hack_start(e, x, y) { this.at('hack/start', x, y, 2, { prio: 2 }); },
  hack_tick(e, x, y) { const list = this.clips.get(this.sig('hack/tick')), t = clamp(e.progress ?? e.t ?? this.s?.player?.hold ?? 0); this.at('pick', x, y, -3.5, { vary: 0.07 }); const c = list?.[Math.min(8, Math.floor(t * 9))]; if (c) this.mix.play(c, { gain: dB(-3 + 4 * t), send: 0.2, prio: 2 }); else this.need([this.sig('hack/tick')]); },
  hack_done(e, x, y) { this.at(this.sig('hack/done'), x, y, -2, { floor: -9, prio: 3, vary: 0 }); this.mix.duck(SONG, 4, 0.4); },
  hack_cancel(e, x, y) { this.at('hack/cancel', x, y, 1, { floor: -10, prio: 2 }); },
  exit_open(e, x, y) { this.at(this.sig('gain/exit'), x, y, 1, { floor: -7, prio: 3, vary: 0 }); },
  // With a getaway to follow, the music leaves and the last tune waits for the keys to turn, so that its big chord falls where the ride goes.
  escape(e) { this.over = 'escaped'; this.escape = false; this.owed = true; if (e.text === 'later') this.mix.duck([...SONG, 'amb'], 14, 2, 1); else this.won(); },
  getaway(e, x, y) {
    const pan = clamp((x - this.space.x) / 260, -0.5, 0.5), all = [...SONG, ...LIFE];
    if (e.text === 'key') { this.me('exit/key', 0, { prio: 3, rate: 1 + 0.06 * (e.n || 0), pan }); const c = this.clips.get(this.sig('hack/tick'))?.[Math.min(8, 3 + (e.n || 0) * 2)]; if (c) this.mix.play(c, { gain: dB(-3), send: 0.3, prio: 2, delay: 0.09 }); }
    else if (e.text === 'turn') { this.won(); this.me('exit/turn', 0, { prio: 3, vary: 0, pan }); } else if (e.text === 'bolt') this.me('exit/bolt', 0, { prio: 3, vary: 0, pan });
    else if (e.text === 'burst') { this.me('exit/burst', 0, { prio: 3, vary: 0, send: 0.35 }); this.me('coins', 2, { delay: 0.12, send: 0.25 }); this.me('coins', -1, { delay: 0.34, rate: 1.1, send: 0.25 }); this.me('paper', 0, { delay: 0.1 }); this.mix.duck(all, 16, 0.8, 1.4); }
    else if (e.text === 'slam') this.at('exit/slam', x, y, 1, { floor: -5, prio: 3, send: 0.2 }); else if (e.text === 'bang') this.at('exit/bang', x, y, 1, { floor: -7, prio: 3 });
    else this.me(`ride/${e.ride}/${e.text}`, e.text === 'go' ? 0 : -1, { prio: 3, rate: e.text === 'come' ? clamp(0.98 / (e.seconds || 1), 0.8, 1.25) : 1, pan, send: 0.2 });
  },
  notice(e, x, y) { this.at(this.sig('sig/notice'), x, y, 4, { reach: 1.6, floor: -9, prio: 3, vary: 0 }); this.mix.duck([...SONG, 'amb'], 4, 0.4, 0.8); },
  // The full blow only when it is news; seen again within the same chase it is a glance of the same sound.
  spot(e, x, y) { const again = this.time - (this.seenAt ?? -99) < 9; this.seenAt = this.time; this.me(this.sig('sig/spot'), again ? -9 : 0, { prio: 3, vary: 0, pan: clamp((x - this.space.x) / 300, -0.6, 0.6), send: 0.25 }); this.mix.duck(SONG, again ? 4 : 14, again ? 0.2 : 0.42, 0.28); if (!again) this.mix.duck(LIFE, 9, 0.5, 1); },
  lost(e, x, y) { this.at(this.sig('sig/lost'), x, y, 2, { reach: 1.6, floor: -7, prio: 3, vary: 0 }); },
  search(e, x, y) { this.at(this.sig('sig/search'), x, y, 3, { reach: 1.6, floor: -10, prio: 2, vary: 0 }); },
  give_up(e, x, y) { this.at(this.sig('sig/calm'), x, y, 3, { reach: 1.6, floor: -9, prio: 2, vary: 0 }); },
  say() {},
  radio(e, x, y) { this.at(this.sig('radio/on'), x, y, 2, { reach: 1.4, floor: -20 }); this.at(this.sig('radio/off'), x, y, 2, { reach: 1.4, floor: -20, delay: e.seconds || 1.3 }); },
  windup(e, x, y) { if (e.text === 'aim') { this.at('servo', x, y, 4, { reach: 2, floor: -6, prio: 3, rate: 1.5 }); return; } this.at('windup', x, y, 3, { reach: 2, floor: -4, prio: 3 }); },
  strike(e, x, y) { if (e.text === 'aim') { this.at('spark', x, y, 2, { reach: 2, floor: -8, prio: 3, rate: 1.4 }); this.at('throw', x, y, 4, { reach: 2, prio: 2, rate: 1.7 }); return; } this.at('strike', x, y, 2, { reach: 2, floor: -6, prio: 3 }); },
  swing(e, x, y) { this.at('strike', x, y, e.text === 'baton' ? 1 : -4, { prio: 2, rate: e.text === 'baton' ? 0.82 : 1.25 }); this.me('cloth', -4); },
  raise() { this.me('servo', 0, { prio: 2, rate: 1.7 }); },
  zap(e, x, y) { this.me('spark', 6, { prio: 3, rate: 1.2 }); this.me('throw', 4, { rate: 1.6 }); this.at('whack', x, y, -3, { reach: 2, rate: 1.7 }); this.mix.duck([...SONG, ...LIFE], 7, 0.25, 0.7); },
  thump(e, x, y) { this.at('whack', x, y, 0, { reach: 1.6, prio: 2 }); },
  block(e, x, y) { this.at('clack', x, y, 0, { reach: 1.7, prio: 3 }); this.at('whack', x, y, -9, { rate: 0.8 }); },
  parry(e, x, y) { this.at('clack', x, y, 3, { reach: 2, prio: 3, rate: 1.22 }); this.at('whack', x, y, -1, { prio: 2 }); this.mix.duck([...SONG, ...LIFE], 7, 0.25, 0.6); },
  floor(e, x, y) { this.at('whack', x, y, 3, { reach: 2, prio: 3, rate: 0.84 }); if (e.text === 'stun') this.at('spark', x, y, 3, { prio: 2 }); this.at('land', x, y, 5, { delay: 0.24, reach: 1.6, prio: 2, rate: 0.8 }); this.mix.duck([...SONG, ...LIFE], 6, 0.3, 0.7); },
  snap(e, x, y) { this.at('clack', x, y, -2, { rate: 0.7 }); this.at('land', x, y, -4, { delay: 0.12, rate: 1.5 }); },
  arm(e, x, y, mine) { this.at('clack', x, y, -8, { rate: 1.5 }); if (mine) { this.me('cloth', -2); this.me(this.sig('gain/loot'), -7, { vary: 0 }); } },
  fetch(e, x, y) { this.at('bark', x, y, 0, { reach: 1.8, rate: 1.15 }); },
  smoke(e, x, y) { this.at('hiss', x, y, 0, { reach: 1.8, prio: 2 }); },
  splat(e, x, y) { this.at('splat', x, y, 0, { reach: 1.5, prio: 2 }); },
  trip(e, x, y) { this.at('splat', x, y, 2, { reach: 1.8, prio: 2, rate: 1.2 }); this.at('whack', x, y, 0, { delay: 0.08, reach: 1.6 }); },
  hit(e, x, y, mine) { if (e.text === 'dart') { this.me('spark', 5, { prio: 3 }); this.me('bump', 0, { prio: 2 }); return; } this.me('hit', 0, { prio: 3 }); this.mix.duck([...SONG, ...LIFE], 9, 0.3, 0.9); },
  caught() { this.over = 'caught'; this.escape = false; this.me('cuffs', 0, { prio: 3 }); this.me(this.sig('end/caught'), 1, { prio: 3, vary: 0, delay: 0.25, send: 0.35 }); this.mix.duck([...SONG, 'amb'], 30, 4, 3); },
  bark(e, x, y) { this.at('bark', x, y, 0, { reach: 2.4, floor: -9, prio: 3, vary: 0.05 }); if (this.rand() < 0.6) this.at('bark', x, y, -1, { reach: 2.4, floor: -10, prio: 2, delay: 0.3, vary: 0.06 }); },
  near_miss() { this.me(this.sig('sig/near'), 0, { prio: 2 }); },
  camera_notice(e, x, y) { this.at(this.sig('cam/notice'), x, y, 3, { reach: 1.7, floor: -9, prio: 3, vary: 0 }); },
  camera_lock(e, x, y) { this.at(this.sig('cam/lock'), x, y, 2, { reach: 2, floor: -5, prio: 3, vary: 0 }); this.mix.duck([...SONG, ...LIFE], 7, 0.5); },
  alarm_up(e) { const p = clamp(e.phase ?? (e.id > 0 ? e.id : (this.s?.phase || 0) + 1), 1, 3) | 0; this.me(this.sig(`alarm/${p}`), 0, { prio: 3, vary: 0, send: 0.4 }); this.mix.duck([...SONG, ...LIFE], 4 + p * 2, 0.7, 1); },
  alarm_down() { this.me(this.sig('alarm/down'), 0, { prio: 2, vary: 0, send: 0.35 }); },
  lockdown() { this.me('shutter', 0, { prio: 3, send: 0.45 }); this.me('impact/clunk', -2, { prio: 2, delay: 1.25 }); if (this.gate('alarm_up', 0.6)) this.me(this.sig('alarm/3'), -2, { prio: 3, vary: 0, send: 0.4, delay: 0.1 }); },
  backup() { this.me('shutter', -6, { prio: 2, pan: -0.5, rate: 1.25 }); this.me(this.sig('radio/on'), 2, { prio: 2, delay: 0.5 }); this.me(this.sig('radio/off'), 2, { prio: 2, delay: 1.7 }); for (let i = 0; i < 7; i++) this.me('foot/concrete/boot/run', -10 - (i % 2), { delay: 0.8 + i * 0.13, pan: -0.45 + i * 0.05, vary: 0.08, prio: 1 }); },
  start() { this.over = null; this.escape = this.owed = false; this.me(this.sig('end/start'), 0, { prio: 3, vary: 0, send: 0.3 }); },
  timeout() { this.over = 'timeout'; this.escape = false; this.me(this.sig('end/timeout'), 0, { prio: 3, vary: 0, send: 0.35 }); this.mix.duck([...SONG, 'amb'], 30, 3.5, 3); },
};
export const HEARD = Object.keys(EVENTS_HEARD);
