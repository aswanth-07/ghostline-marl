// Cleaned high-craft 3/4 pixel-art sprite atlas manager.
// Uses the exact verified crop coordinates from src/ghostline/presentation.py
// for environment props, runner/guard 8-direction + diagonal locomotion loops,
// wall cameras, and response drones, with crisp architectural fallbacks while
// atlases finish decoding.

import { GUARD_MODE } from '../core/config.js';
import { GRADE_COLORS, UI } from '../engine/palette.js';

const { CHASE, SUSPICIOUS, INVESTIGATE, SEARCH } = GUARD_MODE;
const TAU = Math.PI * 2;

export const ENV_REGIONS = Object.freeze({
  desk: { rect: [26, 444, 76, 72], maxW: 64 },
  console: { rect: [120, 442, 74, 73], maxW: 72 },
  chair: { rect: [210, 437, 39, 73], maxW: 32 },
  plant: { rect: [322, 432, 47, 79], maxW: 32 },
  sofa: { rect: [436, 442, 124, 67], maxW: 96 },
  lab_bench: { rect: [27, 538, 77, 79], maxW: 72 },
  server: { rect: [660, 532, 67, 86], maxW: 52 },
  locker: { rect: [854, 447, 36, 61], maxW: 32 },
  camera: { rect: [1362, 451, 55, 41], maxW: 26 },
  terminal: { rect: [1338, 371, 77, 49], maxW: 30 },
  vault_case: { rect: [26, 649, 86, 90], maxW: 96 },
  crate: { rect: [657, 659, 62, 81], maxW: 64 },
  generator: { rect: [135, 772, 85, 101], maxW: 72 },
  // Mapped architectural equivalents for secondary prop kinds
  meeting_table: { rect: [436, 442, 124, 67], maxW: 96 },
  coffee_table: { rect: [26, 444, 76, 72], maxW: 52 },
  monitor: { rect: [120, 442, 74, 73], maxW: 34 },
  cabinet: { rect: [854, 447, 36, 61], maxW: 34 },
  tv: { rect: [120, 442, 74, 73], maxW: 56 },
});

export const CHAR_REGIONS = Object.freeze({
  runner_s: [45, 68, 71, 129],
  runner_se: [167, 68, 70, 132],
  runner_e: [289, 68, 56, 132],
  runner_n: [514, 68, 69, 132],
  runner_ne: [628, 68, 71, 132],
  runner_run_a: [748, 73, 82, 118],
  runner_run_b: [865, 74, 111, 117],
  runner_run_c: [1004, 73, 96, 118],
  runner_dash: [1138, 94, 167, 103],
  runner_link: [1379, 70, 133, 131],
  runner_damage: [1505, 91, 130, 112],
  guard_s: [41, 283, 77, 148],
  guard_se: [165, 283, 74, 151],
  guard_e: [285, 283, 60, 151],
  guard_n: [514, 283, 74, 148],
  guard_ne: [634, 283, 74, 150],
  guard_walk: [763, 287, 89, 145],
  guard_chase: [903, 287, 100, 143],
  guard_suspicious: [1086, 287, 86, 147],
  guard_run: [1242, 304, 102, 130],
  guard_strike: [1413, 310, 153, 122],
  drone_s: [41, 536, 94, 77],
  drone_se: [187, 536, 84, 77],
  drone_e: [324, 537, 81, 77],
  drone_n: [575, 541, 88, 73],
  drone_ne: [715, 539, 80, 79],
  drone_flight: [1004, 524, 89, 101],
  drone_charge: [1316, 495, 119, 135],
  drone_recoil: [1523, 511, 105, 113],
  camera_active: [191, 726, 97, 107],
  camera_detected: [500, 730, 77, 107],
  camera_suspicious: [797, 730, 95, 102],
  camera_disabled: [1245, 731, 93, 103],
  camera_damaged: [1532, 732, 101, 123],
});

