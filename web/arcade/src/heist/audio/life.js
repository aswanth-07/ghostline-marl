// The building's own sound: beds, corner machines, far-off things, and people
// who hum, gossip, yawn, mutter and react. Watches the state and answers with
// voices; the rules never know it is here.
import { clamp, dB, hash, random, smooth } from './dsp.js';
import { VOICE_NAMES } from './voice.js';

// Machines by a word in the prop's or spot's kind: [words, clip, level dB, reach, runs only while somebody stands at it].
const CORNERS = [
  [['rack', 'server', 'mainframe'], 'mach/server', 0, 0.9], [['cooling', 'monitor_wall', 'screen_wall'], 'mach/server', -5, 0.8], [['fridge', 'freezer', 'vending'], 'mach/fridge', -4, 0.5], [['coffee', 'espresso'], 'mach/coffee', -4, 0.8, 1], [['sink', 'tap'], 'mach/tap', -5, 0.6, 1], [['stove'], 'mach/sizzle', -2, 0.8, 1], [['printer', 'copy'], 'mach/printer', -2, 0.9, 1], [['fountain', 'pond', 'pool', 'waterfall'], 'mach/fountain', 2, 1.2],
  [['clock', 'reception'], 'mach/clock', 0, 0.6], [['sign', 'neon', 'arcade', 'jukebox', 'light_stand'], 'mach/neon', 0, 0.6], [['steam', 'pipe', 'boiler', 'valve', 'pump'], 'mach/steam', 0, 0.8], [['furnace', 'forge', 'crucible', 'kiln', 'smelter'], 'mach/furnace', 2, 1.3], [['reactor', 'coil', 'core', 'generator', 'battery', 'transformer', 'turbine'], 'mach/reactor', 0, 1.1], [['radio', 'speaker', 'stereo'], 'mach/radio', 0, 1],
];
const COSY = ['kitchen', 'lounge', 'break', 'locker', 'canteen', 'bar', 'office', 'workshop', 'staff'];
const PEOPLE = { guard: 1, captain: 1, worker: 1, cleaner: 1 };
const HUMAN = VOICE_NAMES.filter((n) => n !== 'boss');
const has = (kind, words) => words.some((w) => String(kind || '').includes(w));

