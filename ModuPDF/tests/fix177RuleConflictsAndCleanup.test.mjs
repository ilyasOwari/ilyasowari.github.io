import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applySingleInsertedEdit, insToStageObj } from '../src/core/insertedBlocks.js';
import { applySectionBoxStyle } from '../src/ui/modals/ae/aeOcr.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { MOBILE_TABS } from '../src/ui/mobile/mobileDefs.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

test('fix177.1: joining 2 lines of unboxed Story text stays on 1 line, clears stale maxW/paraYs/_autoCharSpacing, wraps only at pageW', async () => {
  const ins = {
    type: 'text',
    font: 'Carlito-Regular.ttf',
    size: 12,
    align: 'center',
    color: [0, 0, 0],
    maxW: 110, // stale one-way wrap wall
    origW: 108,
    origLineCount: 2,
    charSpacing: -0.04,
    _autoCharSpacing: true,
    _calibrated: true,
    paraYs: [12, 26],
    paras: [{ text: "What's your favourite" }, { text: 'lesson?' }],
    box: null,
  };
  const blk = { id: 's1', x: 120, y: 300, bw: 112, bh: 32, s: 1, free: true, _storyText: true, inserted: ins };
  const joined = "What's your favourite lesson?";
  const editObj = [{ type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text: joined }], k: 1 }] } }];

  const ok = await applySingleInsertedEdit(blk, editObj, undefined, null, 595);
  assert.equal(ok, true);
  assert.equal(blk.inserted.maxW, 0, 'stale narrow maxW must be cleared on unboxed text');
  assert.equal(blk.inserted.paraYs, undefined, 'stale paraYs must be deleted on edit');
  assert.equal(blk.inserted._autoCharSpacing, undefined, '_autoCharSpacing flag cleared');
  assert.equal(blk.inserted.charSpacing, undefined, 'automatic -0.04 tracking cleared on edit');
  const L = await layoutInserted(blk.inserted);
  assert.equal(L.lines.length, 1, 'joined unboxed Story text must stay on 1 single line');

  // Ultra-long single line wraps only at pageW - 16
  const longText = 'Lorem ipsum dolor sit amet '.repeat(8).trim();
  const blk2 = { id: 's2', x: 40, y: 100, bw: 120, bh: 20, s: 1, free: true, inserted: { type: 'text', font: 'Carlito-Regular.ttf', size: 12, align: 'left', color: [0, 0, 0], maxW: 0, paras: [{ text: 'Short' }], box: null, _calibrated: true } };
  await applySingleInsertedEdit(blk2, [{ type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text: longText }], k: 1 }] } }], undefined, null, 400);
  assert.equal(blk2.inserted.maxW, 384, 'ultra-long line caps at pageW - 16');
  const L2 = await layoutInserted(blk2.inserted);
  assert.ok(L2.lines.length >= 2, 'ultra-long line wraps at page edge');
});

test('fix177.2: insToStageObj marks unboxed unlinked text as _freeInsText, but excludes boxed bubbles and linked blocks', () => {
  const freeObj = insToStageObj('o1', { type: 'text', size: 12, paras: [{ text: 'a' }, { text: 'b' }], box: null }, { x: 10, y: 10, w: 80, h: 30 }, null, { linked: false });
  assert.equal(freeObj._freeInsText, true);

  const boxObj = insToStageObj('o2', { type: 'text', size: 12, paras: [{ text: 'a' }], box: { fc: '#ffffff', bc: '#000000', bw: 1 } }, { x: 10, y: 10, w: 80, h: 30 }, null, { linked: false });
  assert.equal(boxObj._freeInsText, undefined);

  const linkedObj = insToStageObj('o3', { type: 'text', size: 12, paras: [{ text: 'a' }], box: null }, { x: 10, y: 10, w: 80, h: 30 }, null, { linked: true });
  assert.equal(linkedObj._freeInsText, undefined);
});

test('fix177.3: real fixedBox bubble keeps +1 line / 1.22x width & shrink rule intact', async () => {
  const fb = { bw: 100, bh: 32, bodyOffX: 4, bodyOffY: 4, bodyW: 92, bodyH: 24, ox: 4, oy: 4, textH: 18 };
  const ins = {
    type: 'text', font: 'Carlito-Regular.ttf', size: 12, align: 'center', color: [0, 0, 0],
    maxW: 92, box: { fc: '#ffffff', bc: '#000000', bw: 1.5, shape: 'round' }, fixedBox: fb,
    paras: [{ text: 'Hello there!' }], _calibrated: true,
  };
  const blk = { id: 'bub', x: 100, y: 100, bw: 100, bh: 32, s: 1, free: true, inserted: ins };
  const longEdit = 'Hello there, this is a much longer speech bubble text that should stay bounded inside the box!';
  await applySingleInsertedEdit(blk, [{ type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text: longEdit }], k: 1 }] } }], undefined, null, 595);
  assert.ok(blk.inserted.fixedBox.bw <= 122.1, 'bubble width capped at <= 1.22x original');
  assert.ok(blk.inserted.size < 12, 'bubble font shrinks when exceeding +1 line height & 1.22x width');
});

