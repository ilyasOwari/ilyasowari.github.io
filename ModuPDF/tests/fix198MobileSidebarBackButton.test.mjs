// fix198: mobile "Sayfalar" drawer top "Geri Dön" button + obfuscator ternary-consequent rename bug (MOBILE_MULTI_ACTIONS).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { goHomeFromSidebar } from '../src/ui/sidebar/sidebarHome.js';
import { bundleEntry } from '../tools/moduleBundler.js';
import { tokenizeJs } from '../tools/jsObfuscate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };

test('fix198.1: sidebar renders the back button first, wired to goHomeFromSidebar, hidden when collapsed', () => {
  const sb = read('src/ui/sidebar/sidebar.js');
  assert.match(sb, /import \{ goHomeFromSidebar, SB_BACK_ARROW_SVG \} from '\.\/sidebarHome\.js';/);
  assert.match(sb, /class: 'sb-back-home', 'data-testid': 'sb-back-home'/);
  assert.match(sb, /goHomeFromSidebar\(this\.app\)/);
  assert.match(sb, /SB_BACK_ARROW_SVG \+ '<span class="sb-back-label">' \+ t\('sbGoBack'\) \+ '<\/span>'/);
  assert.match(sb, /this\.el\.append\(this\.backBtn, this\.headEl, this\.actionsEl, this\.list/);
  assert.match(sb, /if \(this\.backBtn\) this\.backBtn\.hidden = this\.collapsed;/);
  // fix200 (t427u): outline Home icon instead of the left arrow
  assert.match(read('src/ui/sidebar/sidebarHome.js'), /<path d="M3\.5 11 12 4l8\.5 7"\/>/);
});

test('fix198.2: goHomeFromSidebar flushes autosave, shows Welcome, collapses and hides the drawer', async () => {
  const calls = [];
  const sidebar = { el: { hidden: false }, mobileMultiMode: true, setMobileMultiMode(v) { calls.push('multi:' + v); this.mobileMultiMode = v; }, setCollapsed(v) { calls.push('collapsed:' + v); } };
  const app = {
    session: { docId: 'd1' }, sidebar,
    flushSave() { calls.push('flush'); },
    showWelcome(saved) { calls.push('welcome:' + (saved ? saved.name : 'null')); },
  };
  const ok = await goHomeFromSidebar(app);
  assert.equal(ok, true);
  assert.ok(calls.includes('flush'), 'flushSave called before leaving');
  assert.ok(calls.indexOf('flush') < calls.findIndex((c) => c.startsWith('welcome:')), 'flush happens before welcome');
  assert.ok(calls.some((c) => c.startsWith('welcome:')));
  assert.ok(calls.includes('collapsed:true'));
  assert.ok(calls.includes('multi:false'));
  assert.equal(sidebar.el.hidden, true);
  const home = read('src/ui/sidebar/sidebarHome.js');
  assert.doesNotMatch(home, /autosave\.clear|clearAutosave/);
  assert.match(home, /autosave\.load\(\)/);
  assert.match(home, /clearActiveDoc\(\)/);
  assert.match(home, /app\.showWelcome\(saved\)/);
});

test('fix198.3: CSS — hidden on desktop, pastel full-width button only under body.mobile-ui', () => {
  const css = read('src/styles/mobileDockTheme.css');
  assert.match(css, /\.sb-back-home \{ display: none; \}/);
  const m = css.match(/body\.mobile-ui \.sidebar \.sb-back-home \{([^}]*)\}/);
  assert.ok(m, 'mobile rule exists');
  for (const re of [/width: calc\(100% - 16px\)/, /min-height: 42px/, /border: 1px solid #c7d5ff/, /border-radius: 11px/, /linear-gradient\(180deg, #f3f6ff 0%, #e7edff 100%\)/, /color: #2b3f8f/]) assert.match(m[1], re);
  assert.match(css, /body\.mobile-ui \.sidebar \.sb-back-home:active \{[^}]*transform: scale\(\.98\)/);
  assert.match(css, /body\.mobile-ui \.sidebar \.sb-back-home\[hidden\] \{ display: none !important; \}/);
  for (const f of ['workspace.css', 'base.css', 'ribbon.css']) assert.doesNotMatch(read('src/styles/' + f), /sb-back-home/);
});

test('fix198.4: i18n TR/EN strictly 1:1 and sbGoBack labels', async () => {
  const tr = (await import('../src/i18n/tr.js')).default;
  const en = (await import('../src/i18n/en.js')).default;
  // fix200 (t427u): two-line label
  assert.equal(tr.sbGoBack, 'Ana Sayfaya\nDön');
  assert.equal(en.sbGoBack, 'Back to\nHome');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

test('fix198.5: every touched source file stays <= 750 lines', () => {
  for (const f of ['src/ui/sidebar/sidebar.js', 'src/ui/sidebar/sidebarHome.js', 'src/styles/mobileDockTheme.css', 'src/i18n/trExtra.js', 'src/i18n/enExtra.js', 'tools/jsObfuscate.js', 'src/main.js']) {
    assert.ok(lineCount(f) <= 750, f + ' has ' + lineCount(f) + ' lines');
  }
});

test('fix198.6: obfuscator renames module bindings used as a ternary consequent (the MOBILE_MULTI_ACTIONS bug)', () => {
  const src = [
    "const MOBILE_MULTI_ACTIONS = [{ cmd: 'merge' }];",
    'const A3_H = 1190.55;',
    'export function pick(mode, land) {',
    "  const raw = mode === 'multi'",
    '    ? MOBILE_MULTI_ACTIONS',
    '    : [];',
    '  const h = land ? A3_H : 1;',
    '  outer: for (const x of raw) { if (x) break outer; }',
    '  return [raw, h];',
    '}',
  ].join('\n');
  const tmp = fs.mkdtempSync(path.join(ROOT, 'tests', '.fix198-tmp-'));
  try {
    fs.writeFileSync(path.join(tmp, 'entry.js'), src);
    const out = bundleEntry('entry.js', tmp, { minify: false, obfuscate: true });
    const code = typeof out === 'string' ? out : out.code;
    assert.doesNotMatch(code, /(?<![\w$])MOBILE_MULTI_ACTIONS(?![\w$])/);
    assert.doesNotMatch(code, /(?<![\w$])A3_H(?![\w$])/);
    assert.match(code, /outer: for|outer:for/);
    assert.match(code, /break outer/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Names that the obfuscator deliberately keeps (parameters / locals preserved by design, template-literal users).
function keptByDesign(toks, name) {
  let kept = false, other = false;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type !== 'id' || t.val !== name) continue;
    const p = toks[i - 1], n = toks[i + 1];
    if (p && p.type === 'punc' && (p.val === '.' || p.val === '?.')) continue;
    if (n && n.type === 'punc' && (n.val === ':' || n.val === '(') && p && p.type === 'punc' && ['{', ',', '}', ';'].includes(p.val)) continue;
    if (p && p.type === 'id' && ['const', 'let', 'var', 'function', 'class'].includes(p.val)) { kept = true; continue; }
    const paramLike = p && p.type === 'punc' && ['(', ',', '{', '['].includes(p.val) && n && n.type === 'punc' && [',', ')', '}', ']', '='].includes(n.val);
    if (paramLike || (n && n.type === 'punc' && n.val === '=>')) { kept = true; continue; }
    other = true;
  }
  return kept || !other;
}

test('fix198.7: built dist has no unrenamed module binding (incl. MOBILE_MULTI_ACTIONS) and includes the back button', () => {
  const ids = new Set();
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) {
    const t = fs.readFileSync(p, 'utf8');
    for (const m of t.matchAll(/^\s*export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) ids.add(m[1]);
    for (const m of t.matchAll(/^\s*export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) ids.add(n); }
  } } };
  walk(path.join(ROOT, 'src'));
  for (const f of ['dist/app.min.js', 'dist/storyPixelWorker.min.js']) {
    if (!fs.existsSync(path.join(ROOT, f))) continue;
    const s = read(f);
    for (const n of ['MOBILE_MULTI_ACTIONS', 'MOBILE_SINGLE_ACTIONS', 'MOBILE_TABS', 'STORY_ECO_DELAY_MS', 'A3_W', 'A3_H']) {
      assert.doesNotMatch(s, new RegExp('(?<![\\w$])' + n + '(?![\\w$])'), f + ' leaks ' + n);
    }
    const toks = tokenizeJs(s).filter((t) => t.type !== 'ws' && t.type !== 'nl');
    const declared = new Set();
    for (let i = 1; i < toks.length; i++) if (toks[i].type === 'id' && toks[i - 1].type === 'id' && ['const', 'let', 'var', 'function', 'class'].includes(toks[i - 1].val)) declared.add(toks[i].val);
    // destructured import aliases kept by design: `const { _0xabc: localName } = $mN;`
    for (let i = 2; i < toks.length; i++) {
      const t = toks[i], c = toks[i - 1], k = toks[i - 2];
      if (t.type === 'id' && c.type === 'punc' && c.val === ':' && k.type === 'id' && /^_0x[0-9a-f]+$/.test(k.val)) declared.add(t.val);
    }
    const cand = new Set();
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.type !== 'id' || !ids.has(t.val) || declared.has(t.val)) continue;
      const p = toks[i - 1], n = toks[i + 1];
      if (p && p.type === 'punc' && (p.val === '.' || p.val === '?.')) continue;
      if (p && p.type === 'id' && ['import', 'as'].includes(p.val)) continue;
      if (n && n.type === 'id' && n.val === 'as') continue;
      if (n && n.type === 'punc' && (n.val === '(' || n.val === ':') && p && p.type === 'punc' && ['{', ',', '}', ';'].includes(p.val)) continue;
      if (n && n.type === 'punc' && n.val === '(' && p && ((p.type === 'id' && ['async', 'get', 'set', 'static'].includes(p.val)) || (p.type === 'punc' && p.val === '*'))) continue; // method definition
      cand.add(t.val);
    }
    const broken = [...cand].filter((name) => !keptByDesign(toks, name));
    assert.deepEqual(broken, [], f + ' unrenamed references: ' + broken.join(', '));
  }
  assert.match(read('dist/app.min.css'), /sb-back-home/);
});
