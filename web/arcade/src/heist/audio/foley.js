// Things and bodies: footsteps, cloth, keys, doors, tools, impacts, the vault.
// Each recipe paints one clip; variants differ in every detail, not only pitch.
import { hit, lerp, smooth, swell } from './dsp.js';

// tone: struck modes [hz, level, t60]; body: [hz, level, seconds]; hard: how sharp a contact it allows;
// slap: contact noise [lo, hi, seconds, level]; grit: loose dust under the sole; carry: how loud it is to walk on (dB).
export const FLOORS = {
  marble: { tone: [[1240, 0.55, 0.05], [2130, 0.6, 0.042], [3380, 0.45, 0.03], [5200, 0.3, 0.022], [7400, 0.16, 0.015]], body: [98, 0.42, 0.07], hard: 1, slap: [900, 7000, 0.028, 0.34], grit: 0.2, carry: 1 },
  checker: { tone: [[930, 0.5, 0.035], [1710, 0.5, 0.032], [2890, 0.45, 0.024], [4600, 0.25, 0.016]], body: [122, 0.4, 0.05], hard: 0.95, slap: [700, 5200, 0.024, 0.36], grit: 0.1, squeak: 0.12, carry: 0 },
  concrete: { tone: [[410, 0.4, 0.035], [760, 0.45, 0.03], [1320, 0.35, 0.022], [2500, 0.2, 0.014]], body: [84, 0.6, 0.06], hard: 0.8, slap: [400, 4200, 0.032, 0.42], grit: 0.5, carry: -1 },
  parquet: { tone: [[196, 0.7, 0.1], [342, 0.7, 0.085], [515, 0.55, 0.07], [830, 0.5, 0.05], [1370, 0.36, 0.034], [2200, 0.2, 0.02]], body: [92, 0.5, 0.08], hard: 0.7, slap: [500, 3600, 0.022, 0.22], creak: 0.07, carry: 0 },
  wood: { tone: [[128, 0.85, 0.14], [236, 0.8, 0.12], [371, 0.6, 0.09], [602, 0.45, 0.06], [980, 0.26, 0.04]], body: [72, 0.6, 0.1], hard: 0.55, slap: [350, 2600, 0.025, 0.2], creak: 0.14, carry: 1 },
  carpet: { tone: [[150, 0.25, 0.04]], body: [74, 0.8, 0.075], hard: 0.12, slap: [180, 1500, 0.06, 0.3], soft: 0.012, carry: -9 },
  grate: { tone: [[318, 0.4, 0.2], [547, 0.5, 0.28], [893, 0.5, 0.3], [1420, 0.45, 0.26], [2260, 0.36, 0.2], [3310, 0.26, 0.14], [4870, 0.16, 0.09]], body: [128, 0.4, 0.07], hard: 0.9, slap: [800, 6000, 0.02, 0.22], rattle: 0.55, carry: 4 },
  brass: { tone: [[463, 0.55, 0.34], [469, 0.35, 0.3], [1008, 0.5, 0.3], [1790, 0.42, 0.22], [2810, 0.28, 0.16], [4180, 0.16, 0.1]], body: [104, 0.6, 0.1], hard: 0.85, slap: [700, 5000, 0.02, 0.2], carry: 2 },
  glass: { tone: [[1480, 0.4, 0.1], [2370, 0.4, 0.11], [3900, 0.3, 0.07], [6100, 0.14, 0.05]], body: [112, 0.4, 0.06], hard: 1, slap: [1200, 8000, 0.02, 0.24], grit: 0.15, carry: 1 },
  rubber: { tone: [[190, 0.35, 0.03]], body: [92, 0.75, 0.06], hard: 0.2, slap: [300, 2400, 0.035, 0.3], squeak: 0.2, carry: -6 },
  soil: { tone: [[120, 0.3, 0.04]], body: [70, 0.6, 0.07], hard: 0.15, slap: [250, 2200, 0.05, 0.25], crunch: [600, 4200, 420, 0.09], soft: 0.008, carry: -4 },
  gravel: { tone: [[210, 0.2, 0.03]], body: [80, 0.45, 0.06], hard: 0.4, slap: [600, 5000, 0.04, 0.2], crunch: [1200, 7000, 620, 0.13], carry: 3 },
  frost: { tone: [[260, 0.2, 0.03], [2900, 0.12, 0.05]], body: [84, 0.55, 0.06], hard: 0.4, slap: [900, 6000, 0.03, 0.18], crunch: [1800, 9000, 760, 0.11], carry: 1 },
  water: { tone: [[160, 0.2, 0.04]], body: [90, 0.5, 0.05], hard: 0.3, slap: [500, 6500, 0.07, 0.4], splash: 1, soft: 0.004, carry: 3 },
};
const ALIAS = { tile: 'checker', tiles: 'checker', ceramic: 'checker', stone: 'marble', terrazzo: 'marble', granite: 'marble', cement: 'concrete', asphalt: 'concrete', brick: 'concrete', rug: 'carpet', fabric: 'carpet', metal: 'grate', steel: 'grate', mesh: 'grate', iron: 'grate', plate: 'brass', gold: 'brass', copper: 'brass', plank: 'wood', deck: 'wood', oak: 'parquet', walnut: 'parquet', ice: 'frost', snow: 'frost', grass: 'soil', dirt: 'soil', moss: 'soil', earth: 'soil', lino: 'rubber', vinyl: 'rubber', mat: 'rubber', puddle: 'water', pool: 'water' };
// Any floor name the maps invent lands on the nearest material.
export function floorKind(name) {
  const s = String(name || '').toLowerCase(); if (FLOORS[s]) return s; if (ALIAS[s]) return ALIAS[s];
  for (const k in FLOORS) if (s.includes(k)) return k; for (const k in ALIAS) if (s.includes(k)) return ALIAS[k];
  return 'concrete';
}
const SHOES = { // contact in ms; weight and pitch of the wearer
  soft: { contact: 1.9, weight: 0.75, pitch: 1.04, slap: 0.8, grit: 0.6 },
  boot: { contact: 1.1, weight: 1.35, pitch: 0.9, slap: 1.1, grit: 1 },
  heel: { contact: 0.45, weight: 0.8, pitch: 1.1, slap: 0.7, grit: 0.7 },
};
const GAITS = { sneak: { heel: 0.3, toe: 0.42, gap: [0.09, 0.14], soft: 2.6, scuff: 0.5 }, walk: { heel: 1, toe: 0.5, gap: [0.06, 0.09], soft: 1, scuff: 0.3 }, run: { heel: 1, toe: 0.8, gap: [0.018, 0.032], soft: 0.8, scuff: 0.7 } };

