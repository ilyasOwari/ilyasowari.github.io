// fix197: RAM observer release, mobile double-tap edit + keyboard, Düzenle header, startup auto-restore rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shouldAutoResume, AUTO_RESUME_MAX_AGE_MS, navigationType } from '../src/app/sessionResume.js';
import { primeMobileKeyboard } from '../src/ui/workspace/mobileKbPrime.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mkStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};

test('fix197.1: RAM — editor ResizeObservers are released after their element leaves the DOM', () => {
  assert.match(read('src/ui/common/observerRelease.js'), /ro\.disconnect\(\)/);
  assert.match(read('src/ui/modals/sectionEditor.js'), /releaseObserverWhenDetached\(this\.paper, new ResizeObserver/);
  assert.match(read('src/ui/modals/ae/aeTableChrome.js'), /releaseObserverWhenDetached\(/);
});

test('fix197.2: mobile double-tap — the selecting first tap is recorded, linked selections and finger jitter do not swallow the tap', () => {
  const h = read('src/ui/workspace/interactionHelpers.js');
  assert.match(h, /app\.select\(page, \[id\]\);[\s\S]{0,400}app\._lastSelTouchTap = \{ pageId: page\.id, id,/);
  assert.match(h, /Math\.hypot\(x - downX, y - downY\) >= 10\) return false/);
  const it = read('src/ui/workspace/interactions.js');
  assert.match(it, /ids\.includes\(id\) && handleSelectedTouchTap\(view, app, id, endEv, toPt, e\.clientX, e\.clientY\)/);
  assert.ok(!/ids\.length === 1 && handleSelectedTouchTap/.test(it));
  assert.equal((it.match(/e\.pointerType === 'touch' \? 10 : DRAG_THRESHOLD/g) || []).length, 2);
});

test('fix197.3: mobile double-tap keyboard — proxy is focused synchronously before any await, opacity 0 only', async () => {
  const js = read('src/ui/workspace/inlineTextEdit.js');
  const primeAt = js.indexOf('const kbPrime = primeMobileKeyboard(app)');
  const firstAwait = js.indexOf('await ', js.indexOf('export async function openInlineTextEdit'));
  assert.ok(primeAt > 0 && primeAt < firstAwait, 'prime must run before the first await');
  assert.match(js, /if \(!isMobile \|\| kbPrime \|\| \(bar\.kbCtrl && bar\.kbCtrl\.autoKb\(\)\)\)/);
  assert.match(js, /bar\.kbCtrl\.unlockForDoubleTap\(\); kbPrime\.transfer\(ed\.paper\)/);
  assert.match(read('src/ui/workspace/inlineTextBar.js'), /unlockForDoubleTap/);
  const helper = read('src/ui/workspace/mobileKbPrime.js');
  assert.ok(!/visibility\s*[:=]\s*['"]?hidden|display\s*[:=]\s*['"]?none/.test(helper));

  // behavioural: focus happens inside primeMobileKeyboard, before it returns
  const log = [];
  const mkEl = (tag) => {
    const attrs = {};
    return { tag, style: { cssText: '' }, attrs, setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: (k) => (k in attrs ? attrs[k] : null), remove() { this.removed = true; }, focus() { log.push('focus:' + tag); } };
  };
  const prevDoc = globalThis.document;
  globalThis.document = { body: { appendChild() {} }, createElement: mkEl };
  try {
    const prime = primeMobileKeyboard({ isMobileUi: () => true });
    assert.deepEqual(log, ['focus:textarea']);
    const paper = mkEl('div'); paper.setAttribute('inputmode', 'none');
    prime.transfer(paper);
    assert.equal(paper.getAttribute('inputmode'), 'text');
    assert.equal(paper.getAttribute('contenteditable'), 'true');
    assert.deepEqual(log, ['focus:textarea', 'focus:div']);
    assert.equal(primeMobileKeyboard({ isMobileUi: () => false }), null);
  } finally { if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc; }
});

test('fix197.4: Düzenle — header with İptal/Uygula stays visible while keyboard is open; auto toggle re-focuses', () => {
  const css = read('src/styles/inlineTextEdit.css');
  assert.match(css, /body\.mobile-ui \.modal\.ae\.m-ae-mobile\.ae-kb-open \.modal-head \{ display: flex !important; \}/);
  const order = ['mobileAe.css', 'inlineTextEdit.css'];
  const build = read('tools/buildDist.mjs');
  assert.ok(build.indexOf("'src/styles/mobileAe.css'") < build.indexOf("'src/styles/inlineTextEdit.css'"), 'override loads after mobileAe.css');
  assert.ok(order.length === 2);
  const bar = read('src/ui/mobile/mobileAeBar.js');
  assert.match(bar, /fix197: switching to auto[\s\S]{0,400}kt\.focus\(/);
  for (const f of ['src/styles/inlineTextEdit.css', 'src/styles/mobileModals.css', 'src/styles/modals.css']) {
    const s = read(f);
    assert.equal((s.match(/\{/g) || []).length, (s.match(/\}/g) || []).length, f + ' braces');
  }
});

test('fix197.5: startup auto-restore is skipped on an explicit reload', () => {
  const now = Date.now();
  const saved = { docId: 'd1', bytes: new Uint8Array([1]), time: now - 1000 };
  const env = (navType) => ({ navType, now, sessionStorage: mkStorage({ 'pdfflow.activeDoc': 'd1' }), localStorage: mkStorage() });
  assert.equal(shouldAutoResume(saved, env('navigate')), true);
  assert.equal(shouldAutoResume(saved, env('reload')), false);
  assert.equal(shouldAutoResume(saved, env('back_forward')), true);
  assert.equal(navigationType({ performance: { getEntriesByType: () => [{ type: 'reload' }] } }), 'reload');
  // autosave record itself is never touched by the decision
  assert.equal(saved.bytes.length, 1);
});

test('fix197.6: startup auto-restore expires after 5 minutes since last saved/active time', () => {
  assert.equal(AUTO_RESUME_MAX_AGE_MS, 5 * 60 * 1000);
  const now = Date.now();
  const run = (savedAge, activeAge) => shouldAutoResume(
    { docId: 'd1', bytes: new Uint8Array([1]), time: now - savedAge },
    { navType: 'navigate', now, sessionStorage: mkStorage({ 'pdfflow.activeDoc': 'd1' }),
      localStorage: mkStorage(activeAge == null ? {} : { 'pdfflow.activeDoc': JSON.stringify({ docId: 'd1', ts: now - activeAge }) }) },
  );
  assert.equal(run(4 * 60 * 1000), true, '4 min -> restore');
  assert.equal(run(5 * 60 * 1000 - 1), true, 'just under 5 min -> restore');
  assert.equal(run(5 * 60 * 1000), false, 'exactly 5 min -> Welcome');
  assert.equal(run(30 * 60 * 1000), false, '30 min -> Welcome');
  assert.equal(run(30 * 60 * 1000, 60 * 1000), true, 'old save but active 1 min ago (app switch) -> restore');
  assert.equal(run(60 * 1000, 30 * 60 * 1000), true, 'recent save wins');
  assert.equal(shouldAutoResume({ docId: 'd1', bytes: new Uint8Array([1]) }, { navType: 'navigate', now, sessionStorage: mkStorage({ 'pdfflow.activeDoc': 'd1' }), localStorage: mkStorage() }), false, 'no timestamp -> Welcome');
  const main = read('src/main.js');
  assert.match(main, /pagehide', \(\) => \{ if \(this\.session\) markActiveDoc/);
  assert.match(main, /visibilityState === 'hidden'\) \{ if \(this\.session\) markActiveDoc/);
});

test('fix197.7: touched source files stay <= 750 lines', () => {
  for (const f of ['src/ui/workspace/interactions.js', 'src/ui/workspace/inlineTextEdit.js', 'src/ui/workspace/interactionHelpers.js', 'src/ui/workspace/inlineTextBar.js', 'src/ui/workspace/mobileKbPrime.js', 'src/ui/common/observerRelease.js', 'src/ui/modals/sectionEditor.js', 'src/ui/modals/ae/aeTableChrome.js', 'src/ui/mobile/mobileAeBar.js', 'src/app/sessionResume.js', 'src/main.js', 'src/styles/inlineTextEdit.css']) {
    const n = read(f).split(/\r?\n/).length;
    assert.ok(n <= 750, f + ' ' + n);
  }
});

test('fix197.8: sample PDF open uses the i18n key opening (TR Açılıyor… / EN Opening…)', async () => {
  assert.match(read('src/app/fileImport.js'), /showLoading\(t\('opening'\)\)/);
  const tr = (await import('../src/i18n/tr.js')).default;
  const en = (await import('../src/i18n/en.js')).default;
  assert.equal(tr.opening, 'Açılıyor…');
  assert.equal(en.opening, 'Opening…');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});
