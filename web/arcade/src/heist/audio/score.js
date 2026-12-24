// The music. One score per building, all grown from the same five notes, played
// live: a sequencer looks a moment ahead, reads how tense the scene is and picks
// what each player in the band does next. Climbs land on the next beat, a chase
// starts its bar over with a blow, and calm returns only when a bar has ended.
// Left alone it thins out, varies and falls silent on purpose.
import { clamp, dB, hash, random, taper } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';

const BUSES = ['pad', 'low', 'keys', 'lead', 'drums', 'tense'];

// Chords: bass first, then the tones, in semitones from the building's key. A tune
// is semitone@step,length. Patterns have one line per level: calm, wary, hunted,
// chased, escape; bars may run over two. R root F fifth T third O octave A lead-in,
// digits climb the chord, c a chord, X x o loud to soft.
const RUN = { chords: '0 0 3 7 12|-4 -4 0 3 7|3 3 7 10 15|-2 -2 2 5 10', tune: '12@0,4 15@4,4 19@8,8|15@0,4 12@4,4 15@8,8|10@0,4 17@4,4 19@8,8|17@0,6 14@6,10' };
const SONGS = {
  skyline: {
    bpm: 96, n: 16, beat: 4, swing: 0.16, loose: 0.007, pad: ['strings', -3], lead: ['vibes', 'horn', 12, -1],
    chords: '0 0 3 7 10 14|-3 -3 0 3 7 12|-4 -4 0 3 7 14|-5 -5 -1 2 5 8|0 0 3 7 10 14|-2 -2 3 7 10 14|1 1 5 8 12 19|-5 -5 -1 2 5 8|-7 5 8 12 15 19|-2 -2 2 5 8 12|3 3 7 10 14 17|-4 -4 0 3 7 10',
    tune: '7@2,2 10@4,2 12@6,8|15@0,4 12@4,4 9@8,8|14@0,6 12@6,2 7@8,8|8@0,6 11@6,10|12@4,4 15@8,8|10@0,6 17@6,4 14@10,6|19@4,6 17@10,6|14@2,4 11@6,10',
    parts: [
      ['low', 'upright', 'bass', -12, 2.5, 'R.........................F.....', 'R.....F.O.......', 'R..R..F.O..R..A.', 'R.O.F.T.R.F.O.A.', 'R.RO.RF.R.RO.FA.'],
      ['keys', 'rhodes', 'chord', 14, -4, '..c.................c...........', '..c...c.........', '..c..c....c..c..', 'c..c..c...c..c..', 'c..c..c.c..c..c.'],
      ['tense', 'spic', 'arp', 12, -5, '', '', '0.0.1.0.0.2.0.1.', '0010201000102010', '0012001200120123'],
      ['drums', 'brush/swish', 'hit', 0, 0, '....o...........', 'x...x...x...x...', 'x...x...x...x...', '', ''],
      ['drums', 'ride', 'hit', 0, 3, '', '........x.....x.', 'x...x.x.x...x.x.', 'x...x.x.x...x.x.', 'x.x.x.x.x.x.x.x.'],
      ['drums', 'kick/felt', 'hit', 0, 0, '', 'o...............', 'x.......o.x.....', 'X..x..x.X..x..x.', 'X..xX..xX..xX.xx'],
      ['drums', 'brush/tap', 'hit', 0, 0, '', '', '....x..o....x..o', '..o.X.oo..o.X.ox', '..o.X.oo..o.X.xx'],
      ['drums', 'rim', 'hit', 0, -3, '', '....o.......o...', '......x......x..', '...x..x....x..x.', '...x..x....x..x.'],
    ],
  },
  neon: {
    bpm: 102, n: 16, beat: 4, swing: 0, loose: 0, pump: 5, pad: ['analog', -3], lead: ['rhodes', 'lead80', 12, -3],
    chords: '0 0 3 7 14|-4 -4 0 3 7|3 3 7 10 14|2 5 10 14 17|0 0 3 7 14|-7 5 8 12 15 19|-4 -4 0 3 7|-5 -5 -1 2 5|-7 5 8 12 15|-2 -2 2 5 10|3 3 7 10 14|-5 -5 -1 2 5',
    tune: '12@0,6 15@6,10|10@0,6 17@6,4 14@10,6|19@0,6 15@8,8|14@0,10 10@10,6|12@0,6 15@6,10|20@0,6 19@6,4 17@10,6|15@0,8 19@8,8|17@0,6 14@6,4 11@10,6',
    parts: [
      ['low', 'synbass', 'bass', -12, -1, 'R...............................', 'R.....R...R.....', 'R.O.R.O.R.O.R.OA', 'RRORRRORRRORRROA', 'RRORRRORRRORFROA'],
      ['keys', 'synpluck', 'arp', 12, -5, '0.....1.....2.......3.....1.....', '0..1..2...1...3.', '0120120123210121', '0123012301230124', '0123423101234231'],
      ['tense', 'spic', 'arp', 0, -8, '', '', '', '0000101020201010', '0011001122112233'],
      ['drums', 'kick/808', 'hit', 0, -1, '', 'x...............', 'X.......X.x.....', 'X...X...X...X.x.', 'X...X...X...X..x'],
      ['drums', 'snare/gate', 'hit', 0, -1, '', '', '....x.......x...', '....X.......X..o', '....X.......X.xx'],
      ['drums', 'hat', 'hit', 0, 3, '', '..o...o...o...o.', 'x.xox.xox.xox.xo', 'x.xxx.xxx.xxx.xx', 'xoxxxoxxxoxxxoxx'],
      ['drums', 'hat/open', 'hit', 0, 3, '', '', '', '..x...x...x...x.', '..x...x...x...x.'],
    ],
  },
  greenhouse: {
    bpm: 92, n: 12, beat: 3, swing: 0, loose: 0.008, pad: ['reeds', -4], lead: ['flute', 'flute', 12, -2],
    chords: '0 0 3 7 10 14|-7 5 9 12 15 19|3 3 7 10 14|2 5 10 14 17|0 0 3 7 10 14|-4 -4 0 3 7|-5 -5 -2 2 5|-7 5 9 12 14|-2 -2 2 5 9 12|-7 5 9 12 14|-4 -4 0 3 7 10|-5 -5 -2 2 5',
    tune: '12@0,5 15@5,7|10@0,3 17@3,6 14@9,3|17@0,3 15@3,3 14@6,6|10@0,9|7@0,3 10@3,3 12@6,6|14@0,3 15@3,3 19@6,6|17@0,6 14@6,6|12@0,4 9@4,8',
    parts: [
      ['low', 'marimba', 'bass', 0, 0, 'R.................F.....', 'R..F..O..F..', 'R.RF.FO.OF.A', 'RORFRFOROFRA', 'RORFRFOROFOA'],
      ['keys', 'kalimba', 'arp', 24, -3, '0..2..1.....3.....2.....', '0.12.31.24.3', '012321234321', '012312423534', '012312423534'],
      ['tense', 'spic', 'arp', 12, -6, '', '', '0..0..1..0..', '0.01.02.01.2', '001002001233'],
      ['drums', 'shaker', 'hit', 0, 3, '', 'o.xo.xo.xo.x', 'x.xx.xx.xx.x', 'xoxxoxxoxxox', 'xoxxoxxoxxox'],
      ['drums', 'udu', 'hit', 0, -1, 'o.................o.....', 'x.....o..x..', 'x..o.xx..o.x', 'X..x.xX..x.x', 'X..x.xX..x.x'],
      ['drums', 'bongo', 'hit', 0, -2, '', '.........o.o', '..x..x.xx..x', '.xx.xx.xxxxx', '.xx.xx.xxxxx'],
      ['drums', 'frame', 'hit', 0, -1, '', '', 'x.....x.....', 'X..x..X..x..', 'X..X..X..X.X'],
    ],
  },
  cryo: {
    bpm: 90, n: 16, beat: 4, swing: 0, loose: 0.005, pad: ['ice', -2], lead: ['glass', 'cello', 12, -3],
    chords: '0 0 3 7 14|-4 -4 0 7 14|-7 5 8 12 15 19|-5 0 3 7 12|1 1 5 8 12|-4 -4 0 3 7|-7 5 8 12 14|-5 -5 -1 2 5|-2 -2 2 5 12|3 3 7 10 14|-7 5 8 12 15|1 1 5 8 12',
    tune: '12@0,8 15@8,8|10@0,8 17@8,4 14@12,4|19@0,8 17@8,8|14@0,12|12@0,4 13@4,4 17@8,8|15@0,8 14@8,8|12@0,8 8@8,8|11@0,8 7@8,8',
    parts: [
      ['low', 'subpulse', 'bass', -12, 0, 'R...............................', 'R.......R.......', 'R..R....R..R....', 'R..R..R.R..R..R.', 'R.RR.R.RR.RR.R.A'],
      ['keys', 'celesta', 'arp', 24, -2, '......3.............2.......4...', '0...3...2...4...', '0..3..2.4..3..2.', '0321432105432143', '0321432105432143'],
      ['tense', 'spic', 'arp', 12, -7, '', '', '0...0...0...0...', '0.1.0.2.0.1.0.3.', '0010201000102030'],
      ['drums', 'kick/deep', 'hit', 0, -1, '', '', 'X..o............X..o........o...', 'X..x..x.X..x..x.', 'X..xX..xX..xX..x'],
      ['drums', 'frost', 'hit', 0, 3, '', 'x.......o...x...', 'x.o.x.o.x.o.x.oo', 'xoxoxoxoxoxoxoxx', 'xoxoxoxoxoxoxoxx'],
      ['drums', 'chip', 'hit', 0, -1, '..........o.........o...........', '......x.....o...', '..x...x...x..x..', '..x..x..x..x..x.', '..x..x..x..x..x.'],
      ['drums', 'crack', 'hit', 0, -3, '', '', '............x...', '....X.......X...', '....X.......X..x'],
    ],
  },
  foundry: {
    bpm: 106, n: 14, beat: 2, swing: 0, loose: 0.006, pad: ['brass', -5], lead: ['cello', 'horn', 12, -2],
    chords: '0 0 3 7 10|0 0 3 7 10|1 1 5 8 12|0 0 3 7 10|3 3 7 10 14|2 5 10 14|-4 -4 0 3 7|-5 -5 -1 2 5 8|-2 -2 2 5 10|-4 -4 0 3 7|1 1 5 8 12|-5 -5 -1 2 5',
    tune: '12@0,8 15@8,6|10@0,4 17@4,4 14@8,6|13@0,8 12@8,6|10@0,4 7@4,10|14@0,8 15@8,6|17@0,8 14@8,6|19@0,4 17@4,4 15@8,6|14@0,8 11@8,6',
    parts: [
      ['low', 'prepiano', 'bass', 0, 0.5, 'R.....................F.....', 'R...R...R..R..', 'R..RR..RR..R.A', 'RRORRRORRROROA', 'RRORRRORRROROA'],
      ['keys', 'muted', 'arp', 12, -4, '', '........0.1.2.', '0.0.1.0.0.0.2.', '00100120010234', '00120012012345'],
      ['tense', 'spic', 'arp', 12, -7, '', '', '', '0.0.1.1.0.0.2.', '00110011002233'],
      ['drums', 'taiko', 'hit', 0, -2, 'o...........................', 'x.......o.....', 'X...o...X..x..', 'X.x.X.x.X.xx.x', 'X.x.X.x.X.xxXx'],
      ['drums', 'valve', 'hit', 0, 2, '', '..o...o...o.o.', 'x.o.x.o.x.o.x.', 'xoxoxoxoxoxoxx', 'xoxoxoxoxoxoxx'],
      ['drums', 'anvil', 'hit', 0, -2, '........o...................', '........o.....', '....x.......x.', '....X...x...X.', '....X...x...X.'],
      ['drums', 'plate', 'hit', 0, -3, '', '', '........x.....', '....X.......X.', '....X.......X.'],
    ],
  },
  core: {
    bpm: 112, n: 16, beat: 4, swing: 0, loose: 0, pump: 4, pad: ['choir', -3], lead: ['fmbell', 'choir', 24, -4],
    chords: '0 0 3 7 12|-2 0 3 7 10|-4 -4 0 3 7|-7 5 8 12 14|3 0 3 7 12 14|1 1 5 8 12|-1 -1 2 5 8|-5 -5 -1 2 8|-4 -4 0 3 8|-3 -3 0 3 6|-2 -2 2 5 8|-1 -1 2 5 8',
    tune: '12@0,8 15@8,8|10@0,8 17@8,4 14@12,4|12@0,8 7@8,8|14@0,8 12@8,8|15@0,8 19@8,8|20@0,8 17@8,8|17@0,8 14@8,8|11@0,8 8@8,8',
    parts: [
      ['low', 'fmbass', 'bass', 0, 0, 'R...............................', 'R..R..R.........R..R..R...R.....', 'R..R..R.R..R..A.', 'RR.RRR.RRR.RRR.A', 'RR.RRO.RRR.RFO.A'],
      ['keys', 'blip', 'arp', 24, -3, '0.......3...........2...........', '0..2..1..3..2...', '0213021302130214', '0231423102314231', '0231423102314235'],
      ['tense', 'spic', 'arp', 24, -8, '', '', '', '0.0.1.0.0.0.2.0.', '0010012000100123'],
      ['drums', 'kick/tight', 'hit', 0, -1, '', 'o...............', 'X.....x...X.....', 'X...X...X...X...', 'X...X...X..xX.x.'],
      ['drums', 'snare/bit', 'hit', 0, -1, '', '', '....x.......x..o', '....X..o....X.ox', '....X..o....X.xx'],
      ['drums', 'tick/bit', 'hit', 0, 3, '..........o.o...................', '..o..o....o..o..', 'x.xo.xo.x.xo.xox', 'xoxxoxxoxoxxoxxx', 'xoxxoxxoxoxxoxxx'],
    ],
  },
};
// How often each player sits in, section by section, while things are calm or wary.
const SITS = [{ pad: 0.8, low: 0.6, keys: 0.6, lead: 0.55, drums: 0.45 }, { pad: 1, low: 1, keys: 0.8, lead: 0.5, drums: 0.9 }];
const UP = [0.17, 0.39, 0.66], DOWN = [0.1, 0.29, 0.61];
const VEL = { X: 0, x: -4, o: -10 };
const bars = (s) => s.split('|').map((b) => b.split(' '));
const near = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const fold = (m, lo) => lo + ((((m - lo) % 12) + 12) % 12);

