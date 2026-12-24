// Ghostline interface shell: title menu, sector select, mission briefing,
// in-game HUD (objective, alarm, clock, abilities, radio captions, minimap),
// pause menu, debrief, settings, research studio and the docked Neural
// Policy Inspector. Every menu is reachable by mouse, keyboard and touch.

import { createMission } from './tactical.js';
import { roomAnchors } from './facilities.js';
import { TIERS, TILE_DOOR, TILE_WALL } from '../core/config.js';
import { THEMES } from '../engine/palette.js';
import { moveFromVector } from '../engine/input.js';
import { WorldRenderer } from './world.js';
import { MAPS, randomMap } from './maps.js';
import { campaign, HEIST_LAYOUT, missionGoal, SHOWCASE_ID, aiRecord, bestKey, parSeconds, playHint, threatIntel } from './experience.js';
import { ALARM_NAMES } from './security.js';
import { sprites } from './sprites.js';

const MOVE_TAG = ['HOLD', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const NAV = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

const REPO = 'https://github.com/aswanth-07/ghostline';
const SITE = 'https://ghostline-rho.vercel.app/';
const RATES = [99.8, 100.0, 96.4, 98.0, 99.0, 89.6];
const LO_CI = [98.9, 99.2, 94.4, 96.4, 97.7, 86.6];
const HI_CI = [100.0, 100.0, 97.7, 98.9, 99.6, 92.0];
const MEDIANS = [13.0, 12.7, 21.9, 23.2, 27.9, 31.1];

const ICONS = {
  play: '<path d="M5 3.5l8 4.5-8 4.5z" fill="currentColor"/>',
  back: '<path d="M10.5 3.5L6 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  next: '<path d="M5.5 3.5L10 8l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  sound: '<path d="M3 6.2h2.6L9 3.5v9L5.6 9.8H3zM11.5 5.6a3.5 3.5 0 010 4.8M13.5 3.8a6 6 0 010 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  mute: '<path d="M3 6.2h2.6L9 3.5v9L5.6 9.8H3zM11.5 6l3 4M14.5 6l-3 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  eye: '<path d="M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="1.9" fill="currentColor"/>',
  grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="9" y="9" width="4.5" height="4.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  cpu: '<rect x="4.5" y="4.5" width="7" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6.5 2v2.5M9.5 2v2.5M6.5 11.5V14M9.5 11.5V14M2 6.5h2.5M2 9.5h2.5M11.5 6.5H14M11.5 9.5H14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  ghost: '<path d="M8 2.5a4.2 4.2 0 00-4.2 4.2v6.3l1.7-1.2 1.2 1.2 1.3-1.2 1.3 1.2 1.2-1.2 1.7 1.2V6.7A4.2 4.2 0 008 2.5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6.6" cy="6.8" r="0.8" fill="currentColor"/><circle cx="9.4" cy="6.8" r="0.8" fill="currentColor"/>',
  radar: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.5"/><circle cx="8" cy="8" r="2.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 8l3.8-3.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  gear: '<circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M3.9 3.9l1.1 1.1M11 11l1.1 1.1M12.1 3.9L11 5M5 11l-1.1 1.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  link: '<path d="M6.5 9.5l3-3M7.5 4.8l1.2-1.2a2.6 2.6 0 013.7 3.7l-1.2 1.2M8.5 11.2l-1.2 1.2a2.6 2.6 0 01-3.7-3.7l1.2-1.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  restart: '<path d="M3.5 8a4.5 4.5 0 118.2 2.6M3.5 4.5V8H7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  hand: '<path d="M6.5 8.5V3.5a1 1 0 012 0V7M8.5 6.8V4.2a1 1 0 012 0V7.5M10.5 7.2V5.4a1 1 0 012 0V10a3.8 3.8 0 01-3.8 3.8H7.2a3.2 3.2 0 01-2.6-1.4L3 10.1a1 1 0 011.5-1.3l2 1.7z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  dash: '<path d="M9 2L4.2 8.6H8L7 14l4.8-6.6H8z" fill="currentColor"/>',
  pulse: '<circle cx="8" cy="8" r="2" fill="currentColor"/><circle cx="8" cy="8" r="4.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2 2"/>',
  expand: '<path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  map: '<path d="M2 3.5l4-1.2 4 1.4 4-1.2v10l-4 1.2-4-1.4-4 1.2zM6 2.3v10M10 3.7v10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  guard: '<circle cx="8" cy="4.6" r="2.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.5 13.5a4.5 4.5 0 019 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  camera: '<path d="M2.5 5.5l8-2.5 1.2 3.6-8 2.5zM6.5 8.4l.8 2.6H3M11.7 5.4l2-1v4l-2-.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',
  drone: '<circle cx="8" cy="8" r="1.8" fill="currentColor"/><path d="M6.6 6.6L4.6 4.6M9.4 6.6l2-2M6.6 9.4l-2 2M9.4 9.4l2 2" stroke="currentColor" stroke-width="1.3"/><circle cx="3.8" cy="3.8" r="1.6" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="12.2" cy="3.8" r="1.6" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="3.8" cy="12.2" r="1.6" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="12.2" cy="12.2" r="1.6" fill="none" stroke="currentColor" stroke-width="1.1"/>',
  home: '<path d="M2.8 7.6L8 3l5.2 4.6M4.4 6.4V13h7.2V6.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  keys: '<rect x="1.8" y="4" width="12.4" height="8" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.5 6.6h.1M7 6.6h.1M9.5 6.6h.1M12 6.6h-.6M5.5 9.4h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  research: '<path d="M3 13V8M6.5 13V4.5M10 13V7M13.5 13V2.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
};

const BRAND = '<svg class="logo-mark" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="12" r="3.5" fill="none" stroke="#78B7D8" stroke-width="1.5"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4" stroke="currentColor" stroke-width="1.2" opacity="0.55"/></svg>';

function icon(name) {
  return `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>`;
}

function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function mapTitle(map) {
  return map.id === 'random' ? 'Custom Facility' : (THEMES[map.theme]?.name || map.id);
}

function clock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function btn(action, label, glyph = null, cls = '', extra = '') {
  const aria = extra.includes('aria-label=') ? '' : `aria-label="${escape(label)}"`;
  return `<button type="button" data-action="${action}" class="btn ${cls}" ${aria} ${extra}>${glyph ? icon(glyph) : ''}<span>${label}</span></button>`;
}

function menuItem(action, label, detail, glyph, cls = '', extra = '') {
  return `<button type="button" class="menu-item ${cls}" data-action="${action}" ${extra}><span class="mi-glyph">${icon(glyph)}</span><span class="mi-text"><strong>${label}</strong>${detail ? `<small>${detail}</small>` : ''}</span><span class="mi-go">${icon('next')}</span></button>`;
}

function pips(count, on) {
  let out = '';
  for (let i = 0; i < count; i++) out += i < on ? '<i class="on"></i>' : '<i></i>';
  return out;
}

function keyRows(rows) {
  return `<dl class="key-rows">${rows.map(([k, v]) => `<dt><kbd>${k}</kbd></dt><dd>${v}</dd>`).join('')}</dl>`;
}

// Uppercase brief lines read as sentences: capital after each full stop.
const sentenceCase = (text) => text.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, lead, ch) => lead + ch.toUpperCase());

function threatList(t) {
  return `<li>${icon('guard')}<b>${t.guards}</b> guard${t.guards === 1 ? '' : 's'}</li><li>${icon('camera')}<b>${t.cameras}</b> camera${t.cameras === 1 ? '' : 's'}</li><li>${icon('drone')}${t.drones ? `Drone at <b>${t.droneTrace}%</b> trace` : 'No drone'}</li>`;
}

// Read the security monitor, or derive a coarse phase from the simulation
// with the same definitions when a session predates it.
const FALLBACK = { phase: 0, pursuers: 0, searchers: 0, cameraLocks: 0 };
function securityOf(session) {
  const status = session.security?.status;
  if (status) return status;
  const sim = session.sim;
  let pursuers = 0;
  let searchers = 0;
  let aware = false;
  for (const g of sim.level.guards) {
    if (g.mode === 4) pursuers += 1;
    else if (g.mode >= 1 && g.mode <= 3) searchers += 1;
  }
  let locks = 0;
  for (const c of sim.level.cameras) {
    if (c.disabledFor > 0) continue;
    if (c.detected) locks += 1;
    else if (c.awareness > 0.05) aware = true;
  }
  FALLBACK.pursuers = pursuers;
  FALLBACK.searchers = searchers;
  FALLBACK.cameraLocks = locks;
  FALLBACK.phase = sim.lockdown || sim.trace >= 100 ? 3 : pursuers || locks ? 2 : searchers || aware ? 1 : 0;
  return FALLBACK;
}

// 0 collecting keys, 1 vault open, 2 escaping.
const heistStage = (h) => (h.escapeTick !== null ? 2 : h.alarmTick !== null ? 1 : 0);

const REPLAY = {
  hack_complete: 'Key linked', vault_open: 'Alarm', escape: 'Vault secured', detected: 'Seen', damage: 'Hit', pulse: 'Pulse', drone_deployed: 'Drone launched',
};

export class ArcadeShell {
  constructor(app) {
    this.plans = {};
    this.app = app;
    this.root = document.getElementById('interface');
    this.panel = null;
    this.inspection = false;
    this.touch = { move: 0, dash: false, pulse: false };
    this.previews = new Map();
    this.elapsed = 0;
    this.returnFocus = null;
    this.stickPointer = null;
    this.hintsHidden = false;
    this.playTactical = true;
    this.menuIndex = 0;
    this.resetHud();

    this.root.addEventListener('click', (event) => {
      const chBtn = event.target.closest('[data-tensor-ch]');
      if (chBtn) {
        this.app.inspector.setChannel(chBtn.dataset.tensorCh);
        return;
      }
      const control = event.target.closest('[data-action]');
      if (!control || control.disabled) return;
      const action = control.dataset.action;
      this.app.audio.unlock();
      this.sound(action === 'close-panel' || action === 'resume' || action === 'brief-go' ? 'ui_close'
        : ['sectors', 'settings', 'help', 'research', 'pause', 'toggle-map', 'inspect'].includes(action) ? 'ui_open' : 'ui_select');
      this.act(action, control);
    });
    this.root.addEventListener('input', (event) => this.setting(event.target));
    this.root.addEventListener('change', (event) => this.setting(event.target));
    this.root.addEventListener('pointerdown', (event) => this.pointer(event, 'down'));
    this.root.addEventListener('pointermove', (event) => this.pointer(event, 'move'));
    this.root.addEventListener('pointerup', (event) => this.pointer(event, 'up'));
    this.root.addEventListener('pointercancel', (event) => this.pointer(event, 'up'));
    this.root.addEventListener('pointerover', (event) => {
      const item = event.target.closest('.menu-item');
      if (item && event.pointerType === 'mouse' && document.activeElement !== item && !item.closest('[inert]')) {
        item.focus({ preventScroll: true });
        this.sound('ui_move');
      }
    });
    this.root.addEventListener('focusin', (event) => {
      const item = event.target.closest?.('.menu-item');
      if (!item) return;
      for (const other of item.parentElement.children) other.classList.toggle('sel', other === item);
      const index = [...this.root.querySelectorAll('.title-menu .menu-item')].indexOf(item);
      if (index >= 0) this.menuIndex = index;
    });
    window.addEventListener('blur', () => this.clearTouch());
    window.addEventListener('resize', () => { this.clearTouch(); this.syncLayout(); });
    document.addEventListener('keydown', (event) => this.keyboard(event));
    sprites.onLoad(() => {
      if (this.panel?.type === 'sectors') {
        this.previews.clear();
        this.paintPreviews();
      }
    });
  }

  get game() { return this.app.sceneName === 'game' ? this.app.scene : null; }
  get phone() { return window.innerWidth < 1080 || window.innerHeight < 500; }
  get blocking() { return Boolean(this.panel || this.game?.briefing || (this.inspection && this.phone)); }

  sound(name, value = 0) {
    this.app.audio.play(name, value);
  }

  resetHud() {
    this.hudPhase = 0;
    this.peakPhase = 0;
    this.bannerLeft = 0;
    this.lastBanner = '';
    this.lastBannerAt = -99;
  }

  render() {
    const app = this.app;
    const game = this.game;
    document.body.classList.toggle('in-game', Boolean(game));
    document.body.classList.toggle('in-title', !game);
    document.body.classList.toggle('has-panel', Boolean(this.panel));
    document.body.classList.toggle('inspecting', this.inspection);
    document.body.classList.toggle('touch-input', app.input.touchMode);

    this.root.innerHTML = `${game ? this.gameMarkup() : this.titleMarkup()}${game?.briefing ? this.briefingMarkup() : ''}${this.panel ? this.panelMarkup() : ''}${game ? this.inspectionMarkup() : ''}<div class="toast" id="toast" role="status" hidden></div>`;

    if (game) {
      const human = game.session.controller === 'human';
      document.body.classList.toggle('human-playing', human);
      const touchEl = this.root.querySelector('.touch-controls');
      if (touchEl) touchEl.hidden = !human;
    }

    if (this.panel?.type === 'sectors') this.paintPreviews();
    if (this.panel?.type === 'results') this.paintRoute();
    if (this.panel?.type === 'map') this.paintFullMap();
    this.syncLayout();
    this.cue = null;
    this.mapSim = null;
    this.heistStage = undefined;
    this.refreshGame();
    this.refreshControls();
    this.refreshAgent();

    const layer = this.layer();
    if (layer) {
      const target = layer.querySelector('[data-focus]') || layer.querySelector('button');
      if (target?.classList.contains('menu-item')) target.classList.add('sel');
      target?.focus({ preventScroll: true });
    } else if (!game) {
      const item = this.root.querySelectorAll('.title-menu .menu-item')[this.menuIndex];
      item?.classList.add('sel');
      item?.focus({ preventScroll: true });
    }
  }

