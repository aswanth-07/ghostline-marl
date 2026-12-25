import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

test('the static distribution ships hashed assets, atlases, font notices and a bounded initial interface', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const build = spawnSync(process.execPath, ['web/arcade/build.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  const out = join(root, '.web-build', 'arcade');
  const report = JSON.parse(readFileSync(join(out, 'build-report.json')));
  for (const key of ['app', 'worker', 'css', 'weights']) {
    const bytes = readFileSync(join(out, report[key].file));
    const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    assert.ok(report[key].file.includes(`.${digest}.`), `${key} must use its content hash`);
  }
  for (const [atlasKey, atlasFile] of Object.entries(report.atlases.files)) {
    const bytes = readFileSync(join(out, atlasFile));
    const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    assert.ok(atlasFile.includes(`.${digest}.`), `atlas ${atlasKey} must use its content hash`);
  }
  const html = readFileSync(join(out, 'classic.html'), 'utf8');
  assert.ok(html.includes(report.css.file));
  assert.ok(html.includes(report.app.file));
  assert.ok(html.includes('fonts/manrope-latin-wght-normal.woff2'));
  assert.ok(html.includes('fonts/jetbrains-mono-latin-wght-normal.woff2'));
  for (const file of ['LICENSE.txt', 'THIRD_PARTY_NOTICES.txt', 'fonts/manrope-OFL-1.1.txt', 'fonts/jetbrains-mono-OFL-1.1.txt']) {
    assert.ok(existsSync(join(out, file)), `${file} must ship`);
  }
  const fontBytes = readFileSync(join(out, 'fonts/manrope-latin-wght-normal.woff2')).length
    + readFileSync(join(out, 'fonts/jetbrains-mono-latin-wght-normal.woff2')).length;
  const measured = ['app', 'css'].reduce((total, key) => total + gzipSync(readFileSync(join(out, report[key].file))).length, 0)
    + gzipSync(Buffer.from(html)).length + fontBytes;
  assert.equal(report.firstLoadGzip, measured);
  assert.ok(measured <= 200 * 1024, `firstLoadGzip ${measured} exceeded 200 KiB`);
  assert.equal(report.onnxSha256, 'd27ff0aed1f9578b21fd490aa9071abc417c8b1a3e662832e988a96bbc7c031a');

  // The game's own page: one hashed script, no fonts, no model, well inside the limit.
  const page = readFileSync(join(out, 'index.html'), 'utf8'), game = readFileSync(join(out, report.heist.file));
  assert.ok(report.heist.file.includes(`.${createHash('sha256').update(game).digest('hex').slice(0, 12)}.`));
  assert.ok(page.includes(report.heist.file));
  assert.ok(!page.includes('woff2') && !page.includes('{{'));
  assert.equal(report.heist.firstLoadGzip, gzipSync(game).length + gzipSync(Buffer.from(page)).length);
  assert.ok(report.heist.firstLoadGzip <= 256 * 1024);
  // What each side learned is fetched by whoever picks it, and the first file only knows the names.
  for (const id of ['mind', 'brain', 'duel', 'runner', 'guards']) {
    const { file } = report.heist[id], code = readFileSync(join(out, file));
    assert.ok(file.includes(`.${createHash('sha256').update(code).digest('hex').slice(0, 12)}.`), `${id} must use its content hash`);
    assert.ok(game.includes(file), `the game cannot find ${file}`);
  }
});
