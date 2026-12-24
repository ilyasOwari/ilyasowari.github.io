import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { insToStageObj } from '../src/core/insertedBlocks.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { captureEditStyle, applyTypedStyle, readPara } from '../src/ui/modals/richText.js';
import { parseHexRgb } from '../src/ui/workspace/scanFillBar.js';
import { pickUniformClearStyle } from '../src/ui/modals/sectionEditorOps.js';
import { shouldDropBlankCanvas } from '../src/ui/workspace/pdfPageView.js';

function mkNode(tag, attrs = {}) {
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    dataset: {},
    style: {},
    childNodes: [],
    parentNode: null,
    className: '',
    classList: { contains: () => false },
    setAttribute(k, v) {
      if (k === 'data-rs') this.dataset.rs = String(v);
      else this[k] = v;
    },
    append(...kids) {
      for (const k of kids) {
        if (k == null) continue;
        k.parentNode = this;
        this.childNodes.push(k);
      }
    },
    contains(n) {
      if (n === this) return true;
      return this.childNodes.some((c) => c === n || (c.contains && c.contains(n)));
    },
    get textContent() { return this.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join(''); },
    set textContent(v) {
      this.childNodes = [];
      if (v) this.append(mkText(String(v)));
    },
  };
  if (attrs && attrs['data-rs']) node.dataset.rs = attrs['data-rs'];
  return node;
}

function mkText(data) {
  return { nodeType: 3, data: String(data), parentNode: null };
}

test('fix59.1: inserted/story text uses insFont fallback instead of random page PDF font', async () => {
  const weirdPdfFont = {
    id: '1025 0 R',
    baseFont: 'DAAAAA+Gluten-Regular',
    style: { family: 'Gluten', weight: 400, italic: false, serif: false, mono: false, clean: 'Gluten-Regular' },
    fromUni: new Map(Array.from('lesson').map((c, i) => [c, 100 + i])),
    widthOf: () => 560,
    bytesPerCode: 2,
  };
  const pageGlyph = {
    idx: 0, space: false, uni: 'l',
    b: { x0: 10, y0: 10, x1: 16, y1: 22 },
    g: { font: weirdPdfFont, size: 12, hsize: 12, w0: 0.56, trm: [12, 0, 0, 12, 0, 0], fill: { op: 'rg', args: [0, 0, 0] }, gsName: null },
  };
  const an = { Minv: [1, 0, 0, -1, 0, 842], seg: { glyphs: [pageGlyph], textAtoms: [] }, atoms: { gfx: [] } };
  const avail = { canDraw: (font, ch) => (font === weirdPdfFont && font.fromUni.has(ch) ? font.fromUni.get(ch) : -1) };

  const ins = { type: 'text', paras: [{ text: 'your favourite lesson?' }], size: 12, font: 'Carlito-Regular.ttf', color: [0, 0, 0], align: 'center' };
  const stageObj = insToStageObj('o1', ins, { x: 40, y: 80, w: 160, h: 40 });
  assert.equal(stageObj.insFont, 'Carlito-Regular.ttf');

  const model = openAllModels(an, stageObj)[0];
  assert.equal(model.refGlyph.g.font, null, 'inserted text model must not hijack an arbitrary PDF font from the page');
  assert.equal(model.insFont, 'Carlito-Regular.ttf');

  // Even if the middle word "lesson" loses its per-char style (s = null), it must still render in Carlito-Regular
  const paras = [{
    text: 'your favourite lesson???',
    align: 'center',
    st: [
      { a: 0, b: 15, s: { z: 12, c: '#000000', f: 'lib:Carlito' } },
      { a: 21, b: 24, s: { z: 12, c: '#000000', f: 'lib:Carlito' } },
    ],
  }];
  const res = await applyTextEdit({ an, part: stageObj, model, paras, avail });
  assert.ok(res.edit.runs.length >= 1);
  for (const r of res.edit.runs) {
    assert.equal(r.font, 'fb:Carlito-Regular.ttf', `expected Carlito-Regular.ttf for "${r.text}", got ${r.font}`);
    assert.ok(r.m[0] > 0 && r.m[3] > 0, `expected upright PDF text matrix (+sz, +sz), got [${r.m.join(', ')}]`);
  }

  // Modular addedText WITHOUT insFont still inherits the page's refGlyph as designed
  const modAdded = {
    id: 'm1', kind: 'obj', obj: 'text', addedText: true, refGlyphIdx: -1, fontSize: 12, baseW: 160,
    src: { x: 40, y: 80, w: 160, h: 24 }, full: { x: 40, y: 80, w: 160, h: 24 }, keep: [], keepG: [], dw: 160, dh: 24,
  };
  const modModel = openAllModels(an, modAdded)[0];
  assert.equal(modModel.refGlyph.g.font, weirdPdfFont);

  // pickUniformClearStyle on an insFont story editor must not jump to an embedded PDF orig font
  const clearPick = pickUniformClearStyle(
    [{ model, baseSize: 12, _paraBs: [12] }],
    { orig: [{ id: 'orig:1025 0 R', name: 'Gluten Regular', family: 'ComicRelief' }], lib: [{ id: 'lib:Carlito', family: 'Carlito' }] },
  );
  assert.ok(!String(clearPick.font || '').startsWith('orig:'), `expected library font, got ${clearPick.font}`);
});

