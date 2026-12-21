import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CORRIDOR_THRESHOLDS, detectSafePatchSignals, classifyPageTier, getEffectivePageMode,
  flattenPageKeepText, applyPageMode,
} from '../src/engines/story/pageModes.js';
import { segmentPage } from '../src/engines/segmentation/segment.js';
import { snapshotPage, restorePage, History } from '../src/core/history.js';
import { Controller } from '../src/core/controller.js';
import { isFlatScanPage } from '../src/engines/image/scanRegionOps.js';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { pageModeCommands } from '../src/app/pageModeCommands.js';
import { ImageStore, useImageStore, putImage } from '../src/core/imageStore.js';

function mkInterpGlyph(uni, x0, y0, size = 11) {
  return {
    uni,
    size,
    bbox: { x0, y0, x1: x0 + size * 0.5, y1: y0 + size },
    trm: [size, 0, 0, size, x0, y0],
    Tr: 0,
    fillRgb: [20, 20, 20],
    ca: 1,
    font: { id: 'F1', style: { weight: 400, family: 'Calibri' } },
  };
}

function mkGfxPath(x0, y0, w, h) {
  return {
    kind: 'path',
    fill: true,
    stroke: false,
    bbox: { x0, y0, x1: x0 + w, y1: y0 + h },
    b: { x0, y0, x1: x0 + w, y1: y0 + h },
    area: w * h,
    ca: 1,
    CA: 1,
    fillRgb: [30, 30, 30],
    rgb: [30, 30, 30],
  };
}

const geo = { width: 595, height: 842, M: [1, 0, 0, -1, 0, 842], Minv: [1, 0, 0, -1, 0, 842] };

test('Hybrid Tier 3: detects outlined vector text & short-circuits segmentPage before clustering', () => {
  // 35 real header glyphs + 400 small letter-sized vector curves (Corel/Illustrator/Canva outlined body)
  const glyphs = Array.from({ length: 35 }, (_, i) => mkInterpGlyph('A', 40 + (i % 30) * 8, 760, 12));
  const items = Array.from({ length: 400 }, (_, i) => mkGfxPath(40 + (i % 30) * 14, 120 + Math.floor(i / 30) * 18, 8, 10));

  const sig = detectSafePatchSignals({ glyphs, gfx: items, bgItems: [] });
  assert.equal(sig.isSafePatch, true);
  assert.equal(sig.reason, 'outlinedText');
  assert.equal(sig.metrics.letterSizedPaths, 400);

  const seg = segmentPage({ glyphs, items }, geo);
  assert.equal(seg.autoPageMode, 'safePatch');
  assert.equal(seg.autoPageReason, 'outlinedText');
  assert.deepEqual(seg.blocks, []);

  // Explicitly requesting modular mode bypasses short-circuit
  const forced = segmentPage({ glyphs, items }, geo, { forceModular: true });
  assert.ok(forced.blocks.length > 0);
});

test('Hybrid Tier 3: detects broken ToUnicode / PUA glyphs as safePatch', () => {
  const glyphs = [
    ...Array.from({ length: 16 }, () => ({ uni: '\uFFFD', Tr: 0, g: { Tr: 0, uni: '\uFFFD' } })),
    ...Array.from({ length: 8 }, () => ({ uni: '\uE012', Tr: 0, g: { Tr: 0, uni: '\uE012' } })),
    ...Array.from({ length: 12 }, () => ({ uni: 'a', Tr: 0, g: { Tr: 0, uni: 'a' } })),
  ];
  const sig = detectSafePatchSignals({ glyphs, gfx: [], bgItems: [] });
  assert.equal(sig.isSafePatch, true);
  assert.equal(sig.reason, 'brokenUnicode');
});

test('Hybrid Classifier: distinguishes clean modular, heavy design flatBg, and safePatch pages per-page', () => {
  // Clean modular page
  const cleanAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: Array.from({ length: 120 }, () => mkInterpGlyph('a', 50, 100)) },
    atoms: { gfx: [mkGfxPath(40, 40, 500, 1.5)], bgItems: [] },
    seg: { textAtoms: [{ b: { x0: 50, y0: 100, x1: 220, y1: 112 }, text: 'Normal metin', glyphs: [] }] },
  };
  assert.equal(classifyPageTier(cleanAn).tier, 'modular');

  // Heavy vector design page with clean Unicode (>650 full-page design paths, not letter outlines)
  const heavyPaths = Array.from({ length: 700 }, (_, i) => mkGfxPath((i * 17) % 500, (i * 13) % 750, 35, 22));
  const heavyAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: Array.from({ length: 80 }, () => mkInterpGlyph('b', 60, 120)) },
    atoms: { gfx: heavyPaths, bgItems: [] },
    seg: { textAtoms: [{ b: { x0: 60, y0: 120, x1: 200, y1: 132 }, text: 'Etkinlik', glyphs: [] }] },
  };
  const heavyTier = classifyPageTier(heavyAn);
  assert.equal(heavyTier.tier, 'flatBg');
  assert.equal(heavyTier.reason, 'heavyVectors');
});

