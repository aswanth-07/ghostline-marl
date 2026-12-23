// The page's entry point. Links made for the old studio still open the studio.
import { App } from './app.js';
import { Page } from './dom.js';
import { Meter } from './meter.js';

const OLD = ['embed', 'map', 'level', 'seed', 'autoplay', 'debug', 'mode', 'layout'];
const query = new URLSearchParams(location.search);

if (OLD.some((k) => query.has(k))) location.replace(`classic.html${location.search}${location.hash}`);
else {
  const $ = (id) => document.getElementById(id);
  const host = {
    link: () => `${location.origin}${location.pathname}`,
    copy: (text) => { navigator.clipboard?.writeText(text).catch(() => {}); },
    setUrl: (search) => { try { history.replaceState(null, '', `${location.pathname}${search}`); } catch { /* sandboxed frame */ } },
    buzz: (ms) => { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } },
  };
  const app = new App({ host });
  app.open(location.search);
  const page = new Page(app, { stage: $('stage'), canvas: $('screen'), layer: $('controls'), live: $('live') });
  if (query.has('fps')) {
    const box = document.createElement('pre'); box.style.cssText = 'position:absolute;left:50%;top:34px;transform:translateX(-50%);margin:0;padding:6px 9px;background:#0b0920d9;color:#fff;font:12px/1.4 monospace;pointer-events:none;z-index:9'; $('stage').append(box);
    const meter = new Meter(page, (text) => { box.textContent = text; }); Object.defineProperty(app, 'frames', { get: () => meter.read(page) }); app.meter = meter;
  }
  page.start();
  $('boot').remove();
  // For the curious, and for checks in a real browser.
  globalThis.ghostline = app;
}
