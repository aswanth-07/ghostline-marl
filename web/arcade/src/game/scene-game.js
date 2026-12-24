// Active mission scene: coordinates the deterministic simulation, the mission
// briefing, positional event audio, smooth mouse-peek camera, wheel zoom,
// live AI Ghost Racing, read-only human sensor previews, the debrief rank,
// and keyboard/touch controls.

import { THEMES } from '../engine/palette.js';
import { createObservation } from '../core/observation.js';
import { Session } from './session.js';
import { MAPS, randomMap } from './maps.js';
import { MissionCues, RANKS, bestKey, missionRank } from './experience.js';

const SPEEDS = [1, 2, 4];
const SOUND_GAP = 0.06;

export class GameScene {
  constructor(app) {
    this.app = app;
    this.speedIndex = 0;
    this.previewObs = createObservation();
    this.previewTick = -1;
    this.ghost = null;
    this.ghostLoading = false;
    this.ghostToken = 0;
    this.briefed = new Set();
    this.soundAt = new Map();
    this.time = 0;
  }

  enter({ map, mode, tactical = false }) {
    this.map = map;
    this.mode = mode;
    this.tactical = Boolean(tactical);
    this.start();
  }

  start() {
    if (this.session) this.session.dispose();
    this.app.loadToken += 1;
    this.ghostToken += 1;
    this.ghost = null;
    this.ghostLoading = false;
    this.app.input.clear();
    this.theme = THEMES[this.map.theme];
    this.session = new Session({
      seed: this.map.seed,
      tier: this.map.tier,
      controller: this.mode === 'watch' ? 'agent' : 'human',
      agent: this.app.agent,
      mapId: this.map.id,
      tactical: this.tactical,
    });
    this.session.speed = this.mode === 'watch' ? SPEEDS[this.speedIndex] : 1;
    this.app.world.setSim(this.session.sim, this.theme);
    // Every mission opens at the default framing, not the title diorama's zoom.
    this.app.world.userZoom = 1;
    this.app.inspector.reset();
    this.session.onEvents((events) => this.onEvents(events));
    this.cues = new MissionCues(this.session.sim);
    this.paused = false;
    this.debrief = null;
    this.rank = null;
    this.newBest = null;
    this.bestBefore = null;
    this.doneTime = 0;
    this.stepTimer = 0;
    this.previewTick = -1;
    this.hasMoved = false;
    this.lastSecond = Math.ceil(this.session.sim.remainingSeconds);
    this.soundAt.clear();
    this.briefing = this.makeBriefing();
    this.app.shell.resetHud();
    this.app.audio.playMusic(this.theme.music);
    this.app.announce(`${this.theme.name}. Level ${this.map.tier}. ${this.mode === 'watch' ? 'Neural policy active.' : 'Manual control active.'}${this.briefing ? ' Mission briefing.' : ''}`);
    if (this.mode === 'play' && this.app.store.settings.ghost) this.ensureGhost();
  }

  // The first launch of a sector shows a briefing; retries go straight in.
  // Watch mode (and debug sessions) dismiss it automatically after a countdown.
  makeBriefing() {
    const key = `${this.map.id}:${this.map.tier}:${this.map.seed}:${this.mode}:${this.tactical}`;
    if (this.briefed.has(key)) return null;
    this.briefed.add(key);
    const auto = this.mode === 'watch' || this.app.debug;
    return { auto, left: this.app.debug ? 1 : 3 };
  }

  dismissBriefing() {
    if (!this.briefing) return;
    this.briefing = null;
    this.app.input.clear();
    this.app.shell.clearTouch();
    this.app.audio.play('countdown', 0);
    this.app.shell.render();
    this.app.shell.focusGame();
  }

  exit() {
    this.ghostToken += 1;
    this.session?.dispose();
    this.app.audio.setIntensity(0);
    this.app.audio.setAlarmPhase?.(0);
  }

  onHidden() {
    if (!this.session.done) this.pause();
  }

  pause() {
    this.paused = true;
    this.session.paused = true;
    this.app.input.clear();
    this.app.shell.open('pause');
  }

  resume() {
    this.paused = false;
    this.app.shell.close();
    this.app.shell.focusGame();
  }

  // Every simulation and security event reaches the world renderer and the
  // audio engine, panned and attenuated by its position relative to the runner.
  onEvents(events) {
    const app = this.app;
    app.world.ingest(events);
    const previous = this.cues.current;
    this.cues.ingest(events);
    if (previous !== this.cues.current) app.announce(this.cues.current.text);
    const player = this.session.sim.player;
    for (const event of events) {
      const last = this.soundAt.get(event.kind);
      if (last !== undefined && this.time - last < SOUND_GAP) continue;
      this.soundAt.set(event.kind, this.time);
      let pan = 0;
      let gain = 1;
      if (Number.isFinite(event.x) && Number.isFinite(event.y)) {
        const dx = event.x - player[0];
        const dy = event.y - player[1];
        pan = Math.max(-1, Math.min(1, dx / 420));
        gain = Math.max(0.12, Math.min(1, 1 - (Math.hypot(dx, dy) - 96) / 900));
      }
      app.audio.play(event.kind, event.value || 0, { pan, gain });
    }
  }