  // The top-most modal layer, if any: panel, then briefing, then the phone inspector.
  layer() {
    return this.root.querySelector('.sheet')
      || this.root.querySelector('.briefing')
      || (this.inspection && this.phone ? this.root.querySelector('.inspection') : null);
  }

  // ----------------------------------------------------------------- title
  titleMarkup() {
    const tac = this.playTactical;
    const watchMap = MAPS.find((m) => m.id === SHOWCASE_ID);
    const progress = campaign(this.app.store, MAPS);
    const playMap = tac ? progress.next : MAPS[4];
    const playLabel = tac && progress.cleared > 0 && progress.cleared < MAPS.length ? 'Continue' : 'Play';
    const brief = (map) => {
      const t = threatIntel(map.tier, tac);
      return `${mapTitle(map)} L${map.tier}: ${plural(t.guards, 'guard')}, ${plural(t.cameras, 'camera')}${t.drones ? `, drone at ${t.droneTrace}% trace` : ''}`;
    };
    const live = THEMES[watchMap.theme] || {};
    return `<main class="title-view"><div class="title-scrim" aria-hidden="true"></div><div class="title-live-chip"><span class="live-dot"></span><span>LIVE · ${escape(live.code || 'SEC-06')} ${escape(mapTitle(watchMap).toUpperCase())}</span></div><section class="title-hero" aria-labelledby="title-heading"><div class="logo">${BRAND}<div><h1 id="title-heading" class="logo-word">GHOSTLINE</h1><span class="logo-tag">Procedural stealth RL benchmark</span></div></div><p class="title-line">Plan the heist. <span>Survive the escape.</span></p><p class="title-copy">${tac ? 'Steal the access keys in any order. The last key opens the vault and sounds the alarm. Take the data and get out.' : 'Steal the data quota and reach extraction in the published benchmark.'} Watch the neural policy try the same mission, inspect its decisions or race its ghost.</p><nav class="title-menu" aria-label="Main menu" data-wrap>${menuItem('watch', 'Watch AI', `The policy infiltrates ${escape(mapTitle(watchMap))}`, 'play', 'primary')}${menuItem('play', playLabel, `${escape(mapTitle(playMap))}${tac ? ` · ${progress.cleared}/6 cleared` : ''}`, 'hand')}${menuItem('sectors', 'Sectors', `${MAPS.length} facilities and a seed generator`, 'grid')}${menuItem('settings', 'Settings', 'Sound, motion and display', 'gear')}${menuItem('research', 'Research', 'Architecture and held-out evaluation', 'research')}</nav><p class="title-hint"><span class="hint-mode">${tac ? 'Tactical' : 'v1 Benchmark'}</span> Watch AI · ${escape(brief(watchMap))}. Play · ${escape(brief(playMap))}.</p></section><footer class="title-footer"><dl class="title-facts"><div><dt>FP32 parameters</dt><dd>1.45M</dd></div><div><dt>3,000 held-out</dt><dd>89.6–100%</dd></div><div><dt>ONNX parity</dt><dd>6,256 / 6,256</dd></div><div><dt>Zero cloud API</dt><dd>Local worker</dd></div></dl><div class="footer-links"><a class="btn btn-link" href="${REPO}" target="_blank" rel="noopener">${icon('link')}<span>Source &amp; Evidence</span></a><a class="btn btn-link" href="LICENSE.txt" target="_blank" rel="noopener"><span>MIT License</span></a><span class="author-credit">A. Aswanth Raj</span></div></footer></main>`;
  }

  // ----------------------------------------------------------------- game HUD
  gameMarkup() {
    const scene = this.game;
    const session = scene.session;
    const sim = session.sim;
    const level = sim.level;
    const watching = session.controller === 'agent';
    const theme = THEMES[scene.map.theme] || {};
    const s = this.app.store.settings;
    const drone = level.responseDrones && level.droneTraceThreshold <= 100 ? Math.round(level.droneTraceThreshold) : 0;
    const charges = Math.max(level.pulseCharges, sim.pulseCharges);
    const middleGroup = watching
      ? `${btn('toggle-vision', 'LiDAR', 'radar', `btn-dock ${s.vision ? 'active' : ''}`, 'id="btn-lidar" data-kbd="V"')}${btn('toggle-sight', 'Sight', 'eye', `btn-dock dock-hide-sm ${s.agentSightOnly ? 'active' : ''}`, 'id="btn-sight" data-kbd="O"')}${btn('toggle-map', 'Map', 'map', 'btn-dock', 'data-kbd="Tab"')}`
      : `${btn('toggle-map', 'Map', 'map', 'btn-dock', 'data-kbd="Tab"')}${btn('toggle-ghost', 'Ghost', 'ghost', `btn-dock dock-hide-sm ${s.ghost ? 'active' : ''}`, 'id="btn-ghost" data-kbd="G"')}`;
    return `<main class="mission-view" aria-label="Active mission" data-watch="${watching}"><header class="hud-top"><section class="hud-card hud-objective" id="hud-objective" aria-label="Objective"><div class="hud-kicker"><span class="hud-code">${escape(theme.code || 'SEC')}</span><span class="sector-name">${escape(mapTitle(scene.map))} · L${scene.map.tier}</span><span class="mode-tag" id="mode-tag"></span><span class="seg-pips integrity mini" aria-hidden="true">${pips(Math.max(3, sim.integrity), sim.integrity)}</span></div><div class="obj-line"><span class="obj-label" id="obj-label">Steal data</span><strong class="obj-count" id="quota-count">0/0</strong></div><div class="term-pips" id="term-pips" aria-hidden="true">${level.heist ? `${'<i></i>'.repeat(level.heist.keys.length)}<i class="vault"></i>` : '<i></i>'.repeat(level.terminals.length)}</div>${level.heist ? '<div class="heist-status" id="heist-status" hidden></div>' : ''}</section><section class="hud-card hud-alarm" id="hud-alarm" data-phase="0" aria-label="Alarm status"><div class="alarm-row"><span class="alarm-dot"></span><strong class="alarm-phase" id="alarm-phase">CALM</strong><span class="alarm-pursuit" id="alarm-pursuit"></span><span class="alarm-trace"><small>TRACE</small><b id="trace">0%</b></span></div><div class="trace-bar"><i id="trace-fill"></i>${drone ? `<b class="trace-mark" style="left:${drone}%" title="Response drone at ${drone}% trace"></b>` : ''}</div></section><section class="hud-card hud-clock"><div class="clock-box" id="clock-box"><small>TIME</small><strong id="clock">0:00</strong></div><div class="hud-sys">${btn('sound', s.sound ? 'Mute' : 'Unmute', s.sound ? 'sound' : 'mute', 'btn-icon', 'id="sound-button"')}${btn('pause', 'Pause', 'pause', 'btn-icon')}${btn('fullscreen', 'Fullscreen', 'expand', 'btn-icon fullscreen-button')}</div></section></header><div class="phase-banner" id="phase-banner" aria-hidden="true"><span id="phase-banner-text"></span></div><div class="hud-feed"><aside class="play-hint" id="play-hint" hidden><span id="hint-text"></span>${btn('dismiss-hints', 'Hide', 'close', 'btn-xs')}</aside><p class="radio" id="radio" data-tone="data"><span class="radio-tag">${watching ? 'FEED' : 'HQ'}</span><span id="cue"></span></p></div><div class="hud-bottom"><button type="button" class="minimap-card" data-action="toggle-map" aria-label="Open full facility blueprint map"><span class="minimap-head"><span>FACILITY</span><kbd class="map-kbd">TAB</kbd><span id="elapsed-clock">T+0.0s</span></span><canvas id="facility-map" width="448" height="264" aria-hidden="true"></canvas><span class="minimap-legend"><span><i class="lg-term"></i>${level.heist ? 'Key' : 'Data'}</span><span><i class="lg-exit"></i>Exit</span><span><i class="lg-guard"></i>Guard</span><span><i class="lg-you"></i>${watching ? 'Runner' : 'You'}</span></span></button><div class="hud-stack"><div class="ai-live-strip" id="ai-live-strip" ${watching ? '' : 'hidden'}><span class="ai-phase" id="ai-phase">ACQUIRE</span><span id="ai-action-chip" class="mono-label">SYNCING POLICY…</span><span class="ai-sep">·</span><span id="ai-val-chip" class="mono-dim">V(s) —</span><span class="ai-sep">·</span><span id="ai-threat-chip" class="mono-dim">CLEAR</span></div><div class="hud-card hud-abilities" id="hud-abilities"><div class="vital"><small>INTEGRITY</small><span class="seg-pips integrity" id="integrity-pips">${pips(Math.max(3, sim.integrity), sim.integrity)}</span></div><div class="ability" id="ab-dash">${icon('dash')}<span class="ab-body"><small><span id="dash-label">DASH</span><kbd class="k">Shift</kbd></small><span class="meter"><i id="dash-fill"></i></span></span></div><div class="ability" id="ab-pulse">${icon('pulse')}<span class="ab-body"><small>PULSE<kbd class="k">Space</kbd></small><span class="charges" id="pulse-pips">${pips(charges, sim.pulseCharges)}${charges ? '' : '<em>None</em>'}</span></span></div></div><nav class="dock-pill" aria-label="Mission controls"><div class="dock-group">${btn('prev', 'Previous', 'back', 'btn-icon-sm dock-hide-sm', 'aria-label="Previous sector"')}${btn('sectors', 'Sectors', 'grid', 'btn-dock')}${btn('next', 'Next', 'next', 'btn-icon-sm dock-hide-sm', 'aria-label="Next sector"')}</div><span class="dock-sep dock-hide-sm"></span><div class="dock-group">${middleGroup}</div><span class="dock-sep dock-hide-sm"></span><div class="dock-group">${watching ? btn('speed', `${session.speed}×`, null, 'btn-dock mono-btn dock-hide-sm', 'id="speed-button" aria-label="Playback speed"') : btn('restart', 'Restart', 'restart', 'btn-dock dock-hide-sm', 'data-kbd="R"')}${btn('inspect', 'Inspector', 'cpu', `btn-dock ${this.inspection ? 'active' : ''}`, `id="btn-inspector" aria-expanded="${this.inspection}" aria-controls="ai-inspection" data-kbd="I"`)}${btn('take', watching ? 'Take Control' : 'Let AI Play', watching ? 'hand' : 'cpu', 'btn-dock-primary', 'id="take-button" data-kbd="T"')}</div></nav></div></div><div class="touch-controls" aria-label="Touch controls"><div class="movement-stick" data-touch="stick" role="group" aria-label="Movement stick"><span class="stick-ring"></span><span class="stick-knob"></span></div><div class="touch-actions"><button type="button" class="touch-action" data-touch="dash" aria-label="Hold to dash">${icon('dash')}<span id="touch-dash-label">Dash</span><span class="touch-meter"><i id="touch-dash"></i></span></button><button type="button" class="touch-action pulse-btn" data-touch="pulse" aria-label="Use disruption pulse">${icon('pulse')}<span>Pulse</span><small id="pulse-charge">0</small></button></div></div></main>`;
  }

  // ----------------------------------------------------------------- briefing
  briefingMarkup() {
    const scene = this.game;
    const sim = scene.session.sim;
    const level = sim.level;
    const watching = scene.session.controller === 'agent';
    const touch = this.app.input.touchMode;
    const theme = THEMES[scene.map.theme] || {};
    const terminals = level.terminals.length;
    const h = level.heist;
    const objective = h
      ? `<li>Stay in the rings to steal <b>${plural(terminals, 'key')}</b>${terminals > 1 ? ' in any order' : ''}.</li><li>The last key sounds the alarm. Download the <b>central vault</b>.</li><li>Escape to the <b>green pad</b> by ${clock(level.missionSeconds)}.</li>`
      : `<li>Steal <b>${level.quota} data</b> from ${plural(terminals, 'terminal')}</li><li>Reach the <b>extraction</b> pad</li><li>Clock <b>${clock(level.missionSeconds)}</b> · Integrity <b>${sim.integrity}</b></li>`;
    const drones = level.responseDrones && level.droneTraceThreshold <= 100;
    const t = { guards: level.guards.length, cameras: level.cameras.length, drones, droneTrace: Math.round(level.droneTraceThreshold) };
    const controls = watching
      ? (touch ? [['Take Control', 'Play from this exact moment'], ['Inspector', 'Live network internals'], ['Map', 'Facility blueprint']]
        : [['T', 'Take control from the policy'], ['V', 'LiDAR sensor overlay'], ['I', 'Neural Policy Inspector'], ['X', 'Playback speed'], ['Esc', 'Pause']])
      : (touch ? [['Stick', 'Move'], ['Dash', 'Hold to sprint'], ['Pulse', 'Blind nearby cameras'], ['Map', 'Facility blueprint']]
        : [['WASD', 'Move (arrows work too)'], ['Shift', 'Dash draws guards'], ['Space', 'Pulse to break pursuit'], ['Tab', 'Facility map'], ['Esc', 'Pause']]);
    const hint = watching ? 'Policy engages in <b id="brief-count">3</b>' : touch ? 'Tap anywhere to begin' : 'Press any key to begin';
    return `<section class="briefing" data-action="brief-go" role="dialog" aria-modal="true" aria-labelledby="brief-title" style="--accent:${theme.accent || '#78B7D8'}"><div class="brief-card"><header class="brief-head"><span class="brief-kicker">Mission briefing · ${escape(theme.code || 'SEC')}</span><h2 id="brief-title">${escape(mapTitle(scene.map))}</h2><span class="brief-level">Level ${scene.map.tier} · ${escape(TIERS[scene.map.tier].name)} · ${scene.tactical ? 'Tactical layout' : 'v1 Benchmark contract'}${scene.map.id === 'random' ? ` · Seed #${scene.map.seed}` : ''}</span></header><div class="brief-grid"><section><h3>Objective</h3><ol class="brief-steps">${objective}</ol></section><section><h3>Threat intel</h3><ul class="threat-list">${threatList(t)}<li>${icon('pulse')}<b>${level.pulseCharges}</b> pulse charge${level.pulseCharges === 1 ? '' : 's'}</li></ul></section><section><h3>${watching ? 'Watching' : 'Controls'}</h3>${keyRows(controls)}</section></div>${h ? `<p class="heist-tip">${h.design.label ? `<b class="tone-violet">★ Starred key</b> ${h.design.detail} for 12 seconds. ` : '<b>Open the map</b> to read the patrol before you move. '}Reach the alarm unseen and backup waits six seconds.</p>` : ''}<footer class="brief-foot"><span class="brief-hint" id="brief-hint">${hint}</span>${btn('brief-go', watching ? 'Start now' : 'Begin mission', 'play', 'btn-primary', 'data-focus')}</footer></div></section>`;
  }

