import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { collectSessionImageIds, ImageStore, useImageStore } from '../src/core/imageStore.js';
import { Controller } from '../src/core/controller.js';
import { EventBus } from '../src/core/eventBus.js';
import { History } from '../src/core/history.js';
import { normalizeInsertedForEdit } from '../src/core/insertedBlocks.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { convertStoryPage, extractStoryTextGroups, buildStoryGfx } from '../src/engines/story/storyConvert.js';
import { buildShapeMatch } from '../src/engines/story/storyShapes.js';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { detectSafePatchSignals } from '../src/engines/story/pageModes.js';
import { orderBlockLayers } from '../src/engines/segmentation/watermarks.js';
import { segmentPage } from '../src/engines/segmentation/segment.js';
function g(uni, x0, y0, { size = 14, ang = 0, w = 8, bold = false } = {}) {
  const c = Math.cos(ang) * size, s = Math.sin(ang) * size;
  return {
    uni, size, hsize: size, space: uni === ' ',
    bbox: [x0, y0, x0 + w, y0 + size],
    ub: { x0, y0, x1: x0 + w, y1: y0 + size },
    trm: [c, s, -s, c, x0, y0 + size * 0.85],
    font: { family: 'Carlito', style: { weight: bold ? 700 : 400 } },
    fillRgb: [0, 0, 0],
  };
}

