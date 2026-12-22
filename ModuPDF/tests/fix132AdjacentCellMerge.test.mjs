import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  areAdjacentTextCells, mergeAdjacentTextCells, readingOrder, joinCellParas, snapMergeState, restoreMergeState,
} from '../src/ui/modals/ae/aeAdjacentMerge.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const cell = (id, x, y, w, h, text) => ({ id, x, y, w, h, paras: text == null ? [] : [{ text, marker: false }] });

test('areAdjacentTextCells accepts horizontally adjacent cells on the same row', () => {
  const a = cell('a', 40, 84, 66, 18);
  const b = cell('b', 163, 84, 47, 18);
  assert.deepEqual(areAdjacentTextCells([a, b]), { ok: true, reason: null });
  assert.deepEqual(areAdjacentTextCells([b, a]), { ok: true, reason: null });
});

test('areAdjacentTextCells accepts vertically adjacent cells in the same column', () => {
  const a = cell('a', 40, 84, 80, 18);
  const b = cell('b', 42, 112, 80, 18);
  assert.equal(areAdjacentTextCells([a, b]).ok, true);
});

test('areAdjacentTextCells accepts a 3-cell contiguous chain (row or column)', () => {
  const row = [cell('a', 40, 84, 66, 18), cell('b', 163, 84, 47, 18), cell('c', 242, 84, 108, 18)];
  assert.equal(areAdjacentTextCells(row).ok, true);
  const col = [cell('a', 40, 80, 90, 16), cell('b', 40, 104, 90, 16), cell('c', 40, 128, 90, 16)];
  assert.equal(areAdjacentTextCells(col).ok, true);
  // L-shape: right neighbour + the cell below it
  const ell = [cell('a', 40, 80, 90, 16), cell('b', 150, 80, 90, 16), cell('c', 150, 104, 90, 16)];
  assert.equal(areAdjacentTextCells(ell).ok, true);
});

test('areAdjacentTextCells rejects cells separated by a large gap', () => {
  const a = cell('a', 40, 84, 66, 18);
  const far = cell('z', 420, 84, 60, 18);
  const r = areAdjacentTextCells([a, far]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'gap');
  const below = cell('w', 40, 400, 66, 18);
  assert.equal(areAdjacentTextCells([a, below]).ok, false);
  assert.equal(areAdjacentTextCells([a]).ok, false);
});

test('areAdjacentTextCells rejects cells with an intervening text/image block or a selected cell between', () => {
  const a = cell('a', 40, 84, 66, 18);
  const c = cell('c', 242, 84, 108, 18);
  const mid = cell('b', 163, 84, 47, 18);
  const r = areAdjacentTextCells([a, c], [mid]);
  assert.equal(r.ok, false);
  // close neighbours with an unselected cell between them -> reason 'between'
  const n1 = cell('n1', 40, 84, 60, 18), n2 = cell('n2', 160, 84, 60, 18), nm = cell('nm', 115, 84, 60, 18);
  assert.equal(areAdjacentTextCells([n1, n2]).ok, true);
  assert.deepEqual(areAdjacentTextCells([n1, n2], [nm]), { ok: false, reason: 'between' });
  const img = { id: 'img', x: 160, y: 80, w: 50, h: 30 };
  assert.equal(areAdjacentTextCells([a, c], [img]).ok, false);
  // chain a-b-c is fine even though b sits between a and c
  assert.equal(areAdjacentTextCells([a, mid, c]).ok, true);
  // vertical: a block between stacked cells
  const top = cell('t', 40, 80, 90, 16);
  const bot = cell('u', 40, 124, 90, 16);
  assert.equal(areAdjacentTextCells([top, bot]).ok, true);
  assert.equal(areAdjacentTextCells([top, bot], [{ id: 'm', x: 40, y: 100, w: 90, h: 16 }]).ok, false);
});