function footstep(c, floor, shoe, gait) {
  const F = FLOORS[floor], S = SHOES[shoe], G = GAITS[gait], r = c.rand, gap = r.range(...G.gap), sneak = gait === 'sneak';
  const tap = (at, force, toe) => {
    const k = force * r.range(0.85, 1.12), contact = (S.contact * G.soft * (toe ? 1.4 : 1)) / 1000 / (0.35 + 0.65 * F.hard);
    c.thump(at, F.body[0] * 2.1, F.body[0] * r.range(0.95, 1.12), F.body[2] * 1.7, F.body[1] * 0.62 * k * S.weight * (toe ? 0.55 : 1));
    c.modal(at, F.tone.map(([f, g, t]) => [r.vary(f, 0.05) * S.pitch * (toe ? 1.06 : 1), g * r.range(0.55, 1) * k * 2.3, t]), { contact, noise: 0.36 / G.soft, grain: 0.0028 });
    const [lo, hi, len, lv] = F.slap; c.noise(at, len * 4, { band: [lo * r.range(0.8, 1.2), (hi * r.range(0.8, 1.15)) / (sneak ? 1.9 : 1)], amp: hit((F.soft || 0.0009) * G.soft, len * 2.6, 1.5 * k * lv * S.slap) });
    if (F.crunch) { const [a, b, rate, d] = F.crunch; c.grains(at, d * (sneak ? 1.7 : 1), { rate: rate * (sneak ? 0.5 : 1), band: [a, b], decay: [0.0008, 0.003], amp: swell(0.008, d * 0.3, d, 0.75 * k) }); }
    if (F.splash) { c.noise(at + 0.01, 0.18, { band: (t) => [700 + 2500 * t, 6500], amp: hit(0.02, 0.16, 0.2 * k) }); for (let i = 0; i < 5; i++) { const b = r.range(420, 1300); c.tone(at + r.range(0.02, 0.14), 0.05, { freq: (t) => b * (1 + 7 * t), amp: hit(0.003, 0.05, 0.12 * k), phase: 0 }); } }
    if (F.rattle) for (let i = 0, t = 0.014; i < 4; i++, t += r.range(0.012, 0.034)) c.modal(at + t, F.tone.slice(2).map(([f, g, d]) => [r.vary(f, 0.09), g, d * 0.5]), { gain: F.rattle * k * r.range(0.1, 0.3) * 0.75 ** i, contact: 0.0003 });
  };
  if (sneak) { tap(0.004, G.toe, true); tap(0.004 + gap, G.heel, false); } else { tap(0.004, G.heel, false); tap(0.004 + gap, G.toe, true); }
  if (F.grit) c.grains(0.006, gap + 0.05, { rate: 260 * F.grit * S.grit + 30, band: [2600, 9000], decay: [0.0006, 0.002], amp: 0.16 * F.grit * S.grit * (sneak ? 0.8 : 1) });
  c.noise(0.01 + gap, 0.09, { band: [900, 3800], amp: swell(0.02, 0.01, 0.06, 0.022 * G.scuff) });
  if (F.squeak && r() < F.squeak * (gait === 'run' ? 1.8 : 1)) { const f = r.range(1150, 1700); c.rub(0.03, 0.07, { rate: (t) => f * 0.5 + 900 * t, rough: 0.05, amp: swell(0.02, 0.02, 0.03, 0.05), modes: [[f, 1, 0.012], [f * 2.02, 0.5, 0.008]] }); }
  if (F.creak && r() < F.creak * (sneak ? 1.6 : 1)) creak(c, r.range(0.05, 0.1), r.range(0.14, 0.24), 0.16);
}
function creak(c, at, dur, level, low = 1) {
  const r = c.rand, a = r.range(34, 58) * low, b = a * r.range(1.2, 1.9);
  c.rub(at, dur, { rate: (t) => lerp(a, b, smooth(t / dur)), rough: 0.18, amp: swell(dur * 0.3, dur * 0.2, dur * 0.5, level), modes: [[310 * low, 1, 0.02], [690 * low, 0.8, 0.016], [1240 * low, 0.5, 0.012], [2150 * low, 0.25, 0.008]], contact: 0.0004 });
}
const metal = (r, base, n, t60, tilt = 0.72, spread = 0.03) => { const k = [1, 1.51, 2.08, 2.74, 3.4, 4.22, 5.43, 6.8, 8.21]; return k.slice(0, n).map((m, i) => [r.vary(base * m, spread), tilt ** i, t60 * 0.86 ** i]); };
const click = (c, at, f, g, pan = 0) => c.modal(at, [[f, g, 0.012], [f * 1.63, g * 0.7, 0.009], [f * 2.71, g * 0.4, 0.006]], { contact: 0.00018, noise: 0.3, grain: 0.001, pan });
const jingle = (c, at, dur, rate, g) => { const r = c.rand; let t = at; while (t < at + dur) { const f = r.range(2900, 6200); c.modal(t, [[f, g * r.range(0.4, 1), 0.09], [f * 1.47, g * 0.6, 0.07], [f * 2.31, g * 0.3, 0.05]], { contact: 0.00012 }); t += r.range(0.4, 1.6) / rate; } };