  // ----------------------------------------------------------------- ML sidebar
  inspectionMarkup() {
    const ch = this.app.inspector.channel;
    return `<aside class="inspection ${this.inspection ? 'open' : ''}" id="ai-inspection" ${this.inspection ? '' : 'hidden'} role="${this.phone ? 'dialog' : 'complementary'}" ${this.phone ? 'aria-modal="true"' : ''} aria-labelledby="inspection-title"><header class="ml-header"><div><h2 id="inspection-title">Neural Policy Inspector</h2><span class="ml-sub">CNN + Masked Attention + <span class="nw">GRU-384</span></span></div><div class="ml-header-right"><span class="ml-badge" id="ml-latency-badge">GRU-384</span>${btn('inspect', 'Close inspector', 'close', 'btn-icon-sm', 'aria-label="Close inspector"')}</div></header><div class="ml-body"><section class="ml-section"><div class="ml-sec-head"><span>01 / Local Tensor (15×15)</span><div class="ch-tabs" role="group" aria-label="Tensor channel"><button type="button" data-tensor-ch="all" class="ch-tab ${ch === 'all' ? 'active' : ''}">ALL</button><button type="button" data-tensor-ch="danger" class="ch-tab ${ch === 'danger' ? 'active' : ''}">DANGER</button><button type="button" data-tensor-ch="geom" class="ch-tab ${ch === 'geom' ? 'active' : ''}">GEOM</button><button type="button" data-tensor-ch="mem" class="ch-tab ${ch === 'mem' ? 'active' : ''}">MEM</button></div></div><div class="ml-card ml-tensor-grid"><canvas id="obs-canvas" class="ml-obs-canvas" data-w="116" data-h="116" aria-label="15 by 15 player-equivalent local occupancy tensor"></canvas><div class="ml-kv-list"><div class="ml-kv"><span>Action</span><strong id="ml-action">—</strong></div><div class="ml-kv"><span>Step</span><strong id="ml-decisions">#0</strong></div><div class="ml-kv"><span>Entropy</span><strong id="ml-entropy">—</strong></div><div class="ml-kv"><span>Params</span><strong>1.45M FP32</strong></div><div class="ml-mask-row"><span id="ml-mask-dash" class="mask-chip">DASH OK</span><span id="ml-mask-pulse" class="mask-chip">PULSE OK</span></div></div></div></section><section class="ml-section"><div class="ml-sec-head"><span>02 / Policy Distribution</span><strong>36 Discrete Actions</strong></div><div class="ml-card ml-compass-grid"><canvas id="compass-canvas" class="ml-compass-canvas" data-w="96" data-h="96" aria-label="Eight-direction action probability compass"></canvas><div class="ml-bars"><div class="ml-bar-row"><span>TOP-1</span><div class="ml-track"><div id="ml-bar-top" class="ml-fill"></div></div><span id="ml-pct-top">—</span></div><div class="ml-bar-row"><span>DASH</span><div class="ml-track"><div id="ml-bar-dash" class="ml-fill amber"></div></div><span id="ml-pct-dash">—</span></div><div class="ml-bar-row"><span>PULSE</span><div class="ml-track"><div id="ml-bar-pulse" class="ml-fill violet"></div></div><span id="ml-pct-pulse">—</span></div></div></div></section><section class="ml-section"><div class="ml-sec-head"><span>03 / Critic Value V(s)</span><div class="ml-val-readout"><strong id="ml-value-now">—</strong><span id="ml-value-delta" class="ml-delta"></span></div></div><div class="ml-card ml-canvas-card"><canvas id="val-canvas" class="ml-wide-canvas" data-w="286" data-h="68" aria-label="Critic value estimate over time"></canvas><div class="ml-legend"><span><i class="lg-dot amber"></i>Data linked</span><span><i class="lg-dot danger"></i>Detected</span><span><i class="lg-dot violet"></i>Pulse</span></div></div></section><section class="ml-section"><div class="ml-sec-head"><span>04 / Recurrent State (384-D)</span><strong id="ml-gru-norm">‖h‖ —</strong></div><div class="ml-card ml-canvas-card"><canvas id="gru-canvas" class="ml-wide-canvas" data-w="286" data-h="88" aria-label="384-unit GRU hidden activation matrix"></canvas><div class="ml-legend"><span><i class="lg-dot steel"></i>Positive</span><span><i class="lg-dot amber"></i>Negative</span><span class="ml-note">Measured activations</span></div></div></section><section class="ml-section"><div class="ml-sec-head"><span>05 / Entity Attention Slots</span><strong>Player-Equivalent</strong></div><div class="ml-card ml-slots" id="ml-entity-slots"><span class="ml-slot-empty">Scanning local percepts…</span></div></section></div><footer class="ml-footer"><p>GhostlineEnv-v1 · SHA-256 verified ONNX parity (6,256/6,256 decisions). No hidden coordinates.</p>${btn('research', 'Research & Benchmarks', 'link', 'btn-xs-wide')}</footer></aside>`;
  }

  // ----------------------------------------------------------------- modals
  panelMarkup() {
    const { type } = this.panel;
    const large = ['sectors', 'research', 'results', 'map'].includes(type);
    const contents = type === 'sectors' ? this.sectorMarkup()
      : type === 'research' ? this.researchMarkup()
      : type === 'settings' ? this.settingsMarkup()
      : type === 'results' ? this.resultsMarkup()
      : type === 'loading' ? this.loadingMarkup()
      : type === 'help' ? this.helpMarkup()
      : type === 'map' ? this.mapMarkup()
      : this.pauseMarkup();
    const debrief = this.game?.debrief;
    const code = this.game ? THEMES[this.game.map.theme]?.code || 'SEC' : '';
    const kickers = { results: `Mission debrief · ${code}`, pause: `${code} · ${this.game ? escape(mapTitle(this.game.map)) : ''}`, map: 'Facility blueprint', sectors: 'Sector select', research: 'Research', help: 'Field manual' };
    const headings = {
      sectors: 'Choose a facility',
      research: 'Architecture & Evaluation',
      settings: 'Settings',
      results: debrief?.success ? 'Extraction complete' : debrief?.failReason === 'contract_expired' ? 'Contract expired' : 'Runner down',
      loading: 'Loading the neural policy',
      help: 'Controls & mechanics',
      map: this.game ? escape(mapTitle(this.game.map)) : '',
      pause: 'Paused',
    };
    const wrap = ['pause', 'settings', 'help', 'loading'].includes(type) ? 'data-wrap' : '';
    const nonav = type === 'research' || type === 'map' ? 'data-nonav' : '';
    return `<div class="panel-backdrop"><section class="sheet sheet-${type} ${large ? 'sheet-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="panel-title" ${wrap} ${nonav}${type === 'results' ? ` data-success="${Boolean(debrief?.success)}"` : ''}><header class="sheet-header"><div><span class="sheet-kicker">${kickers[type] || 'Ghostline'}</span><h2 id="panel-title">${headings[type]}</h2></div>${type === 'loading' ? '' : btn('close-panel', 'Close', 'close', 'btn-icon', `aria-label="${type === 'pause' ? 'Resume' : 'Close panel'}" data-skipnav`)}</header><div class="sheet-content">${contents}</div></section></div>`;
  }

  mapMarkup() {
    const scene = this.game;
    const sim = scene.session.sim;
    const rem = sim.level.terminals.filter((t) => !t.completed).length;
    const modeNote = `${scene.tactical ? 'Tactical layout' : 'v1 Benchmark contract'} · ${plural(sim.level.guards.length, 'guard')} · ${plural(sim.level.cameras.length, 'camera')}`;
    return `<div class="bp-bar"><span class="mono-dim">${modeNote}</span><span class="mono-label">${scene.tactical ? missionGoal(sim) : sim.quotaMet ? 'QUOTA SECURED · PROCEED TO EXTRACTION' : `${sim.data}/${sim.level.quota} DATA · ${rem} NODE${rem === 1 ? '' : 'S'} LEFT`}</span></div><div class="bp-frame"><canvas id="full-blueprint" width="1180" height="690" aria-label="Full facility tactical blueprint map"></canvas></div><div class="bp-legend"><span><i class="lg-you"></i>Runner</span><span><i class="lg-term"></i>${scene.tactical ? 'Access key' : 'Data node (+N)'}</span><span><i class="lg-exit"></i>Extraction</span><span><i class="lg-guard"></i>Guard &amp; patrol</span><span><i class="lg-cam"></i>Camera</span>${scene.tactical ? `<span>▣ Vault</span><span class="tone-green">┅ Escape route</span>${sim.level.heist.design.label ? `<span class="tone-violet">★ ${sim.level.heist.design.detail} for 12s</span>` : ''}` : '<span><i class="lg-door"></i>Doorway</span>'}<span class="bp-tip"><kbd>Tab</kbd> or <kbd>Esc</kbd> to resume</span></div>`;
  }

  sectorMarkup() {
    const tac = this.playTactical;
    const mode = tac ? 'tactical' : 'v1';
    const store = this.app.store;
    const current = this.game?.map.id;
    const cards = MAPS.map((map) => {
      const theme = THEMES[map.theme] || {};
      const t = threatIntel(map.tier, tac);
      const rec = aiRecord(map, tac);
      const best = store.best(bestKey(map, tac));
      const line = tac ? map.tacticalBrief : map.brief;
      const pips = Array.from({ length: 6 }, (_, i) => `<i class="${i < map.tier ? 'on' : ''}"></i>`).join('');
      return `<article class="sector-card ${current === map.id ? 'current' : ''}" style="--accent:${theme.accent || '#78B7D8'}"><div class="sector-preview-wrap"><canvas data-preview="${map.id}" width="${tac ? 640 : 320}" height="${tac ? 352 : 176}" aria-hidden="true"></canvas><span class="sector-code">${escape(theme.code || '')}</span><span class="level-pips" role="img" aria-label="Level ${map.tier} of 6">${pips}</span>${current === map.id ? '<span class="sector-now">Current</span>' : ''}</div><div class="sector-body"><div class="sector-title-row"><h3>${escape(mapTitle(map))}</h3><span class="tier-tag">L${map.tier} · ${escape(TIERS[map.tier].name)}</span></div><ul class="threat-list threat-row" aria-label="Security">${threatList(t)}</ul>${line ? `<p class="sector-brief">${escape(sentenceCase(line))}</p>` : ''}<dl class="sector-records"><div><dt>AI record${rec && rec.layout !== mode ? ' · v1' : ''}</dt><dd>${rec ? `${rec.seconds.toFixed(1)}<small>s</small>` : '—'}</dd></div><div><dt>Your best</dt><dd>${best ? `<b class="rank-chip" data-rank="${best.rank || 'C'}">${best.rank || '–'}</b>${best.seconds.toFixed(1)}<small>s</small>` : '<span class="unset">Not cleared</span>'}</dd></div></dl><div class="sector-actions">${btn(`watch:${map.id}`, 'Watch AI', 'play', 'btn-sm-secondary', `aria-label="Watch AI on ${escape(mapTitle(map))}"`)}${btn(`play:${map.id}`, 'Play', 'hand', 'btn-sm-primary', `aria-label="Play ${escape(mapTitle(map))}" ${current === map.id || (!current && map.tier === 1) ? 'data-focus' : ''}`)}</div></div></article>`;
    }).join('');
    return `<div class="sector-top-row"><p class="lead">${tac ? '<strong>Tactical</strong> · Collect every key, breach the vault and escape. Choose any sector or generate a fresh layout.' : '<strong>v1 Benchmark:</strong> the published GhostlineEnv-v1 contract. Reproduces the recorded benchmark runs bit for bit.'}</p><div class="mode-switch" role="group" aria-label="Mission layout"><button type="button" data-action="layout-tactical" class="mode-pill ${tac ? 'active' : ''}" aria-pressed="${tac}">Tactical</button><button type="button" data-action="layout-v1" class="mode-pill ${!tac ? 'active' : ''}" aria-pressed="${!tac}">v1 Benchmark</button></div></div><div class="sector-grid">${cards}</div><section class="random-box"><div><h3>Procedural contract</h3><p>Try an unseen facility seed. The neural policy is not guaranteed to succeed on arbitrary seeds.</p></div><div class="random-controls"><label><span>Level</span><select id="random-level">${MAPS.map((m) => `<option value="${m.tier}" ${m.tier === 5 ? 'selected' : ''}>L${m.tier} · ${TIERS[m.tier].name}</option>`).join('')}</select></label><label><span>Seed (optional)</span><input id="random-seed" type="number" min="0" max="2147483647" placeholder="Random"></label><div class="random-btns">${btn('random-watch', 'Watch AI', 'play', 'btn-sm-secondary')}${btn('random-play', 'Play', 'hand', 'btn-sm-primary')}</div></div></section>`;
  }

