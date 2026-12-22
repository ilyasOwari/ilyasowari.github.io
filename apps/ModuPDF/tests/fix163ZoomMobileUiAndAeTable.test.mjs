import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rescalePageVisuals, canSkipZoomRepaint } from '../src/ui/workspace/pageViewHelpers.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';
import { clearEditedIndentBreaks } from '../src/ui/modals/lineBreaks.js';
import { interceptMobileTouchSelect, handleBrowseDblClick } from '../src/ui/workspace/interactionHelpers.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('fix163.1: rescalePageVisuals synchronously rescales block + child SVG/canvas geometry and skips Story re-raster on zoom', () => {
  const childSvg = { style: { left: '10px', top: '20px', width: '100px', height: '40px' }, classList: { contains: () => false }, children: [] };
  const handle = { style: { left: '0px', top: '0px', width: '10px', height: '10px' }, classList: { contains: (c) => c === 'handle' }, children: [] };
  const blockEl = { style: { left: '50px', top: '80px', width: '200px', height: '60px' }, children: [childSvg, handle] };
  const block = { id: 'b1', x: 50, y: 80, bw: 200, bh: 60, s: 1, inserted: { type: 'text', text: 'Merhaba' } };

  let positioned = false;
  let multiSynced = false;
  const view = {
    z: 2.0,
    page: {
      id: 'p1',
      version: 3,
      _storyConverted: true,
      erase: [{ storyBaseWipe: true }],
      blocks: [block],
    },
    rendered: { scale: 2.0, version: 3, z: 1.0 },
    blockEls: new Map([['b1', { el: blockEl }]]),
    app: {},
    position(b, el) {
      positioned = true;
      el.style.left = (b.x * this.z) + 'px';
      el.style.top = (b.y * this.z) + 'px';
      el.style.width = (b.bw * this.z) + 'px';
      el.style.height = (b.bh * this.z) + 'px';
    },
    syncMultiBounds() { multiSynced = true; },
  };

  rescalePageVisuals(view, 1.0);
  assert.equal(positioned, true);
  assert.equal(multiSynced, true);
  assert.equal(blockEl.style.left, '100px');
  assert.equal(blockEl.style.width, '400px');
  assert.equal(childSvg.style.left, '20px', 'child SVG/canvas geometry scales synchronously with zero floating-text lag');
  assert.equal(childSvg.style.width, '200px');
  assert.equal(handle.style.width, '10px', 'resize handles keep fixed pixel size');
  assert.equal(canSkipZoomRepaint(view), true, 'pure vector/image Story page skips full re-rasterization on zoom');

  const wsSrc = fs.readFileSync(path.join(repoRoot, 'src/ui/workspace/workspace.js'), 'utf8');
  assert.ok(wsSrc.includes('zoomPreview(') && wsSrc.includes('commitGpuZoom(') && wsSrc.includes('rescaleVisuals('),
    'Workspace provides 60fps GPU zoomPreview and synchronous rescaleVisuals');
});

test('fix163.2: Mobile top bar has Find + Browse/Edit pastel pill + green Save, card bottom dock, and Tap-to-Select-First', () => {
  const shellSrc = fs.readFileSync(path.join(repoRoot, 'src/ui/mobile/mobileShell.js'), 'utf8');
  assert.ok(shellSrc.includes("mkTopBtn('find'") && shellSrc.includes('m-mode-pill') && shellSrc.includes('m-top-save'),
    'mobile top bar includes Ara, Gezinme/Düzenleme pill, and green Save button');
  assert.ok(shellSrc.includes('setBrowseMode('), 'mobileShell supports Browse/Edit mode toggle');

  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/styles/mobile.css'), 'utf8');
  assert.ok(cssSrc.includes('.m-top-btn.m-top-save') && cssSrc.includes('#16a34a') && cssSrc.includes('.m-mode-pill'),
    'mobile.css styles green Save button, pastel Browse/Edit pill, and card dock');

  // Verify interceptMobileTouchSelect prevents immediate drag on unselected block in touch Edit Mode
  const origWin = globalThis.window;
  const listeners = new Map();
  globalThis.window = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  try {
    let selected = null;
    const app = {
      isMobileUi: () => true,
      mobileBrowseMode: false,
      mobileMultiSelect: false,
      _pinchActive: false,
      select(pg, ids) { selected = { pg, ids }; },
    };
    const page = { id: 'p1' };
    const sel = { pageId: null, ids: new Set() };
    const downEv = { pointerType: 'touch', pointerId: 7, clientX: 100, clientY: 120 };
    const intercepted = interceptMobileTouchSelect(null, {}, app, downEv, { page, id: 'b1', tool: 'select', sel, toPt: () => ({ x: 10, y: 10 }) });
    assert.equal(intercepted, true, 'touch on unselected block does not start drag immediately');
    assert.equal(selected, null, 'block is NOT selected on pointerdown yet');

    // Simulate stationary tap release (<10px movement) -> selects block!
    listeners.get('pointerup')({ type: 'pointerup', pointerId: 7, clientX: 102, clientY: 121 });
    assert.deepEqual(selected, { pg: page, ids: ['b1'] }, 'clean stationary tap selects the block');

    // Now block IS already selected -> pointerdown returns false so startDrag proceeds normally
    sel.pageId = 'p1'; sel.ids.add('b1');
    const secondDown = interceptMobileTouchSelect(null, {}, app, downEv, { page, id: 'b1', tool: 'select', sel, toPt: () => ({ x: 10, y: 10 }) });
    assert.equal(secondDown, false, 'touch on already-selected block proceeds to drag');

    // Browse mode: single tap does NOT select, double-click switches to Edit Mode and selects
    app.mobileBrowseMode = true;
    selected = null;
    const browseIntercept = interceptMobileTouchSelect(null, {}, app, downEv, { page, id: 'b1', tool: 'select', sel: { pageId: null, ids: new Set() }, toPt: () => ({ x: 10, y: 10 }) });
    assert.equal(browseIntercept, true);
    listeners.get('pointerup')({ type: 'pointerup', pointerId: 7, clientX: 100, clientY: 120 });
    assert.equal(selected, null, 'single tap in Browse Mode does not select');

    const dblHandled = handleBrowseDblClick({ page }, app, { clientX: 100, clientY: 120 }, { toPt: () => ({ x: 10, y: 10 }), blockAt: () => 'b1' });
    assert.equal(dblHandled, true);
    assert.equal(app.mobileBrowseMode, false, 'double-click in Browse Mode switches to Edit Mode');
    assert.deepEqual(selected, { pg: page, ids: ['b1'] });
  } finally {
    globalThis.window = origWin;
  }
});

