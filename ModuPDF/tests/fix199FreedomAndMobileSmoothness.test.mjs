// fix199: universal table limit (5x3, dense cells, rotated text), free grid text as
// independent boxes, forward vertical text, free-width inline editing with original
// line breaks, and mobile scroll smoothness.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tableGridAccepted, TABLE_MAX_ROWS, TABLE_MAX_COLS, TABLE_MAX_CELL_LINES } from '../src/engines/text/tableEligibility.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { openAllModels } from '../src/engines/text/editSession.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };
const REF = '/home/box/agent-data/agents/a0d7e82c-d1dd-465e-9798-64009b6eec12/attachments/07f3ce58f0afe12190d8c9b997a4b6602e495a1863010ae46a8759db471ea56f.pdf';

test('fix199.1: one universal table rule - at most 5 rows x 3 columns, no dense cell, no rotated text', () => {
  assert.equal(TABLE_MAX_ROWS, 5);
  assert.equal(TABLE_MAX_COLS, 3);
  assert.equal(TABLE_MAX_CELL_LINES, 3);
  assert.equal(tableGridAccepted({ rows: 5, cols: 3, cellLines: [1, 3] }), true);
  assert.equal(tableGridAccepted({ rows: 6, cols: 3 }), false);
  assert.equal(tableGridAccepted({ rows: 3, cols: 4 }), false);
  assert.equal(tableGridAccepted({ rows: 3, cols: 3, cellLines: [1, 4] }), false);
  assert.equal(tableGridAccepted({ rows: 3, cols: 2, hasRotated: true }), false);
  assert.match(read('src/engines/text/textModelTables.js'), /if \(!tableGridAccepted\(\{ rows: nRows, cols: nCols, cellLines: cellLineCounts, hasRotated \}\)\)/);
});

test('fix199.2: inline quick-edit keeps the original PDF line breaks and never locks the width (t420u)', () => {
  const ite = read('src/ui/workspace/inlineTextEdit.js');
  assert.match(ite, /noLiveBreaks: false,/);
  assert.doesNotMatch(ite, /host\.style\.maxWidth = targetW/); // fix200: multi-line boxes set width to wrap
  assert.doesNotMatch(ite, /host\.style\.maxWidth/);
  assert.doesNotMatch(ite, /canGrowX: \(\) => false/);
  assert.match(ite, /if \(!wrapW\) host\.classList\.add\('ite-free-w'\);/); // fix200 balance
  const css = read('src/styles/inlineTextEdit.css');
  assert.match(css, /\.ite-host\.ite-free-w \.te-para \{\s*max-width: none !important;\s*white-space: pre;/);
  // original line breaks are drawn by te-lb, which keeps its own newline
  assert.match(read('src/styles/modals.css'), /\.te-lb::after \{ content: "\\A"; white-space: pre;/);
});

test('fix199.3: mobile scroll skips hover hit-testing on touch, drops backdrop blur, and marks touch pans as activity', () => {
  const ws = read('src/ui/workspace/workspace.js');
  assert.match(ws, /if \(e\.pointerType === 'touch'\) return;/);
  assert.match(ws, /addEventListener\('touchmove', \(\) => \{ if \(this\.app\.storyQueue\) this\.app\.storyQueue\.noteActivity\(\); \}/);
  assert.doesNotMatch(read('src/styles/mobile.css'), /backdrop-filter:\s*blur/);
});

test('fix199.4: touched source files stay within the line budget', () => {
  for (const f of ['src/ui/workspace/inlineTextEdit.js', 'src/engines/text/textModel.js', 'src/engines/text/textModelTables.js',
    'src/engines/text/freeTextSplit.js', 'src/engines/text/tableEligibility.js', 'src/ui/workspace/workspace.js', 'src/engines/pdf/analyze.js']) {
    assert.ok(lineCount(f) <= 750, f + ' has ' + lineCount(f) + ' lines');
  }
});

test('fix199.5: reference curriculum PDF - no giant image table, vertical text reads forward and is independent', { skip: !fs.existsSync(REF) && 'reference PDF not present' }, async () => {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(REF)));
  const fc = new FontCache(doc.context);
  let rotModels = 0;
  for (let i = 0; i < doc.getPageCount(); i++) {
    const an = analyzePage(doc, i, fc);
    assert.equal(an.seg.blocks.filter((b) => b._imageTable).length, 0, 'page ' + (i + 1) + ' has no _imageTable');
    for (const b of an.seg.blocks) for (const p of b.parts || []) {
      if (!p.src || !p.editable || p.decor || !(p.kind === 'text' || p.kind === 'box')) continue;
      let ms = [];
      try { ms = openAllModels(an, p) || []; } catch { ms = []; }
      for (const m of ms) {
        const txt = (m.paras || []).map((q) => q.text).join(' / ');
        if (m.rot || (m.lines || []).some((l) => l.isRot)) {
          rotModels++;
          assert.equal(b.kind, 'text', 'rotated text is its own block: ' + txt);
          assert.equal(m.rot, -90, 'vertical text keeps its true angle: ' + txt);
          assert.doesNotMatch(txt, /REBOTCO|HTNOM|KEEW|RUOH|EMEHT/);
          assert.equal((m.lines || []).length, 1, 'rotated rows are not fused: ' + txt);
        }
      }
    }
  }
  assert.ok(rotModels >= 100, 'rotated labels found: ' + rotModels);
});
