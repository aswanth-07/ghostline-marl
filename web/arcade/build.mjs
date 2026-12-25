// Build the static Ghostline Studio into .web-build/arcade with zero npm deps.
//
//   node web/arcade/build.mjs            production build
//   node web/arcade/build.mjs --serve    build, then serve on http://localhost:8080
//   node web/arcade/build.mjs --serve --live --out .web-build/arcade-b --port 8092
//                                        rebuild on every page load, own output dir
//
// Links ES modules cleanly, content-hashes JS/CSS/worker/atlases/policy for
// immutable Vercel edge caching, ships self-hosted Manrope + JetBrains Mono
// fonts with OFL licenses, and repacks the released FP32 ONNX policy unchanged.

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { packPolicy } from './tools/onnx.mjs';
import { encodePng, renderIcon } from './tools/png.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const argValue = (flag, fallback) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const OUT = resolve(REPO, argValue('--out', join('.web-build', 'arcade')));
const FIRST_LOAD_LIMIT = 200 * 1024;
const GAME_LOAD_LIMIT = 256 * 1024; // six building styles, their furniture and everyone in them; about 15% less as brotli
const MODEL = join(REPO, 'models', 'ghostline-policy.onnx');
const EXPECTED_FINGERPRINT = '521c449a8bd9a540977a918f5b094dd3aeff44cc579a55f75e22a74bab20e129';

const hash = (data) => createHash('sha256').update(data).digest('hex');

// ------------------------------------------------------------------ linker
const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?[^\S\n]*(?:\/\/.*)?$/gm;
const IMPORT_ALL = /^import\s*\*\s*as\s+([\w$]+)\s+from\s*'([^']+)';?[^\S\n]*(?:\/\/.*)?$/gm;
const IMPORT_DEFAULT = /^import\s+([\w$]+)\s+from\s*'([^']+)';?[^\S\n]*(?:\/\/.*)?$/gm;
const EXPORT_DEFAULT = /^export\s+default\s+/gm;
const EXPORT_FROM = /^export\s*(?:\{([^}]*)\}|\*)\s*from\s*'([^']+)';?[^\S\n]*(?:\/\/.*)?$/gm;
const EXPORT_PICK = /^export\s+(?=(?:const|let)\s*\{([^}]*)\}\s*=)/gm; // export const { a, b } = c
const EXPORT_LIST = /^export\s*\{([^}]*)\};?[^\S\n]*(?:\/\/.*)?$/gm;
const specs = (list) => list.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+as\s+/).map((n) => n.trim()));
const EXPORT_DECL = /^export\s+(async\s+function|function\*?|class|const|let)\s+([A-Za-z_$][\w$]*)/gm;

// Every name one declaration makes: `export const A = 1, B = 2` exports both.
// `at` is just past the first name. Statements start in the first column, so an
// unindented line outside all brackets ends a declaration that has no semicolon.
function declared(source, at) {
  const names = []; let depth = 0, last = '', expect = false;
  for (let i = at; i < source.length; i++) {
    const c = source[i];
    if (c === '/' && source[i + 1] === '/') { i = source.indexOf('\n', i) - 1; if (i < 0) break; continue; }
    if (c === '/' && source[i + 1] === '*') { i = source.indexOf('*/', i) + 1; continue; }
    if (c === "'" || c === '"') { for (i++; source[i] !== c; i++) if (source[i] === '\\') i++; last = c; continue; }
    if (c === '`') { i = template(source, i); last = c; continue; }
    if (c === '/' && (last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last))) {
      let set = false; for (i++; set || source[i] !== '/'; i++) { if (source[i] === '\\') i++; else if (source[i] === '[') set = true; else if (source[i] === ']') set = false; }
      last = '/'; continue;
    }
    if (c === '\n' && !depth && !expect && last !== '=' && /^[^\s)\]},.?:]/.test(source.slice(i + 1, i + 2))) break;
    if (/\s/.test(c)) continue;
    if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
    if (!depth && c === ';') break;
    if (expect) {
      const name = /^[A-Za-z_$][\w$]*/.exec(source.slice(i, i + 200)); if (!name) throw new Error(`the linker cannot read the names in "${source.slice(at - 20, i + 20)}"`);
      names.push(name[0]); i += name[0].length - 1; last = 'a'; expect = false; continue;
    }
    if (!depth && c === ',') expect = true;
    last = c;
  }
  return names;
}
function template(source, i) {
  for (i++; source[i] !== '`'; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '$' && source[i + 1] === '{') { let depth = 1; for (i += 2; depth; i++) { if (source[i] === '`') i = template(source, i); else if (source[i] === '{') depth++; else if (source[i] === '}') depth--; } i--; }
  }
  return i;
}