test('fix163.3: Indented first line never swaps below flush-left 2nd line; edited indent clears stale te-lb; table cells enforce minWidth & mobile max-2-col grid', () => {
  // Indented line 1 (x=72..480, y=100..115) directly above flush-left line 2 (x=40..490, y=110..125)
  // Vertical boxes overlap by 5pt (>35%), AND horizontal spans overlap -> MUST keep line 1 BEFORE line 2!
  const line1 = { id: 'L1', x: 72, y: 100, _h: 15, o: { w: 408, h: 15 }, model: { lines: [{ left: 72, right: 480 }] } };
  const line2 = { id: 'L2', x: 40, y: 110, _h: 15, o: { w: 450, h: 15 }, model: { lines: [{ left: 40, right: 490 }] } };
  const sorted = sortSectionsByRowBand([line2, line1]);
  assert.deepEqual(sorted.map((s) => s.id), ['L1', 'L2'], 'indented first line MUST remain above flush-left continuation line');

  // Truly side-by-side disjoint boxes still sort left-to-right
  const leftCol = { id: 'A', x: 40, y: 102, _h: 14, o: { w: 120, h: 14 }, model: { lines: [{ left: 40, right: 160 }] } };
  const rightCol = { id: 'B', x: 220, y: 100, _h: 14, o: { w: 120, h: 14 }, model: { lines: [{ left: 220, right: 340 }] } };
  const sideSorted = sortSectionsByRowBand([rightCol, leftCol]);
  assert.deepEqual(sideSorted.map((s) => s.id), ['A', 'B'], 'horizontally disjoint same-row items sort left-to-right');

  // clearEditedIndentBreaks clears stale pre-edit breaks on modified indented paragraphs while sparing untouched ones
  const breaks = [new Set([12, 24]), new Set([10])];
  const items = [
    { marker: true, text: 'Degistirilmis girintili paragraf' },
    { marker: true, text: 'Ayni kalan paragraf' },
  ];
  clearEditedIndentBreaks(breaks, items, ['Eski girintili paragraf', 'Ayni kalan paragraf']);
  assert.equal(breaks[0].size, 0, 'edited indented paragraph clears stale te-lb breaks');
  assert.equal(breaks[1].size, 1, 'untouched indented paragraph keeps original PDF line breaks');

  // Table CSS & Mobile AE max-2-col layout
  const modalsCss = fs.readFileSync(path.join(repoRoot, 'src/styles/modals.css'), 'utf8');
  assert.ok(modalsCss.includes('min-width: 68px') && modalsCss.includes('width: max-content'),
    'PC table cells enforce >=68px minimum width with clean horizontal scroll instead of overlapping');
  const mobAeCss = fs.readFileSync(path.join(repoRoot, 'src/styles/mobileAe.css'), 'utf8');
  assert.ok(mobAeCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr)) !important'),
    'mobile Düzenle caps side-by-side cells at 2 columns and wraps remaining cells below');

  // File line limits <= 750 and TR/EN 1:1 i18n parity
  for (const rel of [
    'src/ui/workspace/pdfPageView.js',
    'src/ui/workspace/pageViewHelpers.js',
    'src/ui/workspace/workspace.js',
    'src/ui/workspace/interactions.js',
    'src/ui/workspace/interactionHelpers.js',
    'src/ui/mobile/mobileShell.js',
    'src/ui/modals/areaEditorObjects.js',
    'src/ui/modals/areaEditor.js',
    'src/ui/modals/ae/aeTableGrid.js',
    'src/ui/modals/sectionEditor.js',
    'src/ui/modals/lineBreaks.js',
    'src/main.js',
  ]) {
    const n = fs.readFileSync(path.join(repoRoot, rel), 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${rel} exceeds 750 lines (${n})`);
  }
  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort(), 'tr.js and en.js must remain 1:1 synced');
});
