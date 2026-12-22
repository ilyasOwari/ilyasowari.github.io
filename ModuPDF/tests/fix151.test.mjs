// fix151 (Paket 3): Automatic Magnet-compact single-page send (top-only Next /
// bottom-only Prev, auto blank page fallback, no prompt), manual Tablo promote
// removal, hide freeToggle under Serbest Akış, Düzenle/zoom perf & RAM guards,
// and Tablet PC-mode long-press right-click + touch double-tap + coarse handles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { movePageAdjacent, tryPlaceNext, tryPlacePrev } from '../src/core/pageOps.js';
import { Controller } from '../src/core/controller.js';
import { History, snapshotPage } from '../src/core/history.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';
import { runOrDebouncePreview } from '../src/ui/workspace/pageViewHelpers.js';
import { attachTabletPcTouch } from '../src/ui/workspace/interactionHelpers.js';
import { normalizeInsertedForEdit } from '../src/core/insertedBlocks.js';
import { putImage } from '../src/core/imageStore.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const mkBlk = (id, x, y, bw, bh, extra = {}) => ({
  id, x, y, bw, bh, s: 1, parts: [{ id: 'p_' + id, dx: 0, dy: 0, dw: bw, dh: bh, sc: 1 }], ...extra,
});
const mkPage = (id, blocks, w = 595, h = 842) => {
  const p = { id, srcIndex: 0, w, h, blocks, deleted: [], erase: [], whiteBg: false, version: 0 };
  p.initial = snapshotPage(p);
  return p;
};
const mkCtrl = (pages) => {
  const s = {
    pages, history: new History(), selection: { pageId: pages[0]?.id || null, ids: new Set() },
    dirty: false, freeFlow: true, magnet: false, lockPage: false,
    ensurePage(p) { return p; },
    pageById(id) { return this.pages.find((q) => q.id === id); },
  };
  return { s, C: new Controller(s, { emit() {} }) };
};

test('fix151.1: Next-page send compacts target rows down to 12pt gaps & places strictly at TOP (never in middle hole)', () => {
  const src = mkBlk('mv', 40, 100, 200, 120);
  const p1 = mkPage('p1', [src]);
  // Page 2 has a HUGE 260pt hole in the middle, and blocks at top (y=50..130) & bottom (y=390..690).
  // Moving `mv` (h=120) must compact p2's blocks down to 12pt gap and place `mv` strictly at TOP — never in the middle!
  const n1a = mkBlk('n1a', 40, 50, 200, 80);   // 50..130
  const n1b = mkBlk('n1b', 300, 50, 200, 80);  // same horizontal row as n1a!
  const n2 = mkBlk('n2', 40, 390, 460, 300);   // 260pt gap below row 1 -> 390..690
  const p2 = mkPage('p2', [n1a, n1b, n2]);
  const { s, C } = mkCtrl([p1, p2]);

  const res = movePageAdjacent(C, p1, ['mv'], 1, 'auto');
  assert.equal(res.ok, true);
  assert.equal(res.page, p2);
  assert.equal(res.compacted, true);
  assert.equal(res.blanked, false);
  assert.equal(s.pages.length, 2, 'no blank page created when single-page compaction fits');
  assert.ok(src.y < n1a.y, 'incoming block placed strictly at TOP above n1a (never in middle hole)');
  assert.equal(n1a.y, n1b.y, 'side-by-side blocks in horizontal row move down together');
  assert.ok(n1a.y - (src.y + src.bh) >= 11.5, 'preserves 12pt gap below incoming block');
  assert.ok(n2.y + n2.bh <= p2.h - 24, 'all compacted blocks stay within page bottom margin');
});