test('Hybrid Tier 2 (flattenPageKeepText) & Mode Switching + Undo/Redo preserve clean transitions', async () => {
  useImageStore(new ImageStore());
  const modBlk = { id: 'b_mod', kind: 'text', x: 40, y: 40, s: 1, bw: 120, bh: 20, parts: [] };
  const fakeAn = {
    geo: { width: 595, height: 842 },
    M: geo.M,
    interp: {
      glyphs: Array.from('Merhaba Dunya').map((ch, i) => ({
        ...mkInterpGlyph(ch, 50 + i * 7, 740, 12),
        idx: i,
        ub: { x0: 50 + i * 7, y0: 90, x1: 56 + i * 7, y1: 102 },
      })),
      items: [],
    },
    atoms: { gfx: [], bgItems: [] },
    seg: { blocks: [modBlk] },
  };
  const page = { id: 'pg1', srcIndex: 0, w: 595, h: 842, blocks: [modBlk], deleted: [], erase: [], version: 0 };
  const session = {
    analyses: new Map([[0, fakeAn]]),
    analysis: () => fakeAn,
  };

  // Switch to pure Tier 2 via explicit backdrop callback (unit-test hook) -> then toggle Image Mode
  await applyPageMode(session, page, 'flatBg', {
    renderBackdrop: async () => 'data:image/jpeg;base64,/9j/',
  });
  assert.equal(page._pageMode, 'flatBg');
  assert.equal(page._storyConverted, true);
  assert.equal(page.blocks[0]._ghostBg, true);
  assert.equal(page.blocks.length, 2); // 1 ghost bg + 1 live text block

  // Snapshot for Undo -> switch to Tier 3 (safePatch) -> verify isFlatScanPage & restore
  const snapBeforePatch = snapshotPage(page);
  await applyPageMode(session, page, 'safePatch');
  assert.equal(getEffectivePageMode(session, page), 'safePatch');
  assert.equal(isFlatScanPage(session, page), true);
  assert.deepEqual(page.blocks, []);

  restorePage(page, snapBeforePatch);
  assert.equal(getEffectivePageMode(session, page), 'flatBg');
  assert.equal(page._storyConverted, true);
  assert.equal(page.blocks.length, 2);

  // Switch back to Modular
  await applyPageMode(session, page, 'modular');
  assert.equal(getEffectivePageMode(session, page), 'modular');
  assert.equal(page._storyConverted, false);
  assert.equal(page.blocks[0].id, 'b_mod');
});

test('Ribbon & pageModeCommands expose single Görsel Modu toggle for active PDF page', async () => {
  const pbg = RIBBON.find((g) => g.id === 'pageBg');
  assert.ok(pbg.items.some((it) => it.cmd === 'toggleImageMode' && !it.menu));
  assert.ok(Number.isFinite(CORRIDOR_THRESHOLDS.minBodyColoredFills));

  const fakeApp = {
    session: { analyses: new Map() },
    currentPage: () => ({ id: 'pg1', srcIndex: 0, _pageMode: 'modular' }),
  };
  assert.deepEqual(pageModeCommands.pageModeState.call(fakeApp), { enabled: true, active: false });
  const patchApp = {
    session: { analyses: new Map() },
    currentPage: () => ({ id: 'pg1', srcIndex: 0, _pageMode: 'safePatch' }),
  };
  assert.deepEqual(pageModeCommands.pageModeState.call(patchApp), { enabled: true, active: true });
});

