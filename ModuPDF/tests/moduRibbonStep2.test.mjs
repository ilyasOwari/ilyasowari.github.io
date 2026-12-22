import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { Session } from '../src/core/session.js';
import { appActions } from '../src/app/appActions.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const groupCmds = (id) => {
  const g = RIBBON.find((x) => x.id === id);
  return (g?.items || []).flatMap((it) => (it.items || [it]).map((x) => x.cmd || it.kind)).filter(Boolean);
};

test('ModuPDF Step 2: RIBBON groups match Daylight Glass order with no spacer and separate Flow & OCR', () => {
  assert.deepEqual(RIBBON.map((g) => g.id), ['history', 'select', 'blocks', 'insert', 'flow', 'pageBg', 'ocr', 'view', 'file']);
  assert.equal(RIBBON.some((g) => g.kind === 'spacer'), false);

  const blk = groupCmds('blocks');
  const mIdx = blk.indexOf('merge');
  assert.ok(mIdx >= 0 && blk[mIdx + 1] === 'ungroup', 'ungroup follows merge directly');

  const ins = groupCmds('insert');
  assert.deepEqual(ins, ['insertText', 'insertImage', 'insertShapeMenu', 'insertTableMenu'], 'insert group matches Metin – Görsel – Şekil – Tablo order without insertFlow/blankPage');

  assert.deepEqual(groupCmds('flow'), ['freeFlow', 'magnet', 'textOnly']);
  const pbg = groupCmds('pageBg');
  assert.equal(pbg[0], 'alignCenter', 'alignCenter is leftmost item in pageBg');
  assert.ok(!pbg.includes('bgLock'), 'bgLock moved off Ribbon');
  assert.ok(!pbg.includes('bgMenu'), 'bgMenu moved to right-click menu');
  assert.ok(pbg.includes('resetPage') && pbg.includes('beforeAfter') && pbg.includes('pageSetup') && pbg.includes('whiteAll'));
  assert.deepEqual(groupCmds('ocr'), ['scanMenu', 'tool:restoreArea']);
  assert.deepEqual(groupCmds('file'), ['settings', 'open', 'saveAs']);
});

test('ModuPDF Step 2: insertFlow defaults to false on new Session', () => {
  const s = new Session();
  assert.equal(s.insertFlow, false);
});

test('ModuPDF Step 2: ribbon.css uses Concept 1 monochrome icons, keeps brand logo visible, and locks Ctrl+wheel zoom to page canvas', () => {
  assert.equal(tr.split, 'Böl');
  assert.equal(en.split, 'Split');

  const css = fs.readFileSync(new URL('../src/styles/ribbon.css', import.meta.url), 'utf8');
  assert.match(css, /\.ribbon\s*\{[^}]*justify-content:\s*center;/);
  assert.match(css, /\.rb-bar\s*\{[^}]*backdrop-filter:\s*blur/);
  assert.match(css, /\.ic\s*\{[^}]*background:\s*transparent;/);
  assert.doesNotMatch(css, /\.rb-brand\s*\{\s*display:\s*none/);
  assert.equal(css.includes('.rb-spacer'), false);

  const icons = fs.readFileSync(new URL('../assets/icons/icons.js', import.meta.url), 'utf8');
  assert.ok(icons.includes("minus: '<path") && icons.includes("plus: '<path"));
  assert.ok(icons.includes("split: '<path d=\"M5.5 5"));
  assert.ok(icons.includes("cover: '<path d=\"M3 3l18 18\""));

  const mainJs = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainJs, /window\.addEventListener\('wheel'/);
});
