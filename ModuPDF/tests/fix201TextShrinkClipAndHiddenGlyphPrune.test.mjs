// fix201: edited single-line PDF text must not shrink, '|' width handles must wrap
// inside the chosen width without clipping, and massive hidden (clipped-away / out-of-page)
// glyph dumps must be pruned so analysis, rendering and editing stay fast (t434u-t443u).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { decomposeBlocks, applyObjects } from '../src/core/areaObjects.js';
import { computeEditedTextBox, cloneParas } from '../src/ui/modals/areaEditorShared.js';
import { reflowPdfTextBlockWidth } from '../src/ui/workspace/pdfTextWidthResize.js';
import { clippedAway } from '../src/engines/segmentation/atoms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };
const PDF = '/home/box/agent-data/agents/a0d7e82c-d1dd-465e-9798-64009b6eec12/attachments/0ae6415c289d2f8dc917fe1e9db1494e44f3a9bc7ee3ee708e974603bbbce579.pdf';
const HAVE = fs.existsSync(PDF);
const NAPI = '/opt/sand/sand-host/node_modules/@napi-rs/canvas/index.js';

async function load(pi = 1) {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(PDF)));
  const an = analyzePage(doc, pi, new FontCache(doc.context));
  const session = { workDoc: doc, ensurePage() {}, analysis() { return an; }, fontById() { return null; } };
  const mk = () => ({ id: 'p' + pi, srcIndex: pi, w: an.geo.width, h: an.geo.height, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] });
  const txtOf = (b) => { try { return openAllModels(an, b.parts[0]).map((m) => (m.paras || []).map((p) => p.text).join(' / ')).join('||'); } catch { return ''; } };
  return { doc, an, session, mk, txtOf };
}

// Same path as the inline editor commit (inlineTextEdit.js).
async function editAppend(L, pg, id, suffix) {
  const ctx = decomposeBlocks(L.session, pg, [id]);
  const o = ctx.objects.filter((x) => !x.deleted && x.type === 'text')[0];
  const origPart = { type: 'pdf', src: { ...o.src }, full: o.full ? { ...o.full } : undefined, clip: o.clip, keep: o.keep, keepG: o.keepG, edit: o.edit, nine: o.nine, dw: o.dw, dh: o.dh, dx: 0, dy: 0, sc: 1 };
  const model = openAllModels(ctx.an, origPart)[0];
  const paras = cloneParas(model.paras);
  paras[paras.length - 1].text += suffix;
  const res = await applyTextEdit({ an: ctx.an, part: origPart, model, paras, avail: null, canGrow: () => true, canGrowX: (dx) => dx <= 240.1, canGrowLeft: () => false });
  const e = res.edit;
  o.edit = { clusters: [e], removeGlyphs: e.removeGlyphs || [], runs: e.runs || [], marks: e.marks || [], dropGfx: e.dropGfx || [], dropBoxes: e.dropBoxes || [], delta: e.delta || 0, oldBottom: e.oldBottom ?? null, deltaX: e.deltaX || 0, deltaLeft: e.deltaLeft || 0, cutX: e.cutX ?? null, cutLeftX: e.cutLeftX ?? null, k: 1 };
  const { dw, dh } = computeEditedTextBox({ origPart, runs: o.edit.runs, marks: o.edit.marks, delta: o.edit.delta, deltaX: o.edit.deltaX, deltaLeft: 0, addedText: false, badge: false, cell: false, baseW: 0, fontSize: 10, hasTrailEmpty: false });
  o.dw = dw; o.dh = dh; o.w = dw; o.h = dh;
  applyObjects(pg, ctx, ctx.objects);
  return e;
}
const editedBlock = (pg) => pg.blocks.find((b) => b.parts.some((p) => p.edit && p.edit.runs && p.edit.runs.length));
const runSize = (b) => Math.min(...b.parts[0].edit.runs.filter((r) => (r.text || '').trim()).map((r) => Math.abs(r.m[0])));

async function editedEce() {
  const L = await load(1);
  const pg = L.mk();
  const ece = pg.blocks.find((b) => b.parts.length === 1 && /^a\. Ece/.test(L.txtOf(b)));
  assert.ok(ece, 'Ece block found');
  const before = { x: ece.x, bw: ece.bw, bh: ece.bh };
  const e = await editAppend(L, pg, ece.id, ' asd');
  return { L, pg, e, before, nb: editedBlock(pg) };
}

