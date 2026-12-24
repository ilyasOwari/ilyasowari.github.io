// fix203: edited PDF text must stay at its exact position, must not carry a
// cropped background colour patch, rotated (-90) text must stay rotated and
// visible, and inline edits must not turn visual PDF line wraps into hard breaks.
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
import { applyRotatedBoxGrowth, joinVisualLineParas } from '../src/core/editedTextPlace.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ATT = '/home/box/agent-data/agents/a0d7e82c-d1dd-465e-9798-64009b6eec12/attachments/';
const PDF17 = ATT + '07f3ce58f0afe12190d8c9b997a4b6602e495a1863010ae46a8759db471ea56f.pdf';
const PDF240 = ATT + '0ae6415c289d2f8dc917fe1e9db1494e44f3a9bc7ee3ee708e974603bbbce579.pdf';
const NAPI = '/opt/sand/sand-host/node_modules/@napi-rs/canvas/index.js';
const lineCount = (p) => { const s = fs.readFileSync(path.join(ROOT, p), 'utf8'); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };

async function load(pdf, pi) {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(pdf)));
  const an = analyzePage(doc, pi, new FontCache(doc.context));
  const session = { workDoc: doc, ensurePage() {}, analysis() { return an; }, fontById() { return null; } };
  const mk = () => ({ id: 'p' + pi, srcIndex: pi, w: an.geo.width, h: an.geo.height, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] });
  const txtOf = (b) => { try { return b.parts.map((p) => openAllModels(an, p).map((m) => (m.paras || []).map((q) => q.text).join(' / ')).join('|')).join('#'); } catch { return ''; } };
  return { doc, an, session, mk, txtOf };
}

// Same path as the inline editor commit (inlineTextEdit.js).
async function editBlock(L, pg, blk, suffix, parasOverride = null) {
  const ctx = decomposeBlocks(L.session, pg, [blk.id]);
  const o = ctx.objects.filter((x) => !x.deleted && x.type === 'text')[0];
  const origPart = { type: 'pdf', src: { ...o.src }, full: o.full ? { ...o.full } : undefined, clip: o.clip, keep: o.keep, keepG: o.keepG, edit: o.edit, nine: o.nine, dw: o.dw, dh: o.dh, dx: 0, dy: 0, sc: 1 };
  const model = openAllModels(ctx.an, origPart)[0];
  let paras = parasOverride || cloneParas(model.paras);
  if (!parasOverride) paras[paras.length - 1].text += suffix;
  paras = joinVisualLineParas(model, paras);
  const res = await applyTextEdit({ an: ctx.an, part: origPart, model, paras, avail: null, canGrow: () => true, canGrowX: (dx) => dx <= 240.1, canGrowLeft: () => false });
  const e = res.edit;
  o.edit = { clusters: [e], removeGlyphs: e.removeGlyphs || [], runs: e.runs || [], marks: e.marks || [], dropGfx: e.dropGfx || [], dropBoxes: e.dropBoxes || [], delta: e.delta || 0, oldBottom: e.oldBottom ?? null, deltaX: e.deltaX || 0, deltaLeft: e.deltaLeft || 0, cutX: e.cutX ?? null, cutLeftX: e.cutLeftX ?? null, k: 1 };
  const bx = computeEditedTextBox({ origPart, runs: o.edit.runs, marks: o.edit.marks, delta: o.edit.delta, deltaX: o.edit.deltaX, deltaLeft: 0, addedText: false, badge: false, cell: false, baseW: 0, fontSize: 10, hasTrailEmpty: false });
  o.dw = bx.dw; o.dh = bx.dh; o.w = bx.dw; o.h = bx.dh;
  applyRotatedBoxGrowth(o, bx, 1);
  applyObjects(pg, ctx, ctx.objects);
  const nb = pg.blocks.find((b) => b.parts.some((p) => p.edit && p.edit.runs && p.edit.runs.length));
  const tp = nb && nb.parts.find((p) => p.edit && p.edit.runs && p.edit.runs.length);
  return { e, nb, tp, model, pos: tp ? { x: nb.x + tp.dx, y: nb.y + tp.dy } : null };
}