  humanAction() {
    const input = this.app.input;
    const touch = this.app.shell.touch;
    const move = input.movement() || touch.move;
    if (move) this.hasMoved = true;
    return {
      move,
      dash: input.isHeld('ShiftLeft', 'ShiftRight') || touch.dash,
      pulse: input.isHeld('Space', 'KeyE') || touch.pulse,
    };
  }

  takeControl(controller) {
    if (this.session.done) return;
    this.app.input.clear();
    this.app.shell.clearTouch();
    this.session.setController(controller);
    this.session.speed = controller === 'human' ? 1 : SPEEDS[this.speedIndex];
    const mixed = this.session.runMode === 'hybrid';
    this.app.announce(`${controller === 'human' ? 'Manual control.' : 'Neural policy active.'}${mixed ? ' Mixed run.' : ''}`);
    this.app.shell.render();
    if (controller === 'human' && this.app.store.settings.ghost) this.ensureGhost();
    this.app.shell.focusGame();
  }

  toggleController() {
    if (this.session.controller === 'agent') this.takeControl('human');
    else this.app.loadPolicy(true);
  }

  toggleGhost() {
    const next = !this.app.store.settings.ghost;
    this.app.store.set('ghost', next);
    if (next) {
      if (this.session.controller === 'agent') {
        this.app.shell.toast('Switch to Play or Take Control [T] to race against the AI ghost.');
      } else {
        this.ensureGhost();
      }
    } else {
      this.ghost = null;
      this.ghostLoading = false;
    }
    this.app.shell.refreshControls();
  }

  ensureGhost() {
    if (this.ghost || this.ghostLoading) return;
    const token = ++this.ghostToken;
    this.ghostLoading = true;
    this.app.shell.refreshControls();
    this.app.agent.recordGhost(this.map.seed, this.map.tier, this.tactical).then((ghost) => {
      if (token !== this.ghostToken || this.app.scene !== this) return;
      this.ghost = ghost;
      this.ghostLoading = false;
      this.app.shell.toast(`AI ghost ${ghost.success ? 'extracted' : 'failed'} (${ghost.durationSeconds.toFixed(1)}s on this layout)`);
      this.app.shell.refreshControls();
    }).catch(() => {
      if (token !== this.ghostToken) return;
      this.ghostLoading = false;
      this.app.store.set('ghost', false);
      this.app.shell.toast('AI Ghost unavailable — check connection to download policy weights.');
      this.app.shell.refreshControls();
    });
  }

  restart() {
    this.app.launch(this.map, this.session.controller === 'human' ? 'play' : 'watch', true, { tactical: this.tactical });
  }

  switchMap(delta) {
    const index = MAPS.findIndex((map) => map.id === this.map.id);
    const nextMap = MAPS[((index < 0 ? 0 : index) + delta + MAPS.length) % MAPS.length];
    this.app.launch(nextMap, this.session.controller === 'human' ? 'play' : 'watch', true, { tactical: this.tactical });
  }

  nextMap() {
    if (this.map.id === 'random') this.app.launch(randomMap(this.map.tier), this.mode, true, { tactical: this.tactical });
    else {
      const index = MAPS.findIndex((map) => map.id === this.map.id);
      this.app.launch(MAPS[(index + 1) % MAPS.length], this.mode, true, { tactical: this.tactical });
    }
  }

  cycleSpeed() {
    this.speedIndex = (this.speedIndex + 1) % SPEEDS.length;
    this.session.speed = SPEEDS[this.speedIndex];
    this.app.shell.refreshControls();
  }

  // Read-only live sensor observation so LiDAR [V] and the 15x15 local tensor
  // stay alive during human play without mutating sticky objective state.
  currentObservation() {
    if (this.session.controller === 'agent') return this.session.lastObservation;
    const sim = this.session.sim;
    if (this.previewTick !== sim.elapsedTicks) {
      this.previewTick = sim.elapsedTicks;
      const savedObj = sim.objectiveTerminalId;
      this.session.encoder.observe(this.previewObs);
      sim.objectiveTerminalId = savedObj;
    }
    return this.previewObs;
  }

  updateBriefing(dt) {
    const briefing = this.briefing;
    if (!briefing.auto || this.app.shell.panel) return;
    const before = Math.ceil(briefing.left);
    briefing.left -= dt;
    if (briefing.left <= 0) this.dismissBriefing();
    else if (Math.ceil(briefing.left) < before) this.app.audio.play('countdown', Math.ceil(briefing.left));
  }

  finishMission() {
    const app = this.app;
    const result = this.session.result;
    this.debrief = result;
    this.rank = missionRank(result, this.map, this.tactical);
    if (result.controller === 'human') {
      const key = bestKey(this.map, this.tactical);
      const before = app.store.best(key);
      this.bestBefore = before ? { ...before } : null;
      this.newBest = app.store.recordRun(key, result, this.rank);
    }
    app.embed.publishRunComplete(result);
    app.shell.open('results');
    const rank = this.rank;
    setTimeout(() => {
      if (this.debrief === result && app.scene === this) app.audio.play('rank_reveal', RANKS.indexOf(rank));
    }, app.store.settings.reducedMotion ? 0 : 520);
    app.announce(`${result.success ? `Mission complete in ${result.durationSeconds.toFixed(1)} seconds.` : 'Mission ended.'} Rank ${rank}.`);
  }

