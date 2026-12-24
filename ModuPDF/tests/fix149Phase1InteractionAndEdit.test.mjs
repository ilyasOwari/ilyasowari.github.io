// fix149 (Phase 1): Interaction, selection, text-editing & layout fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { metricStyleSig, styleSig } from '../src/engines/text/richStyle.js';
import { forcedBreaks, perCharSigs } from '../src/engines/text/applyEditBreaks.js';
import { computeActiveBreaks } from '../src/ui/modals/lineBreaks.js';
import { fitBack } from '../src/model/photoOps.js';
import { readingOrderBands, mergeCellsIntoOneCell } from '../src/ui/modals/ae/aeAdjacentMerge.js';
import { topBlockAt, blockHasPartAt } from '../src/model/blockOps.js';
import { setBlocksBgLocked, bgLockGroupIds, unlockAllBackgrounds } from '../src/model/bgLock.js';
import { layoutText } from '../src/engines/text/layout.js';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { segmentPage } from '../src/engines/segmentation/segment.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix149.1 (1.jpg): changing line spacing (ls) or color preserves all forced line breaks', () => {
  assert.equal(metricStyleSig({ ls: 4 }), metricStyleSig({}));
  assert.equal(metricStyleSig({ c: '#ff0000', u: 1 }), metricStyleSig({}));
  assert.notEqual(metricStyleSig({ z: 16 }), metricStyleSig({ z: 12 }));
  assert.notEqual(styleSig({ ls: 4 }), styleSig({}));

  const text = 'We use the present simple to talk about\ndaily routines and habits.';
  const plain = 'We use the present simple to talk about daily routines and habits.';
  const model = {
    text: plain,
    origText: plain,
    lineEndAt: [39],
    initStSigs: ['[]'],
  };
  const withLs = [{ text: plain, marker: false, st: [{ a: 0, b: plain.length, s: { ls: 5 } }] }];
  const fb = forcedBreaks(model, withLs, plain.length);
  assert.ok(fb.has('0:39'), 'forcedBreaks must keep original line break when only ls changed');

  const live = computeActiveBreaks([plain], [39], ['[]'], withLs);
  assert.ok(live[0].has(39), 'live editor computeActiveBreaks must keep line break when only ls changed');

  // Changing font size (z) at char 10 still drops breaks after char 10
  const withSize = [{ text: plain, marker: false, st: [{ a: 10, b: 20, s: { z: 18 } }] }];
  const fbSize = forcedBreaks(model, withSize, 10);
  assert.equal(fbSize.has('0:39'), false, 'size change before break must allow reflow');
  assert.notEqual(perCharSigs([{ a: 0, b: 5, s: { z: 18 } }], 5)[0], perCharSigs([], 5)[0]);
  void text;
});

test('fix149.2 (2.jpg top): left-aligned block expanding right stays anchored instead of jumping left', () => {
  const page = { w: 595, h: 842, blocks: [] };
  const b = { id: 'b1', x: 34, y: 80, s: 1, bw: 300, bh: 32, parts: [] };
  page.blocks.push(b);
  const before = { x: 34, y: 80, w: 220, h: 32 };
  fitBack(page, b, before);
  assert.equal(b.x, 34, 'block with ample right space must keep its original left x');

  // When hitting right margin, shift left only by the overflow amount
  const bRight = { id: 'b2', x: 400, y: 150, s: 1, bw: 240, bh: 24, parts: [] };
  page.blocks.push(bRight);
  fitBack(page, bRight, { x: 400, y: 150, w: 120, h: 24 });
  assert.ok(bRight.x > 300 && bRight.x + bRight.bw <= page.w - 40, `right-overflowing block shifts minimally (got x=${bRight.x})`);

  // Truly page-centered heading stays centered when growing
  const bCenter = { id: 'b3', x: 200, y: 220, s: 1, bw: 255, bh: 28, parts: [] };
  page.blocks.push(bCenter);
  fitBack(page, bCenter, { x: 200, y: 220, w: 195, h: 28 }); // origCx = 297.5 = page.w / 2
  assert.ok(Math.abs((bCenter.x + bCenter.bw / 2) - 297.5) < 1, 'page-centered block stays centered');
});