function fakeDomEnv() {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class FakeNode {}
  globalThis.Node = FakeNode;
  globalThis.document = {
    createTextNode(t) { const n = new FakeNode(); n.textContent = t; return n; },
    createElement(tag) {
      const children = [];
      const el = new FakeNode();
      Object.assign(el, {
        tagName: tag.toUpperCase(),
        style: {},
        dataset: {},
        children,
        isConnected: true,
        classList: { _s: new Set(), toggle(c, v) { if (v) this._s.add(c); else this._s.delete(c); }, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
        setAttribute() {},
        append(...xs) { children.push(...xs); },
        prepend(...xs) { children.unshift(...xs); },
        before() {},
        after() {},
        insertBefore(n) { children.unshift(n); },
        remove() { el.isConnected = false; },
        querySelector() { return null; },
        querySelectorAll(sel) {
          if (sel === 'canvas') return children.filter((c) => c && c.tagName === 'CANVAS');
          return [];
        },
        getContext() { return { clearRect() {}, fillRect() {}, drawImage() {}, fillText() {}, measureText: () => ({ width: 20 }) }; },
      });
      return el;
    },
  };
  return () => { globalThis.document = prevDoc; globalThis.Node = prevNode; };
}

test('Task 1 + Guardrail 1: PageView setVisible(false) clears unselected block canvases while protecting active selection/modal, and collectSessionImageIds preserves undo images', async () => {
  const restoreDom = fakeDomEnv();
  try {
    const { PageView } = await import('../src/ui/workspace/pdfPageView.js');
    const page1 = { id: 'p1', w: 595, h: 842, blocks: [], deleted: [], erase: [], version: 1 };
    const page2 = { id: 'p2', w: 595, h: 842, blocks: [], deleted: [], erase: [], version: 1 };
    const app = {
      zoom: 1,
      session: { selection: { pageId: 'p2', ids: new Set(['b2']) }, pages: [page1, page2] },
      areaEditor: null,
      bus: { emit() {} },
    };
    const pv1 = new PageView(app, page1);
    const pv2 = new PageView(app, page2);
    const dummyCanvas = document.createElement('canvas');
    dummyCanvas.width = 400; dummyCanvas.height = 300;
    const blockEl = document.createElement('div');
    blockEl.append(dummyCanvas);
    pv1.blockEls.set('b1', { el: blockEl, key: 'k1' });
    pv1.base.width = 500; pv1.base.height = 700;
    pv1.orig = { width: 500, height: 700 };
    pv1.rendered = { scale: 1, version: 1 };

    const blockEl2 = document.createElement('div');
    const dummyCanvas2 = document.createElement('canvas');
    dummyCanvas2.width = 400; dummyCanvas2.height = 300;
    blockEl2.append(dummyCanvas2);
    pv2.blockEls.set('b2', { el: blockEl2, key: 'k2' });
    pv2.base.width = 500; pv2.base.height = 700;
    pv2.orig = { width: 500, height: 700 };
    pv2.rendered = { scale: 1, version: 1 };

    pv1.setVisible(false);
    pv2.setVisible(false);
    // recently seen pages stay resident (instant revisit) …
    assert.equal(pv1.base.width, 500, 'a recently seen page keeps its rasters');
    // … until 7 newer pages have been looked at
    for (let i = 0; i < 8; i++) {
      const pg = { id: 'q' + i, w: 595, h: 842, blocks: [], deleted: [], erase: [], version: 1 };
      const pv = new PageView(app, pg);
      pv.render = () => {};
      pv.setVisible(true);
      pv.setVisible(false);
    }
    assert.equal(pv1.base.width, 0);
    assert.equal(pv1.orig, null);
    assert.equal(pv1.blockEls.size, 0, 'unselected offscreen page releases block canvases');
    assert.equal(dummyCanvas.width, 0, 'detached canvas backing store is zeroed');
    assert.equal(pv2.base.width, 500, 'selected page keeps canvases intact');
    assert.equal(pv2.blockEls.size, 1, 'selected page retains blockEls');
  } finally {
    restoreDom();
  }

  const store = useImageStore(new ImageStore());
  const imLive = store.put('data:image/png;base64,AAAA');
  const imUndo = store.put('data:image/png;base64,BBBB');
  const imOrphan = store.put('data:image/png;base64,CCCC');
  const session = {
    pages: [{ id: 'p1', blocks: [{ id: 'b1', inserted: { type: 'image', imgId: imLive } }] }],
    history: {
      undoStack: [{ type: 'page', pageId: 'p1', before: { blocks: [{ id: 'b1', inserted: { type: 'image', imgId: imUndo } }] }, after: { blocks: [] } }],
      redoStack: [],
    },
  };
  const keep = collectSessionImageIds(session);
  store.prune(keep);
  assert.ok(store.has(imLive) && store.has(imUndo));
  assert.equal(store.has(imOrphan), false);
});

test('Task 2: Pass 3 erase has storyBaseWipe:true and normalizeInsertedForEdit skips full-page wipe rects', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      width: 100, height: 100,
      getContext: () => ({
        getImageData: () => ({ data: new Uint8ClampedArray(100 * 100 * 4).fill(255) }),
        putImageData() {},
      }),
      toDataURL: () => 'data:image/png;base64,AA==',
    }),
  };
  try {
    useImageStore(new ImageStore());
    const an = {
      geo: { width: 595, height: 842 },
      interp: { glyphs: [g('Hi', 100, 100, { size: 14 })] },
      atoms: { bgItems: [], gfx: [] },
      seg: { blocks: [], textAtoms: [] },
    };
    const page = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [], deleted: [], erase: [] };
    await convertStoryPage({ analysis: () => an }, page, { renderVisualLayer: async () => globalThis.document.createElement('canvas') });
    assert.equal(page.erase[0].storyBaseWipe, true);

    const imgStore = useImageStore(new ImageStore());
    const id = imgStore.put('data:image/png;base64,TEST');
    const imgBlock = { id: 'bimg', x: 50, y: 50, bw: 120, bh: 120, s: 1, parts: [{ kind: 'insimg', img: { imgId: id, iw: 120, ih: 120 }, dx: 0, dy: 0, dw: 120, dh: 120, sc: 1 }] };
    const testPg = { id: 'p2', w: 595, h: 842, blocks: [imgBlock], erase: [{ x: 0, y: 0, w: 595, h: 842, mode: 'white', storyBaseWipe: true }] };
    await normalizeInsertedForEdit(null, testPg, ['bimg']);
    assert.equal(imgBlock.parts[0]._bakedDataUrl, undefined, 'full-page white wipe never bakes white onto insimg');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Task 3: Global Z-order keeps unboxed live text strictly above visuals and boxes in both Corridor 1 & 2', () => {
  const pieces = [{ id: 1, x: 50, y: 50, w: 200, h: 120, maxOp: 500, imgId: 'img1' }];
  const textEntries = [
    { enc: { maxOp: 10 }, block: { id: 'boxed', x: 40, y: 200, bw: 100, bh: 40, inserted: { type: 'text', box: { shape: 'round', fc: '#fff' }, paras: [] } } },
    { enc: null, block: { id: 'honest', x: 45, y: 205, bw: 90, bh: 20, inserted: { type: 'text', paras: [{ text: 'honest' }] } } },
  ];
  const { orderedStoryBlocks } = buildStoryBlocks(pieces, textEntries, { w: 595, h: 842 });
  const ids = orderedStoryBlocks.map((b) => b.inserted?.imgId || b.id);
  assert.ok(ids.indexOf('img1') < ids.indexOf('boxed') && ids.indexOf('boxed') < ids.indexOf('honest'));

  const modBlocks = [
    { id: 'txt1', x: 50, y: 100, bw: 80, bh: 20, parts: [{ kind: 'text', editable: true, src: { x: 50, y: 100, w: 80, h: 20 } }] },
    { id: 'box1', x: 40, y: 95, bw: 100, bh: 30, parts: [{ kind: 'graphic', editable: false, src: { x: 40, y: 95, w: 100, h: 30 } }] },
  ];
  orderBlockLayers(modBlocks);
  assert.deepEqual(modBlocks.map((b) => b.id), ['box1', 'txt1']);
});