  update(dt) {
    const app = this.app;
    const input = app.input;
    const session = this.session;
    this.time += dt;

    if (this.briefing) this.updateBriefing(dt);
    if (input.consume('Escape', 'KeyP')) {
      this.pause();
      return;
    }
    if (!app.shell.blocking && !this.paused && !this.debrief) {
      if (input.consume('KeyR')) { this.restart(); return; }
      if (input.consume('KeyT')) this.toggleController();
      if (input.consume('Tab')) { app.shell.open('map'); return; }
      if (input.consume('KeyV') && session.controller === 'agent') app.shell.toggleSetting('vision');
      if (input.consume('KeyO') && session.controller === 'agent') app.shell.toggleSetting('agentSightOnly');
      if (input.consume('KeyG')) this.toggleGhost();
      if (input.consume('KeyI', 'KeyB')) app.shell.toggleInspection();
      if (input.consume('KeyM')) app.shell.toggleSound();
      if (input.consume('KeyF')) app.shell.fullscreen();
      if (input.consume('KeyX') && session.controller === 'agent') this.cycleSpeed();
      if (input.consume('BracketRight', 'PageDown')) { this.switchMap(1); return; }
      if (input.consume('BracketLeft', 'PageUp')) { this.switchMap(-1); return; }
      const wheel = input.consumeWheel();
      if (wheel) app.world.adjustZoom(wheel);
    }

    session.paused = this.paused || app.shell.blocking || Boolean(this.briefing) || Boolean(this.debrief);
    if (session.controller === 'agent' && app.agent.state === 'failed' && !app.shell.panel && !session.done) {
      app.shell.open('loading', { takeover: false });
    }
    session.update(dt, this.humanAction());
    if (!session.paused) this.cues.update(dt, session.sim);

    const sim = session.sim;
    const speed = Math.hypot(sim.velocity[0], sim.velocity[1]);
    if (!session.paused && speed > 30 && !session.done) {
      this.stepTimer -= dt * session.speed;
      if (this.stepTimer <= 0) {
        this.stepTimer = speed > 170 ? 0.18 : 0.30;
        app.audio.play('step', speed > 170 ? 1 : 0);
      }
    }
    const quiet = session.paused || session.done;
    app.audio.setIntensity(quiet ? 0 : Math.min(1, sim.trace / 60) + (sim.lockdown ? 0.55 : 0));
    app.audio.setAlarmPhase?.(quiet ? 0 : session.security?.status.phase ?? 0);

    // Final ten seconds of the contract clock tick audibly in human play.
    const second = Math.ceil(sim.remainingSeconds);
    if (second !== this.lastSecond) {
      this.lastSecond = second;
      if (!quiet && session.controller === 'human' && second <= 10 && second > 0) app.audio.play('countdown', second);
    }

    // Gentle cursor peek lookahead during desktop manual play
    if (session.controller === 'human' && input.mouseScreen && !input.touchMode && !session.paused) {
      const inset = app.world.viewInsets;
      const cx = (inset.left + app.screen.width - inset.right) * 0.5;
      const cy = (inset.top + app.screen.height - inset.bottom) * 0.5;
      const nx = Math.max(-1, Math.min(1, (input.mouseScreen.x - cx) / (app.screen.width * 0.45)));
      const ny = Math.max(-1, Math.min(1, (input.mouseScreen.y - cy) / (app.screen.height * 0.45)));
      const k = 1 - Math.exp(-dt * 5);
      app.world.mousePeek.x += (nx * 36 - app.world.mousePeek.x) * k;
      app.world.mousePeek.y += (ny * 26 - app.world.mousePeek.y) * k;
    } else {
      app.world.mousePeek.x *= 0.9;
      app.world.mousePeek.y *= 0.9;
    }

    if (session.done && !this.debrief) {
      this.doneTime += dt;
      if (this.doneTime > 0.65) this.finishMission();
    }

    app.world.update(
      session.paused ? dt * 0.2 : dt * Math.min(session.speed, 2),
      app.screen.width,
      app.screen.height,
      { mousePeek: session.controller === 'human' },
    );

    // Smooth 60 FPS Neural Policy Inspector update
    if (app.shell.inspection) {
      app.inspector.update(dt, session, this.currentObservation());
    }
  }

  draw(ctx) {
    const app = this.app;
    const s = app.store.settings;
    const isAgent = this.session.controller === 'agent';
    const observation = isAgent && s.vision ? this.currentObservation() : null;
    const ghost = s.ghost && !isAgent ? this.ghost : null;
    app.world.draw(ctx, app.screen.width, app.screen.height, {
      session: this.session,
      observation,
      agentSightOnly: isAgent && s.agentSightOnly,
      ghost,
    });
  }
}