  researchMarkup() {
    const bars = MAPS.map((m, i) => {
      const y = 18 + i * 32;
      const w = (RATES[i] / 100) * 246;
      const xLo = (LO_CI[i] / 100) * 246;
      const xHi = (HI_CI[i] / 100) * 246;
      return `<text x="0" y="${y + 11}" fill="#B4BCC9" font-size="11" font-family="JetBrains Mono,monospace">L${m.tier} ${TIERS[m.tier].name}</text><rect x="136" y="${y + 1}" width="246" height="12" rx="2" fill="#181D27"/><rect x="136" y="${y + 1}" width="${w.toFixed(1)}" height="12" rx="2" fill="#78B7D8" opacity="0.85"/><line x1="${(136 + xLo).toFixed(1)}" y1="${y + 7}" x2="${(136 + xHi).toFixed(1)}" y2="${y + 7}" stroke="#ECEEF2" stroke-width="1.6"/><line x1="${(136 + xLo).toFixed(1)}" y1="${y + 3}" x2="${(136 + xLo).toFixed(1)}" y2="${y + 11}" stroke="#ECEEF2" stroke-width="1.4"/><line x1="${(136 + xHi).toFixed(1)}" y1="${y + 3}" x2="${(136 + xHi).toFixed(1)}" y2="${y + 11}" stroke="#ECEEF2" stroke-width="1.4"/><text x="394" y="${y + 11}" fill="#ECEEF2" font-size="11" font-weight="600" font-family="JetBrains Mono,monospace">${RATES[i].toFixed(1)}%</text><text x="448" y="${y + 11}" fill="#7C8594" font-size="10.5" font-family="JetBrains Mono,monospace">${MEDIANS[i].toFixed(1)}s</text>`;
    }).join('');

    return `<div class="research-hero"><p class="lead">One deterministic stealth simulation. Identical rules and player-equivalent observations for humans and a 1.45M-parameter recurrent neural policy.</p></div><section class="arch-box"><h3>Network Architecture (1,452,839 FP32 Parameters · 10 Hz Decision Loop)</h3><svg class="arch-svg" viewBox="0 0 904 156" role="img" aria-label="Neural policy architecture schematic"><g fill="#151921" stroke="rgba(255,255,255,0.14)" stroke-width="1"><rect x="8" y="10" width="194" height="30" rx="4"/><rect x="8" y="48" width="194" height="30" rx="4"/><rect x="8" y="86" width="194" height="30" rx="4"/><rect x="8" y="124" width="194" height="24" rx="4"/><rect x="244" y="18" width="144" height="36" rx="4"/><rect x="244" y="64" width="144" height="36" rx="4"/><rect x="244" y="110" width="144" height="32" rx="4"/><rect x="434" y="46" width="120" height="64" rx="4" stroke="#78B7D8"/><rect x="598" y="40" width="136" height="76" rx="4" stroke="#DFAA48"/><rect x="776" y="22" width="118" height="44" rx="4" stroke="#4EBE86"/><rect x="776" y="88" width="118" height="44" rx="4"/></g><g fill="#ECEEF2" font-size="10.2" font-family="JetBrains Mono,monospace"><text x="20" y="29">Local Grid 8×15×15</text><text x="20" y="67">Targets 5×10 + Mask</text><text x="20" y="105">Entities 12×13 + Mask</text><text x="20" y="140">Ego 24 + Obj 8 + Rays 24×3</text><text x="258" y="40">3-Layer ConvNet</text><text x="258" y="86">Masked Attention</text><text x="258" y="130">Feature MLP</text><text x="448" y="75">Concat +</text><text x="448" y="91">LayerNorm</text><text x="620" y="73">GRU-384</text><text x="612" y="90" fill="#DFAA48">Recurrent Mem</text><text x="790" y="41">Actor Head</text><text x="790" y="56" fill="#4EBE86">36 Actions</text><text x="790" y="107">Critic Head</text><text x="790" y="122" fill="#9AA3B2">Scalar V(s)</text></g><g stroke="rgba(255,255,255,0.28)" stroke-width="1.2" fill="none"><path d="M202 25h42M202 63h20v19h22M202 101h20V82h22M202 136h42M388 36h22v42h24M388 82h46M388 126h22V78h24M554 78h44M734 66h20V44h22M734 90h20v20h22"/></g></svg></section><div class="research-grid"><section><h3>Held-Out Evaluation (3,000 Missions · 500 / Level)</h3><p class="muted-sm">Exact escape rates with Wilson 95% confidence intervals and median extraction time across unseen test seeds.</p><svg class="bench-svg" viewBox="0 0 502 218" role="img" aria-label="Escape rates across Levels 1 to 6 with 95 percent confidence intervals"><text x="136" y="11" fill="#7C8594" font-size="9.5" font-family="JetBrains Mono,monospace">0%</text><text x="252" y="11" fill="#7C8594" font-size="9.5" font-family="JetBrains Mono,monospace">50%</text><text x="360" y="11" fill="#7C8594" font-size="9.5" font-family="JetBrains Mono,monospace">100%</text><text x="394" y="11" fill="#7C8594" font-size="9.5" font-family="JetBrains Mono,monospace">RATE</text><text x="448" y="11" fill="#7C8594" font-size="9.5" font-family="JetBrains Mono,monospace">MED</text>${bars}</svg></section><section><h3>Training Lineage & Scientific Honesty</h3><p>Trained via player-equivalent scripted-teacher behavior cloning, four Dataset Aggregation (DAgger) recovery rounds, and low-learning-rate consolidation.</p><p><strong>Rejected PPO Pilot:</strong> A Proximal Policy Optimization fine-tuning run degraded validation escape rates and was transparently rejected rather than cherry-picked. The released checkpoint retains the verified BC + DAgger weights.</p><p><strong>Bit-Exact Browser Parity:</strong> This site runs a dependency-free JS port of numpy PCG64, CPython 3.13 math, simulation physics, observations, and the unchanged FP32 ONNX weights — verified across 720 levels and 6,256/6,256 exact policy actions.</p><p class="muted-sm"><strong>Limits:</strong> Escape rate measures extraction, not stealth perfection. Routes are not proven optimal, no matched human study supports a superhuman claim, and archived artifacts do not support full from-scratch retraining.</p></section></div><div class="evidence-links"><a href="${REPO}/blob/main/models/model-card.md" target="_blank" rel="noopener">${icon('link')} Model Card</a><a href="${REPO}/blob/main/benchmarks/neural/champion-final-8m-500.json" target="_blank" rel="noopener">${icon('link')} 3,000-Episode Audit JSON</a><a href="${REPO}/blob/main/benchmarks/neural/ppo-pilot-rejected.json" target="_blank" rel="noopener">${icon('link')} Rejected PPO Pilot</a><a href="${REPO}/blob/main/wiki/training.md" target="_blank" rel="noopener">${icon('link')} Training Notes</a></div><div class="panel-actions">${btn('watch', 'Watch AI Run', 'play', 'btn-primary')}${btn('close-panel', 'Close', null, 'btn-secondary')}</div>`;
  }

  loadingMarkup() {
    return `<p class="lead">Downloading the unchanged 5.8 MB FP32 weights into a Web Worker in your browser. Zero server inference.</p><div class="loading-track"><div class="loading-bar-outer"><div id="policy-progress-fill" class="loading-bar-fill"></div></div><div class="loading-meta"><span id="policy-state" role="status">Connecting…</span><span id="policy-progress-label" class="mono-dim">0%</span></div></div><p class="danger-note" id="policy-error" hidden></p><div class="panel-actions">${btn('retry', 'Retry download', 'restart', 'btn-primary', 'id="retry-button" hidden')}${btn('cancel-loading', this.panel.params.takeover ? 'Keep playing' : 'Play yourself instead', 'hand', 'btn-secondary', 'data-focus')}${btn('menu', 'Quit to title', 'home', 'btn-ghost')}</div>`;
  }

  pauseMarkup() {
    const scene = this.game;
    const sim = scene.session.sim;
    const status = securityOf(scene.session);
    const keys = !this.app.input.touchMode;
    return `<div class="pause-layout"><nav class="pause-menu" aria-label="Pause menu">${menuItem('resume', 'Resume', keys ? 'Esc' : '', 'play', 'primary', 'data-focus')}${menuItem('restart', 'Restart', keys ? 'R' : '', 'restart')}${menuItem('sectors', 'Sectors', '', 'grid')}${menuItem('settings', 'Settings', '', 'gear')}${menuItem('help', 'Controls', '', 'keys')}${menuItem('menu', 'Quit to title', '', 'home')}</nav><dl class="pause-status"><div><dt>Elapsed</dt><dd>${sim.elapsedSeconds.toFixed(1)}s</dd></div><div><dt>Remaining</dt><dd>${clock(sim.remainingSeconds)}</dd></div><div><dt>${scene.tactical ? 'Objective' : 'Data'}</dt><dd>${scene.tactical ? missionGoal(sim) : `${sim.data}/${sim.level.quota}`}</dd></div><div><dt>Integrity</dt><dd>${sim.integrity}/3</dd></div><div><dt>Alarm</dt><dd class="phase-text" data-phase="${status.phase}">${ALARM_NAMES[status.phase] || 'CALM'}</dd></div><div><dt>Run</dt><dd>${scene.session.runMode === 'agent' ? 'AI policy' : scene.session.runMode === 'hybrid' ? 'Mixed' : 'Human'}</dd></div></dl></div>`;
  }

  helpMarkup() {
    return `<div class="help-grid"><section><h3>Keyboard</h3>${keyRows([['WASD / Arrows', '8-direction movement'], ['Shift', 'Dash: fast burst that guards can hear'], ['Space / E', 'Disruption pulse: blinds cameras, jams radios'], ['Tab', 'Facility blueprint map'], ['T', 'Swap between you and the AI policy'], ['G', 'Race the AI ghost (Play)'], ['V / O', 'LiDAR rays and agent sight (Watch AI)'], ['I', 'Neural Policy Inspector'], ['Scroll', 'Camera zoom'], ['R', 'Restart'], ['Esc / P', 'Pause']])}</section><section><h3>Touch</h3>${keyRows([['Stick', 'Move'], ['Dash', 'Hold to sprint'], ['Pulse', 'Blind nearby cameras'], ['Map', 'Facility blueprint'], ['Take Control', 'Swap with the AI']])}<h3>Mission</h3><p class="muted-sm">Enter a ring to download. Progress holds when you leave. In Tactical, steal all keys, raid the vault and escape. Avoid detection for a head start. Break sight or pulse when a guard rushes you. An empty dash needs 35% to restart.</p></section></div><div class="panel-actions">${btn('close-panel', this.game ? 'Back' : 'Done', 'back', 'btn-primary', 'data-focus')}</div>`;
  }

  settingsMarkup() {
    const s = this.app.store.settings;
    const sw = (key, label, detail) => `<label class="setting-row"><span class="setting-text"><strong>${label}</strong><small>${detail}</small></span><input type="checkbox" class="switch" role="switch" data-setting="${key}" ${s[key] ? 'checked' : ''} ${key === 'sound' ? 'data-focus' : ''}></label>`;
    const range = (key, label, detail) => `<label class="setting-row setting-range"><span class="setting-text"><strong>${label}</strong><small>${detail}</small></span><span class="range-wrap"><input type="range" min="0" max="1" step="0.05" value="${s[key]}" data-setting="${key}" aria-label="${label}"><output data-out="${key}">${Math.round(s[key] * 100)}%</output></span></label>`;
    return `<div class="settings-groups"><section><h3>Audio</h3>${sw('sound', 'Sound', 'Synthesised score and effects')}${range('sfx', 'Effects volume', 'Footsteps, terminals, alarms')}${range('music', 'Music volume', 'Adaptive score')}</section><section><h3>Display &amp; motion</h3>${sw('shake', 'Screen shake', 'Recoil on pulses and damage')}${sw('reducedMotion', 'Reduced motion', 'Calmer camera, no pulsing or floating effects')}${sw('crt', 'CRT scanlines', 'Retro scanline overlay')}</section><section><h3>Gameplay &amp; AI view</h3>${sw('ghost', 'Race the AI ghost', 'Show the policy’s live hologram on your layout by default')}${sw('vision', 'LiDAR overlay', 'Watch AI: the policy’s 24 distance and danger rays')}${sw('agentSightOnly', 'Agent sight only', 'Watch AI: hide what the runner cannot see')}</section></div><div class="panel-actions">${btn('close-panel', 'Done', null, 'btn-primary')}</div>`;
  }