test('fix149.3 (7.jpg): stacked cells in same column stay on separate lines in Tek hücre yap', () => {
  const stacked = [
    { id: 'c1', x: 40, y: 100, w: 180, h: 16, paras: [{ text: 'Mark: Hello!', marker: false }] },
    { id: 'c2', x: 40, y: 112, w: 180, h: 16, paras: [{ text: 'Jane: Hi Mark!', marker: false }] },
    { id: 'c3', x: 40, y: 124, w: 180, h: 16, paras: [{ text: 'Kevin: Good morning.', marker: false }] },
  ];
  const bands = readingOrderBands(stacked);
  assert.equal(bands.length, 3, 'stacked column cells must form 3 distinct row bands');
  const merged = mergeCellsIntoOneCell(stacked);
  assert.equal(merged.paras.length, 3, 'merged paras must keep all 3 dialogue lines separate');
  assert.equal(merged.paras[0].text, 'Mark: Hello!');
  assert.equal(merged.paras[1].text, 'Jane: Hi Mark!');
  assert.equal(merged.paras[2].text, 'Kevin: Good morning.');
});

test('fix149.4 (4.jpg): thin 3pt line blocks are clickable within ±5pt slop while normal blocks win exact hits', () => {
  const lineBlk = { id: 'line', x: 33, y: 742, s: 1, bw: 530, bh: 3, parts: [{ dx: 0, dy: 0, dw: 530, dh: 3, sc: 1 }] };
  const normalBlk = { id: 'norm', x: 33, y: 710, s: 1, bw: 200, bh: 28, parts: [{ dx: 0, dy: 0, dw: 200, dh: 28, sc: 1 }] };
  // Clicking 3pt below the 3pt line hits it
  const hit1 = topBlockAt([normalBlk, lineBlk], { x: 300, y: 748 });
  assert.equal(hit1?.id, 'line', 'thin line block hit within 5pt slop');
  assert.equal(blockHasPartAt(lineBlk, { x: 300, y: 748 }), true);
  // Clicking inside normal block hits normal block, not thin line 4pt away
  const hit2 = topBlockAt([normalBlk, lineBlk], { x: 100, y: 737 });
  assert.equal(hit2?.id, 'norm', 'exact hit on normal block beats thin-block slop');
  // Clicking far away hits nothing
  const hit3 = topBlockAt([normalBlk, lineBlk], { x: 300, y: 760 });
  assert.equal(hit3, null);
});

test('fix149.5 (3.jpg): multi-block bgLock shares one bgLockGroup and unlocks together', () => {
  const page = {
    id: 'p1',
    blocks: [
      { id: 'b1', x: 10, y: 10, s: 1, bw: 50, bh: 20, parts: [] },
      { id: 'b2', x: 70, y: 10, s: 1, bw: 50, bh: 20, parts: [] },
      { id: 'b3', x: 10, y: 40, s: 1, bw: 50, bh: 20, parts: [] },
    ],
  };
  assert.equal(setBlocksBgLocked(page, ['b1', 'b2'], true), 2);
  assert.ok(page.blocks[0].bgLockGroup, 'multi-lock stamps shared bgLockGroup');
  assert.equal(page.blocks[0].bgLockGroup, page.blocks[1].bgLockGroup);
  assert.deepEqual(bgLockGroupIds(page, page.blocks[0]), ['b1', 'b2']);
  assert.deepEqual(bgLockGroupIds(page, page.blocks[1]), ['b1', 'b2']);

  // Single block lock has no bgLockGroup
  assert.equal(setBlocksBgLocked(page, ['b3'], true), 1);
  assert.equal(page.blocks[2].bgLockGroup, undefined);
  assert.deepEqual(bgLockGroupIds(page, page.blocks[2]), ['b3']);

  // Unlock clears both bgLocked and bgLockGroup
  assert.equal(unlockAllBackgrounds({ pages: [page] }), 3);
  assert.equal(page.blocks[0].bgLocked, undefined);
  assert.equal(page.blocks[0].bgLockGroup, undefined);
});