function link(entry, { stubs = new Map() } = {}) {
  const modules = new Map();
  const order = [];
  const visit = (file, stack = []) => {
    if (modules.has(file)) return;
    if (stack.includes(file)) throw new Error(`circular import: ${[...stack, file].map((f) => relative(HERE, f)).join(' -> ')}`);
    if (stubs.has(file)) {
      modules.set(file, { stub: stubs.get(file), imports: [], exports: [], id: `m${modules.size}` });
      order.push(file);
      return;
    }
    const source = readFileSync(file, 'utf8');
    const imports = [];
    for (const match of source.matchAll(IMPORT)) {
      const names = match[1].split(',').map((s) => s.trim()).filter(Boolean).map((spec) => {
        const [name, alias] = spec.split(/\s+as\s+/);
        return alias ? `${name.trim()}: ${alias.trim()}` : name.trim();
      });
      imports.push({ names, file: resolve(dirname(file), match[2]) });
    }
    for (const match of source.matchAll(IMPORT_ALL)) imports.push({ all: match[1], names: [], file: resolve(dirname(file), match[2]) });
    for (const match of source.matchAll(IMPORT_DEFAULT)) imports.push({ names: [`default: ${match[1]}`], file: resolve(dirname(file), match[2]) });
    const passed = [...source.matchAll(EXPORT_FROM)].map((match) => ({ names: match[1] === undefined ? null : specs(match[1]), file: resolve(dirname(file), match[2]) }));
    for (const dependency of [...imports, ...passed]) visit(dependency.file, [...stack, file]);
    const exports = [...source.matchAll(EXPORT_DECL)].flatMap((match) => [match[2], ...(/^(?:const|let)$/.test(match[1]) ? declared(source, match.index + match[0].length) : [])]);
    for (const match of source.matchAll(EXPORT_PICK)) for (const pair of match[1].split(',')) exports.push(pair.split(':').at(-1).trim());
    for (const match of source.replace(EXPORT_FROM, '').matchAll(EXPORT_LIST)) for (const [name, alias] of specs(match[1])) exports.push(alias ? `${alias}: ${name}` : name);
    if (source.search(EXPORT_DEFAULT) >= 0) exports.push('default: standard');
    for (const p of passed) {
      const from = modules.get(p.file).id;
      if (!p.names) exports.push(`...${from}`); else for (const [name, alias] of p.names) exports.push(`${alias || name}: ${from}.${name}`);
    }
    // A name nobody exports would be undefined in the page and break it without a word.
    const has = (list, name) => list.some((e) => e.startsWith('...') ? has([...modules.values()].find((m) => m.id === e.slice(3)).exports, name) : e.split(':')[0] === name);
    for (const { names, all, file: from } of [...imports, ...passed.filter((p) => p.names).map((p) => ({ names: p.names.map(([n]) => n), file: p.file }))]) {
      const mod = modules.get(from); if (mod.stub) continue;
      const wanted = all ? [...source.matchAll(new RegExp(`(?<![\\w$./])${all}\\.([A-Za-z_$][\\w$]*)`, 'g'))].map((m) => m[1]) : names.map((n) => n.split(':')[0]);
      for (const name of wanted) if (!has(mod.exports, name)) throw new Error(`${relative(HERE, file)} wants "${name}", which ${relative(HERE, from)} does not export`);
    }
    // Anything the linker does not understand must fail here, not in a player's browser.
    const left = source.replace(IMPORT, '').replace(IMPORT_ALL, '').replace(IMPORT_DEFAULT, '').replace(EXPORT_DEFAULT, '').replace(EXPORT_FROM, '').replace(EXPORT_LIST, '').replace(EXPORT_PICK, '').replace(EXPORT_DECL, '');
    const odd = /^(?:import|export)\b.*$/m.exec(left);
    if (odd) throw new Error(`${relative(HERE, file)}: the linker cannot read "${odd[0].slice(0, 80)}"`);
    modules.set(file, { source, imports, exports, id: `m${modules.size}` });
    order.push(file);
  };
  visit(entry);
  const chunks = order.map((file) => {
    const mod = modules.get(file);
    if (mod.stub) return `const ${mod.id} = ${mod.stub};`;
    const { source, imports, exports, id } = mod;
    const header = imports
      .filter((dependency) => dependency.all || dependency.names.length)
      .map((dependency) => (dependency.all ? `const ${dependency.all} = ${modules.get(dependency.file).id};` : `const { ${dependency.names.join(', ')} } = ${modules.get(dependency.file).id};`))
      .join('\n');
    const body = source.replace(IMPORT, '').replace(IMPORT_ALL, '').replace(IMPORT_DEFAULT, '').replace(EXPORT_DEFAULT, 'const standard = ').replace(EXPORT_FROM, '').replace(EXPORT_LIST, '').replace(EXPORT_PICK, '').replace(/^export\s+(?=(async\s+function|function|class|const|let)\s)/gm, '');
    return `// ${relative(HERE, file).replaceAll('\\', '/')}\nconst ${id} = (() => {\n${header}\n${body}\nreturn { ${exports.join(', ')} };\n})();`;
  });
  return `(() => {\n'use strict';\n${chunks.join('\n')}\n})();\n`;
}

