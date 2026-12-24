// fix205 (t461u): inline editing of a 2-line heading must not break a long word mid-way into a
// 3rd line while the PDF renders it on 2 lines; width-locked boxes keep fixed-width wrapping.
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
import { inlineWrapsInsideWidth, inlineWrapGrowsForLongWord } from '../src/ui/workspace/inlineTextEdit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };
const PDF = path.join(ROOT, 'dist/assets/samples/Deneme.pdf');

test('fix205.1: wrapped inline boxes that are not width-locked may grow for a long word; "I"-sized, cells and bubbles stay fixed', () => {
  const two = { lines: [{}, {}], paras: [{ text: 'School Subjects' }] };
  assert.equal(inlineWrapsInsideWidth(two, {}, {}), true);
  assert.equal(inlineWrapGrowsForLongWord(two, {}, {}), true);
  assert.equal(inlineWrapGrowsForLongWord(two, {}, { _userTextW: true }), false, 'I-handle width stays fixed');
  assert.equal(inlineWrapGrowsForLongWord({ ...two, cell: {} }, {}, {}), false, 'table cell stays fixed');
  assert.equal(inlineWrapGrowsForLongWord(two, {}, { inserted: { type: 'text', bubble: true } }), false, 'bubble stays fixed');
  assert.equal(inlineWrapGrowsForLongWord({ lines: [{}], paras: [{ text: 'Title' }] }, {}, {}), false, 'single-line uses free width already');
});

test('fix205.2: CSS lets the growing wrap box reach its longest word (min-content) without mid-word breaks; fixed wrap keeps break-word', () => {
  const css = read('src/styles/inlineTextEdit.css');
  assert.match(css, /\.ite-host\.ite-wrap-w\.ite-wrap-grow \{\s*min-width: min-content;\s*max-width: none;/);
  assert.match(css, /\.ite-host\.ite-wrap-w\.ite-wrap-grow \.te-para \{\s*overflow-wrap: normal;\s*word-break: normal;/);
  assert.match(css, /\.ite-host\.ite-wrap-w \.te-para \{\s*white-space: pre-wrap;\s*overflow-wrap: break-word;/);
  const js = read('src/ui/workspace/inlineTextEdit.js');
  assert.match(js, /host\.style\.width = \(targetW \+ 4\) \+ 'px';/, 'padding compensated so inner width >= block width');
  assert.match(js, /joinVisualLineParas\(model, cloneParas\(ed\.value\(\)\)\)/, 'fix203 te-lb joining preserved');
});

test('fix205.3: "School Subjects" + "sffjjkk" renders on 2 lines on the page when the text may grow sideways', { skip: !fs.existsSync(PDF) && 'sample missing' }, async () => {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(PDF)));
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const session = { workDoc: doc, ensurePage() {}, analysis() { return an; }, fontById() { return null; } };
  const pg = { id: 'p0', srcIndex: 0, w: an.geo.width, h: an.geo.height, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] };
  const b = pg.blocks.find((x) => x.kind === 'group' && x.parts.length === 4);
  const ctx = decomposeBlocks(session, pg, [b.id]);
  const txt = (o) => { try { return openAllModels(ctx.an, { src: o.src, keep: o.keep, keepG: o.keepG, dw: o.dw, dh: o.dh })[0].paras.map((q) => q.text).join(' '); } catch { return ''; } };
  const o = ctx.objects.find((x) => x.type === 'text' && !x.deleted && /School Subjects/.test(txt(x)));
  assert.ok(o, 'School Subjects text found');
  const origPart = { type: 'pdf', src: { ...o.src }, keep: o.keep, keepG: o.keepG, dw: o.dw, dh: o.dh, dx: 0, dy: 0, sc: 1 };
  const model = openAllModels(ctx.an, origPart)[0];
  assert.equal(model.lines.length, 2);
  assert.equal(inlineWrapGrowsForLongWord(model, o, b), true);
  const paras = cloneParas(model.paras); paras[0].text += 'sffjjkk';
  const run = async (grow) => {
    const res = await applyTextEdit({ an: ctx.an, part: origPart, model, paras, avail: null, canGrow: () => true, canGrowX: grow ? (dx) => dx <= 240 : () => false, canGrowLeft: () => false });
    const ys = new Map(); for (const r of res.edit.runs) { const k = r.y.toFixed(1); ys.set(k, (ys.get(k) || '') + r.text); }
    return [...ys.values()];
  };
  assert.deepEqual(await run(true), ['School', 'Subjectssffjjkk'], 'page keeps 2 lines');
  assert.equal((await run(false)).length, 3, 'a width-locked layout would break the word (why I-sized boxes keep fixed wrapping)');
});

test('fix205.4: touched sources stay within 750 lines', () => {
  for (const f of ['src/ui/workspace/inlineTextEdit.js', 'src/styles/inlineTextEdit.css']) assert.ok(lineCount(f) <= 750, f);
});
