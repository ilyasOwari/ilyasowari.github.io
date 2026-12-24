// fix193: dist/app.min.js startup crash "Cannot access '_0x283' before initialization"
// (circular imports emitted as eager "const { x } = _mLater;") + mobile-web-app-capable meta.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundleEntry } from '../tools/moduleBundler.js';
import { tokenizeJs } from '../tools/jsObfuscate.js';
import { buildDist } from '../tools/buildDist.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/** Top-level module wrappers "const NAME = (() => {" (brace depth 0), found via the tokenizer. */
function moduleWrappers(code) {
  const toks = tokenizeJs(code).filter((t) => t.type !== 'ws' && t.type !== 'nl');
  const out = [];
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'punc') {
      if (t.val === '(' || t.val === '{' || t.val === '[') depth++;
      else if (t.val === ')' || t.val === '}' || t.val === ']') depth--;
      continue;
    }
    if (depth !== 0 || t.type !== 'id' || t.val !== 'const') continue;
    const [a, b, c, d, e, f, g] = toks.slice(i + 1, i + 8);
    if (a?.type === 'id' && b?.val === '=' && c?.val === '(' && d?.val === '(' && e?.val === ')' && f?.val === '=>' && g?.val === '{') {
      out.push({ name: a.val, i });
    }
  }
  return { toks, out: out.filter((w) => w.name !== '_0xT' && w.name !== '$strings') };
}

/**
 * Eager import reads: "const { a, b } = MOD;" / "const x = MOD.y;" / "const x = MOD;" whose
 * source MOD is a module wrapper declared at the same or a later position. Before fix193 the
 * cyclic imports were emitted exactly like this and crashed with a TDZ ReferenceError.
 * (Live reads "MOD.x" inside function bodies are safe and intentionally ignored.)
 */
function eagerLaterReads(code) {
  const { toks, out } = moduleWrappers(code);
  const idx = new Map(out.map((w, k) => [w.name, k]));
  const problems = [];
  for (let k = 0; k < out.length; k++) {
    const end = k + 1 < out.length ? out[k + 1].i : toks.length;
    for (let i = out[k].i; i < end - 2; i++) {
      const t = toks[i];
      if (t.type !== 'id' || !['const', 'let', 'var'].includes(t.val)) continue;
      let src = null;
      if (toks[i + 1]?.val === '{') {
        let j = i + 2;
        while (j < end && toks[j].val !== '}') j++;
        if (toks[j + 1]?.val === '=' && toks[j + 2]?.type === 'id' && [';', ','].includes(toks[j + 3]?.val)) src = toks[j + 2].val;
      } else if (toks[i + 1]?.type === 'id' && toks[i + 2]?.val === '=' && toks[i + 3]?.type === 'id'
        && [';', ','].includes(toks[i + 4]?.val)) {
        src = toks[i + 3].val; // default / namespace import: const x = MOD; or const x = MOD.default;
        if (toks[i + 4]?.val === ',' ) src = null;
      }
      if (src && idx.has(src) && idx.get(src) > k) problems.push(out[k].name + ' eagerly imports later module ' + src);
    }
  }
  return { mods: out, problems };
}

test('fix193.1: bundler reports the cyclic edges and no bundle has eager reads of later modules (plain + obfuscated)', () => {
  for (const entry of ['src/main.js', 'src/engines/story/storyPixelWorker.js', 'src/engines/ocr/paddleWorker.js']) {
    for (const obfuscate of [false, true]) {
      const b = bundleEntry(entry, ROOT, { minify: true, obfuscate });
      assert.ok(Array.isArray(b.cyclicEdges), 'cyclicEdges reported');
      const { mods, problems } = eagerLaterReads(b.code);
      assert.equal(mods.length, b.moduleCount, entry + ' wrapper count');
      assert.deepEqual(problems, [], entry + ' obfuscate=' + obfuscate + ' eager later-module reads');
    }
  }
  const main = bundleEntry('src/main.js', ROOT, { minify: true, obfuscate: true });
  assert.equal(main.moduleCount, 313); // fix203: +editedTextPlace.js; fix202: +mobileAeViewport.js;  fix200: +pdfTextWidthResize.js; fix197: +observerRelease.js, +mobileKbPrime.js; fix198: +sidebarHome.js; fix199: +tableEligibility.js, +freeTextSplit.js
  assert.equal(main.cyclicEdges.length, 8, 'eight backward cyclic edges in the 305-module app graph');
  assert.ok(main.cyclicEdges.some((e) => e.from === 'src/model/deletedFootprints.js' && e.to === 'src/model/blockOps.js'));
});