// Safe, zero-dependency JS compactor: preserves all strings, template literals,
// regexes, and newlines (ASI-safe) while stripping comments and collapsing spaces.
// Packed `tight`, a space stays only between two words (and in "a + +b"), a last
// semicolon goes, and so does the nought of 0.5. The older game keeps the plain way,
// since its files are named by what is in them.
function compact(code, tight = false) {
  const parens = []; let loop = false; // was the bracket just closed the head of a loop or an if? Then an empty statement after it has to stay
  let out = '';
  let i = 0;
  const n = code.length;
  let state = 'code'; // code | single | double | template | line | block
  let tmplDepth = [];
  let prev = '';
  const packed = []; // what is finished; only the last few characters are ever looked at again, and looking into one long string for each of them took minutes
  while (i < n) {
    if (out.length > 4096) { packed.push(out.slice(0, -64)); out = out.slice(-64); }
    const c = code[i];
    const next = code[i + 1];
    if (state === 'line') {
      if (c === '\n') { state = 'code'; if (out.length && out[out.length - 1] !== '\n') out += '\n'; prev = '\n'; }
      i += 1;
      continue;
    }
    if (state === 'block') {
      if (c === '*' && next === '/') { state = 'code'; i += 2; continue; }
      i += 1;
      continue;
    }
    if (state === 'single' || state === 'double') {
      out += c;
      if (c === '\\' && i + 1 < n) { out += next; i += 2; continue; }
      if ((state === 'single' && c === "'") || (state === 'double' && c === '"')) state = 'code';
      prev = c;
      i += 1;
      continue;
    }
    if (state === 'template') {
      out += c;
      if (c === '\\' && i + 1 < n) { out += next; i += 2; continue; }
      if (c === '`') { state = 'code'; i += 1; prev = c; continue; }
      if (c === '$' && next === '{') { out += '{'; tmplDepth.push(1); state = 'code'; i += 2; prev = '{'; continue; }
      prev = c;
      i += 1;
      continue;
    }
    // state === 'code'
    if (c === '/' && next === '/') { state = 'line'; i += 2; continue; }
    if (c === '/' && next === '*') { state = 'block'; i += 2; continue; }
    if (c === "'") { state = 'single'; out += c; prev = c; i += 1; continue; }
    if (c === '"') { state = 'double'; out += c; prev = c; i += 1; continue; }
    if (c === '`') { state = 'template'; out += c; prev = c; i += 1; continue; }
    if (c === '{' && tmplDepth.length) tmplDepth[tmplDepth.length - 1] += 1;
    if (c === '}' && tmplDepth.length) {
      tmplDepth[tmplDepth.length - 1] -= 1;
      if (tmplDepth[tmplDepth.length - 1] === 0) {
        tmplDepth.pop();
        out += c;
        state = 'template';
        prev = c;
        i += 1;
        continue;
      }
    }
    if (c === '\r') { i += 1; continue; }
    if (c === '\n') {
      if (out.length && out[out.length - 1] !== '\n' && !(tight && ',([{:?=&|<>'.includes(prev))) out += '\n';
      prev = '\n';
      i += 1;
      continue;
    }
    if (c === ' ' || c === '\t') {
      while (i + 1 < n && (code[i + 1] === ' ' || code[i + 1] === '\t')) i += 1;
      const ahead = code[i + 1] || '';
      const needSpace = (/[\w$)]/.test(prev) && /[\w$(]/.test(ahead))
        || (prev === '+' && ahead === '+')
        || (prev === '-' && ahead === '-')
        || (prev === '/' && (ahead === '/' || ahead === '*'))
        || (prev === '*' && ahead === '/')
        || (/[\w$]/.test(prev) && (ahead === '/' || ahead === '`' || ahead === "'" || ahead === '"'))
        || ((prev === "'" || prev === '"' || prev === '`' || prev === ']') && /[\w$]/.test(ahead));
      const drop = prev === '\n' || ahead === '\n' || ahead === ''
        || '({[;,?:=<>!&|*%^'.includes(prev) || ')}];,?:=<>!&|*%^'.includes(ahead)
        || (prev === '+' && ahead !== '+') || (ahead === '+' && prev !== '+')
        || (prev === '-' && ahead !== '-') || (ahead === '-' && prev !== '-');
      const glue = tight ? (/[\w$]/.test(prev) && /[\w$]/.test(ahead)) || (/[+\-*/]/.test(prev) && /[+\-*/]/.test(ahead)) : !drop || needSpace;
      if (glue) { out += ' '; prev = ' '; }
      i += 1;
      continue;
    }
    if (tight) {
      if (c === '(') parens.push(/(?:^|[^\w$.])(?:for|while|if|with)$/.test(out.slice(-8)));
      else if (c === ')') loop = parens.pop();
      if (out[out.length - 1] === '\n' && ')]},.?:&|'.includes(c)) out = out.slice(0, -1);
      if (c === '}' && /[^;{]$/.test(out.slice(0, -1).slice(-1)) && out[out.length - 1] === ';' && !(out[out.length - 2] === ')' && loop)) out = out.slice(0, -1);
      if (c === '0' && next === '.' && /\d/.test(code[i + 2] || '') && !/[\w$.]/.test(prev)) { i += 1; continue; }
    }
    out += c;
    prev = c;
    i += 1;
  }
  return (packed.join('') + out).trim().replace(/;\n/g, ';').replace(/\{\n/g, '{');
}

function compactCss(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

// ----------------------------------------------------------------- server
function serve(root, port, live = false) {
  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
    '.png': 'image/png', '.bin': 'application/octet-stream', '.webmanifest': 'application/manifest+json',
    '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2',
  };
  createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (request.method === 'POST' && path === '/__shot') {
      const name = (new URL(request.url, 'http://localhost').searchParams.get('name') || 'shot').replace(/[^a-z0-9_-]/gi, '');
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        const dir = join(REPO, '.web-build', 'shots');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${name}.png`), Buffer.concat(chunks));
        response.writeHead(204);
        response.end();
      });
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    if (live && path === '/index.html') {
      try {
        build();
      } catch (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end(`build failed:
${error.stack || error}`);
        return;
      }
    }
    const file = join(root, path);
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(readFileSync(file));
  }).listen(port, () => console.log(`serving ${root} at http://localhost:${port}/`));
}

// ------------------------------------------------------------------ build
function build() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const { blob, manifest } = packPolicy(MODEL);
  if (manifest.fingerprint !== EXPECTED_FINGERPRINT) {
    throw new Error(`policy fingerprint ${manifest.fingerprint} is not the released contract`);
  }
  const weights = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  const weightsName = `policy.${hash(weights).slice(0, 12)}.bin`;
  writeFileSync(join(OUT, weightsName), weights);
  const onnxDigest = hash(readFileSync(MODEL));

  // Content-hashed cleaned sprite atlases
  mkdirSync(join(OUT, 'atlases'), { recursive: true });
  const atlasSpecs = [
    ['env', join(REPO, 'assets', 'visual', 'ghostline-environment-atlas-v1.png')],
    ['chars', join(REPO, 'assets', 'visual', 'ghostline-character-security-atlas-v1.png')],
    ['diag', join(REPO, 'assets', 'visual', 'ghostline-diagonal-locomotion-v2.png')],
  ];
  const atlases = {};
  let atlasBytes = 0;
  for (const [key, srcPath] of atlasSpecs) {
    const bytes = readFileSync(srcPath);
    const outName = `atlases/${key}.${hash(bytes).slice(0, 12)}.png`;
    writeFileSync(join(OUT, outName), bytes);
    atlases[key] = outName;
    atlasBytes += bytes.length;
  }

  const manifestJson = JSON.stringify(manifest);
  const manifestName = `policy-manifest.${hash(manifestJson).slice(0, 12)}.json`;
  writeFileSync(join(OUT, manifestName), manifestJson);

  // Lazy in-page PolicyNetwork runtime (fetched only if Web Worker is unavailable or ?debug=1)
  const policyFile = join(HERE, 'src', 'core', 'policy.js');
  const policyRuntimeCode = compact(`${link(policyFile).replace(/\}\)\(\);\s*$/, 'globalThis.GHOSTLINE_POLICY_NETWORK=m0.PolicyNetwork;})();')}`);
  new Script(policyRuntimeCode, { filename: 'policy-runtime.js' });
  const policyRuntimeName = `policy-runtime.${hash(policyRuntimeCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, policyRuntimeName), policyRuntimeCode);

  const workerCode = compact(`globalThis.GHOSTLINE_WORKER_MANIFEST=${manifestJson};\n${link(join(HERE, 'src', 'game', 'worker.js'))}`);
  new Script(workerCode, { filename: 'worker.js' });
  const workerName = `worker.${hash(workerCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, workerName), workerCode);

  const release = {
    weights: weightsName,
    weightsBytes: weights.length,
    worker: workerName,
    manifestUrl: manifestName,
    policyRuntime: policyRuntimeName,
    atlases,
    onnxSha256: onnxDigest,
    manifest: { parameters: manifest.parameters, fingerprint: manifest.fingerprint },
  };
  const appStubs = new Map([
    [policyFile, '({PolicyNetwork:function(...a){return new globalThis.GHOSTLINE_POLICY_NETWORK(...a);}})'],
  ]);
  const appCode = compact(`globalThis.GHOSTLINE_RELEASE = ${JSON.stringify(release)};\n${link(join(HERE, 'src', 'game', 'main.js'), { stubs: appStubs })}`);
  new Script(appCode, { filename: 'app.js' });
  const appName = `app.${hash(appCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, appName), appCode);

  const css = Buffer.from(compactCss(readFileSync(join(HERE, 'style.css'), 'utf8')));
  const cssName = `style.${hash(css).slice(0, 12)}.css`;
  writeFileSync(join(OUT, cssName), css);

  // Self-hosted Manrope + JetBrains Mono variable fonts & OFL notices
  mkdirSync(join(OUT, 'fonts'), { recursive: true });
  const fontFiles = [
    'manrope-latin-wght-normal.woff2',
    'manrope-OFL-1.1.txt',
    'jetbrains-mono-latin-wght-normal.woff2',
    'jetbrains-mono-OFL-1.1.txt',
  ];
  for (const fontFile of fontFiles) {
    copyFileSync(join(REPO, 'web', 'static', fontFile), join(OUT, 'fonts', fontFile));
  }
  const fontBytes = statSync(join(OUT, 'fonts', 'manrope-latin-wght-normal.woff2')).size
    + statSync(join(OUT, 'fonts', 'jetbrains-mono-latin-wght-normal.woff2')).size;

  for (const size of [32, 180, 192, 512]) {
    writeFileSync(join(OUT, size === 32 ? 'favicon.png' : `icon-${size}.png`), encodePng(renderIcon(size)));
  }
  for (const asset of ['og.png']) {
    const source = join(HERE, 'public', asset);
    if (existsSync(source)) copyFileSync(source, join(OUT, asset));
  }
  copyFileSync(join(REPO, 'LICENSE'), join(OUT, 'LICENSE.txt'));
  copyFileSync(join(REPO, 'THIRD_PARTY_NOTICES.md'), join(OUT, 'THIRD_PARTY_NOTICES.txt'));
  writeFileSync(join(OUT, 'manifest.webmanifest'), JSON.stringify({
    name: 'Ghostline',
    short_name: 'Ghostline',
    description: 'A stealth heist in a living building. Play it, or watch an agent try.',
    start_url: '/',
    display: 'fullscreen',
    orientation: 'any',
    background_color: '#0c0a1c',
    theme_color: '#0c0a1c',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }, null, 2));

  // The studio around the released model keeps its own page, unchanged.
  const html = readFileSync(join(HERE, 'classic.html'), 'utf8')
    .replaceAll('{{APP}}', appName)
    .replaceAll('{{CSS}}', cssName)
    .replaceAll('{{WEIGHTS}}', weightsName);
  writeFileSync(join(OUT, 'classic.html'), html);

  // The game itself: one page, one script, nothing else on first load.
  // The sound engine is a file of its own, fetched at the first press: once as an
  // audio worklet that plays, once as a worker that computes the sounds.
  const soundCode = compact(link(join(HERE, 'src', 'heist', 'audio', 'worklet.js')), true);
  new Script(soundCode, { filename: 'heist-sound.js' });
  const soundName = `heist-sound.${hash(soundCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, soundName), soundCode);
  // So are the agents' minds: only someone who watches, and the picture behind the title, need them.
  const mindCode = compact(link(join(HERE, 'src', 'heist', 'shell', 'mind.js')), true);
  new Script(mindCode, { filename: 'heist-mind.js' });
  const mindName = `heist-mind.${hash(mindCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, mindName), mindCode);
  // And what the trained agent learned: only someone who watches it needs that.
  const brainCode = compact(link(join(HERE, 'src', 'heist', 'shell', 'brain.js')), true);
  new Script(brainCode, { filename: 'heist-brain.js' });
  const brainName = `heist-brain.${hash(brainCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, brainName), brainCode);
  // The runner and the guards who learned by playing each other: their code, and what each side learned, fetched for whoever picks them.
  const learners = ['duel', 'runner', 'guards'].map((id) => {
    const code = compact(link(join(HERE, 'src', 'heist', 'shell', id === 'duel' ? 'duel.js' : `net-${id}.js`)), true); new Script(code, { filename: `heist-${id}.js` });
    const file = `heist-${id}.${hash(code).slice(0, 12)}.js`; writeFileSync(join(OUT, file), code); return { id, file, bytes: code.length, gzip: gzipSync(code).length };
  });
  const late = new Map([[join(HERE, 'src', 'heist', 'render', 'duct.js'), '({ducts:(r)=>globalThis.GHOSTLINE_MIND?.ducts(r)})'],
    [join(HERE, 'src', 'heist', 'render', 'getaway.js'), '({getaway:(r)=>globalThis.GHOSTLINE_MIND?.getaway(r)})']]); // drawn by the second file, which is here before anybody reaches a vent or a way out
  const heistCode = compact(`globalThis.GHOSTLINE_RELEASE=${JSON.stringify({ heistAudio: soundName, heistMind: mindName, heistBrain: brainName, ...Object.fromEntries(learners.map(({ id, file }) => [`heist${id[0].toUpperCase()}${id.slice(1)}`, file])) })};\n${link(join(HERE, 'src', 'heist', 'shell', 'main.js'), { stubs: late })}`, true);
  new Script(heistCode, { filename: 'heist.js' });
  const heistName = `heist.${hash(heistCode).slice(0, 12)}.js`;
  writeFileSync(join(OUT, heistName), heistCode);
  const heistHtml = readFileSync(join(HERE, 'index.html'), 'utf8').replaceAll('{{HEIST}}', heistName);
  writeFileSync(join(OUT, 'index.html'), heistHtml);

  const report = {
    app: { file: appName, bytes: appCode.length, gzip: gzipSync(appCode).length },
    worker: { file: workerName, bytes: workerCode.length, gzip: gzipSync(workerCode).length },
    html: { bytes: html.length, gzip: gzipSync(html).length },
    weights: { file: weightsName, bytes: weights.length, parameters: manifest.parameters },
    css: { file: cssName, bytes: css.length, gzip: gzipSync(css).length },
    font: { bytes: fontBytes },
    atlases: { files: atlases, bytes: atlasBytes },
    onnxSha256: onnxDigest,
    fingerprint: manifest.fingerprint,
  };
  report.heist = { file: heistName, bytes: heistCode.length, gzip: gzipSync(heistCode).length, html: gzipSync(heistHtml).length };
  report.heist.sound = { file: soundName, bytes: soundCode.length, gzip: gzipSync(soundCode).length };
  report.heist.mind = { file: mindName, bytes: mindCode.length, gzip: gzipSync(mindCode).length };
  report.heist.brain = { file: brainName, bytes: brainCode.length, gzip: gzipSync(brainCode).length };
  for (const { id, ...file } of learners) report.heist[id] = file;
  report.heist.firstLoadGzip = report.heist.gzip + report.heist.html;
  if (report.heist.firstLoadGzip > GAME_LOAD_LIMIT) throw new Error(`the game's first load exceeds ${GAME_LOAD_LIMIT / 1024} KiB (${report.heist.firstLoadGzip} B)`);
  report.firstLoadGzip = report.app.gzip + report.html.gzip + report.css.gzip + report.font.bytes;
  if (report.firstLoadGzip > FIRST_LOAD_LIMIT) throw new Error(`initial interface exceeds ${FIRST_LOAD_LIMIT / 1024} KiB (${report.firstLoadGzip} B)`);
  writeFileSync(join(OUT, 'build-report.json'), JSON.stringify(report, null, 2));
  console.log(`built in ${relative(REPO, OUT)}`);
  console.log(`game: heist ${report.heist.bytes} B, first load ${(report.heist.firstLoadGzip / 1024).toFixed(1)} KiB gzip; sound ${(report.heist.sound.gzip / 1024).toFixed(1)} KiB at the first press, agents ${(report.heist.mind.gzip / 1024).toFixed(1)} KiB after the title, trained agent ${(report.heist.brain.gzip / 1024).toFixed(1)} KiB to watch it; the learners ${learners.map((f) => `${f.id} ${(f.gzip / 1024).toFixed(1)}`).join(', ')} KiB when picked`);
  console.log('classic studio:');
  console.log(`  html ${report.html.bytes} B, app ${report.app.bytes} B (${report.app.gzip} B gzip), worker ${report.worker.gzip} B gzip`);
  console.log(`  first load ~${(report.firstLoadGzip / 1024).toFixed(1)} KiB gzip; atlases ${(atlasBytes / 1048576).toFixed(2)} MiB async; policy ${(weights.length / 1048576).toFixed(2)} MiB lazy`);
  return report;
}

build();
if (process.argv.includes('--serve')) serve(OUT, Number(argValue('--port', process.env.PORT || 8080)), process.argv.includes('--live'));
