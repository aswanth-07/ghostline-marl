// Smooth 60 FPS Neural Policy Inspector controller.
// Renders all five live telemetry views on high-DPI canvases with exponential
// smoothing (zero DOM thrashing, zero jitter across 10 Hz policy steps):
//   01. Player-equivalent 15x15 local tensor (with interactive channel filter)
//   02. 36-action policy compass rose + Dash / Pulse / Confidence / Entropy
//   03. Rolling Critic Value V(s_t) trajectory with mission event ticks
//   04. 384-D GRU hidden state matrix + L2 norm & step-drift spark bar
//   05. Active masked Entity Attention slots (observed threats & distances)

import { decodeAction } from '../core/simulation.js';
import { LOCAL_GRID_SIZE, PLAYER_PERCEPTION_DISTANCE } from '../core/config.js';

const DIR_LABELS = ['HOLD', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const DIR_ANGLES = [null, -Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, (-3 * Math.PI) / 4];
const TAU = Math.PI * 2;

function setText(id, value) {
  const el = document.getElementById(id);
  if (el && el.textContent !== value) el.textContent = value;
}

function setBar(id, pct) {
  const el = document.getElementById(id);
  if (el) el.style.width = `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
}

function setupHiDpi(canvas) {
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const cssW = canvas.clientWidth || Number(canvas.dataset.w) || 260;
  const cssH = canvas.clientHeight || Number(canvas.dataset.h) || 100;
  const bw = Math.round(cssW * dpr);
  const bh = Math.round(cssH * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: cssW, h: cssH };
}

export class NeuralInspector {
  constructor() {
    this.channel = 'all'; // all | danger | geom | mem
    this.smoothDir = new Float32Array(9);
    this.smoothDash = 0;
    this.smoothPulse = 0;
    this.smoothTop = 0;
    this.smoothEntropy = 0;
    this.smoothValue = 0;
    this.smoothLatency = 0;
    this.smoothNorm = 0;
    this.smoothDrift = 0;
    this.smoothHidden = new Float32Array(384);
    this.lastEntityHtml = '';
    this.entityTimer = 0;
  }

  reset() {
    this.smoothDir.fill(0);
    this.smoothDash = 0;
    this.smoothPulse = 0;
    this.smoothTop = 0;
    this.smoothEntropy = 0;
    this.smoothValue = 0;
    this.smoothLatency = 0;
    this.smoothNorm = 0;
    this.smoothDrift = 0;
    this.smoothHidden.fill(0);
    this.lastEntityHtml = '';
  }

  setChannel(ch) {
    this.channel = ch;
    document.querySelectorAll('[data-tensor-ch]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tensorCh === ch);
      btn.setAttribute('aria-pressed', String(btn.dataset.tensorCh === ch));
    });
  }

  update(dt, session, observation) {
    const root = document.getElementById('ai-inspection');
    if (!root || root.hidden) return;

    const k = 1 - Math.exp(-Math.min(0.1, dt) * 14);
    const brain = session.brain;
    const isAgent = session.controller === 'agent';

    // Target values from real policy outputs
    const targetDir = new Float32Array(9);
    let targetDash = 0;
    let targetPulse = 0;
    let targetTop = 0;

    if (brain && brain.probabilities) {
      const probs = brain.probabilities;
      for (let i = 0; i < probs.length; i++) {
        const p = probs[i];
        targetDir[i % 9] += p;
        if (Math.floor(i / 9) % 2 === 1) targetDash += p;
        if (i >= 18) targetPulse += p;
        if (p > targetTop) targetTop = p;
      }
      for (let d = 0; d < 9; d++) this.smoothDir[d] += (targetDir[d] - this.smoothDir[d]) * k;
      this.smoothDash += (targetDash - this.smoothDash) * k;
      this.smoothPulse += (targetPulse - this.smoothPulse) * k;
      this.smoothTop += (targetTop - this.smoothTop) * k;
      this.smoothEntropy += (session.entropy - this.smoothEntropy) * k;
      this.smoothValue += (brain.value - this.smoothValue) * k;
      this.smoothLatency += (brain.ms - this.smoothLatency) * k;
      this.smoothNorm += (session.hiddenNorm - this.smoothNorm) * k;
      this.smoothDrift += (session.hiddenDrift - this.smoothDrift) * k;
      if (brain.hidden) {
        const hk = 1 - Math.exp(-Math.min(0.1, dt) * 10);
        for (let i = 0; i < 384; i++) {
          this.smoothHidden[i] += (brain.hidden[i] - this.smoothHidden[i]) * hk;
        }
      }
    }

    // Header & scalar metrics
    const badge = document.getElementById('ml-latency-badge');
    if (badge) {
      const text = brain ? `GRU-384 · ${this.smoothLatency.toFixed(1)} ms` : isAgent ? 'GRU-384 · SYNC' : 'LIVE SENSORS';
      if (badge.textContent !== text) badge.textContent = text;
    }

    if (brain) {
      const decoded = decodeAction(brain.action);
      const actLabel = `${DIR_LABELS[decoded.move]}${decoded.dash ? ' + DASH' : ''}${decoded.pulse ? ' + PULSE' : ''}`;
      setText('ml-action', actLabel);
      setText('ml-decisions', `#${session.decisions}`);
      setText('ml-entropy', `${this.smoothEntropy.toFixed(2)} nats`);
      setText('ml-value-now', this.smoothValue.toFixed(2));
      const hist = session.valueHistory;
      if (hist.length >= 2) {
        const delta = hist[hist.length - 1].v - hist[Math.max(0, hist.length - 6)].v;
        const deltaEl = document.getElementById('ml-value-delta');
        if (deltaEl) {
          deltaEl.textContent = `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}`;
          deltaEl.className = `ml-delta ${delta > 0.15 ? 'pos' : delta < -0.15 ? 'neg' : ''}`;
        }
      }
      setText('ml-gru-norm', `‖h‖ ${this.smoothNorm.toFixed(1)} · Δ ${this.smoothDrift.toFixed(2)}`);
      setBar('ml-bar-top', this.smoothTop * 100);
      setBar('ml-bar-dash', this.smoothDash * 100);
      setBar('ml-bar-pulse', this.smoothPulse * 100);
      setText('ml-pct-top', `${Math.round(this.smoothTop * 100)}%`);
      setText('ml-pct-dash', `${Math.round(this.smoothDash * 100)}%`);
      setText('ml-pct-pulse', `${Math.round(this.smoothPulse * 100)}%`);
    } else {
      setText('ml-action', isAgent ? 'WAIT' : 'HUMAN');
      setText('ml-decisions', `#${session.decisions}`);
      setText('ml-entropy', '—');
      setText('ml-value-now', '—');
      setText('ml-gru-norm', '‖h‖ —');
      setBar('ml-bar-top', 0);
      setBar('ml-bar-dash', 0);
      setBar('ml-bar-pulse', 0);
      setText('ml-pct-top', '—');
      setText('ml-pct-dash', '—');
      setText('ml-pct-pulse', '—');
    }

    // Legal action mask chips
    const sim = session.sim;
    const dashMaskEl = document.getElementById('ml-mask-dash');
    const pulseMaskEl = document.getElementById('ml-mask-pulse');
    if (dashMaskEl) dashMaskEl.classList.toggle('locked', sim.dashEnergy < 4);
    if (pulseMaskEl) pulseMaskEl.classList.toggle('locked', sim.pulseCharges <= 0 || sim.pulseCooldown > 0);

    // 01. 15x15 Local Tensor Canvas
    this.drawLocalTensor(observation);

    // 02. 8-Way Polar Policy Compass
    this.drawCompass(brain ? decodeAction(brain.action).move : -1);

    // 03. Rolling Critic Value V(s_t) Trajectory
    this.drawValueChart(session.valueHistory);

    // 04. 384-D GRU Hidden Activation Matrix
    this.drawGruMatrix();

    // 05. Active Masked Entity Attention Slots (throttled to 10 Hz for crisp DOM)
    this.entityTimer += dt;
    if (this.entityTimer >= 0.1) {
      this.entityTimer = 0;
      this.updateEntitySlots(observation);
    }
  }

  drawLocalTensor(obs) {
    const canvas = document.getElementById('obs-canvas');
    if (!canvas) return;
    const { ctx, w, h } = setupHiDpi(canvas);
    ctx.fillStyle = '#0A0D12';
    ctx.fillRect(0, 0, w, h);
    if (!obs) return;

    const S = LOCAL_GRID_SIZE;
    const plane = S * S;
    const cw = w / S;
    const ch = h / S;
    const g = obs.local_grid;

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        let col = '#11161F';
        if (this.channel === 'danger') {
          const d = g[6 * plane + i];
          col = d > 0 ? `rgba(217,74,91,${(0.28 + d * 0.72).toFixed(2)})` : g[plane + i] ? '#202631' : '#0E1218';
        } else if (this.channel === 'geom') {
          col = g[2 * plane + i] ? '#78B7D8' : g[plane + i] ? '#394354' : g[i] ? '#171E28' : '#0B0E13';
        } else if (this.channel === 'mem') {
          col = g[3 * plane + i] ? '#334C63' : '#0E1218';
          if (g[plane + i] && g[3 * plane + i]) col = '#536880';
        } else {
          col = g[plane + i] ? '#2E3645' : g[3 * plane + i] ? '#1D2533' : '#121720';
          if (g[2 * plane + i]) col = '#384E64';
          if (g[4 * plane + i] > 0) col = '#DFAA48';
          if (g[5 * plane + i] > 0) col = '#4EBE86';
          if (g[6 * plane + i] > 0) col = `rgba(217,74,91,${(0.48 + g[6 * plane + i] * 0.52).toFixed(2)})`;
        }
        if (x === 7 && y === 7) col = '#8AC4E2';
        ctx.fillStyle = col;
        ctx.fillRect(x * cw + 0.8, y * ch + 0.8, cw - 1.6, ch - 1.6);
      }
    }
  }

  drawCompass(selectedMove) {
    const canvas = document.getElementById('compass-canvas');
    if (!canvas) return;
    const { ctx, w, h } = setupHiDpi(canvas);
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.41;

    // Reference concentric circles & crosshair
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    [0.5, 1].forEach((f) => {
      ctx.beginPath();
      ctx.arc(cx, cy, R * f, 0, TAU);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // Smooth polar polygon connecting all 8 directional probabilities
    ctx.beginPath();
    for (let d = 1; d <= 8; d++) {
      const a = DIR_ANGLES[d];
      const mag = Math.max(0.12, Math.min(1, this.smoothDir[d] * 1.15));
      const x = cx + Math.cos(a) * R * mag;
      const y = cy + Math.sin(a) * R * mag;
      if (d === 1) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(120,183,216,0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,183,216,0.36)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Individual directional rays
    for (let d = 1; d <= 8; d++) {
      const a = DIR_ANGLES[d];
      const p = this.smoothDir[d];
      const active = d === selectedMove;
      const mag = Math.max(0.14, Math.min(1, p * 1.15));
      const tx = cx + Math.cos(a) * R * mag;
      const ty = cy + Math.sin(a) * R * mag;
      ctx.strokeStyle = active ? '#8AC4E2' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = active ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.fillStyle = active ? '#ECEEF2' : 'rgba(180,192,208,0.45)';
      ctx.beginPath();
      ctx.arc(tx, ty, active ? 3.1 : 1.7, 0, TAU);
      ctx.fill();
    }

    // Center HOLD ring
    const holdR = 3.5 + this.smoothDir[0] * 7;
    ctx.fillStyle = selectedMove === 0 ? 'rgba(138,196,226,0.38)' : '#0D1016';
    ctx.strokeStyle = selectedMove === 0 ? '#ECEEF2' : '#78B7D8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, holdR, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }

  drawValueChart(history) {
    const canvas = document.getElementById('val-canvas');
    if (!canvas) return;
    const { ctx, w, h } = setupHiDpi(canvas);
    ctx.clearRect(0, 0, w, h);

    // Reference grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let k = 1; k <= 3; k++) {
      const y = (h * k) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (!history || history.length < 2) {
      ctx.fillStyle = '#6B7484';
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText('Awaiting policy decisions…', 8, h * 0.5 + 3);
      return;
    }

    let min = Infinity;
    let max = -Infinity;
    for (const item of history) {
      if (item.v < min) min = item.v;
      if (item.v > max) max = item.v;
    }
    const pad = Math.max(0.8, (max - min) * 0.18);
    min -= pad;
    max += pad;

    const pts = history.map((item, i) => ({
      x: 4 + (i / (history.length - 1)) * (w - 10),
      y: h - 7 - ((item.v - min) / (max - min)) * (h - 14),
      event: item.event,
    }));

    // Event tick markers
    for (const p of pts) {
      if (!p.event) continue;
      ctx.strokeStyle = p.event === 'hack_complete' ? 'rgba(223,170,72,0.55)' : p.event === 'pulse' ? 'rgba(157,140,224,0.55)' : 'rgba(217,74,91,0.58)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, 3);
      ctx.lineTo(p.x, h - 3);
      ctx.stroke();
    }

    // Smooth area gradient + stroke
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = '#78B7D8';
    ctx.lineWidth = 1.65;
    ctx.stroke();

    ctx.lineTo(pts[pts.length - 1].x, h);
    ctx.lineTo(pts[0].x, h);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(120,183,216,0.20)');
    grad.addColorStop(1, 'rgba(120,183,216,0.0)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Live endpoint dot
    const last = pts[pts.length - 1];
    ctx.fillStyle = '#ECEEF2';
    ctx.beginPath();
    ctx.arc(last.x, last.y, 2.8, 0, TAU);
    ctx.fill();
  }

  drawGruMatrix() {
    const canvas = document.getElementById('gru-canvas');
    if (!canvas) return;
    const { ctx, w, h } = setupHiDpi(canvas);
    ctx.fillStyle = '#0A0D12';
    ctx.fillRect(0, 0, w, h);

    const cols = 32;
    const rows = 12;
    const cw = w / cols;
    const ch = h / rows;

    for (let i = 0; i < 384; i++) {
      const v = this.smoothHidden[i];
      const mag = Math.min(1, Math.abs(v) * 1.2);
      if (mag < 0.03) {
        ctx.fillStyle = '#141922';
      } else if (v >= 0) {
        ctx.fillStyle = `rgba(120,183,216,${(0.14 + mag * 0.86).toFixed(2)})`;
      } else {
        ctx.fillStyle = `rgba(223,170,72,${(0.14 + mag * 0.80).toFixed(2)})`;
      }
      ctx.fillRect((i % cols) * cw + 0.7, Math.floor(i / cols) * ch + 0.7, cw - 1.4, ch - 1.4);
    }
  }

  updateEntitySlots(obs) {
    const container = document.getElementById('ml-entity-slots');
    if (!container) return;
    if (!obs || !obs.entity_mask) {
      if (this.lastEntityHtml !== 'empty') {
        this.lastEntityHtml = 'empty';
        container.innerHTML = '<span class="ml-slot-empty">No tracked security signals in observation.</span>';
      }
      return;
    }

    const slots = [];
    for (let i = 0; i < obs.entity_mask.length && slots.length < 5; i++) {
      if (!obs.entity_mask[i]) continue;
      const base = i * 13;
      const isGuard = obs.entities[base] > 0;
      const isCam = obs.entities[base + 1] > 0;
      const kind = isGuard ? 'GUARD' : isCam ? 'CAM' : 'DRONE';
      const dx = obs.entities[base + 3] * PLAYER_PERCEPTION_DISTANCE;
      const dy = obs.entities[base + 4] * PLAYER_PERCEPTION_DISTANCE;
      const dist = ((obs.entities[base + 5] + 1) * 0.5) * PLAYER_PERCEPTION_DISTANCE;
      const alert = (obs.entities[base + 10] + 1) * 0.5;
      const ang = Math.atan2(dy, dx);
      const arrows = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
      const arrow = arrows[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
      const tone = alert > 0.7 ? 'danger' : alert > 0.15 ? 'amber' : '';
      slots.push(`<span class="ml-slot ${tone}"><b>${kind}</b> ${arrow} ${(dist / 32).toFixed(1)}m</span>`);
    }

    const html = slots.length ? slots.join('') : '<span class="ml-slot-empty">Clear — 0 active security entities</span>';
    if (html !== this.lastEntityHtml) {
      this.lastEntityHtml = html;
      container.innerHTML = html;
    }
  }
}
