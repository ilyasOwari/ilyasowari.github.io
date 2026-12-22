import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { planAltGlideDrop, planMagnetMove } from '../src/model/clamp.js';
import { cascadeDown } from '../src/core/magnetFlow.js';
import { Controller } from '../src/core/controller.js';
import { History, snapshotPage } from '../src/core/history.js';

const OMU_PDF = 'F:\\İndirilenler\\OMU OKUYOR ÖĞRENCİ KİMLİK.pdf';

const mkBlk = (id, x, y, bw, bh, extra = {}) => ({
  id, x, y, bw, bh, s: 1, free: false, parts: [], ...extra,
});
const mkPage = (blocks, w = 595, h = 842) => ({
  id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [], whiteBg: true, version: 0,
});

test('fix58.1: pdf.js standard_fonts include Turkish Tinos/Cousine TTFs and render ÖĞRENCİ / öğrenim with real glyph paths', async () => {
  for (const fn of [
    'Tinos-Regular.ttf', 'Tinos-Bold.ttf', 'Tinos-Italic.ttf', 'Tinos-BoldItalic.ttf',
    'Cousine-Regular.ttf', 'Cousine-Bold.ttf',
  ]) {
    assert.equal(existsSync(`vendor/pdfjs/standard_fonts/${fn}`), true, `${fn} must exist in standard_fonts`);
  }
  const workerSrc = readFileSync('vendor/pdfjs/pdf.worker.min.mjs', 'utf8');
  assert.ok(workerSrc.includes('e["Times-Bold"]="Tinos-Bold.ttf"'), 'Times-Bold must map to Tinos-Bold.ttf');
  assert.ok(workerSrc.includes('e["Times-Roman"]="Tinos-Regular.ttf"'), 'Times-Roman must map to Tinos-Regular.ttf');
  assert.ok(workerSrc.includes('e.Courier="Cousine-Regular.ttf"'), 'Courier must map to Cousine-Regular.ttf');

  if (!existsSync(OMU_PDF)) return;
  if (typeof globalThis.Path2D === 'undefined') {
    globalThis.Path2D = class Path2D { constructor(d) { this.d = d || ''; } };
  }
  const pdfjsLib = await import('../vendor/pdfjs/pdf.min.mjs');
  const base = pathToFileURL(process.cwd() + '/vendor/pdfjs/').href;
  pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  class NodeStdFontFactory {
    async fetch({ filename }) {
      return new Uint8Array(readFileSync(process.cwd() + '/vendor/pdfjs/standard_fonts/' + filename));
    }
  }
  const bytes = new Uint8Array(readFileSync(OMU_PDF));
  const doc = await pdfjsLib.getDocument({
    data: bytes,
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
    StandardFontDataFactory: NodeStdFontFactory,
    isEvalSupported: false,
    enableXfa: false,
    disableFontFace: true,
  }).promise;
  try {
    const page = await doc.getPage(1);
    const opList = await page.getOperatorList();
    let curFont = null;
    const seen = new Map();
    for (let i = 0; i < opList.fnArray.length; i++) {
      if (opList.fnArray[i] === pdfjsLib.OPS.setFont) {
        curFont = opList.argsArray[i][0];
      } else if (opList.fnArray[i] === pdfjsLib.OPS.showText) {
        for (const g of opList.argsArray[i][0]) {
          if (!g || typeof g !== 'object' || !g.unicode) continue;
          if (!seen.has(g.unicode)) seen.set(g.unicode, []);
          seen.get(g.unicode).push({
            font: curFont,
            isInFont: !!g.isInFont,
            hasPath: page.commonObjs.has(`${curFont}_path_${g.fontChar}`),
          });
        }
      }
    }
    for (const ch of ['Ö', 'Ğ', 'İ', 'ğ', 'ı']) {
      const hits = seen.get(ch) || [];
      assert.ok(hits.some((h) => h.isInFont && h.hasPath), `Turkish glyph ${ch} must resolve with isInFont+path`);
    }
  } finally {
    await doc.destroy();
  }
});