test('fix193.2: built dist bundles (app, story worker) contain no eager later-module reads', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix193-dist-'));
  try {
    buildDist({ outDir: tmp, skipStatic: true, checkSyntax: true, obfuscate: true });
    for (const f of ['app.min.js', 'storyPixelWorker.min.js', 'paddleWorker.min.js']) {
      const { problems } = eagerLaterReads(fs.readFileSync(path.join(tmp, f), 'utf8'));
      assert.deepEqual(problems, [], f);
    }
    for (const f of ['app.min.js', 'storyPixelWorker.min.js']) {
      if (!fs.existsSync(path.join(ROOT, 'dist', f))) continue;
      const { problems } = eagerLaterReads(read('dist/' + f));
      assert.deepEqual(problems, [], 'dist/' + f);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

const STUB = `const noop = () => {};
const els = {};
function makeEl(tag = 'div') {
  return { tagName: String(tag).toUpperCase(), children: [], style: {}, dataset: {}, attributes: {},
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); }, prepend: noop,
    remove: noop, removeChild: noop, insertBefore(c) { return c; }, replaceChildren: noop,
    setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k] ?? null; }, removeAttribute: noop,
    hasAttribute: () => false, addEventListener: noop, removeEventListener: noop, dispatchEvent: () => true,
    querySelector: () => makeEl('div'), querySelectorAll: () => [], closest: () => null, contains: () => false,
    focus: noop, blur: noop, click: noop, cloneNode() { return makeEl(tag); },
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    getContext: () => new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 0 }) : noop) }), width: 0, height: 0 };
}
globalThis.Node = Object; globalThis.Element = Object; globalThis.HTMLElement = Object;
globalThis.Event = class { constructor(t) { this.type = t; } preventDefault() {} stopPropagation() {} };
globalThis.document = { documentElement: makeEl('html'), body: makeEl('body'), head: makeEl('head'), readyState: 'complete',
  createElement: (t) => makeEl(t), createElementNS: (_n, t) => makeEl(t), createTextNode: (t) => ({ textContent: t }),
  getElementById: (id) => (els[id] ||= Object.assign(makeEl('div'), { id })), querySelector: () => makeEl('div'), querySelectorAll: () => [],
  addEventListener: noop, removeEventListener: noop, fonts: { add: noop, ready: Promise.resolve(), load: async () => [] }, visibilityState: 'visible' };
globalThis.window = globalThis;
Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop }),
  getComputedStyle: () => new Proxy({}, { get: () => '' }), requestAnimationFrame: (cb) => setTimeout(cb, 0), cancelAnimationFrame: clearTimeout,
  localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
  location: new URL('http://localhost/ModuPDF/index.html'), addEventListener: noop, removeEventListener: noop,
  MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} },
  IntersectionObserver: class { observe() {} disconnect() {} } });
`;

function evalBundle(dir, file, stub) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    (stub ? "await import('./stub.mjs');" : '') + "try { await import(" + JSON.stringify('./' + file) + "); await new Promise((r) => setTimeout(r, 300)); console.log('FIX193_EVAL_OK'); } catch (e) { console.log('FIX193_EVAL_ERR ' + e.constructor.name + ': ' + e.message); }"],
  { cwd: dir, encoding: 'utf8', timeout: 60000 });
  return (r.stdout || '') + (r.stderr || '');
}

