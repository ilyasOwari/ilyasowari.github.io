// fix200: side '|' width handles on original PDF text, inline edit width balance,
// Story Mode colour+size rule and rotated-line 1.5x gap, mobile drawer polish (t427u/t428u).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { openAllModels } from '../src/engines/text/editSession.js';
import { canResizeTextWidth, makeReflowClone } from '../src/ui/workspace/textWidthResize.js';
import { isOriginalPdfTextBlock, reflowPdfTextBlockWidth } from '../src/ui/workspace/pdfTextWidthResize.js';
import { inlineWrapsInsideWidth } from '../src/ui/workspace/inlineTextEdit.js';
import { canMergeLines } from '../src/engines/story/storyHelpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };
const REF = '/home/box/agent-data/agents/a0d7e82c-d1dd-465e-9798-64009b6eec12/attachments/07f3ce58f0afe12190d8c9b997a4b6602e495a1863010ae46a8759db471ea56f.pdf';

test('fix200.1: "|" width handles are offered on original PDF text, not on images/tables/rotated/locked blocks; inserted text still works', () => {
  const pdfText = { kind: 'text', bw: 100, bh: 30, parts: [{ kind: 'text', src: { x: 0, y: 0, w: 100, h: 30 }, editable: true }] };
  assert.equal(canResizeTextWidth(pdfText), true);
  assert.equal(canResizeTextWidth({ ...pdfText, parts: [{ kind: 'obj', obj: 'text', src: { x: 0, y: 0, w: 9, h: 9 }, edit: {} }] }), true);
  assert.equal(canResizeTextWidth({ ...pdfText, rot: -90 }), false);
  assert.equal(canResizeTextWidth({ ...pdfText, textRot: -90 }), false);
  assert.equal(canResizeTextWidth({ ...pdfText, _imageTable: true }), false);
  assert.equal(canResizeTextWidth({ ...pdfText, bgLocked: true }), false);
  assert.equal(canResizeTextWidth({ kind: 'graphic', parts: [{ kind: 'graphic', src: { x: 0, y: 0, w: 9, h: 9 } }] }), false);
  assert.equal(canResizeTextWidth({ kind: 'group', parts: [pdfText.parts[0], pdfText.parts[0]] }), false);
  assert.equal(isOriginalPdfTextBlock({ inserted: { type: 'text' } }), false);
  // inserted / Story text unchanged
  assert.equal(canResizeTextWidth({ inserted: { type: 'text', size: 12 } }), true);
  assert.equal(canResizeTextWidth({ inserted: { type: 'image' } }), false);
  const { next } = makeReflowClone({ type: 'text', size: 12, paras: [{ text: 'a b' }] }, 80, 1);
  assert.equal(next.maxW, 80);
  assert.equal(next._userMaxW, true);
  assert.match(read('src/ui/workspace/pdfPageView.js'), /canva-text-w', !isGhost && canResizeTextWidth\(b\)/);
  assert.match(read('src/ui/workspace/textWidthResize.js'), /if \(!b\.inserted\) return startPdfTextWidthResize\(/);
});

test('fix200.2: dragging "|" on original PDF text reflows it inside the chosen width (both handles), marks user width, keeps undo atomic', { skip: !fs.existsSync(REF) && 'reference PDF not present' }, async () => {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(REF)));
  const an = analyzePage(doc, 1, new FontCache(doc.context));
  const session = { ensurePage() {}, analysis() { return an; } };
  const mk = () => ({ id: 'p1', srcIndex: 0, w: 842, h: 595, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] });
  const pick = mk().blocks.find((b) => isOriginalPdfTextBlock(b) && (() => { try { const m = openAllModels(an, b.parts[0]); return m.length === 1 && m[0].lines.length >= 3 && !m[0].rot; } catch { return false; } })());
  assert.ok(pick, 'multi-line PDF text block found');
  const linesOf = (nb) => new Set(nb.parts[0].edit.runs.map((r) => r.y.toFixed(1))).size;
  for (const hd of ['e', 'w']) {
    const page = mk();
    const b = page.blocks.find((x) => x.id === pick.id);
    const R = { x: b.x, y: b.y, w: b.bw };
    let commits = 0;
    const app = { session, controller: { s: {}, commit(p, l, fn) { commits++; return fn(p); } } };
    const nid = await reflowPdfTextBlockWidth(app, page, b.id, R.w * 0.6, hd);
    const nb = page.blocks.find((x) => x.id === nid);
    assert.ok(nb, hd + ': resized block');
    assert.equal(commits, 1, hd + ': one undo step');
    assert.ok(Math.abs(nb.bw - R.w * 0.6) < 0.01, hd + ': box width = chosen width');
    if (hd === 'e') assert.ok(Math.abs(nb.x - R.x) < 0.01, 'right handle keeps left edge');
    else assert.ok(Math.abs(nb.x + nb.bw - (R.x + R.w)) < 0.01, 'left handle keeps right edge');
    assert.equal(nb._userTextW, true);
    assert.ok(linesOf(nb) > 3, hd + ': narrowed text reflowed to more lines');
    const runs = nb.parts[0].edit.runs;
    assert.ok(runs.every((r) => r.font), 'runs keep their PDF font');
    // widen again from the edited block: fewer lines
    const nid2 = await reflowPdfTextBlockWidth(app, page, nid, R.w * 1.3, 'e');
    const nb2 = page.blocks.find((x) => x.id === nid2);
    assert.ok(nb2 && linesOf(nb2) < linesOf(nb), hd + ': widening joins lines again');
  }
});