  resultsMarkup() {
    const scene = this.game;
    const result = scene.debrief;
    const map = scene.map;
    const rank = scene.rank || 'D';
    const agent = result.controller === 'agent';
    const hybrid = result.controller === 'hybrid';
    const record = aiRecord(map, scene.tactical);
    const sameLayout = record && record.layout === (scene.tactical ? 'tactical' : 'v1') && map.id !== 'random' && result.seed === map.seed;
    const ghost = !agent && scene.ghost?.success ? scene.ghost : null;
    const reference = hybrid || agent ? null : sameLayout ? { seconds: record.seconds, detections: record.detections, label: 'AI record' } : ghost ? { seconds: ghost.durationSeconds, detections: null, label: 'live AI ghost' } : null;
    const who = agent ? 'AI policy run' : hybrid ? 'Mixed human + AI run' : 'Your run';
    const nb = scene.newBest;
    const before = scene.bestBefore;
    const badge = nb && (nb.time || nb.rank) ? `<span class="new-best">${nb.first ? 'First clear' : `New best ${nb.time && nb.rank ? 'time &amp; rank' : nb.time ? 'time' : 'rank'}`}</span>` : '';
    const sub = result.success ? (scene.tactical ? 'Vault data secured and runner extracted.' : 'Quota secured and runner extracted.') : result.failReason === 'contract_expired' ? 'The contract clock ran out before extraction.' : 'Runner integrity depleted before extraction.';
    const stat = (label, value, unit = '', cls = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}${unit ? `<span>${unit}</span>` : ''}</dd></div>`;
    let compare;
    if (reference && result.success) {
      const you = result.durationSeconds;
      const ai = reference.seconds;
      const max = Math.max(you, ai, 0.1);
      const delta = you - ai;
      const verdict = Math.abs(delta) < 0.05 ? 'Level with the AI' : delta < 0 ? `${(-delta).toFixed(1)}s faster than the AI` : `${delta.toFixed(1)}s behind the AI`;
      compare = `<div class="compare"><div class="compare-head"><span>vs ${reference.label}</span><strong class="${delta < -0.05 ? 'tone-green' : ''}">${verdict}</strong></div><div class="cmp-row"><span>${agent ? 'This run' : 'You'}</span><span class="cmp-bar"><i style="width:${((you / max) * 100).toFixed(1)}%"></i></span><b>${you.toFixed(1)}s</b></div><div class="cmp-row ai"><span>AI</span><span class="cmp-bar"><i style="width:${((ai / max) * 100).toFixed(1)}%"></i></span><b>${ai.toFixed(1)}s</b></div>${reference.detections != null ? `<p class="cmp-foot">Detections ${result.detections} · AI ${reference.detections}</p>` : ''}</div>`;
    } else {
      const note = hybrid ? 'Control switched mid-mission. Mixed runs are excluded from head-to-head comparisons and personal bests.'
        : !result.success && reference ? `The ${reference.label} on this layout is ${reference.seconds.toFixed(1)}s. Retry to set a time.`
        : agent ? 'Try this exact contract yourself, or race the AI ghost on it.'
        : !result.success ? 'Failed missions set no time. Retry, or watch the AI run this sector first.'
        : map.id === 'random' ? 'Procedural contract. Watch the AI attempt this exact seed, or race its ghost live with G.'
        : 'No AI record for this layout yet. Turn on the AI ghost with G to race the policy live.';
      compare = `<p class="compare-note">${note}</p>`;
    }
    const seconds = (n) => n == null ? '—' : n.toFixed(1) + 's';
    const splits = scene.tactical ? `<dl class="heist-splits">${stat('Keys', result.keys + '/' + scene.session.sim.level.heist.keys.length)}${stat('Seen pre-alarm', result.beforeAlarm)}${stat('Alarm at', seconds(result.alarmSeconds))}${stat('To vault', seconds(result.vaultSeconds))}${stat('Escape', seconds(result.escapeSeconds))}</dl>` : '';
    const actions = agent
      ? `${btn('watch-next', 'Watch next sector', 'play', 'btn-primary', 'data-focus')}${btn('try-mission', 'Play this sector', 'hand', 'btn-secondary')}${btn('race-ghost', 'Race AI ghost', 'ghost', 'btn-secondary')}`
      : `${btn('restart', 'Retry', 'restart', 'btn-primary', 'data-focus')}${btn('next-sector', 'Next sector', 'next', 'btn-secondary')}${scene.tactical ? btn('fresh', 'Fresh layout', 'map', 'btn-secondary') : ''}${btn('watch-current', 'Watch AI here', 'play', 'btn-secondary')}`;
    return `<div class="debrief-head"><div class="rank-medal" data-rank="${rank}" role="img" aria-label="Mission rank ${rank}"><span class="rank-letter">${rank}</span><small>Rank</small></div><div class="debrief-copy"><span class="result-meta">${who} · ${escape(mapTitle(map))} · L${result.tier} · ${scene.tactical ? 'Tactical' : 'v1'} · #${result.seed.toLocaleString()}</span><p class="debrief-sub">${sub}</p><div class="debrief-badges">${badge}${result.success ? `<span class="prev-best">Rank par ${parSeconds(result, map, scene.tactical).toFixed(1)}s</span>` : ''}${!agent && before ? `<span class="prev-best">Previous best ${before.rank || '–'} · ${before.seconds.toFixed(1)}s</span>` : ''}</div></div></div><div class="result-grid"><div><dl class="stat-cards">${stat('Time', result.durationSeconds.toFixed(1), 's')}${stat('Data', result.data, `/${result.quota}`, 'tone-amber')}${stat('Detections', result.detections)}${stat('Damage', result.damage)}${stat('Pulses', result.pulseUses)}${stat('Peak trace', Math.round(result.maxTrace), '%')}</dl>${splits}${compare}</div><figure class="route-card"><canvas id="route-map" width="640" height="352" aria-label="Mission route replay map"></canvas><figcaption><span><i class="lg-route"></i>Route</span><span><i class="lg-term"></i>${scene.tactical ? 'Key' : 'Data'}</span>${scene.tactical ? '<span><i class="lg-exit"></i>Vault</span>' : ''}<span><i class="lg-det"></i>${scene.tactical ? 'Seen' : 'Detected'}</span><span><i class="lg-pulse"></i>Pulse</span></figcaption>${scene.tactical ? `<input id="route-time" class="route-time" type="range" min="0" max="${scene.session.sim.elapsedTicks}" value="${scene.session.sim.elapsedTicks}" aria-label="Replay route"><output id="split-time"></output>` : ''}</figure></div><div class="panel-actions">${actions}${btn('sectors', 'Sectors', 'grid', 'btn-ghost')}${btn('share', 'Share', 'link', 'btn-ghost')}</div>`;
  }

  // ----------------------------------------------------------------- actions
  open(type, params = {}) {
    this.returnFocus = document.activeElement?.dataset?.action || null;
    this.returnPanel = this.panel?.type === 'pause' && ['settings', 'help', 'sectors'].includes(type) ? this.panel : null;
    this.clearTouch();
    this.app.input.clear();
    if (type === 'sectors' && this.game) this.playTactical = this.game.tactical;
    this.panel = { type, params };
    if (this.game) this.game.session.paused = true;
    this.render();
  }

  close() {
    this.panel = this.returnPanel || null;
    this.returnPanel = null;
    if (!this.panel && this.game) this.game.paused = false;
    this.render();
    // Return focus to the control that opened the closed sheet, inside the
    // sheet underneath when there is one (Settings returns to Pause).
    const layer = this.layer();
    const target = this.returnFocus && (layer || this.root).querySelector(`[data-action="${this.returnFocus}"]`);
    if (target && !target.closest('[inert]')) target.focus({ preventScroll: true });
    else if (!layer && this.game) this.focusGame();
  }

  focusGame() {
    if (this.game && !this.blocking) this.app.screen.canvas.focus({ preventScroll: true });
  }

  clearRoute() {
    if (location.hash) history.replaceState(null, '', `${location.pathname}${location.search}`);
  }

  route() {
    if (location.hash === '#research') this.open('research');
    else if (this.panel?.type === 'research') this.close();
  }

  toggleSetting(key) {
    const next = !this.app.store.settings[key];
    this.app.store.set(key, next);
    this.app.applySettings();
    this.refreshControls();
  }

  act(action) {
    const app = this.app;
    const scene = this.game;
    const launch = (map, mode, tactical = this.playTactical) => app.launch(map, mode, true, { tactical });
    if (action === 'watch') launch(MAPS.find((m) => m.id === SHOWCASE_ID), 'watch');
    else if (action === 'play') launch(this.playTactical ? campaign(app.store, MAPS).next : MAPS[4], 'play');
    else if (action === 'fresh' && scene) launch(randomMap(scene.map.tier), 'play', true);
    else if (action === 'brief-go') scene?.dismissBriefing();
    else if (action === 'watch-next' && scene) {
      const idx = MAPS.findIndex((m) => m.id === scene.map.id);
      launch(MAPS[((idx < 0 ? 0 : idx) + 1) % MAPS.length], 'watch', scene.tactical);
    } else if (action === 'next-sector' && scene) {
      const idx = MAPS.findIndex((m) => m.id === scene.map.id);
      launch(scene.map.id === 'random' ? randomMap(scene.map.tier) : MAPS[(idx + 1) % MAPS.length], 'play', scene.tactical);
    } else if (action === 'layout-tactical' || action === 'layout-v1') {
      this.playTactical = action === 'layout-tactical';
      this.render();
      this.root.querySelector(`[data-action="${action}"]`)?.focus({ preventScroll: true });
    } else if (action === 'toggle-map') {
      if (this.panel?.type === 'map') this.close();
      else if (scene) this.open('map');
    } else if (action.startsWith('watch:') || action.startsWith('play:')) {
      const [mode, id] = action.split(':');
      launch(MAPS.find((m) => m.id === id), mode);
    } else if (action === 'random-watch' || action === 'random-play') {
      const tier = Number(document.getElementById('random-level')?.value || 5);
      const rawSeed = document.getElementById('random-seed')?.value;
      const seed = rawSeed !== '' && rawSeed != null ? Math.max(0, Math.min(2_147_483_647, Math.trunc(Number(rawSeed)))) : undefined;
      launch(randomMap(tier, seed), action.endsWith('watch') ? 'watch' : 'play');
    } else if (action === 'sectors' || action === 'settings' || action === 'help') this.open(action);
    else if (action === 'research') {
      history.pushState(null, '', `${location.pathname}${location.search}#research`);
      this.open('research');
    } else if (action === 'close-panel') {
      if (this.panel?.type === 'results') app.go('title');
      else if (this.panel?.type === 'research') { this.clearRoute(); this.close(); }
      else if (this.panel?.type === 'pause') scene?.resume();
      else this.close();
    } else if (action === 'menu') { this.clearRoute(); app.go('title'); }
    else if (action === 'pause') scene?.pause();
    else if (action === 'resume') scene?.resume();
    else if (action === 'take') { app.audio.unlock(); scene?.toggleController(); }
    else if (action === 'try-mission') launch(scene.map, 'play', scene.tactical);
    else if (action === 'race-ghost') {
      app.store.set('ghost', true);
      launch(scene.map, 'play', scene.tactical);
    } else if (action === 'watch-current') launch(scene.map, 'watch', scene.tactical);
    else if (action === 'restart') scene?.restart();
    else if (action === 'prev' || action === 'next') scene?.switchMap(action === 'prev' ? -1 : 1);
    else if (action === 'speed') scene?.cycleSpeed();
    else if (action === 'inspect') this.toggleInspection();
    else if (action === 'toggle-vision') this.toggleSetting('vision');
    else if (action === 'toggle-sight') this.toggleSetting('agentSightOnly');
    else if (action === 'toggle-ghost') scene?.toggleGhost();
    else if (action === 'sound') this.toggleSound();
    else if (action === 'fullscreen') this.fullscreen();
    else if (action === 'retry') {
      if (scene?.session.controller === 'agent' && scene.session.sim.elapsedTicks > 0) app.launch(scene.map, 'watch', true, { tactical: scene.tactical });
      else app.loadPolicy(this.panel?.params?.takeover);
    } else if (action === 'cancel-loading') app.cancelLoading();
    else if (action === 'dismiss-hints') { this.hintsHidden = true; this.refreshGame(); }
    else if (action === 'share') this.share();
  }

  setting(control) {
    const key = control.dataset.setting;
    if (!key) return;
    const value = control.type === 'checkbox' ? control.checked : Number(control.value);
    this.app.store.set(key, value);
    this.app.applySettings();
    const out = this.root.querySelector(`[data-out="${key}"]`);
    if (out) out.textContent = `${Math.round(value * 100)}%`;
    if (key === 'sound' && value) this.app.audio.unlock();
    if (key === 'ghost' && value && this.game?.session.controller === 'human') this.game.ensureGhost();
    if (control.type === 'range') this.sound('ui_move');
    this.refreshControls();
  }

  toggleSound() {
    this.app.audio.unlock();
    const next = !this.app.store.settings.sound;
    this.app.store.set('sound', next);
    this.app.applySettings();
    const el = document.getElementById('sound-button');
    if (el) {
      el.innerHTML = `${icon(next ? 'sound' : 'mute')}<span>${next ? 'Mute' : 'Unmute'}</span>`;
      el.setAttribute('aria-label', next ? 'Mute' : 'Unmute');
    }
  }