test('fix193.3: dist/app.min.js and storyPixelWorker.min.js evaluate without any TDZ/ReferenceError (plain + obfuscated)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix193-eval-'));
  try {
    fs.writeFileSync(path.join(tmp, 'stub.mjs'), STUB);
    fs.symlinkSync(path.join(ROOT, 'vendor'), path.join(tmp, 'vendor'), 'junction');
    for (const obfuscate of [true, false]) {
      const tag = obfuscate ? 'obf' : 'plain';
      for (const [entry, name] of [['src/main.js', 'app'], ['src/engines/story/storyPixelWorker.js', 'sw']]) {
        const b = bundleEntry(entry, ROOT, { minify: true, obfuscate });
        fs.writeFileSync(path.join(tmp, name + '_' + tag + '.mjs'), b.code);
        const out = evalBundle(tmp, name + '_' + tag + '.mjs', name === 'app');
        assert.doesNotMatch(out, /before initialization|FIX193_EVAL_ERR ReferenceError/, name + '_' + tag + ': ' + out.slice(0, 400));
        assert.match(out, /FIX193_EVAL_OK/, name + '_' + tag + ' evaluates: ' + out.slice(0, 400));
      }
    }
    if (fs.existsSync(path.join(ROOT, 'dist', 'app.min.js')) && fs.existsSync(path.join(ROOT, 'dist', 'vendor'))) {
      const out = evalBundle(path.join(ROOT, 'dist'), 'app.min.js', true);
      // dist may be evaluated from a copy with the stub next to it
      void out;
      const d2 = path.join(tmp, 'distcopy');
      fs.mkdirSync(d2);
      fs.copyFileSync(path.join(ROOT, 'dist', 'app.min.js'), path.join(d2, 'app.min.js'));
      fs.copyFileSync(path.join(tmp, 'stub.mjs'), path.join(d2, 'stub.mjs'));
      fs.symlinkSync(path.join(ROOT, 'dist', 'vendor'), path.join(d2, 'vendor'), 'junction');
      const o2 = evalBundle(d2, 'app.min.js', true);
      assert.doesNotMatch(o2, /before initialization|FIX193_EVAL_ERR ReferenceError/, 'dist/app.min.js: ' + o2.slice(0, 400));
      assert.match(o2, /FIX193_EVAL_OK/, 'dist/app.min.js evaluates: ' + o2.slice(0, 400));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('fix193.4: unsafe top-level cyclic read fails the build with a clear cycle report', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix193-unsafe-'));
  const w = (f, lines) => fs.writeFileSync(path.join(tmp, 'src', f), lines.join('\n') + '\n');
  try {
    fs.mkdirSync(path.join(tmp, 'src'));
    // b is emitted before a; b reads a's export at top level -> unsafe
    w('a.js', ["import { bVal } from './b.js';", 'export const aVal = 1;', 'export const aFromB = bVal;']);
    w('b.js', ["import { aVal } from './a.js';", 'export const bCopy = aVal;', 'export const bVal = 2;']);
    assert.throws(() => bundleEntry('src/a.js', tmp, { minify: true, obfuscate: true }), /fix193: unsafe circular import[\s\S]*cycles:/);
    // safe variant: cyclic imports used only inside functions -> builds and evaluates
    w('a.js', ["import { bVal } from './b.js';", 'export const aVal = 1;', 'export function getB() { return bVal; }']);
    w('b.js', ["import { aVal } from './a.js';", 'export const bVal = 2;', 'export function getA() { return aVal; }']);
    const b = bundleEntry('src/a.js', tmp, { minify: true, obfuscate: false });
    assert.equal(b.cyclicEdges.length, 1);
    fs.writeFileSync(path.join(tmp, 'out.mjs'), b.code + '\nconsole.log(getB());\n');
    const r = spawnSync(process.execPath, [path.join(tmp, 'out.mjs')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), '2');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test('fix193.5: mobile-web-app-capable meta present next to apple-mobile-web-app-capable', () => {
  for (const f of ['index.html', 'dist/index.html']) {
    const html = read(f);
    assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes" \/>/, f + ' keeps apple meta (iOS Safari)');
    assert.match(html, /<meta name="mobile-web-app-capable" content="yes" \/>/, f + ' has standard meta');
  }
});

test('fix193.6: touched source files stay <= 750 lines', () => {
  for (const f of ['tools/moduleBundler.js', 'index.html', 'tests/fix193DistStartupTdz.test.mjs']) {
    const n = read(f).split('\n').length;
    assert.ok(n <= 750, f + ' has ' + n + ' lines');
  }
});