test('fix151.2: Next & Prev send auto-insert blank page when target cannot fit even after 12pt compaction (no dialog)', () => {
  // Next page packed tight (no room even after compacting) -> inserts blank page at idx+1
  const mv = mkBlk('mv', 40, 100, 200, 200);
  const p1 = mkPage('p1', [mv]);
  const p2 = mkPage('p2', [
    mkBlk('a', 40, 40, 500, 350),
    mkBlk('b', 40, 400, 500, 360),
  ]);
  const { s, C } = mkCtrl([p1, p2]);
  const rNext = movePageAdjacent(C, p1, ['mv'], 1, 'auto');
  assert.equal(rNext.ok, true);
  assert.equal(rNext.blanked, true);
  assert.equal(s.pages.length, 3);
  assert.equal(s.pages[1], rNext.page, 'blank page inserted directly after source page');
  assert.equal(p2.blocks[0].y, 40, 'packed next page left completely untouched');

  // Prev page compaction fits strictly at BOTTOM
  const pv1 = mkPage('pv1', [
    mkBlk('t1', 40, 40, 460, 180),   // 40..220
    mkBlk('t2', 40, 480, 460, 260),  // 260pt middle gap -> 480..740 (bottom near margin!)
  ]);
  const upBlk = mkBlk('up', 40, 60, 200, 120);
  const pv2 = mkPage('pv2', [upBlk]);
  const { s: s2, C: C2 } = mkCtrl([pv1, pv2]);
  const rPrev = movePageAdjacent(C2, pv2, ['up'], -1, 'auto');
  assert.equal(rPrev.ok, true);
  assert.equal(rPrev.page, pv1);
  assert.equal(rPrev.compacted, true);
  assert.equal(rPrev.blanked, false);
  assert.ok(upBlk.y >= pv1.blocks.find((b) => b.id === 't2').y + 260 + 11.5, 'prev-page block placed strictly at BOTTOM');
  assert.equal(s2.pages.length, 2);

  // Prev page packed full -> auto-inserts blank page before source page
  const full1 = mkPage('f1', [mkBlk('x1', 40, 40, 500, 350), mkBlk('x2', 40, 400, 500, 360)]);
  const bigUp = mkBlk('bu', 40, 60, 200, 200);
  const full2 = mkPage('f2', [bigUp]);
  const { s: s3, C: C3 } = mkCtrl([full1, full2]);
  const rPrevBlank = movePageAdjacent(C3, full2, ['bu'], -1, 'auto');
  assert.equal(rPrevBlank.ok, true);
  assert.equal(rPrevBlank.blanked, true);
  assert.equal(s3.pages.length, 3);
  assert.equal(s3.pages[1], rPrevBlank.page, 'blank page inserted right before source page');

  // Also works for Story free blocks on target page
  const stTarget = mkPage('st', [mkBlk('sf1', 40, 50, 200, 80, { free: true })]);
  const stIn = [mkBlk('sin', 40, 20, 200, 80, { free: true })];
  const stRes = tryPlaceNext(stTarget, stIn);
  assert.ok(stRes && stIn[0].y < stTarget.blocks[0].y, 'Story free blocks participate in top placement & compaction');
  assert.ok(tryPlacePrev(mkPage('e', []), [mkBlk('z', 40, 40, 100, 50)]));
});

test('fix151.3: Context menu hides free/layout toggle under Serbest Akış; manual Tablo promote & askNextPageSpace removed', () => {
  const pg = mkPage('p1', [mkBlk('b1', 50, 50, 100, 50)]);
  const mkApp = (freeFlow) => ({
    session: { freeFlow, pages: [pg], selection: { pageId: 'p1', ids: new Set(['b1']) } },
    selBlocks: () => [pg.blocks[0]],
    cmdState: () => ({ enabled: true }),
  });
  const onItems = blockMenuItems(mkApp(true), pg, true);
  assert.equal(onItems.some((it) => it && (it.cmd === 'unfree' || it.cmd === 'makeFree')), false, 'hidden when Serbest Akış ON');
  const offItems = blockMenuItems(mkApp(false), pg, true);
  assert.equal(offItems.some((it) => it && it.cmd === 'makeFree'), true, 'shown when Serbest Akış OFF');

  assert.doesNotMatch(read('../src/ui/modals/ae/aeToolbar.js'), /te-make-table|promoteGridToTable/);
  assert.doesNotMatch(read('../src/app/editCommands.js'), /askNextPageSpace/);
});

test('fix151.4: Düzenle preview scale capped <= 2.0, temp/close canvases released, rescaleStage skips redundant renders, zoom preview debounces', async () => {
  const aeoSrc = read('../src/ui/modals/areaEditorObjects.js');
  assert.match(aeoSrc, /Math\.min\(scaleOf\(o\)\s*\*\s*T\.k\s*\*\s*Math\.min\(dpr,\s*1\.5\),\s*2\.0\)/);
  assert.match(aeoSrc, /c\.width\s*=\s*0;\s*c\.height\s*=\s*0;/);
  const tbSrc = read('../src/ui/modals/ae/aeToolbar.js');
  assert.match(tbSrc, /o\.canvas\.width\s*=\s*0;\s*o\.canvas\.height\s*=\s*0;/);
  const aeSrc = read('../src/ui/modals/areaEditor.js');
  assert.match(aeSrc, /wantS\s*>\s*o\._renderScale\s*\*\s*1\.35/);

  // runOrDebouncePreview cancels earlier pending timer on rapid zoom steps
  const fakeEl = { _paintTok: 1, isConnected: true };
  let calls = 0;
  runOrDebouncePreview(fakeEl, 1, 25, () => { calls++; });
  runOrDebouncePreview(fakeEl, 1, 25, () => { calls++; });
  assert.equal(calls, 0);
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(calls, 1, 'rapid zoom debounces to a single render');
});

