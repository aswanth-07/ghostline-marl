// The page's entry point. Links made for the old studio still open the studio.
import { App } from './app.js';
import { Page } from './dom.js';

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
  new Page(app, { stage: $('stage'), canvas: $('screen'), layer: $('controls'), live: $('live') }).start();
  $('boot').remove();
  // For the curious, and for checks in a real browser.
  globalThis.ghostline = app;
}
