import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { partTransparent } from '../src/model/blockState.js';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

function mkCardPage({ cards = 4, ruledTable = false, megaFrac = 0.55 } = {}) {
  const pw = 595, ph = 842;
  const gfx = [];
  const paras = [];
  for (let i = 0; i < cards; i++) {
    const x0 = 40 + (i % 2) * 260;
    const y0 = 180 + Math.floor(i / 2) * 180;
    const x1 = x0 + 230, y1 = y0 + 130;
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [230, 175, 130], b: { x0, y0, x1, y1 } });
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [120, 195, 200], b: { x0: x0 + 12, y0: y0 + 12, x1: x1 + 12, y1: y1 + 12 } });
    paras.push({ kind: 'text', decor: false, b: { x0: x0 + 16, y0: y0 + 20, x1: x1 - 16, y1: y0 + 95 } });
  }
  if (ruledTable) {
    for (let r = 0; r < 4; r++) gfx.push({ kind: 'path', fill: false, stroke: true, rgb: [0, 0, 0], b: { x0: 40, y0: 200 + r * 40, x1: 540, y1: 201 + r * 40 } });
    for (let c = 0; c < 3; c++) gfx.push({ kind: 'path', fill: false, stroke: true, rgb: [0, 0, 0], b: { x0: 40 + c * 200, y0: 200, x1: 41 + c * 200, y1: 500 } });
  }
  const bw = Math.round(pw * 0.85);
  const bh = Math.round((pw * ph * megaFrac) / bw);
  return {
    geo: { width: pw, height: ph },
    interp: { glyphs: Array.from({ length: 120 }, (_, i) => ({ uni: 'a', size: 10, ub: { x0: 50 + (i % 20) * 10, y0: 200, x1: 58 + (i % 20) * 10, y1: 210 } })) },
    atoms: { gfx, bgItems: [], paras },
    seg: {
      textAtoms: paras.map((p) => ({ b: p.b, text: 'Card text line', decor: false })),
      blocks: [{ id: 'mega', kind: 'group', x: 30, y: 170, bw, bh, s: 1, parts: [] }],
    },
  };
}

test('fix170.1: clean-base drawBase drops movedHoles for normal PDF blocks and partTransparent handles rotation', () => {
  const pv = read('../src/ui/workspace/pdfPageView.js');
  assert.ok(!pv.includes('const movedHoles = []'), 'movedHoles removed on clean base');
  assert.ok(pv.includes('orphanHoles'), 'only raster orphanInk blocks get a fallback hole on clean base');
  assert.ok(pv.includes('!(tp && useCleanBase && part.edit)'), 'edited transparent parts do not flash opaque orig crop');
  assert.equal(partTransparent({ src: { x: 0, y: 0, w: 40, h: 20 }, dx: 0, dy: 0, dw: 40, dh: 20, sc: 1 }, { x: 0, y: 0, s: 1, rot: 12 }), true);
  assert.equal(partTransparent({ src: { x: 0, y: 0, w: 40, h: 20 }, dx: 0, dy: 0, dw: 40, dh: 20, sc: 1 }, { x: 0, y: 0, s: 1, rot: 0 }), false);
});

test('fix170.2: 3-lock fusedMultiCard routes overlapping multi-card mega-blocks to flatBg without catching tables or <3 cards', () => {
  const fused = classifyPageTier(mkCardPage({ cards: 4, ruledTable: false, megaFrac: 0.55 }));
  assert.equal(fused.tier, 'flatBg');
  assert.equal(fused.reason, 'fusedMultiCard');

  const table = classifyPageTier(mkCardPage({ cards: 4, ruledTable: true, megaFrac: 0.55 }));
  assert.equal(table.tier, 'modular', 'ruled tables stay modular');

  const fewCards = classifyPageTier(mkCardPage({ cards: 2, ruledTable: false, megaFrac: 0.55 }));
  assert.equal(fewCards.tier, 'modular', 'fewer than 3 text-bearing cards stay modular');

  const smallBlk = classifyPageTier(mkCardPage({ cards: 4, ruledTable: false, megaFrac: 0.25 }));
  assert.equal(smallBlk.tier, 'modular', 'non-mega block stays modular');
});

test('fix170.3: watermark blocks sit inside clipped .wm-blocks layer', () => {
  const pv = read('../src/ui/workspace/pdfPageView.js');
  const wsCss = read('../src/styles/workspace.css');
  assert.ok(pv.includes("this.wmBlocksEl = h('div', { class: 'blocks wm-blocks' })"));
  assert.ok(pv.includes('const isWmLayer = !!(b.watermark || b._safeWatermark)'));
  assert.ok(wsCss.includes('.page .wm-blocks { z-index: 4; overflow: hidden; pointer-events: none; }'));
});

test('fix170.4: Ribbon cleanup, unified Text Only + sticky banner, right-click keeps bgMenu & bgPin, TR/EN synced', () => {
  const flat = (id) => RIBBON.find((g) => g.id === id).items.flatMap((it) => it.items || [it]).map((x) => x.cmd);
  assert.equal(flat('blocks').includes('delete'), false);
  assert.equal(flat('insert').includes('blankPage'), false);
  assert.deepEqual(flat('flow'), ['freeFlow', 'magnet', 'textOnly']);
  assert.equal(flat('pageBg').includes('bgMenu'), false);
  assert.equal(flat('pageBg').includes('whiteAll'), true);

  const b1 = { id: 'b1', x: 10, y: 10, bw: 80, bh: 40, s: 1, parts: [{ src: { x: 10, y: 10, w: 80, h: 40 } }] };
  const pg = { id: 'p1', w: 595, h: 842, blocks: [b1] };
  const menu = blockMenuItems({
    session: { freeFlow: true, pages: [pg], selection: { pageId: 'p1', ids: new Set(['b1']) } },
    selBlocks: () => [b1],
    cmdState: () => ({ enabled: true }),
  }, pg, true);
  assert.ok(menu.some((it) => it && it.label === tr.ctxBg), 'bgMenu stays in right-click menu');
  assert.ok(menu.some((it) => it && (it.cmd === 'bgPin' || it.cmd === 'bgUnpin')), 'bgPin/bgUnpin stays in right-click menu');

  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  for (const k of ['textOnlyBtn', 'tipTextOnly', 'textOnlyBanner', 'textOnlyClose']) {
    assert.ok(tr[k] && en[k], `missing i18n key ${k}`);
  }
  const rbCss = read('../src/styles/ribbon.css');
  assert.ok(!rbCss.includes('.rb-group[data-group=flow] .rb-btn'), 'oversized flow override removed');
  assert.ok(!rbCss.includes('.rb-group[data-group=flow] .rb-items'), 'extra flow gap override removed');
});