test('Hybrid Tier 2 Perf: flattenPageKeepText finishes dense 3500-glyph 1200-path 2-col exam page fast without freezing', async () => {
  useImageStore(new ImageStore());
  const glyphs = [];
  for (let row = 0; row < 50; row++) {
    const colX = row < 25 ? 45 : 315;
    const baseY = 760 - (row % 25) * 24;
    for (let c = 0; c < 70; c++) {
      const ch = c % 9 === 0 ? ' ' : 'a';
      const gx = colX + c * 3.4;
      glyphs.push({
        ...mkInterpGlyph(ch, gx, baseY, 10),
        idx: glyphs.length,
        ub: { x0: gx, y0: 842 - baseY - 10, x1: gx + 3.4, y1: 842 - baseY },
      });
    }
  }
  const items = Array.from({ length: 1200 }, (_, i) => mkGfxPath((i * 19) % 560, (i * 23) % 780, 12, 8));
  const fakeAn = {
    geo: { width: 595, height: 842 },
    M: geo.M,
    interp: { glyphs, items },
    atoms: { gfx: items, bgItems: [] },
    seg: { blocks: [] },
  };
  const page = { id: 'pg_dense', srcIndex: 0, w: 595, h: 842, blocks: [], deleted: [], erase: [], version: 0 };
  const session = { analyses: new Map([[0, fakeAn]]), analysis: () => fakeAn };

  const t0 = performance.now();
  const res = await flattenPageKeepText(session, page, {
    renderBackdrop: async () => 'data:image/jpeg;base64,/9j/',
  });
  const dt = performance.now() - t0;
  assert.equal(res.converted, true);
  assert.ok(res.textCount >= 2, 'should produce live text blocks for exam lines');
  assert.ok(dt < 1000, `flattenPageKeepText took ${Math.round(dt)}ms (expected < 1000ms)`);
});

test('Hybrid Tier 3 SafePatch: punches _scanOrigin on align ("Ortala"), commit replacement ("Düzenle"), and moveAcrossPages', () => {
  useImageStore(new ImageStore());
  const makeCutout = (id, x, y, w, h) => ({
    id, kind: 'inserted', x, y, s: 1, bw: w, bh: h, parts: [], free: true, _scanCutout: true,
    _scanOrigin: { x, y, w, h, unpunched: true },
    inserted: { type: 'image', imgId: putImage('data:image/png;base64,iVBOR') },
  });

  const pg1 = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [], deleted: [], erase: [], whiteBg: false, version: 1, _pageMode: 'safePatch' };
  const pg2 = { id: 'p2', srcIndex: 1, w: 595, h: 842, blocks: [], deleted: [], erase: [], whiteBg: false, version: 1, _pageMode: 'safePatch' };
  const bAlign = makeCutout('b_align', 40, 100, 180, 120);
  const bEdit = makeCutout('b_edit', 320, 300, 150, 90);
  const bMovePg = makeCutout('b_mvpg', 60, 500, 140, 80);
  pg1.blocks.push(bAlign, bEdit, bMovePg);

  const session = {
    pages: [pg1, pg2],
    history: new History(),
    selection: { pageId: 'p1', ids: new Set() },
    ensurePage: (p) => p,
    pageById: (id) => (id === 'p1' ? pg1 : pg2),
  };
  const C = new Controller(session, { emit: () => {} });

  // 1) "Ortala" moves block via Controller.align -> must punch its original spot
  assert.equal(C.align(pg1, ['b_align'], 'centerPage'), 'centerPage' && true);
  assert.ok(Math.abs(bAlign.x - (595 - 180) / 2) < 1);
  assert.equal(bAlign._scanOrigin, undefined);
  assert.ok(pg1.erase.some((e) => e.x === 40 && e.y === 100 && e.w === 180 && e.h === 120));

  // Undo restores unpunched _scanOrigin and removes erase hole
  C.undo();
  assert.equal(pg1.blocks.find((x) => x.id === 'b_align').x, 40);
  assert.equal(pg1.erase.some((e) => e.x === 40 && e.y === 100), false);

  // 2) Replacing cutout block via commit ("Düzenle -> Uygula") punches original spot
  C.commit(pg1, 'layout', (p) => {
    const idx = p.blocks.findIndex((x) => x.id === 'b_edit');
    p.blocks[idx] = { id: 'b_new', kind: 'text', x: 320, y: 300, s: 1, bw: 150, bh: 90, parts: [] };
    return true;
  });
  assert.ok(pg1.erase.some((e) => e.x === 320 && e.y === 300 && e.w === 150 && e.h === 90));

  // 3) Moving across pages punches origin on source page
  C.moveAcrossPages(pg1, pg2, ['b_mvpg'], 0, 0);
  assert.ok(pg1.erase.some((e) => e.x === 60 && e.y === 500 && e.w === 140 && e.h === 80));
  assert.ok(pg2.blocks.some((x) => x.id === 'b_mvpg' && !x._scanOrigin));
});