test('fix201.1: appending " asd" to the single-line "a. Ece ..." block keeps font size 10.99 and 1.0x scale, and the box grows rightwards', { skip: !HAVE && 'PDF not present' }, async () => {
  const { L, e, before, nb } = await editedEce();
  const mert = L.mk().blocks.find((b) => /^b\. Mert/.test(L.txtOf(b)));
  const mertSize = openAllModels(L.an, mert.parts[0])[0].lines[0].size;
  assert.ok(Math.abs(e.k - 1) < 1e-6, 'no font shrink (k=' + e.k + ')');
  assert.ok(Math.abs(runSize(nb) - mertSize) < 0.01, 'edited size ' + runSize(nb) + ' equals "b. Mert" size ' + mertSize);
  assert.equal(nb.s, 1, 'block scale stays 1.0x');
  assert.ok(Math.abs(nb.parts[0].dw - nb.bw) < 0.01 || nb.bw >= nb.parts[0].dw - 0.01, 'box not scaled down');
  assert.equal(e.lineCount, 1, 'still one line');
  assert.ok(nb.bw > before.bw + 10, 'box grew rightwards: ' + before.bw.toFixed(1) + ' -> ' + nb.bw.toFixed(1));
  const ys = new Set(nb.parts[0].edit.runs.map((r) => r.y.toFixed(1)));
  assert.ok([...ys].every((y) => Math.abs(+y - 275) < 0.3), 'baseline stays at 275 (got ' + [...ys] + ')');
  const right = Math.max(...nb.parts[0].edit.runs.map((r) => r.x + (r.w || 0)));
  assert.ok(right <= nb.x + nb.bw + 0.5, 'text fits inside the grown box');
});

test('fix201.2: dragging a "|" handle narrower wraps "find" cleanly onto the next line, no glyph passes the box edge, font stays 1.0x', { skip: !HAVE && 'PDF not present' }, async () => {
  for (const hd of ['e', 'w']) {
    for (const W of [380, 330, 290, 265, 240, 160]) {
      const { L, pg, nb } = await editedEce();
      const app = { session: L.session, controller: { s: {}, commit(p, l, fn) { return fn(p); } } };
      const rightEdge0 = nb.x + nb.bw;
      const nid = await reflowPdfTextBlockWidth(app, pg, nb.id, W, hd);
      const rb = pg.blocks.find((x) => x.id === nid);
      assert.ok(rb, hd + ' ' + W + ': resized block');
      assert.ok(Math.abs(rb.bw - W) < 0.01, hd + ': box width = chosen width');
      if (hd === 'w') assert.ok(Math.abs(rb.x + rb.bw - rightEdge0) < 0.01, 'left handle keeps right edge');
      const runs = rb.parts[0].edit.runs;
      assert.ok(rb.parts[0].edit.clusters.every((c) => Math.abs(c.k - 1) < 1e-6), hd + ' ' + W + ': no shrink on resize');
      const lines = new Map();
      for (const r of runs) { const k = r.y.toFixed(1); if (!lines.has(k)) lines.set(k, []); lines.get(k).push(r); }
      const texts = [...lines.values()].map((v) => v.sort((a, b) => a.x - b.x).map((r) => r.text).join(''));
      assert.ok(lines.size >= 2, hd + ' ' + W + ': wrapped');
      const boxL = rb.x, boxR = rb.x + rb.bw;
      for (const r of runs) {
        assert.ok(r.x + (r.w || 0) <= boxR + 0.05, hd + ' ' + W + ': run "' + r.text + '" right ' + (r.x + r.w).toFixed(2) + ' <= box right ' + boxR.toFixed(2));
        assert.ok(r.x >= boxL - 0.5, hd + ' ' + W + ': run starts inside box');
      }
      const joined = texts.join(' | ');
      assert.ok(!/classmat\s*\|/.test(joined) && !/\|\s*es\b/.test(joined), hd + ' ' + W + ': "classmates" not split: ' + joined);
      assert.ok(!/\bfin\s*\|/.test(joined), hd + ' ' + W + ': "find" not split: ' + joined);
      if (W === 240) assert.ok(texts.some((t) => /^find\b/.test(t.trim())), hd + ' ' + W + ': "find" starts a line: ' + joined);
    }
  }
});