test('fix200.3: inline edit balance - single line grows freely, multi-line / user-sized / bubble / cell wrap inside own width', () => {
  assert.equal(inlineWrapsInsideWidth({ lines: [{}], paras: [{ text: 'Title' }] }, {}, {}), false);
  assert.equal(inlineWrapsInsideWidth({ lines: [{}, {}], paras: [{ text: 'a b' }] }, {}, {}), true);
  assert.equal(inlineWrapsInsideWidth({ lines: [{}], paras: [{ text: 'a' }, { text: 'b' }] }, {}, {}), true);
  assert.equal(inlineWrapsInsideWidth({ lines: [{}], paras: [{ text: 'x' }] }, {}, { _userTextW: true }), true);
  assert.equal(inlineWrapsInsideWidth({ lines: [{}], paras: [{ text: 'x' }] }, {}, { inserted: { type: 'text', _userMaxW: true } }), true);
  assert.equal(inlineWrapsInsideWidth({ lines: [{}], paras: [{ text: 'x' }] }, {}, { inserted: { type: 'text', bubble: true } }), true);
  assert.equal(inlineWrapsInsideWidth({ cell: {}, lines: [{}], paras: [{ text: 'x' }] }, {}, {}), true);
  const ite = read('src/ui/workspace/inlineTextEdit.js');
  assert.match(ite, /if \(!wrapW\) host\.classList\.add\('ite-free-w'\);/);
  assert.match(ite, /host\.classList\.add\('ite-wrap-w'\);\s*host\.style\.width = targetW \+ 'px';/);
  assert.match(ite, /canGrowX: wrapW \? \(\) => false/);
  assert.match(ite, /noLiveBreaks: false,/);
  const css = read('src/styles/inlineTextEdit.css');
  assert.match(css, /\.ite-host\.ite-free-w \.te-para \{[^}]*white-space: pre;/);
  assert.match(css, /\.ite-host\.ite-wrap-w \.te-para \{\s*white-space: pre-wrap;/);
});

test('fix200.4: Story Mode splits adjacent lines only when BOTH colour and size (>28%) differ', () => {
  const mk = (y0, size, rgb) => ({ b: { x0: 10, y0, x1: 100, y1: y0 + size }, size, rgb, angle: 0, lines: [{ b: { x0: 10, y0, x1: 100, y1: y0 + size }, size, text: 'abc def', bold: false, italic: false }] });
  const loose = { allowDifferentColors: true, allowSizeSpread: true };
  const K = [0, 0, 0], Blue = [20, 60, 220];
  assert.equal(canMergeLines(mk(10, 20, Blue), mk(34, 11, K), [], loose), false, 'both different -> split');
  assert.equal(canMergeLines(mk(10, 20, K), mk(34, 11, K), [], loose), true, 'same colour, size jump -> merge');
  assert.equal(canMergeLines(mk(10, 11, Blue), mk(25, 11, K), [], loose), true, 'same size, different colour -> merge');
  assert.equal(canMergeLines(mk(10, 13, Blue), mk(27, 11, K), [], loose), true, 'both differ but size jump < 28% -> merge');
});

test('fix200.5: Story Mode rotated lines split when the gap exceeds 1.5 line sizes (same as Modular Mode)', () => {
  const a = -Math.PI / 2;
  const R = (x0, x1) => ({ b: { x0, y0: 100, x1, y1: 160 }, size: 10, rgb: [0, 0, 0], angle: a, lines: [{ b: { x0, y0: 100, x1, y1: 160 }, size: 10, text: 'Week 2' }] });
  assert.equal(canMergeLines(R(100, 110), R(124, 134), []), true, 'gap 14 <= 15');
  assert.equal(canMergeLines(R(100, 110), R(126, 136), []), false, 'gap 16 > 15');
  assert.match(read('src/engines/text/freeTextSplit.js'), /gap > size \* 1\.5/);
});

test('fix200.6: mobile Sayfalar drawer covers the top bar; home button has a Home icon and two-line label', async () => {
  const css = read('src/styles/mobile.css');
  const m = css.match(/body\.mobile-ui \.sidebar \{([^}]*)\}/);
  assert.match(m[1], /top: 0;/);
  assert.match(m[1], /padding-top: env\(safe-area-inset-top, 0px\)/);
  assert.match(m[1], /z-index: 80/);
  assert.match(read('src/ui/sidebar/sidebarHome.js'), /M3\.5 11 12 4l8\.5 7/);
  assert.match(read('src/styles/mobileDockTheme.css'), /\.sb-back-label \{\s*white-space: pre-line;/);
  const tr = (await import('../src/i18n/tr.js')).default;
  const en = (await import('../src/i18n/en.js')).default;
  assert.equal(tr.sbGoBack, 'Ana Sayfaya\nDön');
  assert.equal(en.sbGoBack, 'Back to\nHome');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

test('fix200.7: touched source files stay within the line budget', () => {
  for (const f of ['src/ui/workspace/textWidthResize.js', 'src/ui/workspace/pdfTextWidthResize.js', 'src/ui/workspace/inlineTextEdit.js',
    'src/ui/workspace/pdfPageView.js', 'src/engines/story/storyHelpers.js', 'src/ui/sidebar/sidebar.js', 'src/ui/sidebar/sidebarHome.js']) {
    assert.ok(lineCount(f) <= 750, f + ' has ' + lineCount(f) + ' lines');
  }
});