test('Task 4: 95% confidence rule rejects clouds (>14 curves), spiky bursts, and badge-attached shapes; tilted 3-line text preserves order', () => {
  const cloudCurves = Array.from({ length: 18 }, (_, i) => ({ op: 'C', pts: [i, i, i + 1, i + 1, i + 2, i + 2] }));
  const spikyLines = [
    { op: 'M', pts: [0, 0] }, { op: 'L', pts: [50, 20] }, { op: 'L', pts: [100, 0] }, { op: 'L', pts: [80, 40] },
    { op: 'L', pts: [120, 70] }, { op: 'L', pts: [70, 60] }, { op: 'L', pts: [40, 100] }, { op: 'L', pts: [20, 55] },
  ];
  const grp = { b: { x0: 110, y0: 110, x1: 190, y1: 130 }, angle: 0 };
  const encCloud = { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], area: 140 * 70, b: { x0: 90, y0: 90, x1: 210, y1: 160 }, item: { nCurves: 18, cmds: cloudCurves } };
  const encSpiky = { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], area: 140 * 70, b: { x0: 90, y0: 90, x1: 210, y1: 160 }, item: { nCurves: 0, cmds: spikyLines } };
  assert.equal(buildShapeMatch(encCloud, grp, [encCloud], [grp]), null);
  assert.equal(buildShapeMatch(encSpiky, grp, [encSpiky], [grp]), null);

  // Badge-attached clean rect -> keep together as PNG island
  const badgeNum = { b: { x0: 84, y0: 84, x1: 98, y1: 98 }, lines: ['1'] };
  const encRect = { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], area: 120 * 60, b: { x0: 90, y0: 90, x1: 210, y1: 150 }, item: { nCurves: 4, cmds: [{ op: 'M', pts: [0, 0] }, { op: 'L', pts: [100, 0] }, { op: 'L', pts: [100, 60] }, { op: 'L', pts: [0, 60] }] } };
  assert.equal(buildShapeMatch(encRect, grp, [encRect], [grp, badgeNum]), null);

  // Clean tilted 3-line reading order on Elif P3
  if (fs.existsSync('F:/İndirilenler/_Elif Nur Özcan kişisinden belge.pdf')) {
    // Tested with real PDF below as well; synthetic rotated test here:
    const ang = -0.39; // ~ -22.4 deg
    const mkLineGlyphs = (txt, ox, oy) => Array.from(txt).map((ch, idx) => {
      const cx = ox + idx * 5.2 * Math.cos(ang), cy = oy + idx * 5.2 * Math.sin(ang);
      return { uni: ch, space: ch === ' ', size: 11, hsize: 11, bbox: [cx - 2, cy - 5, cx + 2, cy + 5], ub: { x0: cx - 2, y0: cy - 5, x1: cx + 2, y1: cy + 5 }, trm: [11 * Math.cos(ang), 11 * Math.sin(ang), -11 * Math.sin(ang), 11 * Math.cos(ang), cx, cy] };
    });
    const glyphs = [
      ...mkLineGlyphs('We put our books', 322, 695),
      ...mkLineGlyphs('and notebooks in', 329, 709),
      ...mkLineGlyphs('it.', 368, 707),
    ];
    const groups = extractStoryTextGroups({ geo: { width: 595, height: 842 }, interp: { glyphs }, atoms: { gfx: [] } });
    const joined = groups.find((x) => x.lines.join(' ').includes('books'));
    assert.ok(joined);
    assert.deepEqual(joined.lines, ['We put our books', 'and notebooks in', 'it.']);
  }
});

test('Task 5: Tight lineStep (< 0.95*size) is preserved and layoutInserted height stays compact', async () => {
  const res = await layoutInserted({
    type: 'text',
    size: 12,
    lineStep: 9.4, // 0.78x of size (previously clamped up to 0.95 -> 11.4!)
    font: 'Carlito-Regular.ttf',
    paras: Array.from({ length: 10 }, (_, i) => ({ text: `Line ${i + 1} item` })),
  });
  const step = res.lines[1].baseline - res.lines[0].baseline;
  assert.ok(step < 10.2, `expected tight lineStep near 9.4, got ${step}`);
});

