import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAddedTextModel } from '../src/engines/text/editSession.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix82 (Img 1 & 4): sparse table rows share real column colW template and compact 2-line timetable rows stay side-by-side', () => {
  const aeSrc = readSrc('src/ui/modals/areaEditor.js');
  assert.ok(aeSrc.includes('const hasSparseTableRow =') && aeSrc.includes('gridTemplateForCols(maxNCols)'),
    'applies shared colW grid template across header + sparse rows so columns align vertically');
  assert.ok(aeSrc.includes('linesCnt <= 2 && txt.length <= 24'),
    'keeps compact 1-2 line merged timetable rows (e.g. 10:20-\\n11:00, Social\\nStudies) side by side');
});

test('fix82 (Img 2): aeTableOps/Grid/Slots always read live cellRows.length for non-span tables and sync _unscaledY', () => {
  const opsSrc = readSrc('src/ui/modals/ae/aeTableOps.js');
  assert.equal(opsSrc.includes('T.rowCount || cellRows.length'), false,
    'never trusts stale cached T.rowCount for normal tables');
  assert.ok(opsSrc.includes('T.isSpanGrid ? (T.rowCount || 1) : cellRows.length'),
    'uses live cellRows.length in syncColTable');
  const stSrc = readSrc('src/ui/modals/ae/aeTableStruct.js');
  assert.ok(stSrc.includes('s.o._unscaledY = s.o._rowTargetY;'),
    'keeps _unscaledY synced when inserting/deleting rows');
});

test('fix82 (Img 3): left-side label A) beside table is never classified as aboveTableObjs', () => {
  const slotsSrc = readSrc('src/ui/modals/ae/aeTableSlots.js');
  assert.ok(slotsSrc.includes('Math.min(x._base.x + x._base.w, tableLeftUi0 + initialTotalTableWUi) > Math.max(x._base.x, tableLeftUi0) + 2'),
    'requires real horizontal overlap with table so left-side labels stay beside header');
  assert.ok(slotsSrc.includes('(x._base.y + x._base.h) <= initialTableTopUi + 4'),
    'tightens vertical above-table threshold so header-aligned side labels never push table down');
});

test('fix82 (Img 5): buildAddedTextModel preserves large display fontSize (e.g. 48pt Classroom/Life) instead of clamping to 16pt', () => {
  const fakeAn = { seg: { glyphs: [] }, Minv: [1, 0, 0, -1, 0, 842] };
  const part = {
    id: 'p1', addedText: true, fontSize: 48, insFont: 'Carlito', insColor: [250, 210, 90],
    baseW: 260, origLines: 2, src: { x: 100, y: 100, w: 260, h: 120 },
  };
  const m = buildAddedTextModel(fakeAn, part);
  assert.equal(m.refGlyph.g.hsize, 48, 'keeps 48pt base size instead of clamping to 16pt');
  assert.equal(m.area.step, 48 * 1.25, 'line step matches 48pt font without 3x baseline jump');
});
