import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isExperimentalOcrEnabled, setExperimentalOcrEnabled } from '../src/engines/ocr/paddle.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

test('fix104.1: Experimental OCR tools default to disabled and toggle cleanly via Settings', () => {
  assert.equal(isExperimentalOcrEnabled(), false, 'experimental OCR must default to disabled');
  setExperimentalOcrEnabled(true);
  assert.equal(isExperimentalOcrEnabled(), true);
  setExperimentalOcrEnabled(false);
  assert.equal(isExperimentalOcrEnabled(), false);

  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes("case 'tool:scanArea': case 'tool:restoreArea':") && mainSrc.includes('if (!this.experimentalOcrEnabled())'),
    'main.js gates scanArea and restoreArea behind experimentalOcrEnabled');
  assert.ok(mainSrc.includes("case 'scanMenu': { if (!this.experimentalOcrEnabled())"),
    'main.js gates scanMenu behind experimentalOcrEnabled');

  const aeSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeToolbar.js', import.meta.url), 'utf8');
  assert.ok(aeSrc.includes('const ocrAllowed = isExperimentalOcrEnabled();') && aeSrc.includes('bOcr.disabled = !ocrAllowed;'),
    'Düzenle Metin tara button stays disabled unless experimental OCR is enabled');

  const modalSrc = fs.readFileSync(new URL('../src/ui/modals/simpleModals.js', import.meta.url), 'utf8');
  assert.ok(modalSrc.includes('settings-ocr-experimental') && modalSrc.includes("t('ocrExperimentalToggle')"),
    'Settings modal exposes experimental OCR toggle');

  assert.ok(tr.ocrExperimentalToggle && en.ocrExperimentalToggle);
  assert.ok(tr.ocrExperimentalHint && en.ocrExperimentalHint);
  assert.deepEqual(Object.keys(tr), Object.keys(en));
});

test('fix104.2: Narrow ribbon never hides button labels and disables accidental text selection', () => {
  const css = fs.readFileSync(new URL('../src/styles/ribbon.css', import.meta.url), 'utf8');
  assert.equal(css.includes('.rb-btn span { display: none; }'), false, 'ribbon must never hide button labels on narrow viewports');
  assert.equal(css.includes('.ribbon.c8'), false, 'label-hiding c8 compaction tier removed');
  assert.match(css, /\.ribbon\s*\{[^}]*user-select:\s*none;\s*-webkit-user-select:\s*none;/, 'ribbon disables text selection');
  assert.match(css, /\.ribbon \*,\s*\.rb-menu,\s*\.rb-nav\s*\{[^}]*user-select:\s*none;/, 'all ribbon labels/buttons disable text selection');

  const ribJs = fs.readFileSync(new URL('../src/ui/ribbon/ribbon.js', import.meta.url), 'utf8');
  assert.ok(!ribJs.includes("'c8'"), 'Ribbon.fit() stops compacting before hiding labels and falls back to horizontal scroll');
  assert.ok(ribJs.includes("const levels = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];"));
});