test('mergeAdjacentTextCells merges in reading order into one paragraph with combined bbox and primary style', () => {
  const c = { ...cell('c', 40, 110, 90, 16, 'third'), };
  const b = cell('b', 150, 80, 90, 16, 'second');
  const a = { ...cell('a', 40, 80, 90, 16, 'first'), paras: [{ text: 'first', marker: true, st: [{ a: 0, b: 5, s: { b: true } }] }] };
  assert.deepEqual(readingOrder([c, b, a]).map((x) => x.id), ['a', 'b', 'c']);
  const plan = mergeAdjacentTextCells([c, b, a]);
  assert.deepEqual(plan.order, ['a', 'b', 'c']);
  assert.equal(plan.primaryId, 'a');
  assert.deepEqual(plan.secondaryIds, ['b', 'c']);
  assert.equal(plan.paras.length, 1);
  assert.equal(plan.paras[0].text, 'first second third');
  assert.equal(plan.paras[0].marker, false);
  assert.deepEqual(plan.paras[0].st, [{ a: 0, b: 5, s: { b: true } }]);
  assert.deepEqual(plan.bbox, { x: 40, y: 80, w: 200, h: 46 });
});

test('mergeAdjacentTextCells flattens multi-paragraph cells and avoids doubled spaces / hyphens', () => {
  const p = joinCellParas([[{ text: 'Hello ' }, { text: 'world' }], [{ text: 'again' }], [{ text: 'well-' }, { text: 'known' }]]);
  assert.equal(p.text, 'Hello world again well-known');
});

test('merge state snapshot restores widened area and baseW exactly (undo support)', () => {
  const s = { o: { baseW: 66, addedText: true }, model: { area: { left: 41, right: 104 } } };
  const before = snapMergeState(s);
  s.model.area = { ...s.model.area, right: 210 };
  s.o.baseW = 170; s.o._adjMerged = true;
  restoreMergeState(s, before);
  assert.equal(s.model.area.right, 104);
  assert.equal(s.o.baseW, 66);
  const sync = fs.readFileSync(new URL('../src/ui/modals/areaEditorSync.js', import.meta.url), 'utf8');
  assert.match(sync, /mg: snapMergeState\(s\)/);
  assert.match(sync, /restoreMergeState\(s, match\.mg\)/);
});

test('existing single-box "Tek paragraf yap" behaviour stays intact and the button is reused', () => {
  const tb = fs.readFileSync(new URL('../src/ui/modals/ae/aeToolbar.js', import.meta.url), 'utf8');
  assert.match(tb, /if \(ed && ed\.joinAllParas\) \{ ed\.joinAllParas\(\); syncJoinParaBtn\(\); \}/);
  assert.match(tb, /setupAdjacentMerge\(st, \{ joinParaBtn, syncSingle: syncJoinParaBtn \}\)/);
  const se = fs.readFileSync(new URL('../src/ui/modals/sectionEditor.js', import.meta.url), 'utf8');
  assert.match(se, /joinAllParas\(savedRange = null\)/);
  const am = fs.readFileSync(new URL('../src/ui/modals/ae/aeAdjacentMerge.js', import.meta.url), 'utf8');
  assert.match(am, /if \(!ev\.multi\) return false;/);
  assert.equal(tr.joinSinglePara, 'Tek paragraf yap');
});

test('tr/en i18n keys are 1:1 and include the adjacent-merge hints', () => {
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  for (const k of ['joinAdjacentHint', 'joinAdjacentOnly', 'joinAdjacentBlocked']) {
    assert.equal(typeof tr[k], 'string');
    assert.equal(typeof en[k], 'string');
  }
});

test('every touched source file stays within 750 lines', () => {
  for (const f of ['../src/ui/modals/ae/aeAdjacentMerge.js', '../src/ui/modals/ae/aeToolbar.js', '../src/ui/modals/areaEditorSync.js']) {
    const n = fs.readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').length;
    assert.ok(n <= 750, f + ' has ' + n + ' lines');
  }
});
