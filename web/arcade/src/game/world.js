// Architectural Noir world renderer.
// - Baked facility layer (tiles.js) under one soft light pass: guard flashlight
//   beams, thin camera scanning fans, alarm beacons and emergency pools merge
//   with a max blend and are screen-composited, so overlapping cones never pile
//   up into noise.
// - State-coloured security (calm neutral, amber suspicious, red alert) with
//   awareness rings, search/radio/offline badges and camera sweep extents.
// - Player-centric threat arcs, hack beam, dash dust, noise ripples, pulse
//   shockwave, extraction beam, and a human-play objective compass.
// - Critically damped lookahead camera with hack zoom-in and alarm zoom-out.
// - Fog of war: live sight in full colour, explored memory muted, unexplored dark.
//   Fog, vignette, alarm tint and flashes share one half-resolution canvas and
//   a single upscaled blit, and the light pass blits only its lit bounds.
// - AI-only sensor overlays (LiDAR, 15x15 tensor, waypoint, off-screen
//   pointers) draw only while the policy is in control.
// The renderer only reads simulation state.

import {
  CAMERA_VISION_COSINE, CAMERA_VISION_DISTANCE, GUARD_MODE, GUARD_VISION_BASE_DISTANCE,
  GUARD_VISION_COSINE, GUARD_VISION_DISTANCE_PER_ALERT, HACK_RADIUS, LOCAL_GRID_SIZE,
  PLAYER_PERCEPTION_DISTANCE, PULSE_DISABLE_SECONDS, PULSE_RADIUS, RAY_COUNT, TILE_SIZE, TRACE_MAX,
} from '../core/config.js';
import { GRADE_COLORS, UI, hexToRgb, rgba } from '../engine/palette.js';
import { makeCanvas } from '../engine/draw.js';
import { BAKE_SCALE, prerenderLevel } from './tiles.js';
import { buildOccluders, castVisibilityPolygon, castVisionCone, hasAnalyticLOS } from './visibility.js';
import { facingIndex, sprites } from './sprites.js';

const CAMERA_HALF = Math.acos(CAMERA_VISION_COSINE);
const GUARD_HALF = Math.acos(GUARD_VISION_COSINE);
const { CHASE, SUSPICIOUS, INVESTIGATE, SEARCH, RETURN } = GUARD_MODE;
const TAU = Math.PI * 2;
const ALERT = 2;
const LOCKDOWN = 3;
const MONO = '"JetBrains Mono", ui-monospace, monospace';
const LIGHT_SCALE = 0.5;
const SCAN_STEPS = 40;
// Light-pass colours by state: calm neutral, amber suspicious, red alert
const BEAM_RGB = ['255,236,210', '246,168,62', '240,62,80'];
const FAN_RGB = ['190,218,255', '246,168,62', '240,62,80'];
const EDGE_RGBA = ['rgba(225,234,248,', 'rgba(246,176,72,', 'rgba(240,74,92,'];
const GRADE_LABELS = ['I', 'II', 'III'];
const THREAT_RGBA = ['rgba(230,178,76,', 'rgba(223,139,62,', 'rgba(224,82,99,'];
const GUARD_LIGHT = [0.24, 0.36, 0.52];
const CAM_EDGE_A = [0.36, 0.8, 0.92];
const GUARD_EDGE_A = [0.2, 0.42, 0.62];
const CAMERA_LIGHT = [0.12, 0.26, 0.42];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const isWary = (mode) => mode === SUSPICIOUS || mode === INVESTIGATE || mode === SEARCH;

// Critically damped spring, implicit Euler: stable for any frame time.
function spring(s, target, omega, dt) {
  const f = 1 + 2 * dt * omega;
  const hoo = dt * omega * omega;
  const hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  const x = (f * s.x + dt * s.v + hhoo * target) * det;
  s.v = (s.v + hoo * (target - s.x)) * det;
  s.x = x;
}

