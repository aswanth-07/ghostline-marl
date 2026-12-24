// Clips by name: "group/thing[@key]" and a variant number. Runs in a worker in
// the browser and directly in Node; same name and number, same samples.
import { Clip, hash, random } from './dsp.js';
import { BEDS } from './beds.js';
import { FOLEY } from './foley.js';
import { INSTRUMENTS } from './instruments.js';
import { SIGNALS } from './signals.js';
import { VOICE } from './voice.js';

export const RECIPES = { ...FOLEY, ...SIGNALS, ...VOICE, ...BEDS, ...INSTRUMENTS };
export const recipe = (name) => RECIPES[name.split('@')[0]];
export const variantsOf = (name) => recipe(name)?.variants || 0;

export function renderClip(name, variant, sr) {
  const [base, key] = name.split('@'), r = RECIPES[base];
  if (!r) throw new Error(`no recipe ${base}`);
  const rate = r.half ? sr / 2 : sr; // dull or quiet things need no more
  const c = new Clip(rate, r.seconds, random(hash(`${base}#${variant}`)), Boolean(r.stereo));
  r.make(c, variant, key === undefined ? 45 : Number(key));
  c.trim(); c.fit(r.loud, r.peak || 0.85); c.seal(Math.min(0.06, r.seconds * 0.12));
  return { name, variant, sr: rate, L: c.L, R: c.R, loop: Boolean(c.looped) };
}