  toggleInspection() {
    this.clearTouch();
    this.inspection = !this.inspection;
    const el = document.getElementById('ai-inspection');
    if (el) {
      el.hidden = !this.inspection;
      el.classList.toggle('open', this.inspection);
    }
    document.body.classList.toggle('inspecting', this.inspection);
    this.syncLayout();
    this.refreshControls();
    if (this.inspection && this.phone && this.game) this.game.session.paused = true;
    if (!this.inspection && this.game && !this.panel) this.game.session.paused = false;
  }

  keyboard(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const game = this.game;
    if (!event.repeat) this.app.audio.unlock();
    // Any key dismisses the mission briefing without reaching the game.
    if (game?.briefing && !this.panel && !(this.inspection && this.phone)) {
      if (['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'CapsLock'].includes(event.key) || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      game.dismissBriefing();
      return;
    }
    if ((event.key === 'Escape' || (event.key.toLowerCase() === 'p' && this.panel?.type === 'pause')) && this.blocking) {
      event.preventDefault();
      event.stopPropagation();
      this.sound('ui_back');
      if (this.inspection && this.phone) this.toggleInspection();
      else if (this.panel?.type === 'loading') this.app.cancelLoading();
      else if (this.panel?.type === 'results') this.app.go('title');
      else this.act('close-panel');
      this.app.input.clear();
      return;
    }
    if (event.key === 'Tab' && this.panel?.type === 'map') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.app.input.clear();
      return;
    }
    const active = document.activeElement;
    if (event.key === 'Enter' && active?.type === 'checkbox' && this.root.contains(active)) {
      event.preventDefault();
      active.click();
      return;
    }
    if (this.navigate(event)) return;
    if (event.key !== 'Tab' || !this.blocking) return;
    const container = this.layer();
    if (!container) return;
    const controls = [...container.querySelectorAll('button:not(:disabled):not([hidden]), a[href], input, select, summary')].filter((e) => e.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (active === first || !container.contains(active))) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (active === last || !container.contains(active))) { event.preventDefault(); first?.focus(); }
  }