const glowCache = new Map();
function glow(rgb) {
  let sprite = glowCache.get(rgb);
  if (sprite) return sprite;
  const [canvas, g] = makeCanvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.3, `rgba(${rgb},0.42)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowCache.set(rgb, canvas);
  return canvas;
}

const hexGlow = new Map();
function glowHex(hex) {
  let sprite = hexGlow.get(hex);
  if (!sprite) {
    sprite = glow(hexToRgb(hex).join(','));
    hexGlow.set(hex, sprite);
  }
  return sprite;
}

let beaconBeam = null;
function beaconSprite() {
  if (beaconBeam) return beaconBeam;
  const [canvas, g] = makeCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 3, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,72,84,0.95)');
  grad.addColorStop(1, 'rgba(255,72,84,0)');
  g.fillStyle = grad;
  for (const a of [0, Math.PI]) {
    g.beginPath();
    g.moveTo(64, 64);
    g.arc(64, 64, 64, a - 0.34, a + 0.34);
    g.closePath();
    g.fill();
  }
  beaconBeam = canvas;
  return canvas;
}

export class WorldRenderer {
  constructor() {
    this.sim = null;
    this.theme = null;
    this.occluders = null;
    this.session = null;
    this.camera = { x: 0, y: 0, shake: 0, zoom: 1.1 };
    this.rig = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 }, z: { x: 1.1, v: 0 } };
    this.look = [0, 0];
    this.userZoom = 1.0;
    this.viewInsets = { left: 0, right: 0, top: 0, bottom: 0 };
    this.mousePeek = { x: 0, y: 0 };
    this.time = 0;
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.trail = [];
    this.pending = [];
    this.flash = { color: UI.white, alpha: 0 };
    this.hurt = 0;
    this.hitStop = 0;
    this.alarm = { phase: 0, level: 0, kick: 0 };
    this.extractGlow = 0;
    this.reducedMotion = false;
    this.shakeEnabled = true;
    this.maskCanvas = null;
    this.maskCtx = null;
    this.light = null;
    this.lightCtx = null;
    this.exploredCanvas = null;
    this.exploredCtx = null;
    this.view = { x: 0, y: 0, w: 800, h: 600, zoom: 1.1 };
    this.derived = { phase: 0, exposure: 0, threats: [] };
    this.threatPool = [];
    this.gpos = [];
    this.glos = [];
    this.cvis = [];
    this.cones = [];
    this.coneCount = 0;
    this.actors = [];
    this.grads = new Map();
    this.vignette = null;
    this.lightBox = [0, 0, 0, 0];
    this.doors = [];
  }

  setSim(sim, theme) {
    this.sim = sim;
    this.theme = theme;
    this.session = null;
    this.occluders = buildOccluders(sim);
    this.doors = [];
    this.bakeLevel();
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.trail = [];
    this.pending = [];
    this.flash = { color: UI.white, alpha: 0 };
    this.hurt = 0;
    this.hitStop = 0;
    this.alarm = { phase: 0, level: 0, kick: 0 };
    this.extractGlow = 0;
    this.guardAnim = sim.level.guards.map(() => ({ phase: 0, pop: 0, lastMode: 0, radio: 0, back: 0 }));
    this.camFx = sim.level.cameras.map(() => ({ pop: 0, offMax: PULSE_DISABLE_SECONDS, lastOff: 0, spark: 0 }));
    this.runnerAnim = { phase: 0, facing: 2 };
    this.look[0] = 0;
    this.look[1] = 0;
    this.snapCamera = true;
    this.ambientTimer = 0;
    this.trailTimer = 0;
    this.initExploredCanvas();
  }

  bakeLevel() {
    if (!this.sim || !this.theme) return;
    const baked = prerenderLevel(this.sim.level, this.theme);
    this.layer?.dispose();
    this.layer = baked;
    this.layerWidth = baked.width;
    this.layerHeight = baked.height;
    this.twinkles = baked.twinkles;
    this.beacons = baked.beacons;
    this.pools = baked.pools;
    const previous = this.doors;
    this.doors = baked.doors;
    if (previous.length === this.doors.length) this.doors.forEach((door, i) => { door.open = previous[i].open; });
    this.atlasVersion = baked.atlasVersion;
  }

  initExploredCanvas() {
    const sim = this.sim;
    if (!sim) return;
    const scale = 4;
    [this.exploredCanvas, this.exploredCtx] = makeCanvas(sim.width * scale, sim.height * scale);
    this.exploredScale = scale;
    this.syncExploredCanvas(true);
  }

  syncExploredCanvas(force = false) {
    const sim = this.sim;
    if (!sim || !this.exploredCtx) return;
    if (!force && this.lastReveal === sim.lastRevealTile) return;
    this.lastReveal = sim.lastRevealTile;
    const exp = sim.explored;
    const ctx = this.exploredCtx;
    const s = this.exploredScale;
    if (force) this.painted = new Uint8Array(exp.length);
    ctx.fillStyle = '#ffffff';
    for (let ty = 0; ty < sim.height; ty++) {
      for (let tx = 0; tx < sim.width; tx++) {
        if (exp[ty * sim.width + tx] && !this.painted[ty * sim.width + tx]) {
          this.painted[ty * sim.width + tx] = 1;
          ctx.beginPath();
          ctx.arc((tx + 0.5) * s, (ty + 0.5) * s, s * 0.85, 0, TAU);
          ctx.fill();
        }
      }
    }
  }

  adjustZoom(delta) {
    const factor = delta > 0 ? 0.92 : 1.09;
    this.userZoom = clamp(this.userZoom * factor, 0.7, 1.75);
  }

  // ---------------------------------------------------------------- events
  ingest(events) {
    const sim = this.sim;
    if (!sim) return;
    for (const event of events) {
      const { x, y, value } = event;
      switch (event.kind) {
        case 'dash_noise':
          // Faint ripple at the true hearing radius plus a crisp boot-burst ring
          this.ring(x, y, value > 0 ? value : 120, UI.runner, 0.6, 0.2, 2);
          this.ring(x, y, 26, UI.runner, 0.3, 0.42);
          break;
        case 'dash':
          this.dust(x, y, 5);
          break;
        case 'pulse':
          this.ring(x, y, PULSE_RADIUS, UI.violet, 0.5, 0.75, 1);
          this.burst(x, y - 10, 14, UI.violet, 105, 0.45);
          this.shake(3.5);
          this.setFlash(UI.violet, 0.12);
          // Cameras inside the wave short out as the crest reaches them
          sim.level.cameras.forEach((cam, i) => {
            const d = Math.hypot(cam.position[0] - x, cam.position[1] - y);
            if (d > PULSE_RADIUS + 4) return;
            const fx = this.camFx[i];
            fx.offMax = Math.max(0.5, cam.disabledFor || PULSE_DISABLE_SECONDS);
            fx.lastOff = Math.max(0.01, cam.disabledFor);
            this.pending.push({ t: (d / PULSE_RADIUS) * 0.32, x: cam.position[0], y: cam.position[1] - 8 });
          });
          break;
        case 'hack_tick':
          this.burst(x, y - 12, 2, UI.amber, 24, 0.35, -20);
          break;
        case 'vault_open': {
          const [vx, vy] = sim.level.heist.vault.position;
          for (let i = 0; i < 3; i++) this.ring(vx, vy, 110 + i * 70, i ? UI.red : UI.amber, 0.9 + i * 0.25, 0.7);
          this.burst(vx, vy - 12, 22, UI.amber, 120, 0.8);
          this.setFlash(UI.red, 0.2);
          this.shake(5);
          this.alarm.kick = 1;
          break;
        }
        case 'system_offline':
          this.ring(x, y, 190, UI.violet, 0.8, 0.6, 1);
          this.text(sim.level.heist.design.label.toUpperCase(), x, y - 44, UI.violet, 2.2);
          break;
        case 'backup':
          this.text('BACKUP MOVING', x, y - 46, UI.red, 1.6);
          this.alarm.kick = 1;
          break;
        case 'pursuit':
          if (this.guardAnim[value]) this.guardAnim[value].pop = 1;
          this.ring(x, y - 10, 30, UI.red, 0.45, 0.8);
          break;
        case 'escape': {
          const [vx, vy] = sim.level.heist.vault.position;
          this.ring(vx, vy, 120, UI.green, 0.8, 0.6);
          this.text('GET OUT', x, y - 46, UI.green, 1.8);
          this.setFlash(UI.green, 0.14);
          break;
        }
        case 'hack_complete':
          this.dataStream(x, y, value);
          this.text(sim.level.heist ? (sim.quotaMet ? 'VAULT SECURED' : `KEY ${sim.hacksCompleted}/${sim.level.heist.keys.length}`) : `+${value} DATA`, x, y - 30, UI.amber, 1.3);
          this.ring(x, y, 36, UI.amber, 0.42, 0.55);
          this.ring(x, y - 10, 18, '#F7DC94', 0.22, 0.9);
          this.burst(x, y - 12, 10, '#F7DC94', 90, 0.4);
          break;
        case 'quota_met':
          this.ring(x, y, 62, UI.green, 0.65, 0.52);
          this.burst(x, y - 16, 20, UI.green, 95, 0.8);
          this.text(sim.level.heist ? 'EXIT OPEN' : 'QUOTA SECURED', x, y - 36, UI.green, 1.8);
          break;
        case 'detected':
          if (value >= 0.5) {
            this.text('CAMERA LOCK', x, y - 40, UI.red, 1.15);
            this.ring(x, y, 52, UI.red, 0.45, 0.6);
          } else {
            this.text('DETECTED', x, y - 42, UI.red, 1.0);
          }
          this.setFlash(UI.red, 0.14);
          break;
        case 'damage':
          this.burst(x, y - 12, 18, UI.red, 100, 0.48);
          this.text('-1 INTEGRITY', x, y - 40, UI.red, 1.15);
          this.shake(7);
          this.setFlash(UI.red, 0.28);
          this.hurt = 1;
          this.hitStop = 0.05;
          break;
        case 'drone_warning':
          this.text('DRONE INBOUND', x, y - 40, UI.orange, 1.8);
          break;
        case 'drone_deployed':
          this.ring(x, y, 44, UI.red, 0.55, 0.48);
          this.burst(x, y, 16, UI.orange, 80, 0.6);
          break;
        case 'lockdown':
          this.setFlash(UI.red, 0.24);
          this.shake(4.5);
          this.alarm.kick = 1;
          break;
        case 'extracted':
          this.burst(x, y - 12, 36, UI.green, 120, 1.1, -25);
          this.ring(x, y, 72, UI.green, 0.8, 0.55);
          this.setFlash(UI.green, 0.16);
          this.extractGlow = 1.8;
          break;
        case 'failure':
          this.setFlash(UI.red, 0.32);
          this.shake(8);
          break;
        case 'guard_suspicious':
        case 'guard_investigating':
        case 'guard_searching':
          if (this.guardAnim[value]) this.guardAnim[value].pop = 1;
          this.ring(x, y - 46, 14, UI.amber, 0.35, 0.5);
          break;
        case 'guard_alerted':
          if (this.guardAnim[value]) this.guardAnim[value].pop = 1;
          this.ring(x, y - 20, 34, UI.red, 0.45, 0.6);
          break;
        case 'guard_returning':
          if (this.guardAnim[value]) this.guardAnim[value].back = 1.4;
          break;
        case 'radio':
          if (this.guardAnim[value]) this.guardAnim[value].radio = 1.8;
          this.ring(x, y - 46, 22, UI.runner, 0.5, 0.45, 2);
          break;
        case 'camera_noticing':
          if (this.camFx[value]) this.camFx[value].pop = 1;
          this.ring(x, y - 6, 16, UI.amber, 0.35, 0.5);
          break;
        case 'camera_lock':
          if (this.camFx[value]) this.camFx[value].pop = 1;
          this.ring(x, y - 6, 40, UI.red, 0.5, 0.6);
          break;
        case 'camera_offline':
          this.cameraOffline(value);
          break;
        case 'alarm_phase':
          if (value > this.alarm.phase) {
            this.alarm.kick = 1;
            if (value >= ALERT) this.setFlash(UI.red, 0.08);
          }
          break;
        default:
          break;
      }
    }
  }

  cameraOffline(i) {
    const fx = this.camFx[i];
    const cam = this.sim.level.cameras[i];
    if (!fx || !cam) return;
    fx.offMax = Math.max(0.5, cam.disabledFor || PULSE_DISABLE_SECONDS);
    if (fx.lastOff > 0) return;
    fx.lastOff = Math.max(0.01, cam.disabledFor);
    this.sparks(cam.position[0], cam.position[1] - 8, 12);
    this.ring(cam.position[0], cam.position[1] - 6, 26, UI.violet, 0.4, 0.6);
  }

  shake(amount) {
    if (this.shakeEnabled && !this.reducedMotion) this.camera.shake = Math.max(this.camera.shake, amount);
  }

  setFlash(color, alpha) {
    this.flash.color = color;
    this.flash.alpha = Math.max(this.flash.alpha, alpha);
  }

  ring(x, y, max, color, life, alpha, style = 0) {
    this.rings.push({ x, y, r: 0, max, color, life, alpha, style, age: 0 });
  }

  burst(x, y, count, color, speed, life, gravity = 45) {
    const n = this.reducedMotion ? Math.ceil(count / 3) : count;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.15,
        life: life * (0.5 + Math.random() * 0.5), age: 0, color, size: Math.random() < 0.35 ? 2.2 : 1.4, drag: 2.8, gravity,
      });
    }
  }

  sparks(x, y, count) {
    const n = this.reducedMotion ? Math.ceil(count / 3) : count;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = 40 + Math.random() * 90;
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.25 + Math.random() * 0.3, age: 0,
        color: Math.random() < 0.5 ? '#F4F0FF' : UI.violet, size: 1.4, drag: 2, gravity: 260,
      });
    }
  }

  dust(x, y, count) {
    const n = this.reducedMotion ? 1 : count;
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 10, y: y + 2 + Math.random() * 3, vx: (Math.random() - 0.5) * 30, vy: -6 - Math.random() * 10,
        life: 0.35 + Math.random() * 0.3, age: 0, color: 'rgba(196,208,224,0.42)', size: 2 + Math.random() * 2, drag: 4, gravity: 0,
      });
    }
  }

  dataStream(x, y, value) {
    for (let i = 0; i < 10 + value * 5; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 14, y: y - 14 + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 65, vy: -40 - Math.random() * 40,
        life: 0.6 + Math.random() * 0.35, age: 0, color: Math.random() < 0.45 ? '#F7DC94' : UI.amber,
        size: 2, drag: 1.5, homing: true,
      });
    }
  }

  // A repeat of a callout that is still on screen refreshes it instead of stacking.
  text(message, x, y, color, life = 1.2) {
    for (const t of this.texts) {
      if (t.message !== message || t.age > 0.9) continue;
      t.x = x;
      t.y = y;
      t.age = Math.min(t.age, 0.12);
      t.life = life;
      return;
    }
    // Different callouts landing together stack upward instead of overlapping
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const t of this.texts) {
        if (Math.abs(t.x - x) < 70 && Math.abs(t.y - y) < 13) {
          y = t.y - 13;
          moved = true;
        }
      }
      if (!moved) break;
    }
    this.texts.push({ message, x, y, color, life, age: 0 });
  }

  // ---------------------------------------------------------------- status
  // Session security status when the Security monitor is present, otherwise
  // the same summary derived read-only from the simulation.
  readStatus() {
    const s = this.session;
    const status = s && s.sim === this.sim && s.security ? s.security.status : null;
    return status || this.deriveStatus();
  }

  deriveStatus() {
    const sim = this.sim;
    const out = this.derived;
    const threats = out.threats;
    let n = 0;
    let phase = 0;
    let exposure = 0;
    const push = (kind, index, pos, awareness, mode) => {
      const t = this.threatPool[n] || (this.threatPool[n] = {});
      t.kind = kind;
      t.index = index;
      t.x = pos[0];
      t.y = pos[1];
      t.awareness = awareness;
      t.mode = mode;
      threats[n++] = t;
    };
    sim.level.guards.forEach((g, i) => {
      if (g.mode === CHASE) phase = Math.max(phase, ALERT);
      else if (isWary(g.mode)) phase = Math.max(phase, 1);
      exposure = Math.max(exposure, g.awareness);
      if (g.awareness > 0.02 || g.mode === CHASE) push('guard', i, g.position, g.awareness, g.mode);
    });
    sim.level.cameras.forEach((c, i) => {
      if (c.disabledFor > 0) return;
      if (c.detected) phase = Math.max(phase, ALERT);
      else if (c.awareness > 0.05) phase = Math.max(phase, 1);
      exposure = Math.max(exposure, c.awareness);
      if (c.awareness > 0.02 || c.detected) push('camera', i, c.position, c.awareness, c.detected ? 1 : 0);
    });
    sim.drones.forEach((d, i) => push('drone', i, d.position, d.disabledFor > 0 ? 0 : 1, d.disabledFor > 0 ? 0 : 1));
    if (sim.lockdown || sim.trace >= TRACE_MAX) phase = LOCKDOWN;
    threats.length = n;
    out.phase = phase;
    out.exposure = exposure;
    return out;
  }

  computeZoom(viewW, viewH) {
    // Frame roughly a room plus its neighbours (~1000 x 640 world px), area-matched
    const availW = Math.max(200, viewW - this.viewInsets.left - this.viewInsets.right);
    const availH = Math.max(160, viewH - this.viewInsets.top - this.viewInsets.bottom);
    const fit = Math.sqrt((availW * availH) / 640000);
    return clamp(Math.min(fit, Math.min(availW, availH) / 330), 0.72, 1.6) * this.userZoom;
  }

  // ---------------------------------------------------------------- update
  update(dt, viewW, viewH, options = {}) {
    const sim = this.sim;
    if (!sim) return;
    if (this.atlasVersion !== sprites.loadedCount) this.bakeLevel();
    if (options.session) this.session = options.session;

    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt);
      dt *= 0.2;
    }
    this.time += dt;
    const focusMode = Boolean(options.focus);
    const motion = !this.reducedMotion;

    // Alarm escalation eases in fast and relaxes slowly back to calm
    const phase = focusMode ? 0 : this.readStatus().phase | 0;
    const alarm = this.alarm;
    if (phase > alarm.phase) alarm.kick = 1;
    alarm.phase = phase;
    alarm.level += (phase - alarm.level) * (1 - Math.exp(-dt * (phase > alarm.level ? 4 : 1.1)));
    alarm.kick = Math.max(0, alarm.kick - dt * 1.3);

    // Camera rig: smoothed look-ahead, hack zoom-in, alarm zoom-out
    const hacking = !focusMode && sim.activeHack !== null && !sim.terminated && !sim.truncated;
    let zoomTarget = this.computeZoom(viewW, viewH);
    if (motion && hacking) zoomTarget *= 1.12;
    else if (motion && phase >= ALERT) zoomTarget *= 0.92;
    const focus = options.focus || sim.player;
    const lk = 1 - Math.exp(-dt * 2.4);
    const lead = !focusMode && motion;
    this.look[0] += ((lead ? clamp(sim.velocity[0] * 0.42, -84, 84) : 0) - this.look[0]) * lk;
    this.look[1] += ((lead ? clamp(sim.velocity[1] * 0.34, -60, 60) : 0) - this.look[1]) * lk;
    let fx = focus[0] + this.look[0] + (options.mousePeek ? this.mousePeek.x : 0);
    let fy = focus[1] + this.look[1] + (options.mousePeek ? this.mousePeek.y : 0) - 6;
    if (hacking) {
      const term = sim.level.terminals.find((t) => t.terminalId === sim.activeHack);
      if (term) {
        fx += (term.position[0] - focus[0]) * 0.35;
        fy += (term.position[1] - focus[1]) * 0.35;
      }
    }
    const rig = this.rig;
    if (this.snapCamera) {
      rig.z.x = zoomTarget;
      rig.x.x = fx;
      rig.y.x = fy;
      rig.x.v = 0;
      rig.y.v = 0;
      rig.z.v = 0;
      this.snapCamera = false;
    } else {
      spring(rig.z, zoomTarget, 3.4, dt);
      spring(rig.x, fx, 5.2, dt);
      spring(rig.y, fy, 5.2, dt);
    }
    const zoom = rig.z.x;
    const inset = this.viewInsets;
    const worldViewW = viewW / zoom;
    const worldViewH = viewH / zoom;
    const leftW = inset.left / zoom;
    const rightW = inset.right / zoom;
    const topW = inset.top / zoom;
    const botW = inset.bottom / zoom;
    const centerX = (leftW + worldViewW - rightW) * 0.5;
    const centerY = (topW + worldViewH - botW) * 0.5;
    const availW = worldViewW - leftW - rightW;
    const availH = worldViewH - topW - botW;
    this.camera.zoom = zoom;
    this.camera.x = this.layerWidth <= availW ? this.layerWidth * 0.5 - centerX
      : clamp(rig.x.x - centerX, -leftW - 24, this.layerWidth - worldViewW + rightW + 24);
    this.camera.y = this.layerHeight <= availH ? this.layerHeight * 0.5 - centerY
      : clamp(rig.y.x - centerY, -topW - 24, this.layerHeight - worldViewH + botW + 24);

    this.camera.shake = Math.max(0, this.camera.shake - dt * 28);
    this.flash.alpha = Math.max(0, this.flash.alpha - dt * 2.4);
    this.hurt = Math.max(0, this.hurt - dt * 1.8);
    this.extractGlow += ((sim.quotaMet ? 1 : 0) - this.extractGlow) * (1 - Math.exp(-dt * 1.6));

    // Runner animation, after-images and dash dust
    const speed = Math.hypot(sim.velocity[0], sim.velocity[1]);
    this.runnerAnim.facing = facingIndex(Math.atan2(sim.heading[1], sim.heading[0]));
    this.runnerAnim.phase = speed > 10 ? this.runnerAnim.phase + dt * (speed / 12) : 0;
    if (speed > 170 && !focusMode) {
      this.trailTimer += dt;
      if (this.trailTimer > 0.045) {
        this.trailTimer = 0;
        this.trail.push({ x: sim.player[0], y: sim.player[1], pose: sprites.resolveRunnerPose(sim, this.runnerAnim), age: 0 });
        if (motion) this.dust(sim.player[0], sim.player[1], 1);
      }
    }
    let n = 0;
    for (const ghost of this.trail) {
      ghost.age += dt;
      if (ghost.age < 0.24) this.trail[n++] = ghost;
    }
    this.trail.length = n;

    // Guard and camera transitions (work with or without derived security events)
    sim.level.guards.forEach((guard, i) => {
      const anim = this.guardAnim[i];
      const gSpeed = Math.hypot(guard.velocity[0], guard.velocity[1]);
      anim.phase = gSpeed > 4 ? anim.phase + dt * (gSpeed / 12) : 0;
      if (guard.mode !== anim.lastMode) {
        if (guard.mode !== RETURN && guard.mode !== 0) anim.pop = 1;
        else if (anim.lastMode !== RETURN && anim.lastMode !== 0) anim.back = 1.4;
        if (guard.mode === INVESTIGATE && guard.stimulus === 'radio') anim.radio = Math.max(anim.radio, 1.6);
        anim.lastMode = guard.mode;
      }
      anim.pop = Math.max(0, anim.pop - dt * 3.2);
      anim.radio = Math.max(0, anim.radio - dt);
      anim.back = Math.max(0, anim.back - dt);
    });
    sim.level.cameras.forEach((cam, i) => {
      const cfx = this.camFx[i];
      if (cam.disabledFor > 0 && cfx.lastOff <= 0) this.cameraOffline(i);
      cfx.lastOff = cam.disabledFor;
      cfx.offMax = Math.max(cfx.offMax, cam.disabledFor);
      cfx.pop = Math.max(0, cfx.pop - dt * 3);
      if (cam.disabledFor > 0 && motion && this.inView(cam.position[0], cam.position[1], 20)) {
        cfx.spark -= dt;
        if (cfx.spark <= 0) {
          cfx.spark = 0.3 + Math.random() * 0.7;
          this.sparks(cam.position[0] + (Math.random() - 0.5) * 8, cam.position[1] - 10, 3);
        }
      }
    });
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const hit = this.pending[i];
      hit.t -= dt;
      if (hit.t > 0) continue;
      this.sparks(hit.x, hit.y, 12);
      this.ring(hit.x, hit.y + 2, 26, UI.violet, 0.4, 0.7);
      this.pending.splice(i, 1);
    }

    for (const door of this.doors) {
      const cx = (door.tx + 0.5) * TILE_SIZE;
      const cy = (door.ty + 0.5) * TILE_SIZE;
      let near = Math.hypot(sim.player[0] - cx, sim.player[1] - cy) < 56;
      for (const g of sim.level.guards) if (Math.hypot(g.position[0] - cx, g.position[1] - cy) < 56) near = true;
      for (const d of sim.drones) if (Math.hypot(d.position[0] - cx, d.position[1] - cy) < 56) near = true;
      door.open = clamp(door.open + (near ? dt * 7 : -dt * 3.5), 0, 1);
    }

    n = 0;
    for (const ring of this.rings) {
      ring.age += dt;
      const t = Math.min(1, ring.age / ring.life);
      ring.r = ring.max * (1 - (1 - t) ** 3);
      if (ring.age < ring.life) this.rings[n++] = ring;
    }
    this.rings.length = n;

    n = 0;
    for (const t of this.texts) {
      t.age += dt;
      t.y -= dt * 16;
      if (t.age < t.life) this.texts[n++] = t;
    }
    this.texts.length = n;

    const px = sim.player[0];
    const py = sim.player[1];
    n = 0;
    for (const p of this.particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.homing) {
        p.vx += (px - p.x) * dt * 18;
        p.vy += (py - 16 - p.y) * dt * 18;
      }
      p.vy += (p.gravity || 0) * dt;
      const drag = Math.exp(-(p.drag || 0) * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.particles[n++] = p;
    }
    this.particles.length = n;
    if (n > 360) this.particles.splice(0, n - 360);

    // Rising motes inside the extraction beam
    const [ex, ey] = sim.level.extraction;
    if (sim.quotaMet && motion && this.inView(ex, ey, 60) && Math.random() < dt * 12) {
      this.particles.push({
        x: ex + (Math.random() - 0.5) * 22, y: ey - Math.random() * 10, vx: 0, vy: -50 - Math.random() * 40,
        life: 1.4, age: 0, color: 'rgba(150,240,190,0.75)', size: 1.6, drag: 0.2, gravity: 0,
      });
    }

    this.ambient(dt, worldViewW, worldViewH);
    this.syncExploredCanvas();
  }

  ambient(dt, worldViewW, worldViewH) {
    if (this.reducedMotion) return;
    const kind = this.theme.particles;
    const rate = { dust: 3, motes: 4, spores: 3, frost: 9, embers: 7 }[kind] || 3;
    this.ambientTimer += dt * rate;
    while (this.ambientTimer > 1) {
      this.ambientTimer -= 1;
      const x = this.camera.x + Math.random() * worldViewW;
      const y = this.camera.y + Math.random() * worldViewH;
      if (kind === 'frost') this.particles.push({ x, y: this.camera.y - 6, vx: -5 + Math.random() * 3, vy: 16 + Math.random() * 12, life: 5.5, age: 0, color: 'rgba(220,240,255,0.36)', size: 1.4, wobble: Math.random() * 6 });
      else if (kind === 'embers') this.particles.push({ x, y: this.camera.y + worldViewH + 4, vx: -4 + Math.random() * 8, vy: -18 - Math.random() * 18, life: 4, age: 0, color: Math.random() < 0.5 ? 'rgba(230,178,76,0.45)' : 'rgba(224,132,64,0.38)', size: 1.5, wobble: Math.random() * 6 });
      else if (kind === 'spores') this.particles.push({ x, y, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, life: 4, age: 0, color: 'rgba(130,210,180,0.28)', size: 1.3, wobble: Math.random() * 6 });
      else this.particles.push({ x, y, vx: 2.5 + Math.random() * 2.5, vy: 1.2, life: 5, age: 0, color: 'rgba(200,218,238,0.18)', size: 1.2, wobble: Math.random() * 6 });
    }
  }

  interpolatedPlayer(session) {
    const sim = this.sim;
    if (!session) return [sim.player[0], sim.player[1]];
    const a = session.interpAlpha;
    return [
      session.prevPlayer[0] + (sim.player[0] - session.prevPlayer[0]) * a,
      session.prevPlayer[1] + (sim.player[1] - session.prevPlayer[1]) * a,
    ];
  }

  interpolatedDrone(drone, index, session) {
    if (!session || !session.prevDrones[index]) return [drone.position[0], drone.position[1]];
    const a = session.interpAlpha;
    const prev = session.prevDrones[index];
    return [prev[0] + (drone.position[0] - prev[0]) * a, prev[1] + (drone.position[1] - prev[1]) * a];
  }

  inView(x, y, margin = 64) {
    const v = this.view;
    return x > v.x - margin && x < v.x + v.w + margin && y > v.y - margin && y < v.y + v.h + margin;
  }

  sees(px, py, x, y, extra = 0) {
    return Math.hypot(x - px, y - py) <= PLAYER_PERCEPTION_DISTANCE + extra && hasAnalyticLOS(this.occluders, px, py, x, y);
  }

  grad(key, make) {
    let g = this.grads.get(key);
    if (!g) {
      g = make();
      this.grads.set(key, g);
    }
    return g;
  }

  // ------------------------------------------------------------------ draw
  draw(ctx, viewW, viewH, options = {}) {
    const sim = this.sim;
    if (!sim) return;
    const session = options.session || null;
    if (session) this.session = session;
    const title = Boolean(options.titleMode);
    const isAgent = Boolean(session && session.controller === 'agent');
    const zoom = this.camera.zoom;
    const shake = this.camera.shake;
    const camX = this.camera.x + (shake ? (Math.random() - 0.5) * shake : 0) / zoom;
    const camY = this.camera.y + (shake ? (Math.random() - 0.5) * shake : 0) / zoom;
    const view = this.view;
    view.x = camX;
    view.y = camY;
    view.w = viewW / zoom;
    view.h = viewH / zoom;
    view.zoom = zoom;

    const [px, py] = this.interpolatedPlayer(session);
    const agentSightOnly = isAgent && Boolean(options.agentSightOnly);
    const poly = title ? null : castVisibilityPolygon(this.occluders, px, py, PLAYER_PERCEPTION_DISTANCE, 64);
    const live = !title && !sim.terminated && !sim.truncated;
    this.prepareSecurity(session, px, py, agentSightOnly, title);

    // 1. Baked facility layer (opaque): the void fills only the strips where
    // the view runs past the facility edge. Bilinear when magnifying, mipmapped
    // when minifying, so neither path pays for bicubic filtering.
    const left = Math.ceil(-camX * zoom);
    const top = Math.ceil(-camY * zoom);
    const right = Math.floor((this.layerWidth - camX) * zoom);
    const bottom = Math.floor((this.layerHeight - camY) * zoom);
    ctx.fillStyle = this.theme.void;
    if (left > 0) ctx.fillRect(0, 0, left, viewH);
    if (top > 0) ctx.fillRect(0, 0, viewW, top);
    if (right < viewW) ctx.fillRect(right, 0, viewW - right, viewH);
    if (bottom < viewH) ctx.fillRect(0, bottom, viewW, viewH - bottom);
    const device = ctx.getTransform().a * zoom;
    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = device >= BAKE_SCALE * 0.98 ? 'low' : 'high';
    this.layer.draw(ctx, view);
    this.drawTwinkles(ctx);
    ctx.restore();

    // 2. One merged light pass: beams, fans, alarm beacons, emergency pools
    this.drawLightPass(ctx, viewW, viewH, camX, camY, zoom, title);

    // 3. Dynamic set pieces, cone edges, AI overlays, y-sorted actors, effects
    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    this.drawDoors(ctx);
    if (sim.level.heist) {
      this.drawEscapeRoutes(ctx);
      this.drawVault(ctx);
    }
    this.drawExtractionPad(ctx);
    this.drawTerminals(ctx, px, py);
    this.drawConeEdges(ctx, zoom);
    if (isAgent && session.path.length > 1 && !title) {
      this.drawPathRibbon(ctx, session.path, 'rgba(126,196,232,0.28)', 1.25);
    }
    if (isAgent && options.observation && !title) {
      this.drawAiVision(ctx, options.observation, px, py);
    }
    this.drawActors(ctx, session, px, py, agentSightOnly);
    this.drawRings(ctx);
    this.drawParticles(ctx);
    ctx.restore();

    // 4. Fog of war, vignette, alarm tint and flashes in one half-resolution pass
    this.drawVeil(ctx, viewW, viewH, camX, camY, zoom, px, py, poly && poly.length > 2 ? poly : null, agentSightOnly, title);

    // 5. Above-fog world layer: AI ghost, beacons, extraction beam, AI marker
    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    if (options.ghost && !title) this.drawGhost(ctx, options.ghost, sim.elapsedTicks);
    if (!title) this.drawBeacons(ctx);
    this.drawExtractionBeam(ctx);
    if (isAgent && !title) this.drawObjectiveMarker(ctx);
    ctx.restore();

    // 6. Screen-space readouts keep a constant size at any zoom
    this.drawSecurityBadges(ctx, camX, camY, zoom, agentSightOnly, title);
    this.drawTexts(ctx, camX, camY, zoom);
    if (live) this.drawThreats(ctx, this.readStatus(), px, py, (px - camX) * zoom, (py - camY) * zoom, zoom);
    if (live && session && !isAgent) this.drawCompass(ctx, viewW, viewH, camX, camY, zoom);
    if (isAgent && !title) this.drawOffscreenPointers(ctx, viewW, viewH, camX, camY, zoom);
    if (sim.lockdown && live) {
      const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 5);
      ctx.strokeStyle = rgba(UI.red, 0.2 + pulse * 0.22);
      ctx.lineWidth = 3.5;
      ctx.strokeRect(2, 2, viewW - 4, viewH - 4);
    }
  }

  // Interpolated guard positions, sight-line flags, and vision polygons, once per frame.
  prepareSecurity(session, px, py, agentSightOnly, title) {
    const sim = this.sim;
    const guards = sim.level.guards;
    const cams = sim.level.cameras;
    const a = session ? session.interpAlpha : 1;
    for (let i = 0; i < guards.length; i++) {
      const g = guards[i];
      const p = this.gpos[i] || (this.gpos[i] = [0, 0]);
      const prev = session && session.prevGuards[i];
      p[0] = prev ? prev[0] + (g.position[0] - prev[0]) * a : g.position[0];
      p[1] = prev ? prev[1] + (g.position[1] - prev[1]) * a : g.position[1];
      this.glos[i] = title || (this.inView(p[0], p[1], 64) && this.sees(px, py, p[0], p[1]));
    }
    for (let i = 0; i < cams.length; i++) {
      const [cx, cy] = cams[i].position;
      this.cvis[i] = !agentSightOnly || (this.inView(cx, cy, CAMERA_VISION_DISTANCE + 32) && this.sees(px, py, cx, cy, 40));
    }
    let n = 0;
    for (let i = 0; i < cams.length; i++) {
      const c = cams[i];
      if (c.disabledFor > 0 || !this.cvis[i] || !this.inView(c.position[0], c.position[1], CAMERA_VISION_DISTANCE + 32)) continue;
      this.pushCone(n++, c.position[0], c.position[1], c.angle, CAMERA_HALF, CAMERA_VISION_DISTANCE, c.detected ? 2 : c.awareness > 0.05 ? 1 : 0, true, c.awareness, i);
    }
    const dist = GUARD_VISION_BASE_DISTANCE + GUARD_VISION_DISTANCE_PER_ALERT * sim.alertTier;
    for (let i = 0; i < guards.length; i++) {
      const g = guards[i];
      const p = this.gpos[i];
      if (!this.inView(p[0], p[1], dist + 32)) continue;
      if (agentSightOnly && !(Math.hypot(p[0] - px, p[1] - py) <= PLAYER_PERCEPTION_DISTANCE + 40 && hasAnalyticLOS(this.occluders, px, py, p[0], p[1]))) continue;
      const state = g.mode === CHASE ? 2 : isWary(g.mode) || g.awareness > 0.05 ? 1 : 0;
      this.pushCone(n++, p[0], p[1], g.facing, GUARD_HALF, dist, state, false, g.awareness, i);
    }
    this.coneCount = n;
  }

  pushCone(n, ox, oy, angle, half, dist, state, cam, aw, index) {
    const pts = castVisionCone(this.occluders, ox, oy, angle, half, dist, 28);
    if (pts.length < 3) return;
    const cone = this.cones[n] || (this.cones[n] = {});
    cone.pts = pts;
    cone.ox = ox;
    cone.oy = oy;
    cone.dist = dist;
    cone.state = state;
    cone.cam = cam;
    cone.aw = aw;
    cone.i = index;
  }

  coneGradient(cam, state, dist) {
    return this.grad(`c${cam ? 1 : 0}${state}${Math.round(dist)}`, () => {
      const rgb = (cam ? FAN_RGB : BEAM_RGB)[state];
      const g = this.lightCtx.createRadialGradient(0, 0, cam ? 2 : 6, 0, 0, dist);
      const stops = cam ? [[0, 1], [0.7, 0.55], [0.96, 0.42], [1, 0]] : [[0, 1], [0.45, 0.62], [0.82, 0.22], [1, 0]];
      for (const [o, al] of stops) g.addColorStop(o, `rgba(${rgb},${al})`);
      return g;
    });
  }

  drawLightPass(ctx, viewW, viewH, camX, camY, zoom, title) {
    const alertMix = title ? 0 : clamp(this.alarm.level - 1, 0, 1);
    const extract = Math.min(1, this.extractGlow);
    if (!this.coneCount && alertMix < 0.01 && extract < 0.01) return;
    const lw = Math.max(1, Math.ceil(viewW * LIGHT_SCALE));
    const lh = Math.max(1, Math.ceil(viewH * LIGHT_SCALE));
    if (!this.light || this.light.width !== lw || this.light.height !== lh) {
      [this.light, this.lightCtx] = makeCanvas(lw, lh);
      this.lightCtx.imageSmoothingEnabled = true;
    }
    const l = this.lightCtx;
    const k = zoom * LIGHT_SCALE;
    l.globalCompositeOperation = 'source-over';
    l.globalAlpha = 1;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.fillStyle = '#000';
    l.fillRect(0, 0, lw, lh);
    l.setTransform(k, 0, 0, k, -camX * k, -camY * k);
    l.globalCompositeOperation = 'lighten';
    // World-space bounds of everything lit, so only that region is composited
    const box = this.lightBox;
    box[0] = Infinity;
    box[1] = Infinity;
    box[2] = -Infinity;
    box[3] = -Infinity;
    const grow = (x0, y0, x1, y1) => {
      if (x0 < box[0]) box[0] = x0;
      if (y0 < box[1]) box[1] = y0;
      if (x1 > box[2]) box[2] = x1;
      if (y1 > box[3]) box[3] = y1;
    };

    for (let c = 0; c < this.coneCount; c++) {
      const cone = this.cones[c];
      const pts = cone.pts;
      l.save();
      l.translate(cone.ox, cone.oy);
      l.beginPath();
      l.moveTo(0, 0);
      for (let i = 1; i < pts.length; i++) {
        const x = pts[i][0];
        const y = pts[i][1];
        grow(x, y, x, y);
        l.lineTo(x - cone.ox, y - cone.oy);
      }
      grow(cone.ox, cone.oy, cone.ox, cone.oy);
      l.closePath();
      l.fillStyle = this.coneGradient(cone.cam, cone.state, cone.dist);
      l.globalAlpha = cone.cam ? CAMERA_LIGHT[cone.state] : GUARD_LIGHT[cone.state] + (cone.state === 1 ? cone.aw * 0.16 : 0);
      l.fill();
      if (cone.cam && !this.reducedMotion) {
        // Scan band travelling out along the fan
        const p = (this.time * 0.75 + cone.i * 0.37) % 1;
        l.fillStyle = this.scanGradient(cone.state, cone.dist, Math.floor(p * SCAN_STEPS));
        l.globalAlpha = 0.34 * (1 - p);
        l.fill();
      }
      l.restore();
    }

    if (alertMix > 0.01) {
      const lock = clamp(this.alarm.level - 2, 0, 1);
      const red = glow('255,52,66');
      for (const pool of this.pools) {
        if (!this.inView(pool.x, pool.y, pool.r)) continue;
        const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * (2.2 + lock * 2) + pool.phase);
        l.globalAlpha = alertMix * (0.1 + 0.1 * pulse + lock * 0.08);
        l.drawImage(red, pool.x - pool.r, pool.y - pool.r * 0.8, pool.r * 2, pool.r * 1.6);
        grow(pool.x - pool.r, pool.y - pool.r * 0.8, pool.x + pool.r, pool.y + pool.r * 0.8);
      }
      const beam = beaconSprite();
      for (const b of this.beacons) {
        if (!this.inView(b.x, b.y, 100)) continue;
        l.save();
        l.translate(b.x, b.y + 6);
        l.rotate(this.reducedMotion ? b.phase : this.time * 3.4 + b.phase);
        l.globalAlpha = alertMix * (0.5 + lock * 0.3);
        l.drawImage(beam, -92, -92, 184, 184);
        l.restore();
        grow(b.x - 92, b.y - 86, b.x + 92, b.y + 98);
      }
    }
    if (extract > 0.01) {
      const [ex, ey] = this.sim.level.extraction;
      if (this.inView(ex, ey, 120)) {
        l.globalAlpha = extract * 0.45;
        l.drawImage(glow('82,199,140'), ex - 90, ey - 70, 180, 140);
        grow(ex - 90, ey - 70, ex + 90, ey + 70);
      }
    }

    // Light-canvas pixels of the lit box, padded for the upscale filter
    const x0 = clamp(Math.floor((box[0] - camX) * k) - 2, 0, lw);
    const y0 = clamp(Math.floor((box[1] - camY) * k) - 2, 0, lh);
    const x1 = clamp(Math.ceil((box[2] - camX) * k) + 2, 0, lw);
    const y1 = clamp(Math.ceil((box[3] - camY) * k) + 2, 0, lh);
    if (x1 - x0 < 1 || y1 - y0 < 1) return;
    const sx = viewW / lw;
    const sy = viewH / lh;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(this.light, x0, y0, x1 - x0, y1 - y0, x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy);
    ctx.restore();
  }

  scanGradient(state, dist, step) {
    return this.grad(`s${state}${Math.round(dist)}:${step}`, () => {
      const p = step / SCAN_STEPS;
      const rgb = FAN_RGB[state];
      const g = this.lightCtx.createRadialGradient(0, 0, 0, 0, 0, dist);
      g.addColorStop(Math.max(0, p - 0.12), `rgba(${rgb},0)`);
      g.addColorStop(p, `rgba(${rgb},0.9)`);
      g.addColorStop(Math.min(1, p + 0.02), `rgba(${rgb},0)`);
      return g;
    });
  }

  // Crisp front edges (cameras crisp, guards soft) and camera sweep extents.
  drawConeEdges(ctx, zoom) {
    if (!this.coneCount) return;
    const u = 1 / zoom;
    const cams = this.sim.level.cameras;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let c = 0; c < this.coneCount; c++) {
      const cone = this.cones[c];
      const pts = cone.pts;
      const { ox, oy } = cone;
      const far2 = (cone.dist * 0.97) ** 2;
      const col = EDGE_RGBA[cone.state];
      ctx.strokeStyle = col + (cone.cam ? CAM_EDGE_A : GUARD_EDGE_A)[cone.state] + ')';
      ctx.lineWidth = (cone.cam ? 1.3 : 1.1) * u * (cone.state === 2 ? 1.4 : 1);
      ctx.beginPath();
      let pen = false;
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - ox;
        const dy = pts[i][1] - oy;
        if (dx * dx + dy * dy >= far2) {
          if (pen) ctx.lineTo(pts[i][0], pts[i][1]);
          else ctx.moveTo(pts[i][0], pts[i][1]);
          pen = true;
        } else {
          pen = false;
        }
      }
      ctx.stroke();
      if (!cone.cam) continue;

      const cam = cams[cone.i];
      ctx.strokeStyle = col + '0.16)';
      ctx.lineWidth = u;
      ctx.beginPath();
      ctx.moveTo(pts[1][0], pts[1][1]);
      ctx.lineTo(ox, oy);
      ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      ctx.stroke();

      // Sweep protractor: dotted arc over the full sweep, end ticks, live heading
      const center = cam.sweepCenter ?? cam.baseAngle;
      const range = cam.sweepRange ?? cam.sweep;
      const r = 30;
      ctx.strokeStyle = col + '0.34)';
      ctx.lineWidth = 1.2 * u;
      ctx.setLineDash([2 * u, 3.5 * u]);
      ctx.beginPath();
      ctx.arc(ox, oy, r, center - range, center + range);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      for (let e = center - range, j = 0; j < 2; j++, e += 2 * range) {
        ctx.moveTo(ox + Math.cos(e) * (r - 3.5), oy + Math.sin(e) * (r - 3.5));
        ctx.lineTo(ox + Math.cos(e) * (r + 3.5), oy + Math.sin(e) * (r + 3.5));
      }
      ctx.stroke();
      ctx.fillStyle = col + '0.9)';
      ctx.beginPath();
      ctx.arc(ox + Math.cos(cam.angle) * r, oy + Math.sin(cam.angle) * r, 2 * u + 0.6, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawTwinkles(ctx) {
    for (const t of this.twinkles) {
      if (!this.inView(t.x, t.y, 16)) continue;
      const cycle = this.reducedMotion ? t.phase : (((this.time / t.period + t.phase) % 1) + 1) % 1;
      ctx.fillStyle = cycle < 0.35 ? t.colorA : t.colorB;
      ctx.fillRect(t.x, t.y, t.w, t.h);
    }
  }

  drawDoors(ctx) {
    const alert = this.alarm.level > 1.5;
    const blinkOn = this.alarm.phase >= LOCKDOWN || this.reducedMotion || Math.floor(this.time * 3) % 2 === 0;
    for (const door of this.doors) {
      const x = door.tx * TILE_SIZE;
      const y = door.ty * TILE_SIZE;
      if (!this.inView(x, y, 40)) continue;
      const shut = 1 - door.open;
      let light = door.open > 0.4 ? UI.green : this.theme.doorLight;
      if (alert) light = blinkOn ? UI.red : '#5A2329';
      ctx.fillStyle = '#2F3A4C';
      if (door.orientation === 'h') {
        // Front-facing panels in the wall plane retract into the jambs
        const pw = 13.5 * shut;
        if (pw > 0.3) {
          ctx.fillRect(x + 2.5, y + 4, pw, 26);
          ctx.fillRect(x + 29.5 - pw, y + 4, pw, 26);
          ctx.fillStyle = 'rgba(255,255,255,0.13)';
          ctx.fillRect(x + 2.5, y + 4, pw, 1);
          ctx.fillRect(x + 29.5 - pw, y + 4, pw, 1);
          ctx.fillStyle = 'rgba(126,196,232,0.16)';
          if (pw > 5) {
            ctx.fillRect(x + 4.5, y + 9, pw - 4, 3);
            ctx.fillRect(x + 31.5 - pw, y + 9, pw - 4, 3);
          }
          ctx.fillStyle = 'rgba(0,0,0,0.42)';
          ctx.fillRect(x + 2.5 + pw - 1, y + 4, 1, 26);
          ctx.fillRect(x + 29.5 - pw, y + 4, 1, 26);
        }
        ctx.fillStyle = light;
        ctx.fillRect(x + 12, y + 0.6, 8, 1.8);
        this.lamp(ctx, light, x + 16, y + 1.5, alert || door.open > 0.4 ? 0.55 : 0.25);
      } else {
        // Top-down slab panels sliding along the wall line
        const ph = 13 * shut;
        if (ph > 0.3) {
          ctx.fillRect(x + 12.5, y + 3, 7, ph);
          ctx.fillRect(x + 12.5, y + 29 - ph, 7, ph);
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(x + 12.5, y + 3, 1, ph);
          ctx.fillRect(x + 12.5, y + 29 - ph, 1, ph);
        }
        ctx.fillStyle = light;
        ctx.fillRect(x + 12, y - 8, 8, 1.8);
        this.lamp(ctx, light, x + 16, y - 7, alert || door.open > 0.4 ? 0.55 : 0.25);
      }
    }
  }

  lamp(ctx, hex, x, y, alpha) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.drawImage(glowHex(hex), x - 9, y - 9, 18, 18);
    ctx.restore();
  }

  drawExtractionPad(ctx) {
    const sim = this.sim;
    const x = sim.level.extraction[0];
    const y = sim.level.extraction[1];
    if (!this.inView(x, y, 48)) return;
    const active = sim.quotaMet;
    const pulse = (Math.sin(this.time * 3.2) + 1) * 0.5;

    ctx.fillStyle = active ? 'rgba(82,199,140,0.18)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.arc(x, y, 24, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = active ? rgba(UI.green, 0.78 + pulse * 0.2) : 'rgba(155,172,192,0.36)';
    ctx.lineWidth = active ? 1.8 : 1;
    ctx.beginPath();
    ctx.arc(x, y, 23, 0, TAU);
    ctx.stroke();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(active && !this.reducedMotion ? this.time * 0.75 : 0);
    ctx.strokeStyle = active ? UI.green : 'rgba(155,172,192,0.32)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4;
      ctx.beginPath();
      ctx.arc(0, 0, 16, a - 0.35, a + 0.35);
      ctx.stroke();
    }
    ctx.restore();

    if (active && !this.reducedMotion) {
      const p = (this.time * 0.8) % 1;
      ctx.strokeStyle = rgba(UI.green, 0.5 * (1 - p));
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, 24 + p * 22, 0, TAU);
      ctx.stroke();
    }

    ctx.fillStyle = active ? UI.green : 'rgba(224,82,99,0.72)';
    ctx.beginPath();
    ctx.arc(x, y, 3.4, 0, TAU);
    ctx.fill();
  }

  drawExtractionBeam(ctx) {
    const a = Math.min(1.5, this.extractGlow);
    if (a < 0.01) return;
    const [x, y] = this.sim.level.extraction;
    if (!this.inView(x, y, 200)) return;
    const flicker = this.reducedMotion ? 1 : 0.86 + 0.14 * Math.sin(this.time * 5.3);
    ctx.save();
    ctx.translate(x, y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, a * flicker);
    ctx.fillStyle = this.grad('beam', () => {
      const g = ctx.createLinearGradient(0, 0, 0, -170);
      g.addColorStop(0, 'rgba(82,199,140,0.30)');
      g.addColorStop(1, 'rgba(82,199,140,0)');
      return g;
    });
    ctx.fillRect(-14, -170, 28, 170);
    ctx.fillRect(-5, -170, 10, 170);
    ctx.drawImage(glow('82,199,140'), -34, -14, 68, 28);
    ctx.restore();
  }

  // Green chevrons run down every way out once the vault is empty.
  drawEscapeRoutes(ctx) {
    const { level, quotaMet, width } = this.sim;
    if (!quotaMet) return;
    ctx.strokeStyle = UI.green;
    ctx.lineWidth = 2;
    level.heist.routes.forEach((route, k) => {
      const flow = this.reducedMotion ? 0 : (this.time * 9) % 12;
      for (let i = 3; i < route.length - 2; i += 3) {
        const x = (route[i] % width + 0.5) * TILE_SIZE, y = (Math.floor(route[i] / width) + 0.5) * TILE_SIZE;
        if (!this.inView(x, y, 20)) continue;
        const step = route[i + 1] - route[i];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(step === 1 ? 0 : step === -1 ? Math.PI : step > 0 ? Math.PI / 2 : -Math.PI / 2);
        ctx.globalAlpha = (k ? 0.3 : 0.5) * (Math.abs(((i + 24 - flow) % 12) - 6) < 2 ? 1.7 : 1);
        ctx.beginPath();
        ctx.moveTo(-4, -7);
        ctx.lineTo(3, 0);
        ctx.lineTo(-4, 7);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  // The centrepiece. Locked, it counts the missing keys in lamps around the
  // console. The last key wakes the whole dais.
  drawVault(ctx) {
    const { heist } = this.sim.level;
    const { vault, keys } = heist;
    const [x, y] = vault.position;
    if (!this.inView(x, y, 120)) return;
    const open = heist.alarmTick !== null;
    const tint = vault.completed ? UI.green : open ? UI.amber : UI.runner;
    const beat = this.reducedMotion ? 0.6 : 0.6 + 0.4 * Math.sin(this.time * 5);
    const spin = this.reducedMotion ? 0 : this.time * (open && !vault.completed ? 0.5 : 0.06);
    ctx.save();
    ctx.translate(x, y);
    if (open && !vault.completed) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 + 0.3 * beat;
      ctx.drawImage(glow('255,150,60'), -110, -110, 220, 220);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = rgba(tint, open ? 0.5 : 0.22);
    ctx.lineWidth = 1.5;
    for (const r of [58, 82]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
    }
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 22]);
    ctx.strokeStyle = rgba(open && !vault.completed ? UI.red : tint, open ? 0.35 + 0.25 * beat : 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, 90, spin, spin + TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    // One lamp segment per key, filled in the order the keys sit on the map.
    const gap = 0.16, each = TAU / keys.length;
    keys.forEach((key, i) => {
      ctx.strokeStyle = key.completed ? tint === UI.runner ? UI.amber : tint : 'rgba(150,170,200,0.28)';
      ctx.lineWidth = key.completed ? 5 : 3;
      ctx.beginPath();
      ctx.arc(0, 0, 70, -Math.PI / 2 + i * each + gap, -Math.PI / 2 + (i + 1) * each - gap);
      ctx.stroke();
    });
    ctx.restore();
    if (open) return;
    // A sealed console. drawTerminals takes over once it is a live target.
    ctx.save();
    ctx.globalAlpha = 0.7;
    sprites.drawTerminal(ctx, x, y, true);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0B1017';
    ctx.strokeStyle = rgba(UI.runner, 0.8);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y - 35, 4, Math.PI, 0);
    ctx.stroke();
    ctx.fillRect(x - 6.5, y - 35, 13, 10);
    ctx.strokeRect(x - 6.5, y - 35, 13, 10);
    ctx.restore();
  }

  drawTerminals(ctx, px, py) {
    const sim = this.sim;
    const objective = sim.peekObjective();
    for (const terminal of sim.level.terminals) {
      const x = terminal.position[0];
      const y = terminal.position[1];
      if (!this.inView(x, y, 64)) continue;

      const activeNeed = !terminal.completed && !sim.quotaMet;
      if (terminal.system && activeNeed) {
        // The system key carries a violet star and a slow pulse of its own.
        const beat = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 2.6);
        ctx.strokeStyle = rgba(UI.violet, 0.25 + 0.3 * beat);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, HACK_RADIUS + 5 + beat * 3, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = UI.violet;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 2.8 : 6.5;
          ctx.lineTo(x + Math.cos(a) * r, y - 37 + Math.sin(a) * r);
        }
        ctx.fill();
      }
      const hacking = activeNeed && sim.activeHack === terminal.terminalId;
      if (activeNeed) {
        const focus = terminal === objective;
        ctx.save();
        ctx.strokeStyle = hacking ? rgba(UI.amber, 0.82) : rgba(UI.amber, focus ? 0.44 : 0.24);
        ctx.lineWidth = hacking ? 1.4 : 0.9;
        ctx.setLineDash([4, 5]);
        ctx.lineDashOffset = this.reducedMotion ? 0 : -this.time * (hacking ? 18 : 6);
        ctx.beginPath();
        ctx.arc(x, y, HACK_RADIUS, 0, TAU);
        ctx.stroke();
        ctx.restore();

        if (terminal.progress > 0) {
          const frac = Math.min(1, terminal.progress / terminal.hackSeconds);
          ctx.strokeStyle = 'rgba(10,12,16,0.62)';
          ctx.lineWidth = 4.2;
          ctx.beginPath();
          ctx.arc(x, y, HACK_RADIUS - 3, 0, TAU);
          ctx.stroke();
          ctx.strokeStyle = '#F7DC94';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(x, y, HACK_RADIUS - 3, -Math.PI / 2, -Math.PI / 2 + frac * TAU);
          ctx.stroke();
        }

        if (hacking) {
          // Arcing data link from the runner's hands to the console, packets flowing in
          const hx = x;
          const hy = y - 12;
          const bx = px;
          const by = py - 16;
          const mx = (hx + bx) * 0.5;
          const my = Math.min(hy, by) - 14;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(mx, my, hx, hy);
          ctx.strokeStyle = 'rgba(230,178,76,0.18)';
          ctx.lineWidth = 5;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(247,220,148,0.8)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.fillStyle = '#FFF4D0';
          for (let k = 0; k < 4; k++) {
            const f = this.reducedMotion ? k / 4 : (k / 4 + this.time * 1.3) % 1;
            const q = 1 - f;
            ctx.fillRect(q * q * bx + 2 * q * f * mx + f * f * hx - 1.2, q * q * by + 2 * q * f * my + f * f * hy - 1.2, 2.4, 2.4);
          }
          ctx.restore();
          this.lamp(ctx, UI.amber, x, y - 10, this.reducedMotion ? 0.5 : 0.45 + 0.2 * Math.sin(this.time * 9));
        }
      }

      ctx.fillStyle = 'rgba(0,0,0,0.40)';
      ctx.beginPath();
      ctx.ellipse(x, y + 3, 13, 5, 0, 0, TAU);
      ctx.fill();
      sprites.drawTerminal(ctx, x, y, terminal.completed || sim.quotaMet);

      if (activeNeed || terminal.completed) {
        const col = terminal.completed ? UI.green : UI.amber;
        const pipW = terminal.value * 5 - 2;
        ctx.fillStyle = col;
        for (let i = 0; i < terminal.value; i++) ctx.fillRect(x - pipW * 0.5 + i * 5, y - 24, 3, 3);
      }
    }
  }

  drawPathRibbon(ctx, path, color, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < path.length; i++) {
      if (i === 0) ctx.moveTo(path[i][0], path[i][1]);
      else ctx.lineTo(path[i][0], path[i][1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawGhost(ctx, ghost, elapsedTicks) {
    const samples = ghost.samples;
    const fields = 7;
    const totalFrames = Math.floor(samples.length / fields);
    if (totalFrames < 1) return;
    const fExact = Math.min(totalFrames - 1, elapsedTicks / ghost.stride);
    const i0 = Math.floor(fExact);
    const i1 = Math.min(totalFrames - 1, i0 + 1);
    const t = fExact - i0;
    const o0 = i0 * fields;
    const o1 = i1 * fields;
    const gx = samples[o0] + (samples[o1] - samples[o0]) * t;
    const gy = samples[o0 + 1] + (samples[o1 + 1] - samples[o0 + 1]) * t;
    const hx = samples[o0 + 2];
    const hy = samples[o0 + 3];
    const data = Math.round(samples[o0 + 5]);
    const done = samples[o0 + 6] > 0.5;

    ctx.save();
    ctx.strokeStyle = 'rgba(138,196,230,0.48)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    const startIdx = Math.max(0, i0 - 36);
    for (let k = startIdx; k <= i0; k++) {
      const sx = samples[k * fields];
      const sy = samples[k * fields + 1];
      if (k === startIdx) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.lineTo(gx, gy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(138,196,230,0.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(gx, gy + 1, 11, 5, 0, 0, TAU);
    ctx.stroke();

    const angle = Math.atan2(hy, hx);
    const dirPose = { atlas: 'chars', rect: sprites.resolveRunnerPose({ velocity: [0, 0], heading: [hx, hy], damageCooldown: 0, activeHack: null }, { facing: facingIndex(angle), phase: 0 }).rect, flip: hx < -0.1, height: 38 };
    const drawn = sprites.drawSpritePose(ctx, dirPose, gx, gy, { alpha: done ? 0.28 : 0.55, tint: '#8AC4E6' });
    if (!drawn) {
      ctx.globalAlpha = 0.55;
      sprites.drawFallbackRunner(ctx, gx, gy, angle, '#8AC4E6');
    }

    ctx.globalAlpha = 0.90;
    ctx.font = `600 7.5px ${MONO}`;
    ctx.textAlign = 'center';
    const label = done ? `AI DONE ${ghost.durationSeconds.toFixed(1)}s` : `AI · ${data}/${ghost.quota}`;
    const w = ctx.measureText(label).width + 8;
    ctx.fillStyle = 'rgba(12,15,20,0.86)';
    ctx.fillRect(gx - w * 0.5, gy - 47, w, 12);
    ctx.strokeStyle = 'rgba(138,196,230,0.48)';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(gx - w * 0.5, gy - 47, w, 12);
    ctx.fillStyle = '#B4DDF4';
    ctx.fillText(label, gx, gy - 38.5);
    ctx.restore();
  }

  drawActors(ctx, session, px, py, agentSightOnly) {
    const sim = this.sim;
    const list = this.actors;
    let n = 0;
    const put = (y, kind, i, x = 0, yy = 0) => {
      const a = list[n] || (list[n] = {});
      a.y = y;
      a.kind = kind;
      a.i = i;
      a.x = x;
      a.yy = yy;
      n++;
    };
    sim.level.cameras.forEach((camera, i) => {
      if (this.cvis[i] && this.inView(camera.position[0], camera.position[1], 40)) put(camera.position[1], 0, i);
    });
    sim.level.guards.forEach((guard, i) => {
      const p = this.gpos[i];
      if (this.inView(p[0], p[1], 48) && (!agentSightOnly || this.glos[i])) put(p[1], 1, i);
    });
    put(py, 2, 0);
    sim.drones.forEach((drone, i) => {
      const [dx, dy] = this.interpolatedDrone(drone, i, session);
      if (!this.inView(dx, dy, 48)) return;
      if (agentSightOnly && !this.sees(px, py, dx, dy)) return;
      put(dy + 800, 3, i, dx, dy);
    });
    for (let i = n; i < list.length; i++) list[i].y = Infinity;
    list.sort((a, b) => a.y - b.y);
    for (let k = 0; k < n; k++) {
      const a = list[k];
      if (a.kind === 0) {
        const camera = sim.level.cameras[a.i];
        sprites.drawCamera(ctx, camera, camera.position[0], camera.position[1], this.time, this.reducedMotion);
      } else if (a.kind === 1) {
        this.drawGuard(ctx, sim.level.guards[a.i], a.i, this.gpos[a.i][0], this.gpos[a.i][1], this.glos[a.i]);
      } else if (a.kind === 2) {
        this.drawRunner(ctx, px, py);
      } else {
        this.drawDrone(ctx, sim.drones[a.i], a.x, a.yy);
      }
    }
  }

  drawRunner(ctx, x, y) {
    const sim = this.sim;
    for (const ghost of this.trail) {
      sprites.drawSpritePose(ctx, ghost.pose, ghost.x, ghost.y, { alpha: 0.24 * (1 - ghost.age / 0.24), tint: UI.runner });
    }
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 10, 4.5, 0, 0, TAU);
    ctx.fill();

    if (!sim.terminated && !sim.truncated) {
      ctx.strokeStyle = sim.damageCooldown > 0 ? rgba(UI.red, 0.85) : rgba(UI.runner, 0.72);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(x, y + 1, 12.5, 5.5, 0, 0, TAU);
      ctx.stroke();
      if (sim.activeHack !== null) {
        ctx.save();
        ctx.strokeStyle = rgba(UI.amber, 0.65);
        ctx.setLineDash([3, 4]);
        ctx.lineDashOffset = this.reducedMotion ? 0 : -this.time * 14;
        ctx.beginPath();
        ctx.ellipse(x, y + 1, 16, 7.2, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hit strobe; reduced motion holds a steady tint for the knock instead
    if (sim.damageCooldown > 0 && (this.reducedMotion ? this.hurt > 0.35 : Math.floor(this.time * 16) % 2 === 0)) {
      const pose = sprites.resolveRunnerPose(sim, this.runnerAnim);
      if (!sprites.drawSpritePose(ctx, pose, x, y, { tint: UI.red, alpha: 0.9 })) {
        sprites.drawFallbackRunner(ctx, x, y, Math.atan2(sim.heading[1], sim.heading[0]), UI.red);
      }
      return;
    }

    const moving = Math.hypot(sim.velocity[0], sim.velocity[1]) > 10;
    const bob = moving || this.reducedMotion ? 0 : Math.sin(this.time * 2.8) * 0.6;
    const pose = sprites.resolveRunnerPose(sim, this.runnerAnim);
    if (!sprites.drawSpritePose(ctx, pose, x, y, { bob })) {
      sprites.drawFallbackRunner(ctx, x, y, Math.atan2(sim.heading[1], sim.heading[0]), UI.runner);
    }
  }

  drawGuard(ctx, guard, index, x, y, inLos) {
    ctx.save();
    if (!inLos) ctx.globalAlpha = 0.56;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 10.5, 4.8, 0, 0, TAU);
    ctx.fill();

    const chase = guard.mode === CHASE;
    if (chase || isWary(guard.mode) || guard.awareness > 0.05) {
      ctx.strokeStyle = chase ? rgba(UI.red, 0.85) : rgba(UI.amber, 0.7);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(x, y + 1, 13.5, 6, 0, 0, TAU);
      ctx.stroke();
    }

    // A guard about to rush closes a red ring on itself, then trails streaks.
    const wait = chase && guard.burstAt ? guard.burstAt - this.sim.elapsedTicks : NaN;
    if (wait > 0) {
      ctx.strokeStyle = UI.red;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(x, y - 12, 14 + wait * 0.8, 0, TAU);
      ctx.stroke();
    } else if (wait > -84) {
      ctx.strokeStyle = rgba(UI.red, 0.6);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const o of [-7, 0, 7]) {
        const c = Math.cos(guard.facing), s = Math.sin(guard.facing);
        ctx.moveTo(x - c * 10 - s * o, y - 10 - s * 10 + c * o);
        ctx.lineTo(x - c * 26 - s * o, y - 10 - s * 26 + c * o);
      }
      ctx.stroke();
    }

    const pose = sprites.resolveGuardPose(guard, this.guardAnim[index]);
    const flash = guard.attackWindup > 0 && (this.reducedMotion || Math.floor(this.time * 20) % 2 === 0);
    if (!sprites.drawSpritePose(ctx, pose, x, y, { tint: flash ? UI.red : null })) {
      sprites.drawFallbackGuard(ctx, x, y, guard);
    }
    ctx.restore();
  }

  drawDrone(ctx, drone, x, y) {
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 9, 4, 0, 0, TAU);
    ctx.fill();
    if (drone.attackWindup > 0) {
      ctx.strokeStyle = rgba(UI.red, 0.85);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(x, y - 20, 14 + Math.sin(this.time * 24) * 2, 0, TAU);
      ctx.stroke();
    }
    sprites.drawDrone(ctx, drone, this.time, x, y);
  }

  // Fog of war: live sight in full colour, explored memory under a cool
  // translucent veil, unexplored darker but never pitch black. The same
  // half-resolution canvas carries the vignette, the alarm tint and flashes,
  // so the whole post stack costs one upscaled source-over blit.
  drawVeil(ctx, viewW, viewH, camX, camY, zoom, px, py, poly, agentSightOnly, title) {
    const mw = Math.max(1, Math.ceil(viewW * LIGHT_SCALE));
    const mh = Math.max(1, Math.ceil(viewH * LIGHT_SCALE));
    if (!this.maskCanvas || this.maskCanvas.width !== mw || this.maskCanvas.height !== mh) {
      [this.maskCanvas, this.maskCtx] = makeCanvas(mw, mh);
      this.maskCtx.imageSmoothingEnabled = true;
    }
    const m = this.maskCtx;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'source-over';
    m.globalAlpha = 1;
    m.clearRect(0, 0, mw, mh);
    if (poly) {
      const k = zoom * LIGHT_SCALE;
      m.fillStyle = agentSightOnly ? 'rgba(6,8,12,0.86)' : 'rgba(8,11,18,0.64)';
      m.fillRect(0, 0, mw, mh);
      m.setTransform(k, 0, 0, k, -camX * k, -camY * k);
      m.globalCompositeOperation = 'destination-out';
      if (this.exploredCanvas) {
        m.globalAlpha = agentSightOnly ? 0.24 : 0.44;
        m.drawImage(this.exploredCanvas, 0, 0, this.layerWidth, this.layerHeight);
        m.globalAlpha = 1;
      }
      m.beginPath();
      for (let i = 0; i < poly.length; i++) {
        if (i === 0) m.moveTo(poly[i][0], poly[i][1]);
        else m.lineTo(poly[i][0], poly[i][1]);
      }
      m.closePath();
      m.translate(px, py);
      m.fillStyle = this.grad('veil', () => {
        const g = m.createRadialGradient(0, 0, 0, 0, 0, PLAYER_PERCEPTION_DISTANCE);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.62, 'rgba(255,255,255,1)');
        g.addColorStop(0.88, 'rgba(255,255,255,0.96)');
        g.addColorStop(1, 'rgba(255,255,255,0.28)');
        return g;
      });
      m.fill();
      // Cool lift over the live sight area, clipped to the same polygon
      m.globalCompositeOperation = 'source-over';
      m.save();
      m.clip();
      m.translate(0, -6);
      m.fillStyle = this.grad('sight', () => {
        const g = m.createRadialGradient(0, 0, 8, 0, 0, 260);
        g.addColorStop(0, 'rgba(210,232,248,0.10)');
        g.addColorStop(1, 'rgba(210,232,248,0)');
        return g;
      });
      m.fillRect(-260, -260, 520, 520);
      m.restore();
      m.setTransform(1, 0, 0, 1, 0, 0);
    }

    let vg = this.vignette;
    if (!vg || vg.w !== mw || vg.h !== mh) {
      const make = (inner, rgb) => {
        const g = m.createRadialGradient(mw * 0.5, mh * 0.5, Math.min(mw, mh) * inner, mw * 0.5, mh * 0.5, Math.max(mw, mh) * 0.78);
        g.addColorStop(0, `rgba(${rgb},0)`);
        g.addColorStop(1, `rgba(${rgb},1)`);
        return g;
      };
      vg = { w: mw, h: mh, dark: make(0.45, '6,8,12'), red: make(0.28, '196,18,34') };
      this.vignette = vg;
    }
    m.globalAlpha = 0.22;
    m.fillStyle = vg.dark;
    m.fillRect(0, 0, mw, mh);
    // Alarm escalation: red wash and a slow vignette pulse; damage adds a sharp red rim
    const mix = title ? 0 : clamp(this.alarm.level - 1, 0, 1);
    const lock = this.alarm.phase >= LOCKDOWN;
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * (lock ? 5 : 3));
    const red = Math.max(this.hurt * 0.55, mix * (0.1 + 0.08 * pulse + (lock ? 0.08 : 0)) + this.alarm.kick * 0.16 * mix);
    if (red > 0.005) {
      m.globalAlpha = Math.min(0.7, red);
      m.fillStyle = vg.red;
      m.fillRect(0, 0, mw, mh);
    }
    if (mix > 0.01) {
      m.globalAlpha = 0.04 * mix;
      m.fillStyle = '#5A0A14';
      m.fillRect(0, 0, mw, mh);
    }
    if (this.flash.alpha > 0.01) {
      m.globalAlpha = this.flash.alpha * 0.28;
      m.fillStyle = this.flash.color;
      m.fillRect(0, 0, mw, mh);
    }
    m.globalAlpha = 1;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(this.maskCanvas, 0, 0, viewW, viewH);
    ctx.restore();
  }

  drawBeacons(ctx) {
    const mix = clamp(this.alarm.level - 1, 0, 1);
    if (mix < 0.01) return;
    const sprite = glow('255,60,72');
    ctx.save();
    for (const b of this.beacons) {
      if (!this.inView(b.x, b.y, 24)) continue;
      const blink = this.reducedMotion ? 0.7 : 0.55 + 0.45 * Math.sin(this.time * 6.8 + b.phase);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = mix;
      ctx.fillStyle = '#3A0E14';
      ctx.fillRect(b.x - 3.5, b.y - 1.5, 7, 3.5);
      ctx.fillStyle = '#FF5A66';
      ctx.fillRect(b.x - 2.5, b.y - 1, 5, 2);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = mix * blink * 0.8;
      ctx.drawImage(sprite, b.x - 11, b.y - 11, 22, 22);
    }
    ctx.restore();
  }

  drawSecurityBadges(ctx, camX, camY, zoom, agentSightOnly, title) {
    const sim = this.sim;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    sim.level.guards.forEach((g, i) => {
      const p = this.gpos[i];
      if (!this.inView(p[0], p[1], 40)) return;
      const inLos = this.glos[i];
      if (agentSightOnly && !inLos) return;
      const sx = (p[0] - camX) * zoom;
      const sy = (p[1] - camY) * zoom;
      if (inLos && !title) {
        ctx.font = `700 9px ${MONO}`;
        ctx.globalAlpha = 0.62;
        ctx.fillStyle = GRADE_COLORS[g.grade];
        ctx.fillText(GRADE_LABELS[g.grade], sx, sy + 12 * zoom);
        ctx.globalAlpha = 1;
      }
      const fx = this.guardAnim[i];
      const chase = g.mode === CHASE;
      const wary = isWary(g.mode);
      const state = chase ? 2 : wary || g.awareness > 0.02 ? 1 : fx.back > 0 ? 0 : -1;
      const by = sy - 44 * zoom - 6;
      if (state >= 0) this.badge(ctx, sx, by, state, g.awareness, fx.pop, inLos ? 1 : 0.72, g.mode === SEARCH, state === 0 ? Math.min(1, fx.back / 0.5) : 1);
      if (fx.radio > 0 || g.radioJammedFor > 0) this.radioGlyph(ctx, sx + 16, by - 6, g.radioJammedFor > 0);
    });

    ctx.lineCap = 'round';
    sim.level.cameras.forEach((c, i) => {
      const [cx, cy] = c.position;
      if (!this.cvis[i] || !this.inView(cx, cy, 40)) return;
      const sx = (cx - camX) * zoom;
      const sy = (cy - 10 - camY) * zoom;
      const fx = this.camFx[i];
      if (c.disabledFor > 0) {
        // OFFLINE countdown ring after a pulse
        const frac = clamp(c.disabledFor / fx.offMax, 0, 1);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = 'rgba(164,146,232,0.22)';
        ctx.beginPath();
        ctx.arc(sx, sy, 15, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = UI.violet;
        ctx.beginPath();
        ctx.arc(sx, sy, 15, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        ctx.stroke();
        ctx.font = `700 8px ${MONO}`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(8,10,14,0.85)';
        ctx.strokeText('OFFLINE', sx, sy - 23);
        ctx.fillStyle = '#C9BEF4';
        ctx.fillText('OFFLINE', sx, sy - 23);
      } else if (c.detected || c.awareness > 0.02) {
        this.badge(ctx, sx, sy - 22, c.detected ? 2 : 1, c.awareness, fx.pop, 1, false, 1);
      }
    });
    ctx.restore();
  }

  // State badge: amber '?' with an awareness ring (dashed orbit while searching),
  // red '!' with a pulse on chase/lock, grey '?' fading as a guard gives up.
  badge(ctx, x, y, state, awareness, pop, alpha, searching, fade) {
    const r = 8.5;
    const s = 1 + 0.4 * Math.sin(pop * Math.PI);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.globalAlpha = alpha * fade;
    ctx.font = `800 11px ${MONO}`;
    if (state === 2) {
      if (!this.reducedMotion) {
        const p = (this.time * 1.5) % 1;
        ctx.strokeStyle = rgba(UI.red, 0.55 * (1 - p));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, r + 2 + p * 9, 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = UI.red;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('!', 0, 0.5);
    } else {
      const aw = clamp(awareness, 0, 1);
      const col = state === 0 ? UI.faint : aw > 0.66 ? UI.orange : UI.amber;
      ctx.fillStyle = 'rgba(10,12,17,0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.stroke();
      if (state === 1) {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(aw, 0.08));
        ctx.stroke();
      }
      if (searching) {
        ctx.strokeStyle = rgba(col, 0.75);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([2.5, 3.5]);
        ctx.lineDashOffset = this.reducedMotion ? 0 : -this.time * 10;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = col;
      ctx.fillText('?', 0, 0.5);
    }
    ctx.restore();
  }

  radioGlyph(ctx, x, y, jammed) {
    const col = jammed ? UI.violet : UI.runner;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.3;
    ctx.fillRect(-0.7, -1, 1.4, 6.5);
    ctx.beginPath();
    ctx.arc(0, -1.5, 1.5, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    if (jammed) {
      ctx.moveTo(-4.5, -6);
      ctx.lineTo(4.5, 4);
    } else {
      for (const rr of [3.6, 6.2]) {
        ctx.moveTo(Math.cos(-0.8) * rr, -1.5 + Math.sin(-0.8) * rr);
        ctx.arc(0, -1.5, rr, -0.8, 0.8);
        ctx.moveTo(Math.cos(Math.PI - 0.8) * rr, -1.5 + Math.sin(Math.PI - 0.8) * rr);
        ctx.arc(0, -1.5, rr, Math.PI - 0.8, Math.PI + 0.8);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Directional threat arcs around the runner: one per aware sensor, pointing
  // at it, filling with awareness, solid red once it has locked on.
  drawThreats(ctx, status, px, py, sx, sy, zoom) {
    const threats = status && status.threats;
    if (!threats || !threats.length) return;
    const sim = this.sim;
    const R = 50;
    const span = 0.3;
    const cy = sy - 14 * zoom;
    ctx.save();
    ctx.lineCap = 'round';
    for (const t of threats) {
      const dx = t.x - px;
      const dy = t.y - py;
      if (dx * dx + dy * dy < 4) continue;
      const a = Math.atan2(dy, dx);
      const aw = clamp(t.awareness || 0, 0, 1);
      if (t.kind === 'drone' && aw <= 0) continue;
      const locked = t.kind === 'guard' ? sim.level.guards[t.index]?.mode === CHASE
        : t.kind === 'camera' ? Boolean(sim.level.cameras[t.index]?.detected) : true;
      const col = locked ? THREAT_RGBA[2] : aw > 0.6 ? THREAT_RGBA[1] : THREAT_RGBA[0];
      // Dark backing and a faint full-length track, then the awareness fill
      // growing from the centre of the segment out to both ends.
      ctx.strokeStyle = 'rgba(8,10,14,0.55)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(sx, cy, R, a - span, a + span);
      ctx.stroke();
      ctx.strokeStyle = col + '0.3)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      const fill = locked ? 1 : 0.14 + aw * 0.86;
      ctx.strokeStyle = col + (locked ? '1)' : `${0.7 + aw * 0.3})`);
      ctx.lineWidth = locked ? 4.5 : 3.5;
      ctx.beginPath();
      ctx.arc(sx, cy, R, a - span * fill, a + span * fill);
      ctx.stroke();
      if (!locked && aw < 0.45) continue;
      // Pointer tip once the sensor is close to raising the alarm
      const c = Math.cos(a);
      const s = Math.sin(a);
      const tx = sx + c * (R + 7);
      const ty = cy + s * (R + 7);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(tx + c * 6, ty + s * 6);
      ctx.lineTo(tx - s * 5, ty + c * 5);
      ctx.lineTo(tx + s * 5, ty - c * 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Human-play objective compass: a quiet double chevron at the screen edge
  // when the current objective is off screen (distinct from AI pointers).
  drawCompass(ctx, viewW, viewH, camX, camY, zoom) {
    const sim = this.sim;
    const objective = sim.peekObjective();
    const target = objective ? objective.position : sim.quotaMet ? sim.level.extraction : null;
    if (!target) return;
    const ins = this.viewInsets;
    const l = ins.left + 44;
    const r = viewW - ins.right - 44;
    const t = ins.top + 44;
    const b = viewH - ins.bottom - 44;
    if (r <= l || b <= t) return;
    const sx = (target[0] - camX) * zoom;
    const sy = (target[1] - camY) * zoom;
    if (sx >= l && sx <= r && sy >= t && sy <= b) return;
    const cx = (l + r) * 0.5;
    const cy = (t + b) * 0.5;
    const ang = Math.atan2(sy - cy, sx - cx);
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const k = Math.min(dx ? Math.abs(((dx > 0 ? r : l) - cx) / dx) : 1e9, dy ? Math.abs(((dy > 0 ? b : t) - cy) / dy) : 1e9);
    const ix = cx + dx * k;
    const iy = cy + dy * k;
    const col = sim.quotaMet ? UI.green : UI.amber;
    const nudge = this.reducedMotion ? 0 : Math.sin(this.time * 3) * 2;
    ctx.save();
    ctx.translate(ix, iy);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,10,14,0.55)';
    ctx.lineWidth = 5;
    ctx.rotate(ang);
    ctx.beginPath();
    for (let j = 0; j < 2; j++) {
      const o = j * 7 + nudge;
      ctx.moveTo(o - 4, -6.5);
      ctx.lineTo(o + 2.5, 0);
      ctx.lineTo(o - 4, 6.5);
    }
    ctx.stroke();
    for (let j = 0; j < 2; j++) {
      const o = j * 7 + nudge;
      ctx.strokeStyle = rgba(col, j ? 0.5 : 0.92);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(o - 4, -6.5);
      ctx.lineTo(o + 2.5, 0);
      ctx.lineTo(o - 4, 6.5);
      ctx.stroke();
    }
    ctx.rotate(-ang);
    ctx.translate(-dx * 15, -dy * 15);
    ctx.fillStyle = 'rgba(8,10,14,0.7)';
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (sim.quotaMet) {
      ctx.arc(0, 0, 3.6, 0, TAU);
      ctx.stroke();
    } else {
      ctx.moveTo(0, -4);
      ctx.lineTo(4, 0);
      ctx.lineTo(0, 4);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawObjectiveMarker(ctx) {
    const sim = this.sim;
    if (sim.terminated || sim.truncated) return;
    const objective = sim.peekObjective();
    const target = objective ? objective.position : (sim.quotaMet ? sim.level.extraction : null);
    if (!target || !this.inView(target[0], target[1], -10)) return;
    const bob = this.reducedMotion ? 0 : Math.sin(this.time * 4) * 2.5;
    const x = target[0];
    const y = target[1] - 32 + bob;
    const col = sim.quotaMet ? UI.green : UI.amber;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x - 4.5, y - 5);
    ctx.lineTo(x + 4.5, y - 5);
    ctx.lineTo(x, y + 1);
    ctx.closePath();
    ctx.fill();
  }

  drawOffscreenPointers(ctx, viewW, viewH, camX, camY, zoom) {
    const sim = this.sim;
    if (sim.terminated || sim.truncated) return;
    const objective = sim.peekObjective();
    const target = objective ? objective.position : (sim.quotaMet ? sim.level.extraction : null);
    if (!target) return;

    const sx = (target[0] - camX) * zoom;
    const sy = (target[1] - camY) * zoom;
    const padL = this.viewInsets.left + 32;
    const padR = viewW - this.viewInsets.right - 32;
    const padT = this.viewInsets.top + 32;
    const padB = viewH - this.viewInsets.bottom - 32;
    if (sx >= padL && sx <= padR && sy >= padT && sy <= padB) return;

    const cx = (padL + padR) * 0.5;
    const cy = (padT + padB) * 0.5;
    const ang = Math.atan2(sy - cy, sx - cx);
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const tx = dx !== 0 ? ((dx > 0 ? padR : padL) - cx) / dx : 1e9;
    const ty = dy !== 0 ? ((dy > 0 ? padB : padT) - cy) / dy : 1e9;
    const t = Math.min(Math.abs(tx), Math.abs(ty));
    const ix = cx + dx * t;
    const iy = cy + dy * t;
    const col = sim.quotaMet ? UI.green : UI.amber;
    const distMeters = Math.round(Math.hypot(target[0] - sim.player[0], target[1] - sim.player[1]) / 32);

    ctx.save();
    ctx.translate(ix, iy);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(12,15,20,0.88)';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, -6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = `600 10px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = col;
    ctx.fillText(`${sim.quotaMet ? 'EXIT' : !sim.level.heist ? 'DATA' : sim.level.heist.alarmTick === null ? 'KEY' : 'VAULT'} ${distMeters}m`, ix, iy + (iy > cy ? -14 : 20));
    ctx.restore();
  }

  // AI-ONLY 24-ray LiDAR + 15x15 local tensor footprint + look-ahead waypoint
  drawAiVision(ctx, obs, px, py) {
    const tx = Math.floor(px / TILE_SIZE);
    const ty = Math.floor(py / TILE_SIZE);
    const size = LOCAL_GRID_SIZE;
    const half = size >> 1;
    const left = (tx - half) * TILE_SIZE;
    const top = (ty - half) * TILE_SIZE;
    const span = size * TILE_SIZE;

    ctx.save();
    ctx.strokeStyle = 'rgba(126,196,232,0.22)';
    ctx.lineWidth = 0.85;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(left, top, span, span);
    ctx.setLineDash([]);

    for (let i = 0; i < RAY_COUNT; i++) {
      const a = (i * TAU) / RAY_COUNT;
      const dist = obs.rays[i * 3] * PLAYER_PERCEPTION_DISTANCE;
      const danger = obs.rays[i * 3 + 1];
      const ex = px + Math.cos(a) * dist;
      const ey = py + Math.sin(a) * dist;
      ctx.strokeStyle = danger > 0.01 ? rgba(UI.red, Math.min(0.68, 0.34 + danger * 0.4)) : 'rgba(126,196,232,0.18)';
      ctx.lineWidth = danger > 0.01 ? 1.05 : 0.7;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = danger > 0.01 ? UI.red : 'rgba(126,196,232,0.65)';
      ctx.fillRect(ex - 1.4, ey - 1.4, 2.8, 2.8);
    }

    const wx = px + obs.objective[4] * 64;
    const wy = py + obs.objective[5] * 64;
    ctx.strokeStyle = rgba(UI.green, 0.78);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(wx, wy);
    ctx.stroke();
    ctx.fillStyle = UI.green;
    ctx.beginPath();
    ctx.moveTo(wx, wy - 4.5);
    ctx.lineTo(wx + 4.5, wy);
    ctx.lineTo(wx, wy + 4.5);
    ctx.lineTo(wx - 4.5, wy);
    ctx.closePath();
    ctx.fill();

    // Masked Entity Attention live tethers (top-3 nearest active threats in obs)
    if (obs.entities && obs.entity_mask) {
      let drawn = 0;
      ctx.font = `600 7.5px ${MONO}`;
      ctx.textAlign = 'center';
      for (let slot = 0; slot < 12 && drawn < 3; slot++) {
        if (!obs.entity_mask[slot]) continue;
        const off = slot * 13;
        const ex = px + obs.entities[off + 3] * PLAYER_PERCEPTION_DISTANCE;
        const ey = py + obs.entities[off + 4] * PLAYER_PERCEPTION_DISTANCE;
        const dPx = Math.hypot(ex - px, ey - py);
        if (dPx > PLAYER_PERCEPTION_DISTANCE * 0.95) continue;
        const alertVal = (obs.entities[off + 10] + 1) * 0.5;
        const col = alertVal > 0.72 ? UI.red : alertVal > 0.2 ? UI.amber : UI.runner;
        ctx.save();
        ctx.strokeStyle = rgba(col, alertVal > 0.2 ? 0.42 : 0.22);
        ctx.lineWidth = alertVal > 0.72 ? 1.1 : 0.75;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(px, py - 8);
        ctx.lineTo(ex, ey - 8);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = rgba(col, 0.78);
        ctx.fillText(`${(dPx / 32).toFixed(1)}m`, (px + ex) * 0.5, (py + ey) * 0.5 - 11);
        ctx.restore();
        drawn += 1;
      }
    }
    ctx.restore();
  }

  drawRings(ctx) {
    for (const ring of this.rings) {
      if (ring.r < 0.5) continue;
      const alpha = Math.max(0, 1 - ring.age / ring.life) * ring.alpha;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, TAU);
      if (ring.style === 1) {
        // EMP shockwave: soft leading band, bright crest, faint interior wash
        ctx.fillStyle = rgba(ring.color, alpha * 0.08);
        ctx.fill();
        ctx.strokeStyle = rgba(ring.color, alpha * 0.28);
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = rgba('#E8E0FF', alpha);
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        ctx.strokeStyle = rgba(ring.color, alpha);
        ctx.lineWidth = 1.1;
        if (ring.style === 2) ctx.setLineDash([3, 5]);
        ctx.stroke();
        if (ring.style === 2) ctx.setLineDash([]);
      }
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      if (!this.inView(p.x, p.y, 12)) continue;
      const x = p.x + (p.wobble ? Math.sin(p.age * 2 + p.wobble) * 2.5 : 0);
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  drawTexts(ctx, camX, camY, zoom) {
    if (!this.texts.length) return;
    ctx.save();
    ctx.font = `800 11px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(8,10,14,0.9)';
    for (const t of this.texts) {
      const s = t.age < 0.12 ? 0.7 + (t.age / 0.12) * 0.3 : 1;
      const x = (t.x - camX) * zoom;
      const y = (t.y - camY) * zoom;
      ctx.globalAlpha = clamp((t.life - t.age) * 3, 0, 1);
      ctx.translate(x, y);
      ctx.scale(s, s);
      ctx.strokeText(t.message, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.message, 0, 0);
      ctx.scale(1 / s, 1 / s);
      ctx.translate(-x, -y);
    }
    ctx.restore();
  }
}