const findAll = (L, pg, text) => pg.blocks.filter((b) => L.txtOf(b) === text);

test('fix203.1: REVISION -> REVISIONSSN and LEARNING OUTCOMES -> ...AAA stay at the same position, no background patch', { skip: !fs.existsSync(PDF17) && 'PDF not present' }, async () => {
  for (const [text, suffix] of [['REVISION', 'SSN'], ['LEARNING OUTCOMES', 'AAA']]) {
    const L = await load(PDF17, 0);
    const n = findAll(L, L.mk(), text).length;
    assert.ok(n >= 1, text + ' found');
    for (let i = 0; i < n; i++) {
      const pg = L.mk();
      const blk = findAll(L, pg, text)[i];
      const src = { ...blk.parts[0].src };
      const { nb, tp, pos } = await editBlock(L, pg, blk, suffix);
      assert.ok(nb && tp, 'edited block exists');
      assert.ok(Math.abs(pos.x - tp.src.x) <= 1 && Math.abs(pos.y - tp.src.y) <= 1, text + '#' + i + ' stays put: dx ' + (pos.x - tp.src.x).toFixed(2) + ' dy ' + (pos.y - tp.src.y).toFixed(2));
      assert.ok(Math.abs(tp.src.y - src.y) <= 1, 'source box unchanged');
      assert.ok(!nb.parts.some((p) => p.obj === 'deco' || p.obj === 'bg'), text + '#' + i + ' has no baked background patch');
      assert.equal(nb.s || 1, 1, 'no shrink');
    }
  }
});

test('fix203.2: several other horizontal blocks on the 17-page PDF and the 240 KB PDF keep their exact position', { skip: (!fs.existsSync(PDF17) || !fs.existsSync(PDF240)) && 'PDF not present' }, async () => {
  const cases = [[PDF17, 0, 'ORIENTATION'], [PDF17, 0, 'DURATION'], [PDF17, 1, 'LEARNING OUTCOMES'], [PDF17, 2, 'LEARNING OUTCOMES'], [PDF240, 1, null]];
  for (const [pdf, pi, text] of cases) {
    const L = await load(pdf, pi);
    const pg = L.mk();
    const targets = text ? findAll(L, pg, text) : pg.blocks.filter((b) => b.kind === 'text' && /^a\. Ece/.test(L.txtOf(b)));
    assert.ok(targets.length >= 1, 'target found ' + text);
    for (const t of targets) {
      const p2 = L.mk();
      const blk = p2.blocks.find((b) => b.id === t.id);
      const { tp, pos, model } = await editBlock(L, p2, blk, 'SS');
      if (!tp || model.rot) continue;
      assert.ok(Math.abs(pos.x - tp.src.x) <= 1 && Math.abs(pos.y - tp.src.y) <= 1, (text || 'Ece') + ' page ' + pi + ' moved dx ' + (pos.x - tp.src.x) + ' dy ' + (pos.y - tp.src.y));
    }
  }
});