test('fix177.4: mobile tabs cleaned, PC beforeAfter renamed to Karşılaştır/Compare, dead mobileBrowseMode removed, TR/EN 1:1 & files <= 750', () => {
  const page = MOBILE_TABS.find((t) => t.id === 'page').items.map((i) => i.cmd);
  const bg = MOBILE_TABS.find((t) => t.id === 'bg').items.map((i) => i.cmd);
  const view = MOBILE_TABS.find((t) => t.id === 'view').items.map((i) => i.cmd);
  assert.equal(page.includes('bgLock') || bg.includes('bgLock'), false);
  assert.equal(view.includes('beforeAfter'), true);
  assert.equal(TR.beforeAfter, 'Öncesi / Sonrası');
  assert.equal(EN.beforeAfter, 'Before / After');
  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort());

  const shell = fs.readFileSync('src/ui/mobile/mobileShell.js', 'utf8');
  const ih = fs.readFileSync('src/ui/workspace/interactionHelpers.js', 'utf8');
  const inter = fs.readFileSync('src/ui/workspace/interactions.js', 'utf8');
  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.doesNotMatch(shell, /mobileBrowseMode|setBrowseMode|m-browse-mode/);
  assert.doesNotMatch(ih, /mobileBrowseMode|handleBrowseDblClick|isBrowse/);
  assert.doesNotMatch(inter, /handleBrowseDblClick/);
  assert.doesNotMatch(mobCss, /\.m-mode-pill|m-browse-mode/);

  for (const f of [
    'src/core/insertedBlocks.js',
    'src/core/areaObjects.js',
    'src/ui/modals/areaEditor.js',
    'src/ui/modals/areaEditorObjects.js',
    'src/ui/modals/ae/aeOcr.js',
    'src/app/editCommands.js',
    'src/engines/story/storyTextEntries.js',
    'src/ui/mobile/mobileDefs.js',
    'src/ui/mobile/mobileShell.js',
    'src/ui/workspace/interactionHelpers.js',
    'src/ui/workspace/interactions.js',
  ]) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

test('fix177b: applySectionBoxStyle skips te-compact-box for _freeInsText while keeping it for boxed bubbles', () => {
  const mkSec = (extraO) => {
    const classes = new Set();
    return {
      o: { addedText: true, x: 10, y: 10, w: 120, h: 24, _base: { x: 10, y: 10, w: 120, h: 24 }, ...extraO },
      model: { paras: [{ text: "It's nine o'clock." }], cell: null },
      ed: {
        paper: { style: {}, classList: { add() {}, remove() {}, toggle() {} }, querySelectorAll: () => [] },
        el: {
          classList: {
            add: (c) => classes.add(c),
            remove: (c) => classes.delete(c),
            contains: (c) => classes.has(c),
          },
        },
        _classes: classes,
      },
      rowEl: null,
    };
  };
  const freeSec = mkSec({ _freeInsText: true });
  applySectionBoxStyle(freeSec, null, () => 1, '#000000');
  assert.equal(freeSec.ed._classes.has('te-compact-box'), false, 'unboxed free Story text opens full width in Düzenle');

  const bubbleSec = mkSec({});
  applySectionBoxStyle(bubbleSec, null, () => 1, '#000000');
  assert.equal(bubbleSec.ed._classes.has('te-compact-box'), true, 'bounded/boxed bubble text keeps compact editor box');
});

test('fix177c: _freeInsText disables narrow live-layout breaks in areaEditor while keeping te-doc-plain and SectionEditor guards', () => {
  const ae = fs.readFileSync('src/ui/modals/areaEditor.js', 'utf8');
  assert.match(ae, /noLiveBreaks:\s*isSpeechBubbleSec\(s\)\s*\|\|\s*!!\(s\.o\s*&&\s*s\.o\._freeInsText\)/, 'areaEditor disables live breaks for unboxed free Story text');
  assert.match(ae, /const freeSecs = T\.sections\.filter\([\s\S]*?s\.o\._freeInsText/, 'zoomPlainText keeps free Story sections eligible for te-doc-plain');
  assert.match(ae, /if \(!plainSecs\.length && !freeSecs\.length\) return;/, 'zoomPlainText does not skip te-doc-plain when all sections are _freeInsText');

  const se = fs.readFileSync('src/ui/modals/sectionEditor.js', 'utf8');
  assert.match(se, /applyLiveLayout\([^)]*\)\s*\{\s*if \(this\.badge \|\| this\.noLiveBreaks/, 'SectionEditor.applyLiveLayout short-circuits when noLiveBreaks is true');
  assert.match(se, /wallPx\(\)\s*\{\s*if \(this\.badge \|\| this\.noLiveBreaks/, 'SectionEditor.wallPx returns 0 when noLiveBreaks is true');

  const aeLines = ae.split(/\r?\n/).length;
  assert.ok(aeLines <= 750, `src/ui/modals/areaEditor.js exceeded 750 lines (${aeLines})`);
});
