import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session } from '../src/core/session.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix81: table insertRowAt/deleteRow/reindexRowAndColMeta keep T.rowCount synced and clamp vertical offsets', () => {
  const gridSrc = readSrc('src/ui/modals/ae/aeTableGrid.js');
  assert.ok(gridSrc.includes('T.rowCount = cellRows.length;'), 'reindexRowAndColMeta keeps T.rowCount in sync');
  const structSrc = readSrc('src/ui/modals/ae/aeTableStruct.js');
  assert.equal((structSrc.match(/T\.rowCount = cellRows\.length;/g) || []).length >= 2, true,
    'both insertRowAt and deleteRow update T.rowCount immediately');
  const opsSrc = readSrc('src/ui/modals/ae/aeTableOps.js');
  assert.ok(opsSrc.includes('Math.max(1 * tableSc, rawOff)') && opsSrc.includes('Math.max(1 * sc0, s.o._offsetInRowUi)'),
    'clamps vertical cell offset so text never drifts onto the row border line');
});

test('fix81: Ctrl+Drag glides freely in Magnet mode without breaking Ctrl+Click multi-select', () => {
  const s = new Session();
  assert.equal(s.magnet, false, 'Session.magnet defaults to false (fix85)');

  const intSrc = readSrc('src/ui/workspace/interactions.js');
  assert.ok(intSrc.includes('const hasGlideKey = (ev = null) => !!(ev && (ev.ctrlKey || ev.metaKey));'),
    'uses Ctrl/Meta for free glide in Magnet mode');
  assert.ok(intSrc.includes('startDrag(e, dragIds, { ctrlClickId: id });'),
    'defers Ctrl multi-select toggle so Ctrl+Drag glides without deselecting');
  assert.ok(intSrc.includes('if (!dragging && !cancelled && ctrlClickId)'),
    'still toggles multi-selection on plain Ctrl+Click without drag');
});

test('fix81: Düzenle keeps indented top heading above statements, hides stage on text-only Story blocks, and uses 40/60 split + tight rows', () => {
  // Indented heading above row 1 & row 2 in a manually merged block MUST stay first!
  const secs = [
    { groupId: 'g1', fromMerge: true, x: 48, y: 10, _h: 14, o: { w: 280, h: 14 }, model: { text: '2.Read the statements and circle True or False.' } },
    { groupId: 'g2', fromMerge: true, x: 14, y: 26, _h: 13, o: { w: 220, h: 13 }, model: { text: '1.Alex has Maths at 08:40 on Tuesday.' } },
    { groupId: 'g3', fromMerge: true, x: 14, y: 42, _h: 13, o: { w: 220, h: 13 }, model: { text: '2.Alex has Science on Thursday at 08:40.' } },
  ];
  sortSectionsByRowBand(secs);
  assert.equal(secs[0].groupId, 'g1', 'top heading stays at row 0 even when indented further right than row 1');
  assert.equal(secs[1].groupId, 'g2', 'statement 1 follows heading');
  assert.equal(secs[2].groupId, 'g3', 'statement 2 follows statement 1');

  const tbSrc = readSrc('src/ui/modals/ae/aeToolbar.js');
  assert.ok(tbSrc.includes('o._aeAdded && !o.cell && !o.badge'),
    'only explicit Metin ekle triggers stage on text-only blocks, not Story Mode text objects');

  const cssSrc = readSrc('src/styles/modals.css');
  assert.ok(cssSrc.includes('flex: 0 0 40%; max-height: 40%;') && cssSrc.includes('flex: 1 1 60%;'),
    'uses 40% visual / 60% text split when stage is shown');

  const aeSrc = readSrc('src/ui/modals/areaEditor.js');
  assert.ok(aeSrc.includes('const skipSep = isChoiceRow && prevWasChoiceRow;'),
    'omits redundant dashed separator gap between consecutive statement+choice rows');
});
