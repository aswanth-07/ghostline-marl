// Versioned, origin-scoped messages to a parent page that embeds the game
// (the portfolio). Display-only: there is no parent-to-game command channel.

const SOURCE = 'ghostline';
const VERSION = 1;

function httpOrigin(value) {
  if (!value) return null;
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch (error) {
    return null;
  }
}

export function resolveParentOrigin(windowObject, documentObject) {
  const referrer = httpOrigin(documentObject && documentObject.referrer);
  const ancestors = windowObject && windowObject.location && windowObject.location.ancestorOrigins;
  const ancestor = httpOrigin(ancestors && ancestors[0]);
  if (referrer && ancestor && referrer !== ancestor) return null;
  return referrer || ancestor;
}

export function runCompleteMessage(result) {
  if (!result) return null;
  const controller = String(result.controller || '');
  if (!['human', 'agent', 'hybrid'].includes(controller)) return null;
  if (!Number.isInteger(result.tier) || result.tier < 1 || result.tier > 6) return null;
  if (!Number.isInteger(result.seed) || result.seed < 0 || result.seed > 2_147_483_647) return null;
  if (!Number.isFinite(result.durationSeconds)) return null;
  return Object.freeze({
    source: SOURCE, version: VERSION, type: 'run-complete', controller, success: Boolean(result.success),
    tier: result.tier, seed: result.seed, duration: Math.round(result.durationSeconds * 100) / 100,
  });
}

export class EmbedBridge {
  constructor(windowObject = globalThis.window, documentObject = globalThis.document) {
    this.window = windowObject;
    const query = new URLSearchParams(String((windowObject && windowObject.location && windowObject.location.search) || ''));
    this.presentation = query.get('embed') === '1';
    this.framed = Boolean(windowObject && windowObject.parent && windowObject.parent !== windowObject);
    this.targetOrigin = this.framed ? resolveParentOrigin(windowObject, documentObject) : null;
    this.readySent = false;
  }

  markReady(modelAvailable) {
    if (this.readySent) return false;
    this.readySent = this.post({ source: SOURCE, version: VERSION, type: 'ready', modelAvailable: Boolean(modelAvailable) });
    return this.readySent;
  }

  publishRunComplete(result) {
    const message = runCompleteMessage(result);
    return message ? this.post(message) : false;
  }

  post(message) {
    if (!this.presentation || !this.framed || !this.targetOrigin) return false;
    try {
      this.window.parent.postMessage(message, this.targetOrigin);
      return true;
    } catch (error) {
      return false;
    }
  }
}