  // Spatial arrow-key navigation for menus, sheets and the title screen.
  navigate(event) {
    const dir = NAV[event.key];
    if (!dir) return false;
    let scope = null;
    if (this.panel) scope = this.root.querySelector('.sheet');
    else if (this.game) return false;
    else scope = this.root.querySelector('.title-menu');
    if (!scope || scope.hasAttribute('data-nonav')) return false;
    const active = document.activeElement;
    if (active?.tagName === 'SELECT' || (active?.tagName === 'INPUT' && active.type !== 'checkbox' && !(active.type === 'range' && dir[1]))) return false;
    const items = [...scope.querySelectorAll('button:not(:disabled), a[href], input, select')].filter((e) => !e.hidden && !e.hasAttribute('data-skipnav') && e.getClientRects().length);
    if (!items.length) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!items.includes(active)) return this.focusNav(items[0]);
    const a = active.getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best = null;
    let bestScore = Infinity;
    for (const el of items) {
      if (el === active) continue;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - ax;
      const dy = r.top + r.height / 2 - ay;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 2) continue;
      const score = along + (Math.abs(dx * dir[1]) + Math.abs(dy * dir[0])) * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (!best && scope.hasAttribute('data-wrap') && dir[1]) best = dir[1] > 0 ? items[0] : items[items.length - 1];
    if (best) this.focusNav(best);
    return true;
  }

  focusNav(el) {
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.sound('ui_move');
    return true;
  }

  refreshControls() {
    const s = this.app.store.settings;
    const scene = this.game;
    const lidar = document.getElementById('btn-lidar');
    if (lidar) lidar.classList.toggle('active', s.vision);
    const sight = document.getElementById('btn-sight');
    if (sight) sight.classList.toggle('active', s.agentSightOnly);
    const ghost = document.getElementById('btn-ghost');
    if (ghost) {
      ghost.classList.toggle('active', Boolean(s.ghost));
      const label = scene?.ghostLoading ? 'Ghost…' : 'Ghost';
      const span = ghost.querySelector('span');
      if (span && span.textContent !== label) span.textContent = label;
    }
    const insp = document.getElementById('btn-inspector');
    if (insp) {
      insp.classList.toggle('active', this.inspection);
      insp.setAttribute('aria-expanded', String(this.inspection));
    }
    const speedBtn = document.getElementById('speed-button');
    if (speedBtn && scene) {
      const sp = `${scene.session.speed}×`;
      const span = speedBtn.querySelector('span');
      if (span && span.textContent !== sp) span.textContent = sp;
    }
  }

  refreshAgent() {
    if (this.panel?.type !== 'loading') return;
    const agent = this.app.agent;
    const failed = agent.state === 'failed';
    const pct = Math.round(agent.progress * 100);
    const fill = document.getElementById('policy-progress-fill');
    if (fill) fill.style.width = `${pct}%`;
    this.text('policy-progress-label', `${pct}%`);
    this.text('policy-state', failed ? 'Policy unavailable — manual play is ready.' : agent.progress >= 1 ? 'Initializing Web Worker…' : 'Downloading FP32 weights (5.8 MB)…');
    const retry = document.getElementById('retry-button');
    if (retry) retry.hidden = !failed;
    const error = document.getElementById('policy-error');
    if (error) {
      error.hidden = !failed;
      if (failed) error.textContent = `${agent.error}`;
    }
  }

  text(id, value) {
    const element = document.getElementById(id);
    if (element && element.textContent !== String(value)) element.textContent = value;
  }

  data(element, key, value) {
    if (element && element.dataset[key] !== String(value)) element.dataset[key] = value;
  }

  refreshGame() {
    const scene = this.game;
    if (!scene) return;
    const session = scene.session;
    const sim = session.sim;
    const level = sim.level;
    const watching = session.controller === 'agent';
    const status = securityOf(session);
    const phase = Math.max(0, Math.min(3, status.phase | 0));

    // Objective
    const objective = document.getElementById('hud-objective');
    objective?.classList.toggle('done', sim.quotaMet);
    const h = level.heist;
    const locked = h && h.alarmTick === null;
    const linking = sim.activeHack !== null;
    const progress = `${Math.floor(sim.activeHackProgress * 100)}%`;
    if (!h) {
      this.text('obj-label', sim.quotaMet ? 'Reach extraction' : linking ? 'Linking data…' : 'Steal data');
      this.text('quota-count', `${sim.data}/${level.quota}`);
    } else {
      this.text('obj-label', sim.quotaMet ? 'Reach extraction' : locked ? (linking ? 'Linking key' : 'Access keys') : linking ? 'Downloading vault' : 'Vault unlocked');
      this.text('quota-count', linking ? progress : locked ? `${sim.hacksCompleted}/${h.keys.length}` : this.walkTo(sim, sim.quotaMet ? level.extraction : h.vault.position));
      if (this.heistStage !== undefined && this.heistStage !== heistStage(h)) this.heistBanner(h, sim);
      this.heistStage = heistStage(h);
    }
    if (h) {
      const messages = [];
      const remaining = tick => Math.ceil((tick - sim.elapsedTicks) / 60);
      if (h.responseTick > sim.elapsedTicks) messages.push('Backup ' + remaining(h.responseTick) + 's');
      if (h.effectUntil > sim.elapsedTicks) messages.push(h.design.label + ' ' + remaining(h.effectUntil) + 's');
      const line = document.getElementById('heist-status');
      if (line) {
        line.hidden = !messages.length;
        this.text('heist-status', messages.join(' · '));
      }
    }
    const pips = document.getElementById('term-pips')?.children;
    if (pips) {
      for (let i = 0; i < pips.length && i < level.terminals.length; i++) {
        const t = level.terminals[i];
        const active = sim.activeHack === t.terminalId && !t.completed;
        this.data(pips[i], 'state', t.completed ? 'done' : active ? 'active' : sim.quotaMet ? 'skip' : 'idle');
        if (active) pips[i].style.setProperty('--p', (t.progress / t.hackSeconds).toFixed(2));
      }
    }
    const tag = document.getElementById('mode-tag');
    if (tag) {
      const mode = watching ? 'agent' : session.runMode === 'hybrid' ? 'hybrid' : 'human';
      this.data(tag, 'mode', mode);
      this.text('mode-tag', watching ? 'AI POLICY' : mode === 'hybrid' ? 'MIXED' : scene.tactical ? 'TACTICAL' : 'V1');
    }

    // Alarm
    const alarm = document.getElementById('hud-alarm');
    this.data(alarm, 'phase', phase);
    this.text('alarm-phase', ALARM_NAMES[phase]);
    const pursuers = status.pursuers | 0;
    const searchers = status.searchers | 0;
    this.text('alarm-pursuit', phase >= 2 ? (pursuers ? `${pursuers} PURSUING` : status.cameraLocks ? 'CAMERA LOCK' : '') : phase === 1 && searchers ? `${searchers} SEARCHING` : sim.drones.length ? 'DRONE' : '');
    this.text('trace', `${Math.round(sim.trace)}%`);
    const fill = document.getElementById('trace-fill');
    if (fill) fill.style.width = `${Math.min(100, sim.trace).toFixed(1)}%`;

    // Clock
    const urgent = sim.remainingSeconds < 30 && !session.done;
    document.getElementById('clock-box')?.classList.toggle('urgent', urgent);
    this.text('clock', clock(sim.remainingSeconds));
    this.text('elapsed-clock', `T+${sim.elapsedSeconds.toFixed(1)}s`);

    // Vitals and abilities
    for (const integrity of this.root.querySelectorAll('.integrity')) {
      for (let i = 0; i < integrity.children.length; i++) integrity.children[i].classList.toggle('on', i < sim.integrity);
      integrity.classList.toggle('low', sim.integrity <= 1);
      this.data(integrity, 'level', sim.integrity);
    }
    const dashReady = !h?.exhausted && sim.dashEnergy >= 4;
    this.text('dash-label', h?.exhausted ? 'WINDED' : 'DASH');
    this.text('touch-dash-label', h?.exhausted ? 'Winded' : 'Dash');
    for (const dash of this.root.querySelectorAll('#ab-dash, [data-touch="dash"]')) {
      dash.classList.toggle('low', !dashReady);
      dash.classList.toggle('winded', Boolean(h?.exhausted));
    }
    const dashPct = `${Math.round(sim.dashEnergy)}%`;
    const dashFill = document.getElementById('dash-fill');
    if (dashFill && dashFill.style.width !== dashPct) dashFill.style.width = dashPct;
    const touchFill = document.getElementById('touch-dash');
    if (touchFill && touchFill.style.width !== dashPct) touchFill.style.width = dashPct;
    const pulse = document.getElementById('ab-pulse');
    if (pulse) {
      pulse.classList.toggle('low', sim.pulseCharges <= 0);
      pulse.classList.toggle('cool', sim.pulseCooldown > 0);
      const charges = document.getElementById('pulse-pips')?.children;
      if (charges) for (let i = 0; i < charges.length; i++) charges[i].classList.toggle('on', i < sim.pulseCharges);
    }
    this.text('pulse-charge', `${sim.pulseCharges}`);
    const pulseBtn = this.root.querySelector('[data-touch="pulse"]');
    if (pulseBtn) pulseBtn.disabled = sim.pulseCharges <= 0;

    // Radio caption and onboarding hint
    const cue = scene.cues.current;
    const radio = document.getElementById('radio');
    if (radio && this.cue !== cue) {
      this.cue = cue;
      this.data(radio, 'tone', cue.tone);
      this.text('cue', cue.text);
      if (cue.priority > 0) { radio.classList.remove('flash'); void radio.offsetWidth; radio.classList.add('flash'); }
    }
    const hint = document.getElementById('play-hint');
    if (hint) {
      const showHint = !watching && !this.hintsHidden && !scene.debrief && !this.blocking && (!scene.hasMoved || sim.elapsedSeconds < 9);
      hint.hidden = !showHint;
      if (showHint) {
        const touch = this.app.input.touchMode || window.innerWidth < 760;
        this.text('hint-text', !scene.hasMoved
          ? (touch ? `Use the stick to move · ${sim.level.heist ? 'Stay in a ring to steal its key' : 'Enter amber rings to steal data'}` : 'WASD to move · Shift dash · Space pulse · Tab map')
          : playHint(sim));
      }
    }

    // Phase banner
    if (phase !== this.hudPhase) this.phaseChange(phase, this.hudPhase, status, sim);

    const aiStrip = document.getElementById('ai-live-strip');
    if (aiStrip) {
      aiStrip.hidden = !watching;
      if (watching) this.refreshAgentStrip(session, sim, phase);
    }

    if (this.mapSim !== sim || this.mapFrame !== Math.floor(sim.elapsedTicks / 6)) {
      this.mapFrame = Math.floor(sim.elapsedTicks / 6);
      this.mapSim = sim;
      this.paintFacilityMap();
    }
  }

  // Walking distance to a goal, in metres (tiles), the way the corridors run.
  walkTo(sim, goal) {
    const d = sim.navigationMap([Math.floor(goal[0] / 32), Math.floor(goal[1] / 32)]);
    return `${Math.max(0, d[Math.floor(sim.player[1] / 32) * sim.width + Math.floor(sim.player[0] / 32)])}m`;
  }

  heistBanner(h, sim) {
    const stage = heistStage(h);
    if (stage === 1) this.banner('VAULT OPEN — ALARM RAISED', 3, sim);
    else if (stage === 2) this.banner('VAULT SECURED — GET OUT', 0, sim);
  }

  phaseChange(phase, previous, status, sim) {
    this.hudPhase = phase;
    this.peakPhase = Math.max(this.peakPhase, phase);
    let text = '';
    if (phase === 3 && previous < 3) text = 'LOCKDOWN';
    else if (phase === 2 && previous < 2) text = status.pursuers ? `ALERT — ${status.pursuers} PURSUING` : status.cameraLocks ? 'ALERT — CAMERA LOCK' : 'ALERT';
    else if (phase === 0 && this.peakPhase >= 2) text = 'ALL CLEAR';
    if (phase === 0) this.peakPhase = 0;
    if (!text || (text === this.lastBanner && sim.elapsedSeconds - this.lastBannerAt < 5)) return;
    // The vault beats own the screen. A routine alert waits its turn.
    if (this.bannerLeft > 0 && this.lastBanner.startsWith('VAULT') && phase < 3) return;
    this.banner(text, phase, sim);
  }

  banner(text, phase, sim) {
    this.lastBanner = text;
    this.lastBannerAt = sim.elapsedSeconds;
    const banner = document.getElementById('phase-banner');
    if (!banner) return;
    banner.dataset.phase = phase;
    this.text('phase-banner-text', text);
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
    this.bannerLeft = 2.6;
    const live = document.getElementById('announce-alarm');
    if (live) live.textContent = `Alarm: ${text.replace(' — ', ', ').toLowerCase()}`;
  }

  refreshAgentStrip(session, sim, alarm) {
    const brain = session.brain;
    const decoded = session.decoded;
    const phase = decoded?.pulse ? 'EMP PULSE'
      : sim.drones.length ? 'EVADE DRONE'
      : alarm >= 2 || sim.seenByGuard ? 'EVADE'
      : sim.activeHack !== null ? 'LINKING'
      : sim.quotaMet ? 'EXTRACT' : 'ACQUIRE';
    const phaseEl = document.getElementById('ai-phase');
    if (phaseEl) {
      if (phaseEl.textContent !== phase) phaseEl.textContent = phase;
      this.data(phaseEl, 'tone', phase === 'EMP PULSE' ? 'violet' : phase.startsWith('EVADE') ? 'danger' : phase === 'EXTRACT' ? 'green' : 'steel');
    }
    if (brain && decoded) {
      const prob = brain.probabilities ? Math.round((brain.probabilities[brain.action] || 0) * 100) : 0;
      this.text('ai-action-chip', `${decoded.pulse ? 'PULSE+' : ''}${decoded.dash ? 'DASH ' : ''}${MOVE_TAG[decoded.move]} (${prob}%)`);
      this.text('ai-val-chip', `V(s) ${brain.value.toFixed(2)}`);
    }
    let minD = Infinity;
    let kind = '';
    for (const d of sim.drones) { const dist = Math.hypot(d.position[0] - sim.player[0], d.position[1] - sim.player[1]); if (dist < minD) { minD = dist; kind = 'DRONE'; } }
    for (const g of sim.level.guards) { const dist = Math.hypot(g.position[0] - sim.player[0], g.position[1] - sim.player[1]); if (dist < minD) { minD = dist; kind = 'GUARD'; } }
    for (const c of sim.level.cameras) { if (c.disabledFor > 0) continue; const dist = Math.hypot(c.position[0] - sim.player[0], c.position[1] - sim.player[1]); if (dist < minD) { minD = dist; kind = 'CAM'; } }
    this.text('ai-threat-chip', minD < 360 ? `${kind} ${(minD / 32).toFixed(1)}m` : 'CLEAR');
  }

  update(dt) {
    if (this.bannerLeft > 0) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) document.getElementById('phase-banner')?.classList.remove('show');
    }
    this.elapsed += dt;
    if (this.elapsed < 0.08) return;
    this.elapsed = 0;
    this.refreshGame();
    const briefing = this.game?.briefing;
    if (briefing?.auto) this.text('brief-count', String(Math.max(1, Math.ceil(briefing.left))));
    document.body.classList.toggle('touch-input', this.app.input.touchMode);
  }

  syncLayout() {
    const blocked = this.blocking;
    this.root.querySelector('main')?.toggleAttribute('inert', blocked);
    this.root.querySelector('.briefing')?.toggleAttribute('inert', Boolean(this.panel));
    this.app.screen.canvas.inert = blocked || !this.game;
    const panel = document.getElementById('ai-inspection');
    if (panel) {
      panel.setAttribute('role', this.phone ? 'dialog' : 'complementary');
      if (this.phone && this.inspection) panel.setAttribute('aria-modal', 'true');
      else panel.removeAttribute('aria-modal');
    }
  }

  viewInsets() {
    if (!this.game) {
      return { left: this.phone ? 0 : Math.min(560, this.app.screen.width * 0.44), right: 0, top: 0, bottom: 0 };
    }
    const right = this.inspection && !this.phone ? 352 : 0;
    const touches = this.app.input.touchMode && this.game.session.controller === 'human';
    const short = window.innerHeight < 500;
    return {
      left: 0,
      right,
      top: short ? 64 : this.phone ? 120 : 96,
      bottom: short ? (touches ? 96 : 56) : this.phone ? (touches ? 196 : 112) : 92,
    };
  }

  clearTouch() {
    this.touch = { move: 0, dash: false, pulse: false };
    this.stickPointer = null;
    this.actionPointers = new Map();
    const knob = this.root.querySelector('.stick-knob');
    if (knob) knob.style.transform = 'translate(0,0)';
    this.root.querySelectorAll('[data-touch]').forEach((e) => e.classList.remove('pressed'));
  }

  pointer(event, phase) {
    const target = event.target.closest('[data-touch]');
    if (!target || !this.game || this.game.session.controller !== 'human' || this.blocking || this.game.paused || target.disabled) return;
    event.preventDefault();
    if (!this.actionPointers) this.actionPointers = new Map();
    if (phase === 'down') {
      this.app.input.touchMode = event.pointerType !== 'mouse';
      target.setPointerCapture(event.pointerId);
      if (target.dataset.touch === 'stick') this.stickPointer = event.pointerId;
      else this.actionPointers.set(event.pointerId, target.dataset.touch);
      target.classList.add('pressed');
    }
    if (target.dataset.touch === 'stick' && this.stickPointer === event.pointerId) {
      const rect = target.getBoundingClientRect();
      const dx = event.clientX - rect.left - rect.width / 2;
      const dy = event.clientY - rect.top - rect.height / 2;
      const dist = Math.hypot(dx, dy);
      const scale = dist ? Math.min(1, 34 / dist) : 0;
      this.touch.move = phase === 'up' ? 0 : moveFromVector(dx, dy, 12);
      const knob = target.querySelector('.stick-knob');
      if (knob) knob.style.transform = phase === 'up' ? 'translate(0,0)' : `translate(${dx * scale}px,${dy * scale}px)`;
      if (phase === 'up') this.stickPointer = null;
    }
    if (phase === 'up') {
      this.actionPointers.delete(event.pointerId);
      target.classList.remove('pressed');
    }
    this.touch.dash = [...this.actionPointers.values()].includes('dash');
    this.touch.pulse = [...this.actionPointers.values()].includes('pulse');
  }

  // Each sector is a distinct building, so its card shows the whole floor plan.
  planCard(level, theme, landmarks = true) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 352;
    const c = canvas.getContext('2d');
    const { width: w, height: h, cells } = level.grid;
    const cell = Math.min(600 / w, 316 / h);
    const ox = (640 - w * cell) / 2, oy = (352 - h * cell) / 2 + 4;
    c.fillStyle = theme.void;
    c.fillRect(0, 0, 640, 352);
    c.strokeStyle = theme.accent;
    c.globalAlpha = 0.9;
    c.lineWidth = 1.6;
    c.shadowColor = theme.accent;
    c.beginPath();
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === TILE_WALL) continue;
      const x = ox + (i % w) * cell, y = oy + Math.floor(i / w) * cell;
      const role = level.rooms[level.roomOf[i]]?.role || 'corridor';
      c.fillStyle = role === 'vault' ? '#5A4420' : role === 'extraction' ? '#245540' : theme.floor[role];
      c.fillRect(x, y, Math.ceil(cell), Math.ceil(cell));
      if (cells[i - 1] === TILE_WALL) { c.moveTo(x, y); c.lineTo(x, y + cell); }
      if (cells[i + 1] === TILE_WALL) { c.moveTo(x + cell, y); c.lineTo(x + cell, y + cell); }
      if (cells[i - w] === TILE_WALL) { c.moveTo(x, y); c.lineTo(x + cell, y); }
      if (cells[i + w] === TILE_WALL) { c.moveTo(x, y + cell); c.lineTo(x + cell, y + cell); }
    }
    c.shadowBlur = 10;
    c.stroke();
    c.shadowBlur = 0;
    c.globalAlpha = 1;
    c.fillStyle = 'rgba(190,210,235,0.3)';
    for (const p of level.props) c.fillRect(ox + p.tileX * cell, oy + p.tileY * cell, p.width * cell, p.height * cell);
    canvas.view = [ox, oy, cell];
    if (!landmarks) return canvas;
    const mark = (position, r, color) => {
      const x = ox + (position[0] / 32) * cell, y = oy + (position[1] / 32) * cell;
      c.fillStyle = c.shadowColor = color;
      c.shadowBlur = 12;
      c.beginPath();
      c.moveTo(x, y - r);
      c.lineTo(x + r, y);
      c.lineTo(x, y + r);
      c.lineTo(x - r, y);
      c.fill();
      c.shadowBlur = 0;
    };
    for (const key of level.heist.keys) mark(key.position, 8, key.system ? '#B9A8F5' : '#F2C05A');
    mark(level.heist.vault.position, 13, '#FFE3A0');
    mark(level.extraction, 8, '#5FDB9B');
    return canvas;
  }

  paintPreviews() {
    this.root.querySelectorAll('[data-preview]').forEach((canvas) => {
      const map = MAPS.find((m) => m.id === canvas.dataset.preview);
      const key = map.id + this.playTactical;
      let preview = this.previews.get(key);
      if (!preview) {
        preview = document.createElement('canvas');
        preview.width = 320;
        preview.height = 176;
        const sim = createMission(map.seed, map.tier, this.playTactical);
        sim.explored.fill(1);
        if (this.playTactical) {
          preview = this.planCard(sim.level, THEMES[map.theme]);
          this.previews.set(key, preview);
          canvas.getContext('2d').drawImage(preview, 0, 0);
          return;
        }
        const world = new WorldRenderer();
        world.reducedMotion = true;
        world.userZoom = 1.05;
        world.setSim(sim, THEMES[map.theme]);
        const anchor = sim.level.terminals[Math.min(1, sim.level.terminals.length - 1)]?.position || [sim.level.worldWidth * 0.5, sim.level.worldHeight * 0.5];
        const focus = [
          Math.max(180, Math.min(sim.level.worldWidth - 180, anchor[0])),
          Math.max(110, Math.min(sim.level.worldHeight - 110, anchor[1])),
        ];
        world.update(0, 320, 176, { focus });
        world.draw(preview.getContext('2d'), 320, 176, { titleMode: true });
        world.layer.dispose();
        this.previews.set(key, preview);
      }
      canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
    });
  }

  paintRoute() {
    const canvas = document.getElementById('route-map');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const session = this.game.session;
    const sim = session.sim;
    const replay = document.getElementById('route-time');
    const tick = replay ? Number(replay.value) : sim.elapsedTicks;
    if (replay) {
      replay.oninput = () => this.paintRoute();
      const h = sim.level.heist;
      const phase = h.escapeTick != null && tick >= h.escapeTick ? 'Escape' : h.alarmTick != null && tick >= h.alarmTick ? 'Vault' : 'Entry';
      const marker = session.markers.findLast(m => m.tick <= tick);
      const last = marker && REPLAY[marker.kind];
      this.text('split-time', `${(tick / 60).toFixed(1)}s · ${phase}${last ? ` · ${last} at ${(marker.tick / 60).toFixed(1)}s` : ''}`);
      if (this.routeBase?.level !== sim.level) this.routeBase = Object.assign(this.planCard(sim.level, THEMES[this.game.map.theme], false), { level: sim.level });
    }
    let cell = Math.min((canvas.width - 24) / sim.width, (canvas.height - 24) / sim.height);
    let ox = (canvas.width - sim.width * cell) * 0.5;
    let oy = (canvas.height - sim.height * cell) * 0.5;
    ctx.fillStyle = '#0A0D12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (replay) {
      [ox, oy, cell] = this.routeBase.view;
      ctx.globalAlpha = 0.75;
      ctx.drawImage(this.routeBase, 0, 0);
      ctx.globalAlpha = 1;
    } else for (let y = 0; y < sim.height; y++) {
      for (let x = 0; x < sim.width; x++) {
        ctx.fillStyle = sim.level.grid.cells[y * sim.width + x] === 1 || sim.blocked[y * sim.width + x] ? '#10151D' : '#28394B';
        ctx.fillRect(ox + x * cell, oy + y * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    const pt = (p) => [ox + (p[0] / 32) * cell, oy + (p[1] / 32) * cell];
    const [ex, ey] = pt(sim.level.extraction);
    ctx.strokeStyle = '#52C78C';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(ex, ey, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#78B7D8';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const end = tick === sim.elapsedTicks ? session.path.length - 1 : Math.floor(tick / 10);
    session.path.slice(0, end + 1).forEach((p, i) => {
      const [x, y] = pt(p);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
    const [rx, ry] = pt(session.path[end]);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(rx - 4, ry - 4, 8, 8);
    for (const marker of session.markers) {
      if (marker.tick > tick) continue;
      const [x, y] = pt([marker.x, marker.y]);
      ctx.fillStyle = marker.kind === 'escape' ? '#52C78C' : marker.kind === 'damage' ? '#fff' : marker.kind === 'hack_complete' ? '#DFAA48' : marker.kind === 'pulse' ? '#9D8CE0' : '#D94A5B';
      ctx.beginPath();
      ctx.arc(x, y, marker.kind === 'escape' ? 6.5 : 4.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  paintFacilityMap() {
    const canvas = document.getElementById('facility-map');
    if (canvas && canvas.getClientRects().length) this.renderBlueprint(canvas, false);
  }

  paintFullMap() {
    const canvas = document.getElementById('full-blueprint');
    if (canvas) this.renderBlueprint(canvas, true);
  }

  // The building itself barely changes, so a heist plan is painted once and
  // repainted only when the runner reveals more of it.
  drawPlan(ctx, sim, full, roleFill, ox, oy, cell) {
    const { level, width: w, height: h, explored, blocked } = sim;
    const { cells } = level.grid;
    const id = full ? 'full' : 'mini';
    let plan = this.plans[id];
    if (!plan || plan.level !== level || plan.reveal !== sim.lastRevealTile || plan.canvas.width !== ctx.canvas.width) {
      const canvas = plan?.canvas || document.createElement('canvas');
      canvas.width = ctx.canvas.width;
      canvas.height = ctx.canvas.height;
      const c = canvas.getContext('2d');
      const size = Math.ceil(cell);
      c.strokeStyle = '#6F8CAE';
      c.lineWidth = full ? 1.2 : 1;
      c.beginPath();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (cells[i] === TILE_WALL) continue;
        const px = ox + x * cell, py = oy + y * cell;
        c.fillStyle = roleFill[level.rooms[level.roomOf[i]]?.role] || '#243042';
        c.fillRect(px, py, size, size);
        if (blocked[i]) {
          c.fillStyle = '#5B6B82';
          c.fillRect(px, py, size, size);
        }
        if (!explored[i]) {
          c.fillStyle = 'rgba(8,12,18,0.34)';
          c.fillRect(px, py, size, size);
        }
        if (cells[i - 1] === TILE_WALL) { c.moveTo(px, py); c.lineTo(px, py + cell); }
        if (cells[i + 1] === TILE_WALL) { c.moveTo(px + cell, py); c.lineTo(px + cell, py + cell); }
        if (cells[i - w] === TILE_WALL) { c.moveTo(px, py); c.lineTo(px + cell, py); }
        if (cells[i + w] === TILE_WALL) { c.moveTo(px, py + cell); c.lineTo(px + cell, py + cell); }
      }
      c.stroke();
      if (full) {
        c.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        for (const a of roomAnchors(level)) {
          // The vault and the exit already carry their own markers.
          const drop = a.role === 'vault' || a.role === 'extraction' ? 24 : 0;
          c.strokeStyle = 'rgba(10,15,22,0.85)';
          c.lineWidth = 3;
          c.strokeText(a.name.toUpperCase(), ox + a.x * cell, oy + a.y * cell + drop);
          c.fillStyle = a.role === 'extraction' ? '#6FD8A2' : a.role === 'vault' ? '#F0C978' : '#C6D4E6';
          c.fillText(a.name.toUpperCase(), ox + a.x * cell, oy + a.y * cell + drop);
        }
      }
      plan = this.plans[id] = { level, reveal: sim.lastRevealTile, canvas };
    }
    ctx.drawImage(plan.canvas, 0, 0);
    if (!full && !sim.quotaMet) return;
    // Every way out, drawn the way the facility check walked it.
    level.heist.routes.forEach((route, k) => {
      ctx.strokeStyle = `rgba(82,199,140,${(sim.quotaMet ? 0.85 : 0.4) - k * 0.1})`;
      ctx.lineWidth = full ? 2 : 1.4;
      ctx.setLineDash(k ? [3, 5] : [8, 5]);
      ctx.beginPath();
      for (const i of route) ctx.lineTo(ox + (i % w + 0.5) * cell, oy + (Math.floor(i / w) + 0.5) * cell);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  // Shared architectural facility map for the HUD minimap and the full
  // blueprint [Tab].
  renderBlueprint(canvas, full) {
    const scene = this.game;
    if (!scene) return;
    const sim = scene.session.sim;
    const ctx = canvas.getContext('2d');
    const pad = full ? 28 : 14;
    const cell = Math.min((canvas.width - pad * 2) / sim.width, (canvas.height - pad * 2) / sim.height);
    const ox = (canvas.width - sim.width * cell) * 0.5;
    const oy = (canvas.height - sim.height * cell) * 0.5;
    const toPx = (pos) => [ox + (pos[0] / 32) * cell, oy + (pos[1] / 32) * cell];

    ctx.fillStyle = '#0D131D';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (full) {
      ctx.strokeStyle = 'rgba(126,184,224,0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 0; gx < canvas.width; gx += 24) { ctx.moveTo(gx, 0); ctx.lineTo(gx, canvas.height); }
      for (let gy = 0; gy < canvas.height; gy += 24) { ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); }
      ctx.stroke();
    }

    const roleFill = {
      office: '#253145', lounge: '#273244', lab: '#20363E', server: '#1F2C48',
      security: '#362A34', vault: '#363022', utility: '#282E38', corridor: '#1F2735', extraction: '#1C3B31',
    };

    const h = sim.level.heist;
    if (h) this.drawPlan(ctx, sim, full, roleFill, ox, oy, cell);
    else for (const room of sim.level.rooms) {
      ctx.fillStyle = roleFill[room.role] || '#232C3B';
      ctx.fillRect(ox + (room.x + 1) * cell, oy + (room.y + 1) * cell, (room.width - 2) * cell, (room.height - 2) * cell);
    }

    for (let y = 0; y < sim.height && !h; y++) {
      for (let x = 0; x < sim.width; x++) {
        const i = y * sim.width + x;
        const t = sim.level.grid.cells[i];
        const px = ox + x * cell;
        const py = oy + y * cell;
        if (t === TILE_WALL) {
          ctx.fillStyle = '#4B5B76';
          ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
        } else if (t === TILE_DOOR) {
          ctx.fillStyle = '#74B8DC';
          ctx.fillRect(px + cell * 0.12, py + cell * 0.12, Math.max(2, cell * 0.76), Math.max(2, cell * 0.76));
        } else {
          if (!sim.explored[i]) {
            ctx.fillStyle = 'rgba(8,12,18,0.38)';
            ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
          }
          if (full && sim.blocked[i]) {
            ctx.fillStyle = 'rgba(13,18,27,0.72)';
            ctx.fillRect(px + 1, py + 1, Math.max(1, cell - 2), Math.max(1, cell - 2));
          }
        }
      }
    }

    if (full && !h) {
      ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const room of sim.level.rooms) {
        const cx = ox + (room.x + room.width * 0.5) * cell;
        const cy = oy + (room.y + room.height * 0.5) * cell;
        const label = room.roomId === 0 ? 'START · OFFICE' : room.role === 'extraction' ? 'EXTRACTION' : room.role.toUpperCase();
        ctx.fillStyle = room.role === 'extraction' ? 'rgba(82,199,140,0.68)' : 'rgba(205,220,240,0.42)';
        ctx.fillText(label, cx, cy);
      }
    }

    if (full && scene.session.path.length > 1) {
      ctx.strokeStyle = 'rgba(134,191,224,0.52)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      scene.session.path.forEach((p, idx) => {
        const [x, y] = toPx(p);
        if (idx) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }

    for (const cam of sim.level.cameras) {
      const [cx, cy] = toPx(cam.position);
      const r = full ? cell * 3.4 : cell * 2.4;
      ctx.fillStyle = cam.disabledFor > 0 ? 'rgba(157,140,224,0.22)' : cam.detected ? 'rgba(224,82,99,0.42)' : 'rgba(148,176,208,0.24)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, cam.angle - 0.55, cam.angle + 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = cam.disabledFor > 0 ? '#9D8CE0' : '#9EB8D4';
      ctx.beginPath();
      ctx.arc(cx, cy, full ? 3.5 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const g of sim.level.guards) {
      const [gx, gy] = toPx(g.position);
      if (full && g.patrol.length > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(224,82,99,0.34)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        g.patrol.forEach((pt, idx) => {
          const [px, py] = toPx(pt);
          if (idx) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      const col = g.mode === 4 ? '#FF5466' : g.awareness > 0.05 ? '#E6B24C' : '#D96B78';
      if (g.mode === 4) {
        ctx.strokeStyle = 'rgba(255,84,102,0.5)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(gx, gy, full ? 9 : 6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(gx, gy, full ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = full ? 2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + Math.cos(g.facing) * (full ? 12 : 7), gy + Math.sin(g.facing) * (full ? 12 : 7));
      ctx.stroke();
    }

    if (h && !h.vault.completed) {
      const [x, y] = toPx(h.vault.position);
      const r = full ? 10 : 6;
      ctx.fillStyle = '#101B28';
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.strokeStyle = h.alarmTick == null ? '#ADBBCB' : '#F6C958';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold ' + (full ? 13 : 9) + 'px monospace';
      ctx.fillText(h.alarmTick == null ? String(h.keys.length - sim.hacksCompleted) : 'V', x, y);
    }
    for (const d of sim.drones) {
      const [x, y] = toPx(d.position);
      ctx.strokeStyle = d.disabledFor ? '#A894F1' : '#FF6379';
      ctx.strokeRect(x - 4, y - 4, 8, 8);
    }
    for (const term of h ? h.keys : sim.level.terminals) {
      if (!term.completed && sim.quotaMet) continue;
      const [tx, ty] = toPx(term.position);
      if (term.completed) {
        ctx.fillStyle = 'rgba(82,199,140,0.55)';
        ctx.beginPath();
        ctx.arc(tx, ty, full ? 4.5 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = term.system ? '#A894F1' : '#E6B24C';
        ctx.strokeStyle = '#FFF0C2';
        ctx.lineWidth = full ? 1.8 : 1.1;
        const s = full ? 6.5 : 4.2;
        ctx.beginPath();
        ctx.moveTo(tx, ty - s);
        ctx.lineTo(tx + s, ty);
        ctx.lineTo(tx, ty + s);
        ctx.lineTo(tx - s, ty);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (full) {
          ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = '#FFE8A6';
          ctx.textAlign = 'left';
          ctx.fillText(h ? (term.system ? '★' : 'K' + (term.terminalId + 1)) : `+${term.value}`, tx + 9, ty + 1);
        }
      }
    }

    const [ex, ey] = toPx(sim.level.extraction);
    ctx.strokeStyle = sim.quotaMet ? '#52C78C' : 'rgba(82,199,140,0.55)';
    ctx.lineWidth = full ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.arc(ex, ey, full ? 10 : 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = sim.quotaMet ? '#52C78C' : 'rgba(82,199,140,0.45)';
    ctx.beginPath();
    ctx.arc(ex, ey, full ? 4.5 : 2.8, 0, Math.PI * 2);
    ctx.fill();

    if (scene.ghost && this.app.store.settings.ghost && scene.session.controller === 'human') {
      const idx = Math.min(Math.floor(scene.ghost.samples.length / 7) - 1, Math.floor(sim.elapsedTicks / scene.ghost.stride));
      if (idx >= 0) {
        const [gx, gy] = toPx([scene.ghost.samples[idx * 7], scene.ghost.samples[idx * 7 + 1]]);
        ctx.strokeStyle = '#8AC4E6';
        ctx.lineWidth = full ? 2.2 : 1.6;
        ctx.beginPath();
        ctx.arc(gx, gy, full ? 6.5 : 4.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const [px, py] = toPx(sim.player);
    const heading = Math.atan2(sim.heading[1], sim.heading[0]);
    ctx.strokeStyle = 'rgba(236,242,250,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px, py, full ? cell * 3.2 : cell * 2.2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(heading);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(full ? 8.5 : 6, 0);
    ctx.lineTo(full ? -5.5 : -4, full ? -5 : -3.5);
    ctx.lineTo(full ? -2.8 : -2, 0);
    ctx.lineTo(full ? -5.5 : -4, full ? 5 : 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  toast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
  }

  async share() {
    const map = this.game.map;
    const url = new URL(location.href.startsWith('http') ? location.href : SITE);
    url.hash = '';
    url.search = map.id === 'random' ? `?level=${map.tier}&seed=${map.seed}&mode=play` : `?map=${map.id}&mode=play`;
    url.searchParams.set('layout', this.game.tactical ? HEIST_LAYOUT : 'v1');
    const link = url.toString();
    try {
      if (navigator.share) { await navigator.share({ title: 'Ghostline', text: `Try ${mapTitle(map)} (Level ${map.tier}) against the neural policy.`, url: link }); return; }
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(link); this.toast('Mission link copied to clipboard.'); return; }
    } catch (_) {}
    this.toast(`Share link: ${link}`);
  }
}