export class Score {
  constructor() { this.rel = []; this.pads = new Map(); this.song = null; }
  setLevel(level) {
    const { core } = this, S = SONGS[core.theme] || SONGS.skyline; this.leave(0.4); this.song = S; this.key = core.key; this.rand = random((level.seed || 0) ^ 0x3c6e); this.seed = hash(`${level.seed}${core.theme}`);
    const read = (c, t) => { const tune = t ? bars(t).map((b) => b.map((e) => e.split(/[@,]/).map(Number))) : []; return bars(c).map((b, i) => { const [bass, ...tones] = b.map(Number); return { bass, tones: tones.sort((x, y) => x - y), tune: tune[i] || null }; }); };
    this.form = S.form || (S.form = read(S.chords, S.tune)); this.run = RUN.form || (RUN.form = read(RUN.chords, RUN.tune));
    this.level = 0; this.step = 0; this.bar = 0; this.count = 0; this.wait = 2.2; this.hush = 0; this.tempo = 1; this.ended = false; this.prep = { level: 0, bar: 0, names: new Set(['drop', 'rise']) }; this.section(0);
  }
  leave(fade = 0.5) { for (const r of this.rel) if (r.v.on && r.v.life === r.life) r.v.stop(fade, this.core.sr); this.rel.length = 0; for (const p of this.pads.values()) if (p.v.on && p.v.life === p.life) p.v.stop(fade * 1.6, this.core.sr); this.pads.clear(); if (this.pedal) { if (this.pedal.v.life === this.pedal.life) this.pedal.v.stop(fade, this.core.sr); this.pedal = null; } if (!this.core.space) this.song = null; }
  event(e) {
    if (!this.song) return;
    // The vault: everything stops, the room holds its breath, then the way out has its own music.
    if (e.type === 'vault_open') { this.leave(0.12); this.hush = 1.75; this.level = 4; this.step = this.bar = 0; this.rises = 0.3; }
    if (e.type === 'start') { this.leave(0.4); this.wait = 2.2; this.level = this.step = this.bar = 0; this.ended = false; }
  }
  // Every four bars: which four, and who plays. Seeded, so a building always plays its own set.
  section(k) {
    const r = random(hash(`${this.seed}/${k}`)), L = this.level; this.part = L === 4 ? 0 : [0, 4, 0, 8, 4, 0, 4, 8][(k + (this.seed % 3)) % 8]; const odds = SITS[L]; this.in = {}; for (const b of BUSES) this.in[b] = !odds || r() < (odds[b] ?? 1);
    if (L === 0) { if (k === 0) this.in = { pad: true, lead: true }; else if (k % 4 === 3) this.in = r() < 0.5 ? {} : { pad: true }; else if (!this.in.lead && !this.in.keys) this.in.keys = true; }
    if (L === 1) { if (k % 4 === 2) this.in = { pad: true, low: true }; else if (!this.in.keys && !this.in.lead) this.in.lead = true; } if (L >= 2) this.in.lead = L === 4 || k % 2 === 1; this.turned = r() < 0.35; this.high = L === 0 && r() < 0.3; this.gen = r() < 0.5;
  }
  chord(bar) { return this.level === 4 ? this.run[bar % 4] : this.form[this.part + (bar % 4)]; }
  // A note: the nearest drawn pitch, bent the rest of the way.
  put(name, midi, bus, vol, { delay = 0, pan = 0, send = 1, attack = 0, prio = 1, hold = 0, fade = 0.15 } = {}) {
    const I = INSTRUMENTS[name], root = I.gap ? Math.round(midi / I.gap) * I.gap : 0, full = I.gap ? `${name}@${root}` : name; if (this.dry) { this.dry.add(full); return null; }
    const clip = this.core.clip(full); if (!clip) return null; const v = this.core.mix.play(clip, { gain: dB(vol), pan, send, rate: I.gap ? 2 ** ((midi - root) / 12) : 1, bus, delay, attack: attack || (I.held ? 0.03 : 0), prio }); if (v && hold) this.rel.push({ v, life: v.life, t: delay + hold, fade }); return v;
  }
  // The pad keeps the notes two chords share and moves the rest as little as it can.
  harmony(ch, delay) {
    const [name, vol] = this.song.pad, lo = this.key + 7, want = new Set(), held = [...this.pads.keys()]; for (const t of ch.tones.slice(0, 4)) { let m = fold(this.key + t, lo); if (m + 12 <= lo + 15 && held.includes(m + 12)) m += 12; want.add(m); }
    for (const [m, p] of this.pads) if (!want.has(m)) { if (p.v.life === p.life) p.v.stop(0.9, this.core.sr); this.pads.delete(m); }
    let i = 0; for (const m of want) { const p = this.pads.get(m); if (p && p.v.on && p.v.life === p.life) { i++; continue; } const v = this.put(name, m, 'pad', vol - 3, { delay, pan: (i++ % 2 ? 0.3 : -0.3) * (0.5 + i * 0.2), attack: this.level > 1 ? 0.35 : 0.9 }); if (v) this.pads.set(m, { v, life: v.life }); }
  }
  silence() { for (const p of this.pads.values()) if (p.v.life === p.life) p.v.stop(1.6, this.core.sr); this.pads.clear(); }
  tones(ch, i, lo) { const n = ch.tones.length, m = this.key + ch.tones[i % n] + 12 * Math.floor(i / n); return m + 12 * Math.ceil((lo - this.key - ch.tones[0]) / 12); }
  bassNote(c, ch, next, lo) { const r = this.key + ch.bass, up = ch.tones.map((t) => (((t - ch.bass) % 12) + 12) % 12); if (c === 'F') return fold(r, lo) + near(up, 7); if (c === 'T') return fold(r, lo) + near(up, 3.5); if (c === 'O') return fold(r, lo) + 12; if (c === 'A') { const n = fold(this.key + next.bass, lo); return n + (n - fold(r, lo) > 0 ? -1 : 1); } return fold(r, lo); }
  beat(delay, len) {
    const { song: S, level: L, step, bar, rand } = this, ch = this.chord(bar), next = this.chord(bar + 1), chased = L > 2, fill = L > 1 && bar % 8 === 7 && step >= S.n / 2; const late = S.swing && step % 2 ? S.swing * len : 0, at = delay + late;
    if (step === 0) { if (this.in.pad) this.harmony(ch, delay); else if (this.pads.size) this.silence(); }
    for (const [bus, inst, kind, reg, vol, ...lines] of S.parts) {
      const line = lines[L]; if (!line || (!this.in[bus] && bus !== 'tense')) continue; const c = line[(bar * S.n + step) % line.length]; let v = vol + rand.s() * 1.1; const d = Math.max(0, at + rand.s() * S.loose);
      if (kind === 'hit') { let k = c; if (fill && c === '.' && step % (S.n === 12 ? 1 : 2) === 0 && rand() < 0.6) k = 'o'; if (k === '.') continue; this.put(inst, 0, bus, v + VEL[k], { delay: d, pan: PAN[inst] || 0, send: 1 }); if (S.pump && k === 'X' && inst.startsWith('kick')) this.pumped = d; continue; }
      if (c === '.') continue; const strong = step % (S.beat * 2) === 0 ? 0 : step % S.beat === 0 ? -1.5 : -3;
      if (kind === 'bass') { this.put(inst, this.bassNote(c, ch, next, this.key + reg), bus, v + strong * 0.6, { delay: d, prio: 2 }); continue; }
      if (kind === 'chord') { const lo = this.key + reg; let i = 0; for (const t of ch.tones.slice(1, 4)) this.put(inst, fold(this.key + t, lo), bus, v - 3 + strong * 0.5 - i, { delay: d + i++ * 0.011, pan: -0.12 }); continue; }
      let i = +c; if (this.turned && L < 2) i = ch.tones.length - i; this.put(inst, this.tones(ch, Math.max(0, i), this.key + reg - 6), bus, v + strong, { delay: d, pan: bus === 'tense' ? 0.25 : ((step * 5) % 7) / 10 - 0.3 });
    }
    this.sing(ch, delay, len);
    // Under a hunt, a high held string; in a chase a second one rubs against it.
    if (step === 0 && !this.dry) { const want = L === 2 || L === 3; if (want && !this.pedal) { const v = this.put('tremolo', this.key + 24, 'tense', -6, { attack: 2.5, delay }); if (v) this.pedal = { v, life: v.life }; } else if (!want && this.pedal) { if (this.pedal.v.life === this.pedal.life) this.pedal.v.stop(1.2, this.core.sr); this.pedal = null; } } else if (this.dry) this.put('tremolo', this.key + 24, 'tense', 0);
    if (chased && step === 0 && bar % 4 === 0) { this.put('drop', 0, 'drums', L === 4 ? -3 : -5, { delay }); for (const t of ch.tones.slice(0, 3)) this.put('stab', fold(this.key + t, this.key + 12), 'tense', -6, { delay }); }
  }
  sing(ch, delay, len) {
    const { song: S, level: L, step, bar } = this, [calm, hot, up, vol] = S.lead, name = L > 1 ? hot : calm; if (!this.in.lead && !this.dry) return; let tune = ch.tune; const k = L === 4 && S.n === 12 ? 0.75 : 1;
    // The third section has no tune of its own: the five notes bend to fit its chords.
    if (!tune) tune = this.gen || this.dry ? MOTIF[bar % 4].map(([m, p, l]) => [near(ch.tones.flatMap((t) => [t, t + 12]), m), Math.round((p * S.n) / 16), Math.round((l * S.n) / 16)]) : [];
    for (const [semi, pos, long] of tune) {
      const p = Math.round(pos * k); if (p !== step || p >= S.n) continue; if (L === 2 && !this.dry && bar % 2) continue; const m = this.key + semi + up + (L === 4 && bar % 8 > 3 ? 12 : 0) + (this.high && up < 24 ? 12 : 0) - (L === 4 && up > 12 ? 12 : 0), hold = Math.min(long * k, S.n - p) * len * 0.94, d = delay + (S.loose ? 0.012 : 0), held = INSTRUMENTS[name].held;
      this.put(name, m, 'lead', vol + (L === 4 ? 1.5 : 0), { delay: d, attack: held ? (L > 1 ? 0.05 : 0.12) : 0, hold: held ? hold : 0, fade: L > 1 ? 0.12 : 0.3, prio: 2, pan: 0.08 });
      if (this.dry && up < 24) this.put(name, m + 12, 'lead', 0); if (L === 4 && name !== 'horn') this.put('horn', m - (m > this.key + 26 ? 12 : 0), 'lead', vol - 3, { delay: d, attack: 0.05, hold, fade: 0.12, pan: -0.15 });
    }
  }
  // Ask for the clips one bar at a time, calm first, so loading never lands on one block.
  scout() {
    const p = this.prep, keep = [this.level, this.bar, this.step, this.part, this.in, this.rand, this.pads, this.turned, this.high]; this.dry = p.names; this.in = { pad: 1, low: 1, keys: 1, lead: 1, drums: 1, tense: 1 }; this.level = p.level; this.part = p.bar & 12; this.bar = p.bar & 3; this.rand = random(p.bar + 1); this.pads = new Map(); this.turned = this.high = false;
    for (this.step = 0; this.step < this.song.n; this.step++) this.beat(0, 0.1); if (this.level < 2) { this.turned = true; for (this.step = 0; this.step < this.song.n; this.step++) this.beat(0, 0.1); }
    this.dry = null; [this.level, this.bar, this.step, this.part, this.in, this.rand, this.pads, this.turned, this.high] = keep; if (++p.bar >= (p.level === 4 ? 4 : 12)) { p.bar = 0; this.core.need([...p.names]); if (++p.level > 4) this.prep = null; }
  }
  mood(t) { let L = this.level; if (L === 4) return 4; while (L < 3 && t > UP[L]) L++; while (L > 0 && t < DOWN[L - 1]) L--; return L; }
  tick(dt) {
    const { core, song: S } = this; if (!S) return; const { mix } = core, asleep = core.paused || core.quiet > 0.5, V = core.volumes.music, hidden = core.s?.player?.pose === 'hide', T = clamp(core.tension), L = this.level, B = mix.buses;
    if (this.prep) this.scout();
    for (let i = this.rel.length - 1; i >= 0; i--) { const r = this.rel[i]; if ((r.t -= dt) <= 0) { if (r.v.on && r.v.life === r.life) r.v.stop(r.fade, core.sr); this.rel.splice(i, 1); } }
    // The desk follows the scene between the steps: brighter as it tightens, muffled inside a locker, low while paused.
    const size = taper(V) * (asleep ? 0.35 : hidden ? 0.72 : 1), open = asleep ? 700 : hidden ? 1100 : 0; for (const n of BUSES) { const b = B[n]; b.want = size * dB(DESK[n][L]); b.wantCut = mix.brightness(open ? (n === 'low' ? 500 : open) : n === 'pad' || n === 'keys' ? 2400 + 9000 * T + (L === 4 ? 5000 : 0) : n === 'drums' && L < 2 ? 7000 : 16000); }
    if (this.pumped !== undefined && (this.pumped -= dt) <= 0) { mix.duck(['pad', 'keys'], S.pump, 0.05, 0.16); this.pumped = undefined; }
    if (core.over) { if (!this.ended) { this.ended = true; this.leave(core.over === 'escaped' ? 0.35 : 0.12); } return; }
    if (this.hush > 0) { this.hush -= dt; if (this.rises !== undefined && (this.rises -= dt) <= 0) { this.put('rise', 0, 'tense', -2); this.rises = undefined; } if (this.hush > 0) return; this.wait = 0; this.count = 0; this.section(0); }
    this.wait -= dt;
    while (this.wait < 0.06) {
      const goal = this.mood(core.tension), first = this.step === 0; let hit = false;
      if (goal > this.level && this.step % S.beat === 0) { if (goal === 3) { this.step = this.bar = 0; hit = true; } this.level = goal; this.section(this.count = goal === 3 ? 1 : this.count); }
      else if (goal < this.level && first) { this.level = goal; this.section(goal ? this.count : (this.count = 0)); }
      else if (first && this.bar % 4 === 0 && (this.bar || this.count)) this.section(this.count);
      const speed = [1, 1, 1, 1.06, 1.1][this.level]; this.tempo += (speed - this.tempo) * (hit ? 1 : 0.2); const len = (60 / S.bpm / (S.n === 12 ? 3 : 4)) / this.tempo;
      this.beat(Math.max(0, this.wait), len); this.wait += len; if (++this.step >= S.n) { this.step = 0; if (++this.bar % 4 === 0) this.count++; if (this.bar >= 32) this.bar = 0; }
    }
  }
}
// The five notes every building shares, cut four ways for the sections without a tune.
const MOTIF = [[[12, 0, 6], [15, 6, 10]], [[10, 0, 4], [12, 4, 4], [17, 8, 8]], [[15, 0, 6], [17, 6, 10]], [[14, 0, 8], [10, 8, 8]]];
// The desk, level by level: what steps forward as it gets worse.
const DESK = { pad: [-9, -9.5, -8, -8, -6.5], low: [-9, -12.5, -11, -11.5, -10.5], keys: [-2, -5, -4, -2.5, -1.5], lead: [-8, -7.5, -2.5, -1.5, -3.5], drums: [-5, -6.5, -7.5, -7, -6.5], tense: [-3, -4.5, -3, -1, 1.5] };
const PAN = { ride: 0.35, hat: 0.25, 'hat/open': 0.3, rim: -0.3, shaker: 0.4, bongo: -0.3, udu: 0.1, frost: 0.35, chip: -0.45, crack: 0.15, anvil: 0.4, valve: -0.35, plate: -0.1, 'tick/bit': 0.3, 'brush/swish': 0.15, 'brush/tap': -0.1 };