function clunk(c, at, g, size = 1, pan = 0) { // a heavy bolt finding its seat
  const r = c.rand; c.thump(at, 170 * size, 54 * size, 0.34, 0.7 * g, pan);
  c.modal(at, metal(r, 112 * size, 9, 0.75, 0.8), { gain: 0.5 * g, contact: 0.0007, noise: 0.35, pan }); c.modal(at + 0.011, metal(r, 640 * size, 6, 0.24, 0.7), { gain: 0.26 * g, contact: 0.0002, pan });
  c.noise(at, 0.06, { band: [500, 5200], amp: hit(0.0006, 0.045, 0.42 * g), pan });
}
export function vaultOpen(c, key) {
  const r = c.rand, f = 440 * 2 ** ((key - 69) / 12);
  click(c, 0.02, 1700, 0.5); c.modal(0.02, metal(r, 420, 5, 0.12), { gain: 0.35, contact: 0.0004 }); // the last pin falls
  let t = 0.22, step = 0.024; while (t < 0.92) { const g = 0.2 + 0.12 * r(); click(c, t, r.vary(1250, 0.12), g, 0.25 * Math.sin(t * 9)); c.modal(t, [[r.vary(380, 0.06), g * 0.5, 0.03]], { contact: 0.0005 }); t += step; step *= 1.07; } // the wheel spins down
  const bolts = [0.98, 1.13, 1.26, 1.37, 1.47, 1.56]; bolts.forEach((b, i) => clunk(c, b, 0.55 + i * 0.08, 1 - i * 0.03, i % 2 ? 0.55 : -0.55));
  clunk(c, 1.75, 1.2, 0.78); // the big one: the music comes back on it
  c.noise(1.77, 1.5, { band: (x) => [1400 + 900 * x, 9000 - 3500 * x], amp: (x) => 0.2 * Math.min(1, x / 0.03) * Math.exp(-2.6 * x), pan: 0.2 }); // pressure
  c.rub(1.9, 1.4, { rate: (x) => 15 + 17 * smooth(x / 1.35), rough: 0.3, amp: swell(0.35, 0.45, 0.6, 0.34), modes: [[57, 1.2, 0.35], [92, 1, 0.3], [171, 0.7, 0.2], [310, 0.5, 0.12], [540, 0.28, 0.07]], contact: 0.0012 }); // the door moves
  c.noise(1.9, 1.5, { band: [40, 210], amp: swell(0.4, 0.4, 0.7, 0.28) });
  c.thump(3.25, 104, 40, 0.8, 0.75); c.modal(3.25, metal(r, 74, 9, 1.5, 0.82), { gain: 0.42, contact: 0.0016, noise: 0.2 });
  [[0, 1.85], [7, 1.95], [14, 2.08], [19, 2.24], [26, 2.42], [31, 2.62]].forEach(([n, at], i) => { const h = f * 2 ** ((n + 12) / 12); for (const s of [-1, 1]) c.tone(at, 2.4, { freq: h * (1 + s * 0.0014), amp: swell(0.35, 0.45, 1.5, 0.085 - i * 0.008), pan: s * 0.6, lp: (x) => 500 + 2600 * smooth(x / 1.5), type: 'saw' }); }); // gold light
  for (let i = 0; i < 14; i++) { const n = r.pick([24, 26, 31, 36, 38]); c.modal(2.3 + i * 0.12 + r() * 0.08, [[f * 2 ** (n / 12), 0.05, 1.2], [f * 2 ** (n / 12) * 2.76, 0.02, 0.5]], { contact: 0.0002, pan: r.s() * 0.8 }); }
}

