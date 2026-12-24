// Preferences, bests and the last few results, kept in this browser only.
// Every access is guarded: private windows and embeds simply forget.
const KEY = 'ghostline.heist.v1';
const DEFAULTS = {
  difficulty: 3, sound: true, sfx: 0.8, music: 0.8, shake: true, reducedMotion: false, sneakToggle: false, trail: true, hints: {}, history: [], recent: [], best: {}, runs: 0,
};
const KEEP = 200;

export class Store {
  constructor(storage) {
    try { this.storage = storage === undefined ? globalThis.localStorage : storage; } catch { this.storage = null; }
    let saved = null;
    try { saved = JSON.parse(this.storage?.getItem(KEY) || 'null'); } catch { saved = null; }
    this.data = structuredClone(DEFAULTS);
    if (saved && typeof saved === 'object') for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k] && saved[k] !== null && Array.isArray(saved[k]) === Array.isArray(DEFAULTS[k])) this.data[k] = saved[k];
    if (!saved && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.data.reducedMotion = true;
  }
  get(key) { return this.data[key]; }
  set(key, value) { this.data[key] = value; this.save(); }
  seen(hint) { return Boolean(this.data.hints[hint]); }
  remember(hint) { this.data.hints[hint] = true; this.save(); }
  save() { try { this.storage?.setItem(KEY, JSON.stringify(this.data)); } catch { /* full or blocked */ } }
  best(code) { const b = this.data.best[code]; return b && Number.isFinite(b.score) ? b : null; }
  // Only a player's own runs count. Returns what this run beat.
  record(code, run) {
    const d = this.data, before = this.best(code), beat = { score: false, time: false, first: false };
    d.runs += 1;
    d.history = [...d.history, { d: run.difficulty, won: run.won, spotted: run.spotted }].slice(-12);
    if (run.won) {
      beat.first = !before; beat.score = !before || run.score > before.score; beat.time = !before || run.time < before.time;
      delete d.best[code];
      d.best[code] = { score: Math.max(run.score, before?.score ?? 0), time: Math.min(run.time, before?.time ?? Infinity) };
      const codes = Object.keys(d.best);
      if (codes.length > KEEP) delete d.best[codes[0]];
    }
    this.save();
    return beat;
  }
}