export const DIAG_REGIONS = Object.freeze({
  runner_ne: [[120, 51, 140, 199], [394, 56, 165, 185], [688, 56, 176, 189], [996, 51, 162, 189]],
  runner_se: [[103, 354, 148, 193], [399, 360, 148, 175], [670, 357, 175, 188], [956, 356, 174, 181]],
  guard_ne: [[120, 655, 140, 199], [394, 661, 165, 186], [688, 661, 176, 188], [996, 659, 162, 189]],
  guard_se: [[103, 961, 148, 192], [399, 966, 149, 175], [670, 962, 175, 188], [956, 963, 174, 181]],
});

const DIR_MAP = [
  ['e', false], ['se', false], ['s', false], ['se', true],
  ['e', true], ['ne', true], ['n', false], ['ne', false],
];

export function facingIndex(angle) {
  return ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
}

class SpriteAtlasBank {
  constructor() {
    this.env = null;
    this.chars = null;
    this.diag = null;
    this.loadedCount = 0;
    this.listeners = new Set();
    this.tintCache = new Map();
    this.gaitCache = new Map();
    this.started = false;
  }

  get ready() {
    return Boolean(this.env && this.chars);
  }

  onLoad(listener) {
    this.listeners.add(listener);
    if (this.loadedCount > 0) listener(this);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this);
  }

  load() {
    if (this.started || typeof Image === 'undefined') return;
    this.started = true;
    const urls = globalThis.GHOSTLINE_RELEASE?.atlases;
    if (!urls) return;
    for (const [key, url] of [['env', urls.env], ['chars', urls.chars], ['diag', urls.diag]]) {
      if (!url) continue;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this[key] = img;
        this.loadedCount += 1;
        this.emit();
      };
      img.src = url;
    }
  }

  // Produce a tinted silhouette canvas of a specific atlas region (cached).
  tinted(atlasName, rect, color) {
    const img = this[atlasName];
    if (!img || typeof document === 'undefined') return null;
    const key = `${atlasName}:${rect.join(',')}:${color}`;
    let cached = this.tintCache.get(key);
    if (cached) return cached;
    const [, , sw, sh] = rect;
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, rect[0], rect[1], sw, sh, 0, 0, sw, sh);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, sw, sh);
    if (this.tintCache.size > 160) this.tintCache.clear();
    this.tintCache.set(key, canvas);
    return canvas;
  }

  drawProp(ctx, kind, px, py, pw, ph) {
    const spec = ENV_REGIONS[kind];
    if (this.env && spec) {
      const [sx, sy, sw, sh] = spec.rect;
      const aspect = sw / sh;
      let dw = Math.min(pw, spec.maxW * 1.15);
      let dh = dw / aspect;
      if (dh > ph * 1.24) {
        dh = ph * 1.24;
        dw = dh * aspect;
      }
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.env, sx, sy, sw, sh, px + (pw - dw) * 0.5, py + ph - dh, dw, dh);
      ctx.restore();
      return true;
    }
    // Crisp architectural fallback before atlas decode finishes
    ctx.fillStyle = '#202834';
    ctx.fillRect(px + 2, py + 4, pw - 4, ph - 6);
    ctx.strokeStyle = 'rgba(200,218,240,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 2.5, py + 4.5, pw - 5, ph - 7);
    return false;
  }

  drawTerminal(ctx, x, y, completed) {
    if (this.env) {
      const [sx, sy, sw, sh] = ENV_REGIONS.terminal.rect;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.env, sx, sy, sw, sh, x - 17, y - 19, 34, 22);
      ctx.restore();
      return;
    }
    ctx.fillStyle = completed ? '#1F3B2E' : '#352A18';
    ctx.fillRect(x - 10, y - 10, 20, 14);
    ctx.strokeStyle = completed ? UI.green : UI.amber;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 9.5, y - 9.5, 19, 13);
  }

  // Synthesize & cache a crisp 4-frame Up/Down (N/S) articulated walking gait
  // from the cleaned front/back character sprite: alternating leg stride lift,
  // contralateral arm swing, subtle shoulder sway, and vertical torso bounce.
  gaitFrame(atlasName, rect, frame) {
    const img = this[atlasName];
    if (!img || typeof document === 'undefined') return null;
    const f = ((frame % 4) + 4) % 4;
    const key = `${atlasName}:${rect.join(',')}:${f}`;
    let cached = this.gaitCache.get(key);
    if (cached) return cached;

    const [sx, sy, sw, sh] = rect;
    const padX = 8;
    const padY = 10;
    const canvas = document.createElement('canvas');
    canvas.width = sw + padX * 2;
    canvas.height = sh + padY * 2;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const hipY = Math.round(sh * 0.65);
    const legH = sh - hipY;
    const midX = Math.round(sw * 0.5);
    const armW = Math.max(4, Math.round(sw * 0.24));
    const shoulderY = Math.round(sh * 0.28);
    const torsoH = hipY - shoulderY;

    // 4-frame stride kinematics: [Left-plant, Contact-lift, Right-plant, Contact-lift]
    const bob = [2, -3, 2, -3][f];
    const sway = [-2.2, 0, 2.2, 0][f];
    const leftLegDy = [3.5, 0, -6.5, 0][f];
    const rightLegDy = [-6.5, 0, 3.5, 0][f];
    const leftLegScale = f === 2 ? 0.84 : 1.0;
    const rightLegScale = f === 0 ? 0.84 : 1.0;
    const armSwing = [3.5, 0, -3.5, 0][f]; // Contralateral to leg stride

    // 1. Left & right legs (drawn first so torso coat overlaps cleanly)
    ctx.drawImage(
      img,
      sx, sy + hipY, midX, legH,
      padX + sway * 0.35, padY + hipY + leftLegDy, midX, legH * leftLegScale,
    );
    ctx.drawImage(
      img,
      sx + midX, sy + hipY, sw - midX, legH,
      padX + midX + sway * 0.35, padY + hipY + rightLegDy, sw - midX, legH * rightLegScale,
    );

    // 2. Center torso + head
    ctx.drawImage(
      img,
      sx, sy, sw, shoulderY,
      padX + sway, padY + bob, sw, shoulderY,
    );
    ctx.drawImage(
      img,
      sx + armW, sy + shoulderY, sw - armW * 2, torsoH,
      padX + armW + sway, padY + shoulderY + bob, sw - armW * 2, torsoH,
    );

    // 3. Contralateral swinging left & right arms
    ctx.drawImage(
      img,
      sx, sy + shoulderY, armW, torsoH,
      padX + sway, padY + shoulderY + bob - armSwing, armW, torsoH,
    );
    ctx.drawImage(
      img,
      sx + sw - armW, sy + shoulderY, armW, torsoH,
      padX + sw - armW + sway, padY + shoulderY + bob + armSwing, armW, torsoH,
    );

    if (this.gaitCache.size > 96) this.gaitCache.clear();
    this.gaitCache.set(key, canvas);
    return canvas;
  }

  resolveRunnerPose(sim, anim) {
    const speed = Math.hypot(sim.velocity[0], sim.velocity[1]);
    const dirIdx = anim.facing;
    const [dir, flip] = DIR_MAP[dirIdx];
    const moving = speed > 12;
    const dashing = speed > 165;
    if (sim.damageCooldown > 1.35) return { atlas: 'chars', rect: CHAR_REGIONS.runner_damage, flip, height: 34 };
    if (dashing && dir !== 'n' && dir !== 's') return { atlas: 'chars', rect: CHAR_REGIONS.runner_dash, flip: sim.heading[0] < -0.1, height: 34 };
    if (!moving && sim.activeHack !== null) return { atlas: 'chars', rect: CHAR_REGIONS.runner_link, flip: false, height: 38 };
    const frame = Math.floor((anim.phase * 4.5) / TAU) % 4;
    if (moving && this.diag && (dir === 'ne' || dir === 'se')) {
      return { atlas: 'diag', rect: DIAG_REGIONS[`runner_${dir}`][frame], flip, height: 40 };
    }
    if (moving && dir === 'e') {
      const cycle = [CHAR_REGIONS.runner_run_a, CHAR_REGIONS.runner_run_b, CHAR_REGIONS.runner_run_c, CHAR_REGIONS.runner_run_b];
      return { atlas: 'chars', rect: cycle[frame], flip, height: 38 };
    }
    if (moving && (dir === 'n' || dir === 's')) {
      return { atlas: 'chars', rect: CHAR_REGIONS[`runner_${dir}`], flip, height: 40, gait: frame };
    }
    return { atlas: 'chars', rect: CHAR_REGIONS[`runner_${dir}`], flip, height: 39 };
  }

  resolveGuardPose(guard, anim) {
    const speed = Math.hypot(guard.velocity[0], guard.velocity[1]);
    const dirIdx = facingIndex(guard.facing);
    const [dir, flip] = DIR_MAP[dirIdx];
    const moving = speed > 6;
    if (guard.attackWindup > 0) return { atlas: 'chars', rect: CHAR_REGIONS.guard_strike, flip: Math.cos(guard.facing) < 0, height: 39 };
    if (guard.mode === SUSPICIOUS && !moving) return { atlas: 'chars', rect: CHAR_REGIONS.guard_suspicious, flip, height: 40 };
    const frame = Math.floor((anim.phase * 4.5) / TAU) % 4;
    if (moving && this.diag && (dir === 'ne' || dir === 'se')) {
      return { atlas: 'diag', rect: DIAG_REGIONS[`guard_${dir}`][frame], flip, height: 41 };
    }
    if (moving && dir === 'e') {
      const cycle = guard.mode === CHASE
        ? [CHAR_REGIONS.guard_chase, CHAR_REGIONS.guard_run, CHAR_REGIONS.guard_walk, CHAR_REGIONS.guard_run]
        : [CHAR_REGIONS.guard_walk, CHAR_REGIONS.guard_e, CHAR_REGIONS.guard_run, CHAR_REGIONS.guard_e];
      return { atlas: 'chars', rect: cycle[frame], flip, height: 40 };
    }
    if (moving && (dir === 'n' || dir === 's')) {
      return { atlas: 'chars', rect: CHAR_REGIONS[`guard_${dir}`], flip, height: 41, gait: frame };
    }
    if (moving && guard.mode === CHASE) {
      return { atlas: 'chars', rect: CHAR_REGIONS.guard_run, flip: Math.cos(guard.facing) < 0, height: 39 };
    }
    return { atlas: 'chars', rect: CHAR_REGIONS[`guard_${dir}`], flip, height: 40 };
  }

  drawSpritePose(ctx, pose, x, y, { alpha = 1, tint = null, bob = 0 } = {}) {
    const img = this[pose.atlas];
    if (!img) return false;
    const [sx, sy, sw, sh] = pose.rect;
    if (pose.gait !== undefined && !tint) {
      const gait = this.gaitFrame(pose.atlas, pose.rect, pose.gait);
      if (gait) {
        const scale = pose.height / sh;
        const dw = gait.width * scale;
        const dh = gait.height * scale;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(x, y + 3 + bob + 10 * scale);
        if (pose.flip) ctx.scale(-1, 1);
        ctx.drawImage(gait, -dw * 0.5, -dh, dw, dh);
        ctx.restore();
        return true;
      }
    }
    const dh = pose.height;
    const dw = (sw / sh) * dh;
    const source = tint ? this.tinted(pose.atlas, pose.rect, tint) : img;
    if (!source) return false;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(x, y + 3 + bob);
    if (pose.flip) ctx.scale(-1, 1);
    if (tint) ctx.drawImage(source, -dw * 0.5, -dh, dw, dh);
    else ctx.drawImage(source, sx, sy, sw, sh, -dw * 0.5, -dh, dw, dh);
    ctx.restore();
    return true;
  }

  // LED language: slow green heartbeat when scanning, fast amber blink while
  // noticing, solid red on lock, dim violet flicker while knocked offline.
  // steady (reduced motion) keeps every LED lit without blinking.
  drawCamera(ctx, camera, x, y, time = 0, steady = false) {
    const disabled = camera.disabledFor > 0;
    const noticing = camera.awareness > 0.05;
    const key = disabled ? 'camera_disabled' : camera.detected ? 'camera_detected' : noticing ? 'camera_suspicious' : 'camera_active';
    const flip = Math.cos(camera.angle) < 0;
    const lit = camera.detected || steady
      || (disabled ? Math.sin(time * 37) > 0.2 : noticing ? Math.floor(time * 8) % 2 === 0 : (time * 0.7 + camera.cameraId * 0.31) % 1 < 0.22);
    const ledColor = !lit ? '#2A303B' : disabled ? UI.violet : camera.detected ? UI.red : noticing ? UI.amber : UI.green;
    if (this.chars) {
      const [sx, sy, sw, sh] = CHAR_REGIONS[key];
      const dh = 24;
      const dw = (sw / sh) * dh;
      ctx.save();
      ctx.globalAlpha = disabled ? 0.62 : 1;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(x, y + 2);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(this.chars, sx, sy, sw, sh, -dw * 0.5, -dh, dw, dh);
      ctx.restore();
    }
    // Directional barrel along camera.angle with a status LED at the lens
    const lx = Math.cos(camera.angle) * 10;
    const ly = Math.sin(camera.angle) * 10;
    ctx.save();
    ctx.translate(x, y - 5);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#141A23';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    ctx.strokeStyle = disabled ? 'rgba(164,146,232,0.45)' : 'rgba(205,220,240,0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (lit) {
      ctx.fillStyle = ledColor;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(lx, ly, camera.detected ? 5.5 : 4.2, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = ledColor;
    ctx.beginPath();
    ctx.arc(lx, ly, camera.detected ? 2.4 : 1.8, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawDrone(ctx, drone, time, x, y) {
    const disabled = drone.disabledFor > 0;
    const hover = disabled ? 6 : 20 + Math.sin(time * 4.5) * 2.5;
    const angle = typeof drone.facing === 'number' ? drone.facing : 0;
    const [dir, flip] = DIR_MAP[facingIndex(angle)];
    const key = drone.attackWindup > 0 ? 'drone_charge' : `drone_${dir}`;
    if (this.chars) {
      const [sx, sy, sw, sh] = CHAR_REGIONS[key];
      const dh = 26;
      const dw = (sw / sh) * dh;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(x, y - hover);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(this.chars, sx, sy, sw, sh, -dw * 0.5, -dh * 0.5, dw, dh);
      ctx.restore();
      return;
    }
    ctx.fillStyle = disabled ? '#3B424E' : UI.violet;
    ctx.beginPath();
    ctx.arc(x, y - hover, 7, 0, TAU);
    ctx.fill();
  }

  drawFallbackRunner(ctx, x, y, angle, color = UI.runner) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#0D1117';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(6, -4.5);
    ctx.lineTo(6, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawFallbackGuard(ctx, x, y, guard) {
    const col = guard.mode === CHASE ? UI.red : (guard.mode === SUSPICIOUS || guard.mode === INVESTIGATE || guard.mode === SEARCH) ? UI.amber : GRADE_COLORS[guard.grade];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(guard.facing);
    ctx.fillStyle = '#11151C';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(6, -4);
    ctx.lineTo(6, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export const sprites = new SpriteAtlasBank();