test('fix149.6 (DİĞER #3): justify does not stretch leading Tab spaces before first word', () => {
  const mkG = (w0 = 500) => ({ g: { font: { widthOf: () => w0, isType3: false }, hsize: 10, size: 10 } });
  const text = '      Hello world foo bar baz qux quux';
  const chars = Array.from(text).map((ch) => ({
    ch,
    g: mkG(ch === ' ' ? 300 : 600),
    draw: { kind: 'orig', code: ch.charCodeAt(0) },
    st: null,
  }));
  const model = {
    area: { left: 0, right: 120, top: 0, bottom: 80, firstBaseline: 12, lastBaseline: 40, step: 14, paraGap: 0 },
    indent: 0,
    align: 'justify',
    lines: [],
    refGlyph: mkG(500),
  };
  const res = layoutText(model, [{ chars, marker: false, align: 'justify' }], 1);
  assert.ok(res.lines.length >= 2, 'text should wrap to 2+ lines so line 0 is justified');
  const line0 = res.lines[0];
  // First 6 spaces must keep their base width (3.0 pt each), NOT stretched!
  for (let i = 0; i < 6; i++) {
    assert.ok(Math.abs(line0.items[i].w - 3) < 0.05, `leading space #${i} must not stretch (got ${line0.items[i].w})`);
  }
  // Inter-word space after "Hello" MUST stretch > 3.0 pt
  const midSpace = line0.items.find((c, idx) => idx > 6 && c.ch === ' ');
  assert.ok(midSpace && midSpace.w > 3.5, `inter-word space should stretch in justify (got ${midSpace?.w})`);
});

test('fix149.7 (2.jpg bottom, #5, #11): textOnlyMode works on PC & Mobile, never blocks Paint cutouts, and A/B badges stay editable', async () => {
  const mobCss = read('../src/styles/mobile.css');
  assert.ok(mobCss.includes('body.text-only-mode .block:not(.is-text-block):not(.scan-cutout)'), 'text-only-mode CSS applies on PC & Mobile and excludes scan-cutout');
  const mainSrc = read('../src/main.js') + read('../src/app/appMisc.js');
  assert.ok(mainSrc.includes('isTextOnlyActive()') && mainSrc.includes('setTextOnlyMode(') && mainSrc.includes('syncTextOnlyBanner()'), 'App exposes isTextOnlyActive, setTextOnlyMode, and syncTextOnlyBanner');
  const intSrc = read('../src/ui/workspace/interactions.js');
  assert.ok(intSrc.includes('!b._scanCutout') && intSrc.includes('inMultiBounds'), 'interactions exempt _scanCutout and preserve multi-selection on gap right-click');

  const pdfPath = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
  if (fs.existsSync(pdfPath)) {
    const file = fs.readdirSync(pdfPath).find((f) => /6th.*Theme.*2/i.test(f));
    if (file) {
      const bytes = fs.readFileSync(`${pdfPath}/${file}`);
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const fc = new FontCache(doc.context);
      const res = analyzePage(doc, 11, fc);
      const seg = segmentPage(res.interp, res.geo);
      const badgeA = seg.blocks.find((b) => Math.abs(b.x - 33) < 4 && Math.abs(b.y - 393) < 4);
      const badgeB = seg.blocks.find((b) => Math.abs(b.x - 33) < 4 && Math.abs(b.y - 654) < 4);
      assert.ok(badgeA && badgeA.parts.some((p) => p.editable), '6th Grade p.12 green circle "A" must be editable');
      assert.ok(badgeB && badgeB.parts.some((p) => p.editable), '6th Grade p.12 green circle "B" must be editable');
    }
  }
});

test('fix149.8 (#1, #3, #6, #8, #10): sidebar sync, Tab key, Satır başı keepSelection, resetBaseline, and i18n label', () => {
  assert.equal(tr.sbAddPage, 'Sayfa/Belge Ekle');
  assert.equal(en.sbAddPage, 'Add Page/Doc');
  assert.ok(read('../src/ui/sidebar/sidebar.js').includes("scrollIntoView({ block: 'center' })"));
  assert.ok(read('../src/ui/modals/sectionEditor.js').includes("e.key === 'Tab'") && read('../src/ui/modals/sectionEditor.js').includes("insertPasted('      ')"));
  assert.ok(read('../src/ui/modals/sectionEditorOps.js').includes('splitAtCaret({ keepSelection = false } = {})'));
  assert.ok(read('../src/ui/modals/ae/aeToolbar.js').includes('splitAtCaret({ keepSelection: true })'));
  assert.ok(read('../src/ui/modals/areaEditorSync.js').includes('resetBaseline'));
});