const R = {};
const def = (name, seconds, loud, make, o = {}) => { R[name] = { seconds, loud, make, variants: 1, ...o }; };

for (const floor in FLOORS) for (const [shoe, gaits] of [['soft', ['sneak', 'walk', 'run']], ['boot', ['walk', 'run']], ['heel', ['walk', 'run']]])
  for (const gait of gaits) def(`foot/${floor}/${shoe}/${gait}`, floor === 'grate' || floor === 'brass' ? 0.55 : 0.34, -20, (c) => footstep(c, floor, shoe, gait), { variants: 6 });
def('foot/claw', 0.09, -26, (c) => { const r = c.rand; for (let i = 0; i < 3; i++) click(c, 0.003 + i * r.range(0.006, 0.013), r.range(1900, 2900), 0.4); c.thump(0.003, 170, 90, 0.05, 0.3); }, { variants: 6 });
def('foot/servo', 0.4, -21, (c) => { const r = c.rand, f = r.range(250, 300); c.tone(0, 0.2, { type: 'saw', freq: (t) => f * (1 + 2.2 * smooth(t / 0.12)), lp: 1900, q: 2, amp: swell(0.03, 0.09, 0.08, 0.16) }); c.thump(0.2, 130, 58, 0.16, 0.8); c.modal(0.2, metal(r, 230, 6, 0.12), { gain: 0.5, contact: 0.0006, noise: 0.2 }); }, { variants: 4 });
def('cloth', 0.2, -30, (c) => { const r = c.rand, d = r.range(0.09, 0.15); c.noise(0, d + 0.04, { band: [500, 3400], amp: swell(d * 0.4, 0, d * 0.6, 0.3) }); c.grains(0, d, { rate: 500, band: [900, 5000], decay: [0.0005, 0.002], amp: swell(d * 0.4, 0, d * 0.6, 0.5) }); }, { variants: 5 });
def('jingle', 0.22, -31, (c) => jingle(c, 0.004, c.rand.range(0.04, 0.1), 45, 0.4), { variants: 6 });

def('door/slide_open', 0.75, -20, (c) => { const r = c.rand; click(c, 0.005, 900, 0.5); c.thump(0.005, 170, 80, 0.08, 0.4); c.noise(0.03, 0.5, { band: (t) => [260 + 500 * t, 1500 + 2600 * Math.sin(Math.min(1, t / 0.45) * 3.1)], amp: swell(0.09, 0.14, 0.26, 0.4) }); c.grains(0.05, 0.4, { rate: (t) => 90 - 120 * t, band: [160, 520], decay: [0.004, 0.012], amp: 0.22 }); c.thump(0.47, 125, 62, 0.14, 0.7); c.modal(0.47, [[240, 0.4, 0.05], [410, 0.25, 0.04]], { contact: 0.0012, noise: 0.2 }); if (r() < 0.5) click(c, 0.5, 700, 0.12); }, { variants: 3 });
def('door/slide_close', 0.7, -20, (c) => { c.noise(0, 0.42, { band: (t) => [300, 2400 - 3200 * t], amp: swell(0.06, 0.16, 0.18, 0.34) }); c.grains(0, 0.34, { rate: (t) => 60 + 140 * t, band: [160, 520], decay: [0.004, 0.012], amp: 0.2 }); c.thump(0.36, 145, 58, 0.18, 0.9); c.modal(0.36, [[190, 0.5, 0.06], [330, 0.35, 0.05], [610, 0.2, 0.03]], { contact: 0.0009, noise: 0.3 }); click(c, 0.4, 1050, 0.34); c.noise(0.42, 0.2, { band: [1800, 6500], amp: hit(0.01, 0.14, 0.05) }); }, { variants: 3 });
def('door/swing_open', 0.8, -21, (c) => { const r = c.rand; click(c, 0.004, 1350, 0.4); click(c, 0.05, 1050, 0.55); c.modal(0.05, [[290, 0.4, 0.05], [520, 0.3, 0.04]], { contact: 0.0007 }); creak(c, 0.1, r.range(0.28, 0.46), r.range(0.05, 0.16), r.range(0.8, 1.15)); c.noise(0.07, 0.5, { band: [120, 900], amp: swell(0.14, 0.05, 0.3, 0.2) }); }, { variants: 4 });
def('door/swing_close', 0.55, -20, (c) => { c.noise(0, 0.12, { band: [120, 900], amp: swell(0.09, 0, 0.03, 0.2) }); c.thump(0.1, 165, 74, 0.2, 0.9); c.modal(0.1, [[142, 0.9, 0.12], [236, 0.7, 0.1], [385, 0.5, 0.07], [640, 0.3, 0.05]], { contact: 0.0012, noise: 0.3 }); click(c, 0.112, 1500, 0.5); click(c, 0.15, 1150, 0.2); }, { variants: 4 });
def('door/locked', 0.5, -20, (c) => { const r = c.rand; for (const t of [0.004, 0.13, 0.22]) { click(c, t, r.vary(1150, 0.1), 0.45); c.modal(t, [[205, 0.6, 0.05], [370, 0.5, 0.045], [720, 0.35, 0.03]], { contact: 0.0009, noise: 0.35 }); jingle(c, t + 0.01, 0.03, 40, 0.06); } }, { variants: 3 });

