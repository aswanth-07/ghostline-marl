// The team trainer's far side: a Node process that steps many nights for Python.
//
// Frames, little-endian, over stdin and stdout. A request is one op byte, a
// uint32 length and the payload; a reply is a uint32 length and the payload.
//   S  step: 3 pad bytes a night, then 1 answer byte a night  -> arrays
//   J  JSON { call, ... }                                     -> JSON, or arrays for "start" and "load"
//   B  JSON list of setups: draw their buildings ahead of time (no reply)
// Arrays: obs f32[n*OBS] whole f32[n*WHOLE] signals f32[n*SIGNAL] heading f32[n*4] mask u8[n*M]
// status u8[n] advice u8[n*3] pressing u8[n], then padding to 4 bytes, uint32 asked, who u32[asked],
// seat u32[asked] truth f32[asked*2] ctx f32[asked*CTX] rows f32[asked*ROWS*ROW] can u8[asked*ROWS], then JSON of the nights that ended.
import { readSync, writeSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { ACTION_SIZES, HANDS, MASK_SIZE } from './hands.js';
import { loadGame } from '../source.js';
import { SIGNAL, TeamBatch } from './batch.js';
import { LIFE, SIGNALS } from './life.js';
import { SENSES, SENSE_SIZE, STRIDE, VIEW } from './sense.js';
import { CTX, ROW, ROWS } from './mind.js';
import { CTX_NAMES, ROW_NAMES } from './observe.js';
import { START, TYPES } from './options.js';
import { RUNNERS, TEAMS } from './players.js';
import { WHOLE, WHOLE_LAYOUT } from './whole.js';

console.log = console.error; // stdout belongs to the protocol
const nap = new Int32Array(new SharedArrayBuffer(4));
function fill(buf, n) {
  let at = 0;
  while (at < n) { try { const k = readSync(0, buf, at, n - at, null); if (k === 0) process.exit(0); at += k; } catch (e) { if (e.code === 'EAGAIN') Atomics.wait(nap, 0, 0, 0.05); else if (e.code === 'EOF') process.exit(0); else throw e; } }
}
function send(buf) { let at = 0; while (at < buf.length) { try { at += writeSync(1, buf, at, buf.length - at); } catch (e) { if (e.code === 'EAGAIN') Atomics.wait(nap, 0, 0, 0.05); else if (e.code === 'EPIPE') process.exit(0); else throw e; } } }
const head = Buffer.alloc(5); let body = Buffer.alloc(1 << 16);
function next() { fill(head, 5); const n = head.readUInt32LE(1); if (body.length < n) body = Buffer.alloc(n * 2); fill(body, n); return [String.fromCharCode(head[0]), body.subarray(0, n)]; }
const json = (o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(4); h.writeUInt32LE(b.length); send(Buffer.concat([h, b])); };

const [first, conf] = next(); if (first !== 'J') throw new Error('the first message must be the JSON configuration');
const config = JSON.parse(conf.toString()), game = await loadGame(config.game), batch = new TeamBatch({ ...config, Sim: game.Sim, bank: game.bank(config.bank ?? 48) }), n = batch.n;
json({ game: game.name, node: process.version, obs: SENSE_SIZE, layout: SENSES, stride: STRIDE, view: VIEW, actions: ACTION_SIZES, mask: MASK_SIZE, whole: WHOLE, whole_layout: WHOLE_LAYOUT, signals: SIGNALS, life: LIFE, ctx: CTX, ctx_names: CTX_NAMES, rows: ROWS, row: ROW, row_names: ROW_NAMES, types: TYPES, start: START, runners: RUNNERS, teams: Object.keys(TEAMS) });

const fixed = [batch.obs, batch.whole, batch.signals, batch.heading, batch.mask, batch.status, batch.advice, batch.pressing], size0 = fixed.reduce((s, a) => s + a.byteLength, 0), pad = (4 - (size0 % 4)) % 4;
let reply = Buffer.alloc(0), busy = 0;
function arrays() {
  const k = batch.asked, info = Buffer.from(batch.ends.length ? JSON.stringify(batch.ends) : ''), size = 4 + size0 + pad + 4 + k * (16 + CTX * 4 + ROWS * ROW * 4 + ROWS) + info.length;
  if (reply.length < size) reply = Buffer.alloc(size * 2); let at = 4; reply.writeUInt32LE(size - 4, 0); const put = (a, bytes) => { reply.set(new Uint8Array(a.buffer, a.byteOffset, bytes), at); at += bytes; };
  for (const a of fixed) put(a, a.byteLength); at += pad; reply.writeUInt32LE(k, at); at += 4;
  put(batch.who, k * 4); put(batch.seat, k * 4); put(batch.truth, k * 8); put(batch.ctx, k * CTX * 4); put(batch.rows, k * ROWS * ROW * 4); put(batch.can, k * ROWS); info.copy(reply, at); send(reply.subarray(0, size));
}
const calls = {
  nights({ list }) { batch.add(list); json({ waiting: batch.nights.length }); },
  start() { batch.start(); arrays(); },
  keep() { json(batch.keep()); },
  load({ saved }) { batch.load(saved); arrays(); },
  clear() { batch.nights = []; for (const s of batch.slots) s.night = null; json({ ok: true }); },
  record({ on }) { batch.record = !!on; json({ ok: true }); },
  time() { json({ busy, made: batch.bank.made, ms: batch.bank.ms }); },
};
for (;;) {
  const [op, data] = next(), t = performance.now();
  if (op === 'S') { batch.step(data, data.subarray(3 * n)); arrays(); busy += performance.now() - t; }
  else if (op === 'B') batch.stock(JSON.parse(data.toString()));
  else if (op === 'J') { const m = JSON.parse(data.toString()); calls[m.call](m); }
  else throw new Error(`unknown op ${op}`);
}
