import test from 'node:test';
import assert from 'node:assert/strict';
import { EmbedBridge, runCompleteMessage } from '../src/game/embed.js';

function frame(referrer = 'https://portfolio.example/work') {
  const messages = [];
  return {
    window: { location: { search: '?embed=1', ancestorOrigins: ['https://portfolio.example'] }, parent: { postMessage(message, origin) { messages.push({ message, origin }); } } },
    document: { referrer }, messages,
  };
}

test('lazy readiness preserves the versioned origin-scoped portfolio contract', () => {
  const context = frame();
  const bridge = new EmbedBridge(context.window, context.document);
  assert.equal(bridge.markReady(true), true);
  assert.equal(bridge.markReady(true), false);
  bridge.publishRunComplete({ controller: 'hybrid', tier: 5, seed: 1032013, success: true, durationSeconds: 28.816666 });
  assert.deepEqual(context.messages, [
    { origin: 'https://portfolio.example', message: { source: 'ghostline', version: 1, type: 'ready', modelAvailable: true } },
    { origin: 'https://portfolio.example', message: { source: 'ghostline', version: 1, type: 'run-complete', controller: 'hybrid', success: true, tier: 5, seed: 1032013, duration: 28.82 } },
  ]);
});

test('conflicting parent origins and ordinary pages send no messages', () => {
  const context = frame('https://different.example/');
  assert.equal(new EmbedBridge(context.window, context.document).markReady(true), false);
  context.window.location.search = '';
  assert.equal(new EmbedBridge(context.window, { referrer: 'https://portfolio.example/' }).markReady(true), false);
  assert.equal(context.messages.length, 0);
});

test('invalid completed-run contracts cannot reach the parent', () => {
  const valid = { controller: 'human', tier: 1, seed: 42, durationSeconds: 15 };
  for (const result of [null, { ...valid, controller: 'unknown' }, { ...valid, tier: 7 }, { ...valid, seed: -1 }, { ...valid, durationSeconds: NaN }]) assert.equal(runCompleteMessage(result), null);
});