def('pick', 0.16, -25, (c) => { const r = c.rand, f = r.range(1500, 2300); click(c, 0.004, f, 0.45); c.modal(0.004, [[f * 1.9, 0.3, 0.05], [f * 2.9, 0.16, 0.04]], { contact: 0.00015 }); c.grains(0.012, r.range(0.03, 0.08), { rate: 160, band: [2200, 6000], amp: 0.1 }); }, { variants: 7 });
def('hack/start', 0.34, -23, (c) => { c.grains(0, 0.1, { rate: 260, band: [1200, 5200], decay: [0.0008, 0.003], amp: 0.3 }); click(c, 0.1, 1300, 0.5); click(c, 0.19, 1750, 0.35); c.modal(0.19, [[3900, 0.12, 0.12]], { contact: 0.0002 }); });
def('hack/cancel', 0.3, -23, (c) => { const f = 900; c.tone(0, 0.2, { freq: (t) => f * (1 + 0.5 * Math.exp(-t * 26)) + 40 * Math.sin(t * 260), amp: hit(0.001, 0.13, 0.2), phase: 0 }); click(c, 0.003, 1100, 0.5); click(c, 0.07, 760, 0.3); });
def('impact/clunk', 0.7, -18, (c) => clunk(c, 0.004, 0.8, 1.5), { variants: 2 });
def('coins', 0.5, -24, (c) => { const r = c.rand; let t = 0.003; for (let i = 0; i < 9; i++) { const f = r.range(3300, 5200); c.modal(t, [[f, 0.3, 0.18], [f * 1.59, 0.22, 0.14], [f * 2.4, 0.1, 0.09]], { contact: 0.0001, gain: 0.9 ** i }); t += r.range(0.018, 0.06); } c.noise(0, 0.12, { band: [900, 3600], amp: hit(0.01, 0.1, 0.05) }); }, { variants: 4 });
def('paper', 0.36, -26, (c) => { c.noise(0, 0.3, { band: (t) => [1500 + 3000 * Math.abs(Math.sin(t * 21)), 9000], amp: (t) => 0.3 * Math.abs(Math.sin(t * 13)) ** 3 }); c.grains(0, 0.3, { rate: 300, band: [2000, 7000], decay: [0.0004, 0.0015], amp: 0.5 }); }, { variants: 3 });
def('vault', 5.4, -15, (c, v, key) => { vaultOpen(c, key); c.drive(1.3); }, { stereo: true, tonal: true, peak: 0.95 });