test('fix201.3: massive hidden glyph dumps (clipped-away Form XObject glyphs, out-of-page glyphs) are pruned from the analysis glyph list', { skip: !HAVE && 'PDF not present' }, async () => {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(PDF)));
  const fc = new FontCache(doc.context);
  const expect = [[24884, 2255], [69947, 3111]];
  for (let pi = 0; pi < 2; pi++) {
    const t0 = performance.now();
    const an = analyzePage(doc, pi, fc);
    const ms = performance.now() - t0;
    const W = an.geo.width, H = an.geo.height;
    const hidden = an.interp.glyphs.filter((g) => clippedAway(g) || (g.ub && (g.ub.x1 < 0 || g.ub.x0 > W || g.ub.y1 < 0 || g.ub.y0 > H)));
    assert.equal(an.interp.glyphs.length, expect[pi][0], 'page ' + (pi + 1) + ': interpreter still records every glyph (content filtering needs them)');
    assert.ok(hidden.length > 20000, 'page ' + (pi + 1) + ': hidden dump present');
    assert.equal(an.seg.glyphs.length, expect[pi][1], 'page ' + (pi + 1) + ': seg.glyphs holds only visible glyphs');
    assert.equal(an.seg.hiddenGlyphCount, hidden.length);
    assert.ok(an.seg.glyphs.every((g) => !g.clipped && !clippedAway(g.g || g)), 'no clipped glyph left');
    assert.ok(an.seg.glyphs.byIdx instanceof Map, 'idx lookup map present');
    // every glyph referenced by parts is still resolvable by idx
    for (const b of an.seg.blocks) for (const p of b.parts) for (const gi of p.keepG || []) assert.ok(an.seg.glyphs.byIdx.has(gi), 'keepG glyph kept');
    assert.ok(ms < 3000, 'analysis fast: ' + ms.toFixed(0) + ' ms');
    console.log('fix201 page', pi + 1, 'glyphs', an.interp.glyphs.length, '-> seg', an.seg.glyphs.length, '(pruned', hidden.length + ')', 'analysis', ms.toFixed(0) + ' ms');
  }
});

test('fix201.4: part previews and live page render of the hidden-glyph PDF are fast and pixel-identical to the original page', { skip: (!HAVE && 'PDF not present') || (!fs.existsSync(NAPI) && 'canvas not present') }, async () => {
  const napi = await import(NAPI);
  globalThis.Path2D = napi.Path2D; globalThis.DOMMatrix ??= napi.DOMMatrix; globalThis.ImageData ??= napi.ImageData; globalThis.Image ??= napi.Image;
  globalThis.CanvasRenderingContext2D = napi.createCanvas(1, 1).getContext('2d').constructor;
  globalThis.document ??= { createElement(t) { if (t === 'canvas') return napi.createCanvas(1, 1); throw new Error('el ' + t); }, fonts: null, baseURI: 'file:///' };
  const { openPdfjs, renderPage } = await import('../src/engines/render/pdfjs.js');
  const { renderPartPreview, renderVisiblePage } = await import('../src/engines/render/preview.js');
  const bytes = new Uint8Array(fs.readFileSync(PDF));
  const { doc } = await loadPdfLib(bytes.slice());
  const fc = new FontCache(doc.context);
  const pdf = await openPdfjs(bytes.slice());
  const px = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let pi = 0; pi < doc.getPageCount(); pi++) {
    const an = analyzePage(doc, pi, fc);
    const pg = await pdf.getPage(pi + 1);
    const a = napi.createCanvas(10, 10); await renderPage(pg, 1.5, a, false, true); // live raster path (glyph capture on)
    const b = napi.createCanvas(10, 10);
    let t = performance.now();
    const v = await renderVisiblePage({ workDoc: doc }, an, 1.5, b);
    const live = performance.now() - t;
    assert.ok(v, 'visible copy rendered');
    const A = px(a), B = px(b);
    let diff = 0;
    for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 60) diff++;
    assert.equal(diff, 0, 'page ' + (pi + 1) + ': visible copy equals original render');
    const page = { id: 'p' + pi, srcIndex: pi, w: an.geo.width, h: an.geo.height, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] };
    const parts = page.blocks.flatMap((x) => x.parts).filter((p) => p.src);
    const session = { workDoc: doc, ensurePage() {}, analysis() { return an; }, fontById() { return null; } };
    t = performance.now();
    for (const p of parts) await renderPartPreview(session, an, page, p, 2, napi.createCanvas(10, 10), { liveText: true });
    const partsMs = performance.now() - t;
    console.log('fix201 page', pi + 1, 'live visible', live.toFixed(0) + ' ms,', parts.length, 'part previews', partsMs.toFixed(0) + ' ms');
    assert.ok(partsMs < (pi === 1 ? 8000 : 6000), 'page ' + (pi + 1) + ' part previews fast (' + partsMs.toFixed(0) + ' ms; before fix201 ~36 s on page 2)');
  }
});

test('fix201.5: touched sources stay within 750 lines', () => {
  for (const f of ['src/engines/text/applyEdit.js', 'src/ui/workspace/pdfTextWidthResize.js', 'src/engines/pdf/filter.js', 'src/engines/render/preview.js', 'src/ui/workspace/rasterCache.js', 'src/engines/export/partBuilder.js', 'src/engines/pdf/analyze.js', 'src/engines/segmentation/atoms.js', 'src/engines/text/editSession.js', 'src/ui/modals/ae/aeOcr.js', 'src/ui/modals/ae/aeToolbar.js', 'src/ui/modals/ae/aeTableGrid.js']) {
    assert.ok(lineCount(f) <= 750, f + ' has ' + lineCount(f) + ' lines');
  }
});