test('fix58.2: planAltGlideDrop glides to free space, snaps back below 70%, and jumps over at >= 70% when far side is free', () => {
  const mover = mkBlk('m', 100, 100, 120, 60);
  const obs = mkBlk('o', 100, 200, 120, 100); // spans y: 200..300
  const pg = mkPage([mover, obs]);

  // Free spot -> valid drop
  const freeDrop = planAltGlideDrop(pg, ['m'], 160, 0);
  assert.equal(freeDrop.valid, true);
  assert.equal(freeDrop.snappedOver, false);
  assert.equal(freeDrop.dx, 160);

  // < 70% across obstacle (total span 100 + 60 = 160; 50% = +80 past y=200 => bottom at 280 => dy=120) -> snapBack
  const partial = planAltGlideDrop(pg, ['m'], 0, 120);
  assert.equal(partial.valid, false);
  assert.equal(partial.snapBack, true);

  // >= 70% across obstacle downward (75% = +120 past y=200 => bottom at 320 => dy=160) -> jump to obs.y1 + 4 = 304 (dy=204)
  const overDown = planAltGlideDrop(pg, ['m'], 0, 160);
  assert.equal(overDown.valid, true);
  assert.equal(overDown.snappedOver, true);
  assert.equal(overDown.dy, 204);

  // Upward >= 70% jump-over
  const moverLow = mkBlk('ml', 100, 340, 120, 60);
  const pgUp = mkPage([moverLow, obs]); // obs y: 200..300; top above obs is 200 - 60 - 4 = 136 => dy = -204
  const overUp = planAltGlideDrop(pgUp, ['ml'], 0, -160);
  assert.equal(overUp.valid, true);
  assert.equal(overUp.snappedOver, true);
  assert.equal(overUp.dy, -204);

  // Horizontal right & left >= 70% jump-over
  const hObs = mkBlk('ho', 250, 100, 100, 80); // x: 250..350
  const hMov = mkBlk('hm', 100, 100, 80, 80); // x: 100..180
  const pgH = mkPage([hMov, hObs]);
  const overRight = planAltGlideDrop(pgH, ['hm'], 200, 0); // +200 -> x1=380 => 130/180 = 72.2%
  assert.equal(overRight.valid, true);
  assert.equal(overRight.snappedOver, true);
  assert.equal(overRight.dx, 254); // 350 + 4 - 100

  // >= 70% but NO room on far side -> snapBack
  const tightObs = mkBlk('to', 100, 720, 120, 100); // y: 720..820, page.h = 842 (only 22pt below < 60pt)
  const tightMov = mkBlk('tm', 100, 600, 120, 60);
  const pgTight = mkPage([tightMov, tightObs]);
  const blocked = planAltGlideDrop(pgTight, ['tm'], 0, 180);
  assert.equal(blocked.valid, false);
  assert.equal(blocked.snapBack, true);
});

test('fix58.3: horizontal-cut rigid overflow keeps dragged block on page 1 and moves entire lower section to new blank page', () => {
  const dragged = mkBlk('card', 80, 420, 360, 140);
  const title6 = mkBlk('t6', 60, 580, 420, 22);
  const eg = mkBlk('eg', 75, 616, 30, 16);
  const girl = mkBlk('girl', 95, 640, 68, 68);
  const bubble1 = mkBlk('b1', 175, 622, 160, 40, { free: true });
  const bubble2 = mkBlk('b2', 280, 675, 165, 40, { free: true });
  const boy = mkBlk('boy', 450, 640, 68, 68);
  const footer = mkBlk('foot', 470, 782, 85, 16); // pinned footer (> 0.9*h)

  const p1 = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, whiteBg: true, version: 0,
    blocks: [dragged, title6, eg, girl, bubble1, bubble2, boy, footer],
    deleted: [], erase: [],
  };
  p1.initial = snapshotPage(p1);
  const s = {
    pages: [p1],
    history: new History(),
    selection: { pageId: 'p1', ids: new Set() },
    magnet: true,
    lockPage: false,
    dirty: false,
    ensurePage(p) { return p; },
    pageById(id) { return this.pages.find((q) => q.id === id); },
  };
  const C = new Controller(s, { emit() {} });

  // Drag card downward until lower blocks hit bottom limit
  const plan = planMagnetMove(p1, ['card'], 0, 240, { lockPage: false });
  assert.equal(plan.hitBottom, true);
  assert.ok(plan.overflowPlan && plan.overflowPlan.spillCutY != null);
  assert.ok(plan.overflowPlan.spillCutY <= 582, `spillCutY=${plan.overflowPlan.spillCutY}`);

  const res = C.move(p1, ['card'], plan.overflowPlan.dx, plan.overflowPlan.dy, plan.overflowPlan, { allowSpill: true, usePageBottom: true });
  assert.ok(res);
  assert.equal(s.pages.length, 2, 'must insert a new blank spill page');
  const p2 = s.pages[1];

  // Dragged card & pinned footer stay on Page 1
  assert.ok(p1.blocks.some((b) => b.id === 'card'), 'dragged card must stay on page 1');
  assert.ok(p1.blocks.some((b) => b.id === 'foot'), 'pinned footer must stay on page 1');
  assert.equal(p1.blocks.length, 2, 'only dragged card and pinned footer remain on page 1');

  // All 6 lower blocks (including free speech bubbles and right-hand boy) move together intact to Page 2
  assert.deepEqual(
    p2.blocks.map((b) => b.id).sort(),
    ['b1', 'b2', 'boy', 'eg', 'girl', 't6'],
  );
  const t6New = p2.blocks.find((b) => b.id === 't6');
  const b2New = p2.blocks.find((b) => b.id === 'b2');
  const boyNew = p2.blocks.find((b) => b.id === 'boy');
  assert.ok(t6New.y >= 54 && t6New.y <= 72, `A4 top margin expected (got ${t6New.y})`);
  assert.equal(boyNew.x, 450, 'right photo x preserved');
  assert.equal(Math.round(b2New.y - t6New.y), 675 - 580, 'relative vertical spacing preserved');

  // Undo restores Page 1 cleanly
  assert.equal(C.undo(), true);
  assert.equal(s.pages.length, 1);
  assert.equal(p1.blocks.length, 8);
});