def('dash', 0.42, -22, (c) => { c.noise(0, 0.36, { band: (t) => { const x = Math.sin(Math.min(1, t / 0.32) * 3.14); return [240 + 500 * x, 900 + 3600 * x]; }, amp: swell(0.07, 0.03, 0.24, 0.5) }); c.grains(0, 0.16, { rate: 600, band: [700, 3600], decay: [0.0005, 0.002], amp: swell(0.03, 0.02, 0.1, 0.4) }); c.thump(0, 120, 60, 0.12, 0.3); }, { variants: 3 });
def('land', 0.4, -19, (c) => { c.thump(0.003, 150, 52, 0.26, 1); c.noise(0.003, 0.12, { band: [150, 1800], amp: hit(0.002, 0.1, 0.45) }); c.grains(0.02, 0.14, { rate: 300, band: [800, 4000], amp: 0.16 }); }, { variants: 2 });
def('bump', 0.3, -22, (c) => { c.thump(0.002, 140, 70, 0.16, 0.8); c.noise(0.002, 0.09, { band: [200, 1500], amp: hit(0.003, 0.07, 0.4) }); }, { variants: 3 });
def('hide', 0.7, -23, (c) => { click(c, 0.003, 1200, 0.3); c.modal(0.003, [[210, 0.4, 0.1], [390, 0.35, 0.09], [820, 0.2, 0.06]], { contact: 0.001, noise: 0.3 }); creak(c, 0.05, 0.22, 0.07, 1.2); c.noise(0.12, 0.3, { band: [400, 2600], amp: swell(0.08, 0.04, 0.16, 0.16) }); c.thump(0.42, 120, 66, 0.16, 0.6); c.modal(0.42, [[180, 0.4, 0.12], [340, 0.3, 0.1]], { contact: 0.0014, noise: 0.2 }); click(c, 0.44, 950, 0.16); }, { variants: 2 });
def('unhide', 0.6, -23, (c) => { click(c, 0.003, 950, 0.24); creak(c, 0.03, 0.2, 0.08, 1.3); c.noise(0.05, 0.3, { band: [400, 2800], amp: swell(0.1, 0.02, 0.18, 0.18) }); c.thump(0.3, 130, 72, 0.12, 0.35); }, { variants: 2 });
// Putting someone away: bags and springs, a door that has to be leaned on, a flap and the long way down, a cushion.
def('dump/deep', 1.1, -19, (c) => { const r = c.rand; creak(c, 0.004, 0.2, 0.12, 0.8); c.thump(0.2, 128, 54, 0.24, 1); c.noise(0.19, 0.3, { band: (t) => [500 + 900 * Math.abs(Math.sin(t * 40)), 7000], amp: hit(0.01, 0.26, 0.42) }); c.grains(0.2, 0.5, { rate: (t) => 420 * Math.exp(-t * 5), band: [1100, 6200], decay: [0.0006, 0.003], amp: 0.4 }); c.thump(0.42, 100, 58, 0.12, 0.35); for (const [t, g] of [[0.68, 1], [0.79, 0.35], [0.85, 0.15]]) c.modal(t, metal(r, 178, 6, 0.16), { gain: 0.5 * g, contact: 0.0009, noise: 0.25 }); c.thump(0.68, 150, 80, 0.12, 0.6); }, { variants: 2 });
def('dump/shut', 1, -20, (c) => { click(c, 0.003, 1200, 0.3); creak(c, 0.01, 0.16, 0.09, 1.2); c.thump(0.2, 150, 66, 0.2, 0.9); c.modal(0.2, metal(c.rand, 210, 6, 0.14), { gain: 0.35, contact: 0.0012, noise: 0.3 }); c.noise(0.2, 0.18, { band: [400, 2600], amp: hit(0.01, 0.16, 0.3) }); for (const t of [0.46, 0.62]) { c.thump(t, 132, 72, 0.12, 0.55); c.modal(t, [[185, 0.4, 0.09], [350, 0.3, 0.08]], { contact: 0.0014, noise: 0.2 }); } click(c, 0.64, 950, 0.4); click(c, 0.68, 1500, 0.25); }, { variants: 2 });
def('dump/chute', 2.5, -17, (c) => { const r = c.rand; clunk(c, 0.004, 0.55, 1.7); c.noise(0.1, 1.4, { band: (t) => [240, 3400 * Math.exp(-t * 1.1) + 400], amp: (t) => 0.34 * smooth(t / 0.1) * Math.exp(-t * 1.7) }); c.tone(0.14, 1.25, { freq: (t) => 1500 * Math.exp(-t * 1.25) + 26 * Math.sin(t * 40), amp: swell(0.1, 0.2, 0.95, 0.13), phase: 0 }); let t = 0.3, g = 0.85; while (t < 1.45) { c.modal(t, metal(r, r.range(150, 210), 7, 0.24), { gain: 0.42 * g, contact: 0.0016, noise: 0.2 }); c.thump(t, 140, 84, 0.1, 0.4 * g); t += r.range(0.17, 0.3); g *= 0.7; } c.thump(1.78, 96, 46, 0.3, 0.42); c.noise(1.78, 0.4, { band: [180, 1100], amp: hit(0.02, 0.32, 0.2) }); }, { variants: 2 });
def('dump/seat', 0.9, -23, (c) => { c.noise(0, 0.26, { band: [350, 2600], amp: swell(0.1, 0.02, 0.14, 0.26) }); c.thump(0.16, 120, 58, 0.2, 0.7); c.noise(0.17, 0.5, { band: (t) => [260, 1700 * Math.exp(-t * 4) + 300], amp: hit(0.03, 0.42, 0.32) }); creak(c, 0.24, 0.16, 0.06, 0.9); }, { variants: 2 });
def('throw', 0.32, -25, (c) => { c.noise(0, 0.26, { band: (t) => [500 + 2400 * Math.sin(Math.min(1, t / 0.24) * 3), 1200 + 4200 * Math.sin(Math.min(1, t / 0.24) * 3)], amp: swell(0.09, 0.01, 0.15, 0.4) }); }, { variants: 3 });
def('clink', 0.95, -20, (c) => { const r = c.rand, f = r.range(2300, 2900); let t = 0.003, gap = r.range(0.17, 0.22), g = 1; for (let i = 0; i < 8; i++) { c.modal(t, [[r.vary(f, 0.01), 0.5, 0.26], [r.vary(f * 1.53, 0.01), 0.4, 0.2], [r.vary(f * 2.36, 0.01), 0.22, 0.13], [540, 0.3, 0.03]], { gain: g, contact: 0.00014, noise: 0.15 }); t += gap; gap *= 0.66; g *= 0.68; } }, { variants: 4 });
def('glass', 1.3, -17, (c) => { const r = c.rand; c.noise(0.002, 0.09, { band: [1500, 9000], amp: hit(0.0006, 0.07, 0.6) }); c.thump(0.002, 190, 90, 0.1, 0.5); for (let i = 0; i < 46; i++) { const t = 0.004 + 0.9 * r() ** 2.6, f = r.range(1800, 7800); c.modal(t, [[f, 0.34, 0.16], [f * 1.41, 0.24, 0.1], [f * 2.2, 0.1, 0.06]], { gain: r.range(0.2, 1) * (1 - t * 0.75), contact: 0.00012, pan: r.s() * 0.6 }); } c.grains(0.1, 1, { rate: (t) => 190 * Math.exp(-3 * t), band: [3000, 9000], decay: [0.002, 0.01], amp: 0.2, spread: 0.7 }); }, { variants: 2, stereo: true });
def('switch', 0.1, -24, (c) => { click(c, 0.002, 1500, 0.5); click(c, 0.016, 2100, 0.3); c.thump(0.002, 210, 130, 0.04, 0.3); }, { variants: 3 });
def('light/off', 0.7, -24, (c) => { click(c, 0.002, 1300, 0.5); c.tone(0.01, 0.6, { type: 'saw', freq: (t) => 120 * (1 - 0.45 * smooth(t / 0.5)), lp: (t) => 1500 - 2100 * t, amp: hit(0.002, 0.5, 0.16) }); c.modal(0.05, [[3100, 0.08, 0.3], [4700, 0.05, 0.24]], { contact: 0.0002 }); });
def('light/on', 0.8, -25, (c) => { const r = c.rand; for (const t of [0.002, 0.09, 0.15, 0.27]) { c.modal(t, [[2800, 0.12, 0.09], [4300, 0.08, 0.07]], { contact: 0.0002 }); c.tone(t, 0.05, { type: 'saw', freq: 120, lp: 1800, amp: hit(0.001, 0.05, 0.16 * r.range(0.5, 1)) }); } c.tone(0.29, 0.5, { type: 'saw', freq: 120, lp: 1200, amp: swell(0.02, 0.1, 0.36, 0.07) }); });
def('vent', 0.9, -21, (c) => { const r = c.rand; c.rub(0, 0.32, { rate: 85, rough: 0.5, amp: swell(0.1, 0.1, 0.12, 0.16), modes: metal(r, 340, 6, 0.09) }); c.modal(0.34, metal(r, 185, 8, 0.4), { gain: 0.6, contact: 0.0008, noise: 0.3 }); c.thump(0.34, 140, 70, 0.2, 0.5); c.noise(0.4, 0.45, { band: [90, 700], amp: swell(0.12, 0.05, 0.26, 0.14) }); }, { variants: 2 });
def('vent/out', 0.6, -21, (c) => { const r = c.rand; c.rub(0, 0.05, { rate: 85, rough: 0.5, amp: swell(0.01, 0.01, 0.03, 0.12), modes: metal(r, 340, 6, 0.09) }); c.modal(0.06, metal(r, 185, 8, 0.36), { gain: 0.6, contact: 0.0008, noise: 0.3 }); c.thump(0.06, 140, 70, 0.18, 0.5); c.modal(0.15, metal(r, 230, 6, 0.2), { gain: 0.16, contact: 0.0008, noise: 0.2 }); }, { variants: 2 });
def('takedown', 0.75, -19, (c) => { c.noise(0, 0.16, { band: [350, 3000], amp: swell(0.05, 0.02, 0.08, 0.3) }); c.grains(0, 0.22, { rate: 500, band: [600, 3400], amp: 0.3 }); c.thump(0.13, 150, 60, 0.18, 0.75); c.noise(0.13, 0.08, { band: [180, 1600], amp: hit(0.002, 0.07, 0.4) }); c.thump(0.4, 120, 46, 0.3, 1); c.noise(0.4, 0.2, { band: [120, 1100], amp: hit(0.004, 0.16, 0.42) }); c.grains(0.4, 0.2, { rate: 260, band: [500, 2600], amp: 0.2 }); }, { variants: 2 });
def('windup', 0.42, -20, (c) => { c.noise(0, 0.36, { band: (t) => [260 + 900 * t, 700 + 3600 * t], amp: (t) => 0.42 * smooth(t / 0.3) * (t > 0.32 ? Math.max(0, 1 - (t - 0.32) / 0.04) : 1) }); c.grains(0, 0.34, { rate: (t) => 120 + 700 * t, band: [1800, 6500], decay: [0.0006, 0.002], amp: (t) => 0.2 + 0.9 * t }); c.modal(0.004, metal(c.rand, 1150, 4, 0.12), { gain: 0.24, contact: 0.0003 }); }, { variants: 2 });
// Hands: a body met hard, wood on wood, a capsule that lets go of its smoke, and something wet.
def('whack', 0.4, -18, (c) => { c.thump(0, 190, 62, 0.16, 1.1); c.noise(0, 0.09, { band: [240, 2600], amp: hit(0.0015, 0.05, 0.7) }); c.modal(0.001, [[310, 0.5, 0.07], [720, 0.3, 0.04]], { gain: 0.5, contact: 0.0008, noise: 0.3 }); c.grains(0.03, 0.2, { rate: 420, band: [700, 3600], amp: (t) => 0.3 * (1 - t / 0.2) }); }, { variants: 3 });
def('clack', 0.35, -18, (c) => { const f = c.rand.range(820, 960); c.modal(0, [[f, 0.7, 0.1], [f * 1.62, 0.5, 0.07], [f * 2.7, 0.35, 0.045], [230, 0.5, 0.06]], { gain: 1, contact: 0.0003, noise: 0.35 }); c.modal(0.035, [[f * 0.93, 0.3, 0.07]], { gain: 0.4, contact: 0.0004 }); c.thump(0, 170, 90, 0.08, 0.5); }, { variants: 3 });
def('hiss', 1.5, -21, (c) => { c.thump(0, 240, 80, 0.1, 0.8); c.noise(0.01, 1.4, { band: (t) => [500 + 900 * Math.exp(-t * 3), 3200 + 5200 * Math.exp(-t * 2.2)], amp: hit(0.02, 1.1, 0.6) }); });
def('splat', 0.5, -19, (c) => { c.thump(0, 130, 58, 0.12, 0.9); c.noise(0, 0.12, { band: (t) => [180, 700 + 2600 * Math.exp(-t * 26)], amp: hit(0.002, 0.09, 0.8) }); c.grains(0.04, 0.34, { rate: (t) => 130 * (1 - t / 0.36), band: [500, 1900], decay: [0.004, 0.012], amp: 0.6 }); }, { variants: 2 });
def('strike', 0.3, -19, (c) => { c.noise(0, 0.2, { band: (t) => [900 + 2600 * Math.exp(-t * 14), 6500], amp: hit(0.012, 0.14, 0.6) }); }, { variants: 2 });
def('hit', 0.5, -15, (c) => { c.thump(0.002, 180, 48, 0.34, 1.2); c.noise(0.002, 0.08, { band: [300, 3400], amp: hit(0.0008, 0.06, 0.7) }); c.modal(0.002, [[210, 0.4, 0.06], [470, 0.3, 0.05]], { contact: 0.0009, noise: 0.4 }); c.drive(2); }, { variants: 3 });
def('cuffs', 0.85, -18, (c) => { const r = c.rand; for (const s of [0.004, 0.38]) { for (let i = 0; i < 9; i++) click(c, s + i * 0.017, 1900 + i * 70, 0.3); c.modal(s + 0.165, metal(r, 870, 6, 0.18), { gain: 0.5, contact: 0.0002, noise: 0.2 }); c.thump(s + 0.165, 160, 90, 0.08, 0.3); } });
def('shutter', 1.5, -16, (c) => { const r = c.rand; c.grains(0, 1, { rate: 75, band: [240, 1500], decay: [0.006, 0.02], amp: (t) => 0.3 + 0.3 * t }); c.noise(0, 1.02, { band: [90, 800], amp: swell(0.2, 0.7, 0.12, 0.3) }); c.thump(1, 120, 40, 0.5, 1.2); c.modal(1, metal(r, 96, 9, 0.7, 0.8), { gain: 0.6, contact: 0.0009, noise: 0.4 }); c.drive(1.6); });
def('pulse', 1.5, -16, (c) => { c.thump(0.004, 210, 34, 0.9, 1.2); c.tone(0, 0.5, { type: 'saw', freq: (t) => 90 + 1500 * Math.exp(-t * 11), lp: (t) => 300 + 3600 * Math.exp(-t * 9), q: 2, amp: hit(0.003, 0.5, 0.3), voices: 2, detune: 20, width: 0.7 }); c.noise(0, 0.9, { band: (t) => [160, 300 + 6500 * Math.exp(-t * 6)], amp: hit(0.004, 0.8, 0.5) }); c.grains(0.06, 1.2, { rate: (t) => 240 * Math.exp(-t * 3), band: [1600, 7600], decay: [0.0005, 0.003], amp: 0.5, spread: 0.9 }); c.drive(1.4); }, { stereo: true });
def('spark', 0.5, -22, (c) => { c.grains(0, 0.42, { rate: (t) => 420 * Math.exp(-t * 7), band: [1800, 8500], decay: [0.0004, 0.002], amp: 0.8 }); c.tone(0, 0.24, { type: 'saw', freq: 100, lp: 3200, amp: (t) => 0.2 * Math.exp(-14 * t) * (Math.sin(t * 190) > 0 ? 1 : 0.1) }); }, { variants: 3 });
def('servo', 0.55, -26, (c) => { const f = c.rand.range(190, 240); c.tone(0, 0.45, { type: 'saw', freq: (t) => f * (1 + 0.7 * smooth(t / 0.1) - 0.5 * smooth((t - 0.3) / 0.1)), lp: 1500, q: 1.6, amp: swell(0.05, 0.25, 0.12, 0.2), fm: 0 }); c.noise(0, 0.45, { band: [900, 2600], amp: swell(0.05, 0.25, 0.12, 0.05) }); click(c, 0.44, 1500, 0.2); }, { variants: 3 });
def('bark', 0.42, -15, (c) => { const r = c.rand, f = r.range(225, 290), d = r.range(0.17, 0.23), pitch = (t) => f * (0.8 + 0.75 * Math.sin(Math.min(1, t / d) * 2.7)); c.tone(0, d + 0.05, { type: 'saw', freq: (t) => pitch(t) * (1 + 0.03 * Math.sin(t * 430)), lp: (t) => 700 + 2300 * Math.sin(Math.min(1, t / d) * 3), q: 1.6, amp: swell(0.014, d * 0.35, d * 0.65, 0.7), voices: 2, detune: 30 }); c.noise(0, d + 0.04, { band: [500, 2900], amp: swell(0.01, d * 0.2, d * 0.7, 0.28) }); c.bell(900, 7, 2).bell(1900, 5, 2.4); c.drive(1.8); }, { variants: 5 });
def('collar', 0.18, -31, (c) => jingle(c, 0.003, 0.05, 50, 0.4), { variants: 4 });

export const FOLEY = R;