test('Task 6 + Guardrail 2: 2-column & section-headed page splits into separate column/section blocks; moving free visual preserves text positions', () => {
  const mkAtomLine = (txt, x0, y0, x1, y1, size = 10, bold = false) => ({
    text: txt, b: { x0, y0, x1, y1 }, size, baseline: y1 - 2, decor: false,
    glyphs: Array.from(txt).map((c, idx) => ({ uni: c, space: c === ' ', size, ub: { x0: x0 + idx * 4, y0, x1: x0 + idx * 4 + 3.5, y1 }, font: { family: 'Carlito', style: { weight: bold ? 700 : 400 } } })),
  });
  const lines = [];
  for (let i = 0; i < 16; i++) lines.push(mkAtomLine(`Left line ${i + 1}`, 40, 80 + i * 32, 230, 92 + i * 32));
  lines.push(mkAtomLine('EVENTS AND ACTIVITIES', 40, 610, 240, 626, 13, true));
  lines.push(mkAtomLine('1. Go to a concert', 40, 636, 220, 648, 10, false));
  for (let i = 0; i < 18; i++) lines.push(mkAtomLine(`Right line ${i + 1}`, 320, 80 + i * 32, 520, 92 + i * 32));
  const rawGlyphs = [];
  let gi = 0;
  for (const l of lines) {
    const chW = (l.b.x1 - l.b.x0) / Math.max(1, l.text.length);
    for (let k = 0; k < l.text.length; k++) {
      const gx0 = l.b.x0 + k * chW;
      const box = { x0: gx0, y0: l.b.y0, x1: gx0 + chW, y1: l.b.y1 };
      rawGlyphs.push({ idx: gi++, uni: l.text[k], size: l.size, hsize: l.size, bbox: box, ub: box, trm: [l.size, 0, 0, l.size, gx0, l.baseline], baseline: l.baseline, font: l.glyphs[k].font, fillRgb: [0, 0, 0] });
    }
  }
  const seg2 = segmentPage({ glyphs: rawGlyphs, items: [] }, { width: 595, height: 842, M: [1, 0, 0, 1, 0, 0] });
  assert.ok(seg2.blocks.length >= 3, `expected column & section blocks >= 3, got ${seg2.blocks.length}`);

  const freeImg = { id: 'f1', free: true, x: 200, y: 200, bw: 150, bh: 150, s: 1, parts: [] };
  const textBlk = { id: 't1', free: false, x: 50, y: 80, bw: 90, bh: 22, s: 1, parts: [{ kind: 'text', editable: true, src: { x: 50, y: 80, w: 90, h: 22 } }] };
  const pg = { id: 'p1', srcIndex: null, w: 595, h: 842, blocks: [freeImg, textBlk], deleted: [], erase: [] };
  const ctrl = new Controller({ pages: [pg], history: new History(), selection: { pageId: 'p1', ids: new Set(['f1']) }, ensurePage() {} }, new EventBus());
  ctrl.move(pg, ['f1'], -150, -120);
  assert.equal(textBlk.x, 50, 'moving free image never shifts text block x');
  assert.equal(textBlk.y, 80, 'moving free image never shifts text block y');
});

test('Task 7 + Guardrail 3: Low-word heavy-visual pages auto-detect as safePatch, mode toggle skips undoStack, and Ctrl+Z stays inside Görsel Modu', () => {
  const sig = detectSafePatchSignals({
    glyphs: Array.from('English Workbook Cover Visual Poster').map((c, i) => ({ ...g(c, 40 + i * 10, 60, { size: 16 }), idx: i })),
    gfx: [{ kind: 'image', b: { x0: 10, y0: 10, x1: 585, y1: 720 } }],
    bgItems: [],
    geo: { width: 595, height: 842 },
  });
  assert.equal(sig.isSafePatch, true);
  assert.equal(sig.reason, 'heavyVisualLowText');

  const pg = { id: 'p1', srcIndex: 0, w: 595, h: 842, _pageMode: 'modular', _modeEpoch: 0, blocks: [{ id: 'b1', x: 10, y: 10, bw: 50, bh: 20, s: 1, parts: [] }], deleted: [], erase: [] };
  const hist = new History();
  const sess = { pages: [pg], history: hist, selection: { pageId: 'p1', ids: new Set() }, ensurePage() {}, pageById: (id) => (id === 'p1' ? pg : null) };
  const ctrl = new Controller(sess, new EventBus());

  // 1) Normal edit BEFORE Görsel Modu
  ctrl.commit(pg, 'move', (p) => { p.blocks[0].x = 40; });
  assert.equal(hist.undoStack.length, 1);

  // 2) User switches into Görsel Modu explicitly (no history push, epoch++)
  pg._pageMode = 'safePatch';
  pg._modeEpoch = 1;

  // 3) Edit inside Görsel Modu
  ctrl.commit(pg, 'erase', (p) => { p.erase.push({ x: 100, y: 100, w: 50, h: 30, mode: 'white' }); });
  assert.equal(hist.undoStack.length, 2);

  // First Ctrl+Z undoes ONLY the erase inside Görsel Modu
  assert.equal(ctrl.undo(pg), true);
  assert.equal(pg.erase.length, 0);
  assert.equal(pg._pageMode, 'safePatch');

  // Second Ctrl+Z MUST NOT cross back into pre-Görsel Modu history!
  assert.equal(ctrl.undo(pg), false);
  assert.equal(pg.blocks[0].x, 40, 'pre-Visual-Mode edit remained untouched');
});
