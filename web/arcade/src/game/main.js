// Entry point.

import { Screen } from '../engine/screen.js';
import { Input } from '../engine/input.js';
import { AgentClient } from './agent.js';
import { App } from './app.js';

function boot() {
  const canvas = document.getElementById('screen');
  const crt = document.getElementById('crt');
  const screen = new Screen(canvas, crt);
  const input = new Input(screen);
  const agent = new AgentClient({ inPage: new URLSearchParams(location.search).get('debug') === '1' });
  const app = new App({ screen, input, agent });
  const bootElement = document.getElementById('boot');
  if (bootElement) bootElement.remove();
  app.start();
  globalThis.ghostline = app;
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