export class Life {
  constructor() { this.h = {}; this.corners = []; this.beds = {}; this.talk = new Map(); this.riser = null; this.beat = 0; this.puff = 0; }
  setLevel(level) {
    const { core } = this, r = (this.rand = random((level.seed || 0) ^ 0x71f3)); this.level = level; this.corners = []; this.beds = {}; this.talk.clear(); this.riser = null; this.farAt = 6 + r() * 6; this.phoneAt = 30 + r() * 40; this.checkAt = 0; this.gone = false; this.chats = new Map();
    const place = (kind, x, y) => { for (const [words, clip, vol, reach, used] of CORNERS) if (has(kind, words)) { this.corner(clip, x, y, vol, reach, used); return; } };
    for (const p of level.props) place(p.kind, p.x, p.y); for (const s of level.spots) if (!level.props.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 50 && CORNERS.some(([w]) => has(p.kind, w)))) place(s.kind, s.x, s.y);
    const cosy = level.rooms.filter((v) => has(`${v.kind} ${String(v.name).toLowerCase()}`, COSY)); if (cosy.length && !this.corners.some((c) => c.clip === 'mach/radio')) { const v = r.pick(cosy), n = v.polygon.length; this.corner('mach/radio', v.polygon.reduce((a, q) => a + q[0], 0) / n, v.polygon.reduce((a, q) => a + q[1], 0) / n, 0, 0.85); }
    for (const v of level.rooms) if (v.kind === 'vault') this.corner('mach/vault', v.polygon.reduce((a, q) => a + q[0], 0) / v.polygon.length, v.polygon.reduce((a, q) => a + q[1], 0) / v.polygon.length, 0, 1.1);
    this.windows = [...level.spots.filter((s) => has(s.kind, ['window', 'balcony', 'smoke'])), ...level.exits]; this.desks = level.spots.filter((s) => has(s.kind, ['desk', 'console']));
    core.need([`bed/${core.theme}/in`, `bed/${core.theme}/out`].map((n) => core.sig(n))); core.need([...new Set(this.corners.map((c) => c.name))]);
    core.need([core.sig('body/watched'), 'body/heart', 'body/breath', 'prop/type', core.sig(`far/${core.theme}`), 'radio/talk', 'prop/cup', 'prop/sip', 'prop/chair', 'prop/lighter', 'prop/exhale', 'prop/pages', 'prop/mop', core.sig('whistle')]);
  }
  leave() { this.level = null; this.corners = []; this.beds = {}; this.talk.clear(); this.riser = null; }
  corner(clip, x, y, vol, reach, used = 0) { const tuned = ['mach/radio', 'mach/reactor', 'mach/vault'].includes(clip); if (this.corners.some((c) => c.clip === clip && Math.hypot(c.x - x, c.y - y) < 130)) return; this.corners.push({ clip, name: tuned ? this.core.sig(clip) : clip, x, y, vol, reach, used, until: 0, v: null, g: 0 }); }

  // ------------------------------------------------------------- people
  voiceOf(id, kind) { return kind === 'captain' ? 'boss' : HUMAN[hash(`${id}voice`) % HUMAN.length]; }
  say(id, expr, { vol = 1, delay = 0, reach = 1.15, floor = -90, cut = true, tuned = false } = {}) {
    const p = this.core.people.get(id); if (!p || !PEOPLE[p.kind]) return null; const was = this.talk.get(id); if (was?.v.on && was.v.life === was.life) { if (!cut) return null; was.v.stop(0.06, this.core.sr); }
    const name = expr === 'whistle' ? this.core.sig('whistle') : `vox/${this.voiceOf(id, p.kind)}/${expr}`, v = this.core.at(tuned && expr !== 'whistle' ? this.core.sig(name) : name, p.x, p.y, vol, { bus: 'voice', reach, delay, floor, vary: tuned ? 0 : 0.02, prio: floor > -80 ? 2 : 1 }); if (!v) return null;
    const t = { v, life: v.life, vol, reach, floor, tune: tuned, until: this.core.time + delay + v.n / (v.rate * this.core.sr) }; this.talk.set(id, t); return t;
  }
  busy(id) { const t = this.talk.get(id); return t && this.core.time < t.until; }
  hush(id) { const t = this.talk.get(id); if (t?.tune && t.v.on && t.v.life === t.life) { t.v.stop(0.09, this.core.sr); t.until = 0; } }
  event(e, x, y, mine) {
    if (!this.level) return; const { core, rand: r } = this, id = e.id;
    switch (e.type) {
      case 'notice': this.hush(id); this.say(id, r() < 0.6 ? 'hm' : 'ask', { vol: 3, delay: 0.2, floor: -20 }); break;
      case 'spot': { this.hush(id); this.say(id, 'shout', { vol: 2, delay: 0.16, reach: 2, floor: -9 }); const pal = this.near(x, y, 420, id); if (pal !== null) this.say(pal, 'order', { vol: 2, delay: 1, reach: 1.7, floor: -20 }); break; }
      case 'lost': this.say(id, r() < 0.5 ? 'ask' : 'mumble', { vol: 3, delay: 0.55, reach: 1.4 }); break;
      case 'search': this.say(id, this.near(x, y, 260, id) !== null ? 'order' : 'mumble', { vol: 2, delay: 0.4, reach: 1.4 }); break;
      case 'give_up': this.say(id, 'sigh', { vol: 5, delay: 0.5 }); { const p = core.people.get(id); if (p) p.nextLine = core.time + 2.2; } break;
      case 'say': { const p = core.people.get(id), text = String(e.text ?? e.say ?? ''), hot = p && (p.mood === 'hunting' || p.mood === 'alarmed'); this.say(id, hot || text.endsWith('!') ? 'order' : text.endsWith('?') ? 'ask' : text.length < 5 ? 'hm' : 'chat', { vol: hot ? 2 : 3, reach: hot ? 1.8 : 1.2 }); break; }
      case 'radio': core.at('radio/talk', x, y, 3, { bus: 'voice', reach: 1.3, floor: -22, delay: 0.2 }); break;
      case 'floor': case 'trip': case 'thump': this.say(id ?? this.near(x, y, 60), 'ow', { vol: -2, delay: 0.04 }); break;
      case 'takedown': this.say(id ?? this.near(x, y, 60), 'ow', { vol: 0, delay: 0.1 }); break;
      case 'chute': core.at(`vox/${this.voiceOf(id, 'guard')}/whee`, x, y, 0, { bus: 'voice', delay: 0.22, reach: 1.4, send: 0.3 }); break;
      case 'caught': { const g = this.near(x, y, 260); if (g !== null) this.say(g, 'order', { vol: 1, delay: 0.7, floor: -10 }); core.me('body/breath', 3, { delay: 1.3 }); break; }
      case 'hit': core.me('body/breath', 5, { delay: 0.12 }); break;
      case 'alarm_up': for (const [k, p] of core.people) if (p.kind === 'worker' && r() < 0.5) this.say(k, 'gasp', { vol: 2, delay: 0.3 + r() * 0.6 }); break;
      default:
    }
  }
  near(x, y, reach, not) { let best = null, bd = reach; for (const [id, p] of this.core.people) { if (id === not || !PEOPLE[p.kind] || p.pose === 'down' || p.pose === 'stunned') continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = id; } } return best; }

  state(s) {
    if (!this.level) return; const { core, rand: r } = this, now = core.time;
    for (const [id, p] of core.people) {
      if (!PEOPLE[p.kind]) { this.machine(id, p); continue; } const calm = p.mood === 'calm' || p.mood === 'tired', out = p.pose === 'down' || p.pose === 'stunned' || p.pose === 'caught'; if (p.mood !== p.wasMood && !calm) { this.hush(id); if (p.mood === 'scared') this.say(id, 'gasp', { vol: 3, reach: 1.6 }); } if (out) { this.hush(id); if (p.pose === 'down' && now >= (p.snoreAt ||= now + 2.5)) { this.say(id, 'snore', { vol: 1, reach: 0.75, cut: false }); p.snoreAt = now + 3.3 + r() * 0.9; } continue; } p.snoreAt = 0;
      if (p.pose !== p.was) this.act(id, p); if (p.nextLine === undefined) p.nextLine = now + 3 + (hash(`${id}first`) % 100) * 0.16; const t = this.talk.get(id);
      if (t && t.v.on && t.v.life === t.life) this.follow(t, p); if (p.pose === 'type') this.type(p, now); else if (p.kind === 'cleaner' && calm && p.v > 8 && now > (p.mopAt || 0)) { core.at('prop/mop', p.x, p.y, 1); p.mopAt = now + 1.05 + r() * 0.3; }
      if (!calm || now < p.nextLine || this.busy(id)) continue; this.idle(id, p, now);
    }
    // Gossip: whoever holds the floor hands it over.
    this.body(s, now); if (now >= this.checkAt) { this.checkAt = now + 0.12; this.air(s, now); }
  }
  follow(t, p) { const { core } = this, h = core.space.hear(p.x, p.y, this.h, t.reach), g = Math.max(h.gain, dB(t.floor)); t.v.ease = 0.12; t.v.aim(g * dB(t.vol), h.pan, core.mix.brightness(Math.max(h.cut, t.floor > -80 ? 1500 : 0)), h.send, h.itd * core.sr); }
  idle(id, p, now) {
    const r = this.rand;
    if (p.pose === 'chat') { const pal = this.pal(id, p); if (pal && this.busy(pal)) { p.nextLine = now + 0.3; return; } const u = r(), t = this.say(id, u < 0.6 ? 'chat' : u < 0.8 ? 'ask' : u < 0.9 ? 'laugh' : 'hm', { vol: 2 }); const len = t ? t.until - now : 1; if (pal) { const q = this.core.people.get(pal); q.nextLine = now + len + 0.15 + r() * 0.5; p.nextLine = now + len + (r() < 0.25 ? 0.4 : 3 + r() * 2); } else p.nextLine = now + len + 1.5 + r() * 2; return; }
    if (p.pose === 'phone') { const u = r(), t = this.say(id, u < 0.55 ? 'chat' : u < 0.8 ? 'hm' : 'ask', { vol: 1 }); p.nextLine = now + (t ? t.until - now : 1) + 0.6 + r() * 2.2; return; }
    if (p.mood === 'tired' && r() < 0.6) { this.say(id, 'yawn', { vol: 1 }); p.nextLine = now + 14 + r() * 16; return; } const u = r(), tuneful = hash(`${id}tune`) % 3 !== 0;
    if (p.kind !== 'captain' && tuneful && u < 0.62) { this.say(id, hash(`${id}lips`) % 3 === 0 || p.kind === 'cleaner' ? 'whistle' : 'hum', { vol: 3, tuned: true, reach: 1.3 }); p.nextLine = now + 9 + r() * 15; } else { this.say(id, u < 0.75 ? 'cough' : u < 0.9 ? 'mumble' : 'sigh', { vol: 1 }); p.nextLine = now + 12 + r() * 20; }
  }
  pal(id, p) { let best = null, bd = 110; for (const [k, q] of this.core.people) { if (k === id || q.pose !== 'chat') continue; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = k; } } return best; }
  act(id, p) { // a pose has just begun
    const { core } = this, at = (n, vol, delay = 0) => core.at(n, p.x, p.y, vol, { delay });
    switch (p.pose) { case 'sit': at('prop/chair', 1); break; case 'drink': at('prop/cup', 0); at('prop/sip', 2, 0.55); at('prop/cup', -2, 1.9); break; case 'smoke': at('prop/lighter', 1); at('prop/exhale', 2, 1.4); break; case 'yawn': this.say(id, 'yawn', { vol: 2 }); break; case 'phone': at('prop/phone', -6); p.nextLine = core.time + 1.5; break; case 'inspect': at('prop/pages', 1); break; case 'startle': if (!this.busy(id)) this.say(id, 'gasp', { vol: 2 }); break; case 'interact': at('switch', -2); break; case 'cheer': this.say(id, 'laugh', { vol: 2 }); break; case 'chat': p.nextLine = core.time + 0.4 + this.rand() * 1.2; break; default: }
    if (p.was === 'sit' || p.was === 'type') at('prop/chair', -2);
  }
  type(p, now) { if (now < (p.keyAt || 0)) return; const r = this.rand; if (!p.keys) { p.keys = 4 + Math.floor(r() * 22); } this.core.at('prop/type', p.x, p.y, 1, { vary: 0.06, reach: 0.8, prio: 0 }); p.keyAt = now + (--p.keys ? 0.075 + r() * r() * 0.22 : 0.8 + r() * 3.4); }
  machine(id, p) { const { core } = this, clip = p.kind === 'drone' ? 'mach/drone' : p.kind === 'sentry' ? 'mach/sentry' : null; if (!clip) return; let t = this.talk.get(id); if (p.pose === 'down' || p.pose === 'stunned') { if (t) { t.v.stop(0.4, core.sr); this.talk.delete(id); } return; } if (!t || !t.v.on || t.v.life !== t.life) { const v = core.at(clip, p.x, p.y, p.kind === 'drone' ? 1 : 0, { reach: 1.1, prio: 2, attack: 0.3, vary: 0.05 }); if (!v) return; t = { v, life: v.life, vol: p.kind === 'drone' ? 1 : 0, reach: 1.1, floor: -90, until: 0, base: v.rate }; this.talk.set(id, t); } this.follow(t, p); t.v.rate = t.base * (1 + 0.09 * clamp((p.v || 0) / 120) + (p.mood === 'hunting' ? 0.12 : 0)); }

  // The player's own body, and the feeling of being looked at.
  body(s, now) {
    const { core } = this, w = core.watch || 0; let pan = 0, close = 999, seen = false; for (const a of s.actors) { const d = Math.hypot(a.x - s.x, a.y - s.y); if (a.mood !== 'calm' || !a.sees) close = Math.min(close, d); if (a.awareness === w && w > 0) pan = clamp((a.x - s.x) / 220, -0.8, 0.8); if (a.mood === 'hunting' && a.sees) seen = true; }
    const p = s.player || {}, hidden = Boolean(p.hidden) && p.pose === 'hide', lift = w > 0.03 && w < 0.995 && !seen && !s.outcome ? w : 0;
    if (lift && !this.riser) { const v = core.me(core.sig('body/watched'), -40, { attack: 0.2, vary: 0, prio: 3 }); if (v) this.riser = { v, life: v.life, base: v.rate }; }
    if (this.riser) { const { v, life, base } = this.riser; if (!v.on || v.life !== life) this.riser = null; else if (!lift) { v.stop(0.35, core.sr); this.riser = null; } else { v.ease = 0.1; v.aim(dB(-27 + 25 * lift ** 0.8), pan, core.mix.brightness(500 + 5200 * lift * lift), 0.25, 0); v.rate = base * (1 + 0.075 * lift); } }
    const fear = Math.max(w > 0.05 ? 0.3 + w * 0.6 : 0, hidden && close < 210 ? 1 - close / 260 : 0, p.health !== undefined && p.health < 0.35 ? 0.55 : 0, s.phase >= 3 ? 0.35 : 0); this.fear = (this.fear || 0) + (fear - (this.fear || 0)) * 0.08;
    if (this.fear > 0.12 && !s.outcome && now >= this.beat) { core.me('body/heart', -15 + 12 * this.fear, { prio: 2, send: 0.02, vary: 0.02 }); this.beat = now + 60 / (66 + 62 * this.fear); }
    const spent = p.energy !== undefined && p.energy < 0.3 ? 1 - p.energy / 0.3 : 0; if ((spent > 0.1 || (hidden && close < 170)) && !s.outcome && now >= this.puff) { core.me('body/breath', hidden ? -3 : -4 + 8 * spent, { send: 0.03, rate: 1 + spent * 0.35, vary: 0.06 }); this.puff = now + (hidden ? 3.4 : 1.55 - spent * 0.45); }
    const { mix } = core, dull = (hz) => (hidden ? mix.brightness(hz) : 1); mix.buses.amb.wantCut = dull(900); mix.buses.voice.wantCut = dull(2600); mix.buses.sfx.wantCut = dull(4200);
  }
  // Beds, corners and far-off things, ten times a second.
  air(s, now) {
    const { core } = this, { space, mix } = core, room = space.room(s.x, s.y), over = Boolean(s.outcome); let win = 0; for (const w of this.windows) win = Math.max(win, 1 - Math.hypot(w.x - s.x, w.y - s.y) / 380); win = smooth(clamp(win));
    const deep = room.access === 'secure' || room.kind === 'vault' ? 1 : 0, bed = (key, name, g, cut) => { let b = this.beds[key]; if (!b || !b.v.on || b.v.life !== b.life) { const v = core.me(core.sig(name), -60, { bus: 'amb', attack: 2, vary: 0, prio: 3, send: 0 }); if (!v) return; b = this.beds[key] = { v, life: v.life }; } b.v.ease = 0.006; b.v.aim(over ? g * 0.4 : g, 0, mix.brightness(cut), 0, 0); };
    bed('out', `bed/${core.theme}/out`, dB(-19 + 12 * win - 9 * deep), 420 + 9000 * win * win + 500 * (1 - deep)); bed('in', `bed/${core.theme}/in`, dB(-11 + 3 * (room.size || 0.4) - 1.5 * win), 16000);
    for (const c of this.corners) { const d = Math.hypot(c.x - s.x, c.y - s.y); c.g = 0; if (d > 760) continue; if (c.used) { for (const p of core.people.values()) if (p.v < 8 && PEOPLE[p.kind] && Math.abs(p.x - c.x) < 48 && Math.abs(p.y - c.y) < 48) { c.until = now + 1.6; break; } if (now > c.until) continue; } const h = space.hear(c.x, c.y, this.h, c.reach); c.g = h.gain * dB(c.vol); c.pan = h.pan; c.cut = h.cut; c.send = h.send; c.itd = h.itd; }
    this.corners.sort((a, b) => b.g - a.g); this.corners.forEach((c, i) => { const live = c.v && c.v.on && c.v.life === c.life, want = i < 9 && c.g > 0.012; if (want && !live) { const clip = core.clip(c.name); if (!clip) return; c.v = mix.play(clip, { gain: 0, bus: 'amb', prio: 1, attack: 0.5, offset: this.rand() * 0.9, rate: 1 + this.rand.s() * (c.clip === 'mach/radio' || c.name !== c.clip ? 0 : 0.03) }); if (!c.v) return; c.life = c.v.life; } if (want && c.v) { c.v.ease = 0.02; c.v.aim(c.g, c.pan, mix.brightness(c.cut), c.send * 0.6, c.itd * core.sr); } else if (live) { c.v.stop(0.8, core.sr); c.v = null; } });
    if (now >= this.farAt && !over) { this.farAt = now + 9 + this.rand() * 17; if (core.heat < 0.6) core.me(core.sig(`far/${core.theme}`), -5 - 5 * deep + this.rand.s() * 3 + 2 * win, { bus: 'amb', prio: 0, pan: this.rand.s() * 0.8, send: 0.6, vary: 0.05 }); }
    if (now >= this.phoneAt && !over) { this.phoneAt = now + 45 + this.rand() * 70; const q = this.desks.length ? this.rand.pick(this.desks) : null; if (q && core.heat < 0.5) for (let i = 0; i < 3; i++) core.at('prop/phone', q.x, q.y, -4, { bus: 'amb', delay: i * 2.2, vary: 0, prio: 0 }); const lift = this.level.exits[0]; if (!q && lift) core.at('prop/lift', lift.x, lift.y, 1, { bus: 'amb', prio: 0 }); }
  }
}