test('fix151.5: Tablet PC-mode long-press opens context menu, double-tap opens Düzenle, coarse handles expanded, <=750 lines & 1:1 i18n', async () => {
  const listeners = new Map();
  const fakeEl = {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
  };
  const emit = (type, ev) => (listeners.get(type) || []).forEach((fn) => fn(ev));
  let ctxCalls = 0, editCalls = 0, aborted = 0;
  const page = mkPage('p1', [mkBlk('b1', 40, 40, 120, 60)]);
  const bEl = { dataset: { blockId: 'b1' } };
  const view = { page, blockEls: new Map([['b1', { el: bEl }]]) };
  const app = {
    busy: false, _pinchActive: false,
    isMobileUi: () => false, // PC mode on a tablet!
    session: { tool: 'select', selection: { pageId: 'p1', ids: new Set() }, ensurePage() {} },
    select(pg, ids) { this.session.selection = { pageId: pg.id, ids: new Set(ids) }; },
    showContextMenu() { ctxCalls++; },
    editArea() { editCalls++; },
    _abortTouchDrag() { aborted++; },
  };
  attachTabletPcTouch(fakeEl, view, app, {
    toPt: (e) => ({ x: e.clientX, y: e.clientY }),
    blockAt: () => 'b1',
    blockOfEl: () => bEl,
    isGhostBlock: () => false,
    needsOnDemandStory: () => false,
  });

  // 1) Long-press (~500ms without moving) -> aborts drag & opens context menu
  emit('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 80, clientY: 60, target: {} });
  await new Promise((r) => setTimeout(r, 520));
  assert.equal(ctxCalls, 1, 'touch long-press in PC Mode opens context menu');
  assert.equal(aborted, 1, 'touch long-press aborts active touch drag');
  emit('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 1, clientX: 80, clientY: 60 });

  // 2) Double-tap (<320ms, <18px) -> opens Düzenle
  emit('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 80, clientY: 60, target: {} });
  emit('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 2, clientX: 80, clientY: 60 });
  emit('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 82, clientY: 62, target: {} });
  emit('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 3, clientX: 82, clientY: 62 });
  assert.equal(editCalls, 1, 'touch double-tap in PC Mode opens Düzenle');

  // 3) Coarse-pointer handle hit area in blocks.css
  assert.match(read('../src/styles/blocks.css'), /@media\s*\(pointer:\s*coarse\)[\s\S]*?\.block\s+\.handle::after/);

  // 4) Guardrails: every edited JS file <= 750 lines & 1:1 tr/en keys
  const edited = [
    '../src/core/pageOps.js',
    '../src/app/editCommands.js',
    '../src/ui/workspace/contextMenu.js',
    '../src/ui/modals/ae/aeToolbar.js',
    '../src/ui/modals/areaEditorObjects.js',
    '../src/ui/modals/areaEditor.js',
    '../src/ui/workspace/pdfPageView.js',
    '../src/ui/workspace/pageViewHelpers.js',
    '../src/ui/workspace/interactionHelpers.js',
    '../src/ui/workspace/interactions.js',
  ];
  for (const rel of edited) {
    const lines = read(rel).split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} must stay <= 750 lines (got ${lines})`);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort(), 'tr/en keys must stay 1:1');

  // Floating toolbar: swap arrows removed, Böl added next to Ortala/Çöz stack, buttons slightly wider
  const ftbSrc = read('../src/ui/workspace/floatingToolbar.js');
  assert.doesNotMatch(ftbSrc, /swap:up|ftb-arrow-grid/);
  assert.match(ftbSrc, /btn\('tool:split',\s*'split'/);
  const cssSrc = read('../src/styles/blocks.css');
  assert.match(cssSrc, /\.ftb-card\s*\{\s*width:\s*54px;/);
  assert.match(cssSrc, /\.ftb-stack\s*\{\s*width:\s*62px;/);
});

test('fix153: normalizeInsertedForEdit never bakes page.erase base holes (orphanInk / scanCutout) onto foreground inserted images', async () => {
  const imgId = putImage('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
  const blk = {
    id: 'clocks1', kind: 'inserted', x: 30, y: 240, s: 1, bw: 200, bh: 110,
    parts: [], free: true, _scanCutout: true, _orphanVisual: true,
    inserted: { type: 'image', imgId, naturalW: 400, naturalH: 220 },
  };
  const page = {
    id: 'p1', srcIndex: null, w: 595, h: 842,
    blocks: [blk],
    // Base-layer erase hole created by promoteOrphanInkBlocks / extractScanRegion at the exact block rect
    erase: [{ x: 30, y: 240, w: 200, h: 110, mode: 'auto', _orphanBaseHole: true }],
  };
  await normalizeInsertedForEdit({ pages: [page], analysis: () => null }, page, ['clocks1']);
  assert.equal(blk._bakedDataUrl, undefined, 'page.erase base hole must NEVER wipe foreground orphan/cutout image blank white in Düzenle');
});