test('fix59.2: richText captureEditStyle + applyTypedStyle preserves span style across bare-text insertions', () => {
  const prevDoc = globalThis.document;
  globalThis.Node = class {};
  globalThis.document = {
    createElement: (tag) => mkNode(tag),
    createTextNode: (txt) => mkText(txt),
  };
  try {
    const para = mkNode('div');
    const stJson = JSON.stringify({ z: 12, c: '#000000', f: 'lib:Carlito' });
    const sp1 = mkNode('span', { 'data-rs': stJson });
    sp1.append(mkText('your favourite '));
    const sp2 = mkNode('span', { 'data-rs': stJson });
    sp2.append(mkText('?'));
    para.append(sp1, sp2);

    // Caret at element boundary between sp1 and sp2 (e.g. after deleting across a .te-lb span)
    const cap = captureEditStyle(para, { collapsed: true, startContainer: para, startOffset: 1, endContainer: para, endOffset: 1 });
    assert.ok(cap && cap.style && cap.style.f === 'lib:Carlito');
    assert.equal(cap.at, 15);
    para._typedStyle = cap;

    // Simulate Chromium inserting a bare text node "lesson" directly under para
    const bare = mkText('lesson');
    bare.parentNode = para;
    para.childNodes.splice(1, 0, bare);

    const off = applyTypedStyle(para, { rangeCount: 1, anchorNode: bare, anchorOffset: 6 });
    assert.equal(off, 21);
    const chs = readPara(para);
    assert.equal(chs.map((c) => c.ch).join(''), 'your favourite lesson?');
    assert.ok(chs.every((c) => c.s && c.s.f === 'lib:Carlito'), 'newly typed word must inherit surrounding span font/style');

    // Intentionally unstyled bare text node must NOT capture any style
    const plainPara = mkNode('div');
    const plainTxt = mkText('hello world');
    plainPara.append(plainTxt);
    const plainCap = captureEditStyle(plainPara, { collapsed: true, startContainer: plainTxt, startOffset: 5, endContainer: plainTxt, endOffset: 5 });
    assert.equal(plainCap, null);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('fix59.3: scanFillBar validates hex, syncs input value to hole fill, and binds both input+change', () => {
  assert.deepEqual(parseHexRgb('#3a7bd5'), [58, 123, 213]);
  assert.deepEqual(parseHexRgb(' #FFFFFF '), [255, 255, 255]);
  assert.equal(parseHexRgb('#fff'), null);
  assert.equal(parseHexRgb('invalid'), null);
  assert.equal(parseHexRgb(null), null);

  const src = fs.readFileSync(new URL('../src/ui/workspace/scanFillBar.js', import.meta.url), 'utf8');
  assert.match(src, /oninput:\s*onCustomPick/, 'custom color input must bind oninput');
  assert.match(src, /onchange:\s*onCustomPick/, 'custom color input must also bind onchange for Chromium eyedropper');
  assert.match(src, /customInp\.value\s*=\s*toHex\(cur\)/, 'custom color input must stay synced to current hole fill so picking a surrounding color always fires');
  assert.doesNotMatch(src, /sfb-eyedropper/, 'bar stays minimal without a redundant separate eyedropper button');
});

test('fix59.4: shouldDropBlankCanvas never drops opaque Paint cutouts or colored cards across zoom levels', () => {
  const fillRgba = (n, r, g, b, a = 255) => {
    const px = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < px.length; i += 4) { px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; }
    return px;
  };
  const yellow = fillRgba(100, 248, 246, 181, 255);
  const white = fillRgba(100, 255, 255, 255, 255);
  const emptyTrans = fillRgba(100, 0, 0, 0, 0);

  // Paint Mode opaque cutout (yellow OR white): NEVER dropped at any zoom
  assert.equal(shouldDropBlankCanvas(yellow, 10, 10, { transparent: false, opaque: true, bgRgb: [255, 255, 255] }), false);
  assert.equal(shouldDropBlankCanvas(white, 10, 10, { transparent: false, opaque: true, bgRgb: [255, 255, 255] }), false);

  // Colored solid card on a white page: NEVER dropped even when uniform
  assert.equal(shouldDropBlankCanvas(yellow, 10, 10, { transparent: false, opaque: false, bgRgb: [255, 255, 255] }), false);

  // Plain white-on-white non-cutout canvas & fully transparent canvas: safely dropped
  assert.equal(shouldDropBlankCanvas(white, 10, 10, { transparent: false, opaque: false, bgRgb: [255, 255, 255] }), true);
  assert.equal(shouldDropBlankCanvas(emptyTrans, 10, 10, { transparent: true, opaque: false, bgRgb: [255, 255, 255] }), true);

  // Transparent canvas with visible ink pixel: NEVER dropped
  const transWithInk = fillRgba(100, 0, 0, 0, 0);
  transWithInk[20] = 20; transWithInk[21] = 20; transWithInk[22] = 20; transWithInk[23] = 200;
  assert.equal(shouldDropBlankCanvas(transWithInk, 10, 10, { transparent: true, opaque: false, bgRgb: [255, 255, 255] }), false);
});
