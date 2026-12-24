// Top-level Ghostline Studio application coordinator.

import { AudioEngine } from '../engine/audio.js';
import { Store } from '../engine/storage.js';
import { EmbedBridge } from './embed.js';
import { MAPS, mapById, randomMap } from './maps.js';
import { SHOWCASE_ID } from './experience.js';
import { WorldRenderer } from './world.js';
import { NeuralInspector } from './inspector.js';
import { TitleScene } from './scene-title.js';
import { GameScene } from './scene-game.js';
import { ArcadeShell } from './shell.js';
import { sprites } from './sprites.js';

export class App {
  constructor({ screen, input, agent }) {
    Object.assign(this, { screen, input, agent });
    this.audio = new AudioEngine();
    this.store = new Store();
    this.world = new WorldRenderer();
    this.inspector = new NeuralInspector();
    this.embed = new EmbedBridge();
    this.query = new URLSearchParams(location.search);
    this.debug = this.query.get('debug') === '1';
    this.scenes = { title: new TitleScene(this), game: new GameScene(this) };
    this.scene = null;
    this.sceneName = 'title';
    this.last = 0;
    this.fps = 60;
    this.loadToken = 0;
    this.shell = new ArcadeShell(this);
    this.applySettings();
  }

  applySettings() {
    const s = this.store.settings;
    this.audio.setEnabled(s.sound);
    this.audio.setVolumes(s.sfx, s.music);
    this.screen.setCrt(s.crt);
    this.world.shakeEnabled = s.shake;
    this.world.reducedMotion = s.reducedMotion;
    document.documentElement.classList.toggle('reduce-motion', s.reducedMotion);
  }

  start() {
    sprites.load();
    // Zero focus trap: keyboard controls stay active whenever playing and not blocked by a modal.
    this.input.isActive = () => this.sceneName === 'game' && !this.shell.blocking && !this.scene.paused && !this.scene.briefing && !this.scene.debrief;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.sceneName === 'game') this.scene.onHidden();
    });
    window.addEventListener('blur', () => {
      if (this.sceneName === 'game' && !this.scene.session.done && this.scene.session.controller === 'human') {
        this.scene.pause();
      }
    });
    window.addEventListener('hashchange', () => this.shell.route());
    window.addEventListener('popstate', () => this.shell.route());
    this.agent.onChange(() => this.shell.refreshAgent());

    const map = mapById(this.query.get('map'));
    const mode = this.query.get('mode');
    const options = { tactical: this.query.get('layout') !== 'v1' };
    this.go('title');
    this.embed.markReady(Boolean(globalThis.GHOSTLINE_RELEASE?.manifest?.parameters));

    if (map && (mode === 'play' || mode === 'watch')) this.launch(map, mode, false, options);
    else if (this.query.get('autoplay') === '1') this.launch(MAPS[5], 'watch', false, options);
    else if (this.query.has('level') && this.query.has('seed')) {
      const tier = Math.max(1, Math.min(6, Math.trunc(Number(this.query.get('level'))) || 1));
      const seed = Math.max(0, Math.min(2_147_483_647, Math.trunc(Number(this.query.get('seed')) || 0)));
      this.launch(randomMap(tier, seed), mode === 'play' ? 'play' : 'watch', false, options);
    }
    if (location.hash === '#research') this.shell.open('research');
    requestAnimationFrame((time) => this.frame(time));
  }

  go(name, params = {}) {
    this.loadToken += 1;
    if (this.scene?.exit) this.scene.exit();
    this.input.clear();
    this.sceneName = name;
    this.scene = this.scenes[name];
    this.scene.enter(params);
    this.shell.panel = null;
    this.shell.returnPanel = null;
    if (name === 'title') this.shell.resetHud();
    // Open the smooth Neural Policy Inspector automatically on desktop when watching the AI.
    this.shell.inspection = name === 'game' && params.mode === 'watch' && window.innerWidth >= 1180;
    this.shell.render();
  }

  launch(map = mapById(SHOWCASE_ID), mode = 'watch', gesture = true, options = {}) {
    if (gesture) this.audio.unlock();
    this.shell.clearRoute();
    const tactical = options.tactical !== undefined ? Boolean(options.tactical) : true;
    if (tactical && map.id === 'random') map = { ...map, theme: MAPS[map.tier - 1].theme };
    this.go('game', { map, mode, tactical });
    if (mode === 'watch') this.loadPolicy();
    else this.shell.focusGame();
  }

  loadPolicy(takeover = false) {
    const scene = this.scene;
    const session = scene.session;
    const token = ++this.loadToken;
    if (this.agent.state === 'ready') {
      if (takeover) scene.takeControl('agent');
      this.shell.focusGame();
      return;
    }
    this.shell.open('loading', { takeover });
    this.agent.load().then(() => {
      if (token !== this.loadToken || this.scene !== scene || scene.session !== session) return;
      this.shell.close();
      if (takeover) scene.takeControl('agent');
      this.shell.focusGame();
    }).catch(() => {
      if (token === this.loadToken && this.scene === scene) this.shell.refreshAgent();
    });
  }

  cancelLoading() {
    this.loadToken += 1;
    this.shell.close();
    if (this.scene.session.controller === 'agent') this.scene.takeControl('human');
    else this.shell.focusGame();
  }

  announce(message) {
    const element = document.getElementById('announce');
    if (element && element.textContent !== message) element.textContent = message;
  }

  frame(time) {
    const raw = this.last ? (time - this.last) / 1000 : 1 / 60;
    this.last = time;
    const dt = Math.min(0.1, Math.max(0, raw));
    this.fps += (1 / Math.max(0.001, raw) - this.fps) * 0.05;
    this.step(dt);
    requestAnimationFrame((next) => this.frame(next));
  }

  step(dt) {
    this.world.viewInsets = this.shell.viewInsets();
    this.scene.update(dt);
    this.scene.draw(this.screen.ctx);
    this.shell.update(dt);
    this.input.endFrame();
  }

  debugStep(seconds) {
    const frames = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < frames; i++) this.step(1 / 60);
    const session = this.scene.session;
    return session ? { t: session.sim.elapsedSeconds, done: session.done } : {};
  }
}
