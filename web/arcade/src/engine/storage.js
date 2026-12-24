// Per-visitor preferences and personal bests in localStorage.
// Every access is guarded so embeds, private browsing and headless tests work.

const KEY = 'ghostline.studio.v2';
const RANK_ORDER = 'SABCD';

const DEFAULTS = {
  settings: {
    sound: true,
    sfx: 0.65,
    music: 0.25,
    shake: true,
    reducedMotion: false,
    vision: true,
    agentSightOnly: false,
    ghost: false,
    crt: false,
  },
  best: {},
  runs: 0,
  guidanceSeen: false,
};

function load() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function read(parsed) {
  if (!parsed || typeof parsed !== 'object') return structuredClone(DEFAULTS);
  return {
    settings: { ...DEFAULTS.settings, ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}) },
    best: parsed.best && typeof parsed.best === 'object' ? parsed.best : {},
    runs: Number(parsed.runs) || 0,
    guidanceSeen: parsed.guidanceSeen === true,
  };
}

export class Store {
  constructor() {
    const saved = load();
    this.data = read(saved);
    const media = globalThis.matchMedia ? globalThis.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (media && media.matches && !(saved?.settings && 'reducedMotion' in saved.settings)) this.data.settings.reducedMotion = true;
  }

  get settings() {
    return this.data.settings;
  }

  get guidanceSeen() {
    return this.data.guidanceSeen;
  }

  rememberGuidance() {
    this.data.guidanceSeen = true;
    this.save();
  }

  set(key, value) {
    this.data.settings[key] = value;
    this.save();
  }

  // A personal best, or null when none is stored or the entry is unreadable.
  best(mapKey) {
    const entry = this.data.best[mapKey];
    if (!entry || !Number.isFinite(entry.seconds)) return null;
    return RANK_ORDER.includes(entry.rank) && entry.rank.length === 1 ? entry : { ...entry, rank: null };
  }

  // Layout revisions and custom heists get independent keys. Old records stay readable.
  recordRun(mapKey, result, rank) {
    this.data.runs += 1;
    const previous = this.best(mapKey);
    const outcome = { time: false, rank: false, first: !previous };
    if (result.success) {
      outcome.time = !previous || result.durationSeconds < previous.seconds;
      outcome.rank = !previous || !previous.rank || RANK_ORDER.indexOf(rank) < RANK_ORDER.indexOf(previous.rank);
      this.data.best[mapKey] = {
        seconds: outcome.time ? result.durationSeconds : previous.seconds,
        score: Math.max(Number(previous && previous.score) || 0, Number(result.score) || 0),
        rank: outcome.rank ? rank : previous.rank,
      };
    }
    this.save();
    return outcome;
  }

  save() {
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(this.data));
    } catch (error) {
      // Storage may be unavailable in restricted contexts.
    }
  }
}