test('fix203.3: vertical -90 OCTOBER -> OCTOBER3 keeps rotation, stays in its column and draws visible glyphs', { skip: (!fs.existsSync(PDF17) || !fs.existsSync(NAPI)) && 'PDF or canvas not present' }, async () => {
  const L = await load(PDF17, 1);
  const pg = L.mk();
  const blk = findAll(L, pg, 'OCTOBER')[0];
  assert.equal(blk.textRot, -90);
  const src = { ...blk.parts[0].src };
  const { nb, tp, pos, e } = await editBlock(L, pg, blk, '3');
  for (const r of e.runs) assert.ok(Math.abs(r.m[1]) > Math.abs(r.m[0]) * 4 && r.m[1] > 0, 'run keeps -90 text matrix');
  assert.ok(nb.bw < src.w + 4, 'selection box stays narrow: ' + nb.bw.toFixed(1));
  assert.ok(pos.x <= src.x + 0.1 && pos.x + nb.bw >= src.x + src.w - 0.1, 'box covers the column');
  assert.ok(pos.y <= src.y + 0.1 && pos.y + nb.bh >= src.y + src.h - 0.1, 'box covers the grown vertical text');
  // glyph origins: first run at the original origin, appended run continues upward
  const runs = tp.edit.runs;
  assert.ok(Math.abs(runs[0].x - 31.2) < 0.1 && Math.abs(runs[0].y - 199.13) < 0.1, 'origin preserved');
  assert.ok(runs[runs.length - 1].y < runs[0].y - 30 && Math.abs(runs[runs.length - 1].x - runs[0].x) < 0.1, 'appended text continues along the vertical baseline');

  const napi = await import(NAPI);
  globalThis.Path2D = napi.Path2D; globalThis.DOMMatrix ??= napi.DOMMatrix; globalThis.ImageData ??= napi.ImageData; globalThis.Image ??= napi.Image;
  globalThis.CanvasRenderingContext2D = napi.createCanvas(1, 1).getContext('2d').constructor;
  globalThis.document ??= { createElement(t) { if (t === 'canvas') return napi.createCanvas(1, 1); throw new Error('el ' + t); }, fonts: null, baseURI: 'file:///' };
  const { renderPartPreview } = await import('../src/engines/render/preview.js');
  const c = napi.createCanvas(10, 10);
  await renderPartPreview(L.session, L.an, pg, tp, 3, c, { transparent: true, liveText: false });
  const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let ink = 0;
  for (let i = 3; i < a.length; i += 4) if (a[i] > 40) ink++;
  assert.ok(ink > 150, 'rotated edited text renders visible glyphs (ink px ' + ink + ')');
});

test('fix203.4: inline edit that returns the visual PDF lines as separate paragraphs keeps the 7-line paragraph at 7 lines', { skip: !fs.existsSync(PDF240) && 'PDF not present' }, async () => {
  const L = await load(PDF240, 0);
  const pg = L.mk();
  const blk = pg.blocks.find((b) => b.kind === 'text' && /^We always work together/.test(L.txtOf(b)));
  assert.ok(blk, 'paragraph found');
  const ctx = decomposeBlocks(L.session, pg, [blk.id]);
  const o = ctx.objects.filter((x) => !x.deleted && x.type === 'text')[0];
  const model = openAllModels(ctx.an, o)[0];
  const t = model.paras[0].text;
  const pieces = []; let s = 0;
  for (const end of model.lineEndAt) if (end > s && end < t.length) { pieces.push(t.slice(s, end)); s = end; }
  pieces.push(t.slice(s));
  assert.equal(pieces.length, 7, 'seven visual lines');
  const split = pieces.map((x) => ({ text: x, marker: false }));
  split[split.length - 1].text += 'SSSSS';
  const joined = joinVisualLineParas(model, split);
  assert.equal(joined.length, 1, 'visual lines joined back into one paragraph');
  assert.equal(joined[0].text, t + 'SSSSS');
  const { e, nb } = await editBlock(L, pg, blk, '', split);
  assert.equal(e.lineCount, 7, 'still 7 lines');
  assert.ok(Math.abs(e.delta || 0) < 0.5, 'no extra line pushing text down');
  assert.ok(nb.bh < blk.bh + 3, 'block height unchanged');
  // a real Enter (extra paragraph) is kept
  const withEnter = [...split.slice(0, 3), { text: 'New paragraph', marker: false }, ...split.slice(3)];
  assert.equal(joinVisualLineParas(model, withEnter).length, 8, 'real paragraph break kept');
});

test('fix203.5: touched sources stay <= 750 lines', () => {
  for (const f of ['src/core/areaObjects.js', 'src/core/editedTextPlace.js', 'src/engines/text/applyEdit.js', 'src/engines/text/editSession.js', 'src/ui/workspace/inlineTextEdit.js', 'src/ui/modals/areaEditorShared.js', 'src/ui/modals/areaEditorSync.js']) {
    assert.ok(lineCount(f) <= 750, f + ' has ' + lineCount(f) + ' lines');
  }
});
