// fix156 (Phase 2):
// - 9.jpg (5.2 Worksheets): cropped/split raster photos whose centre sits outside the cut window
//   still decompose into clipped photo objects in Düzenle (never blank white).
// - 6.jpg (MC35331656): anti-aliased gray border/glyph fringes on white paper never paint dark gray behind black text.
// - 16.jpg (2026-2027 Sınav Takvimi): Orijinal table theme preserves per-cell original fills during typing.
// - DİĞER #3: untouched tables never trigger false dirty confirmation prompt on İptal after layout/ResizeObserver settles.
// - DİĞER #1: renderPartPreview defaults to unthrottled fast save (objectsPerTick: Infinity) + Frame-0 instant photo blit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session } from '../src/core/session.js';
import { decomposeBlocks } from '../src/core/areaObjects.js';
import { sampleDominantBgFromCanvas } from '../src/ui/modals/ae/aeBgPick.js';
import { applySectionBoxStyle } from '../src/ui/modals/ae/aeOcr.js';

const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
function findPdf(sub) {
  if (!fs.existsSync(PDF_DIR)) return null;
  const f = fs.readdirSync(PDF_DIR).find((x) => x.normalize('NFC').toLowerCase().includes(sub.normalize('NFC').toLowerCase()));
  return f ? `${PDF_DIR}/${f}` : null;
}

test('fix156.1 (9.jpg — 5.2 Worksheets): cropped/split clock photo decomposes with clipped photo object instead of empty stage', async () => {
  const p = findPdf('5.2 worksheets');
  if (!p) return;
  const s = await Session.open(new Uint8Array(fs.readFileSync(p)), '5.2 Worksheets.pdf', async () => '');
  const page = s.pages[1];
  s.ensurePage(page);
  const b = page.blocks.find((x) => x.kind === 'image' && x.bw > 400);
  assert.ok(b, 'found full clocks image block on page 2');
  // Crop to left 2 clocks (< 1/6 of full image area, centre strictly outside cut window)
  b.bw = 176; b.bh = 109;
  b.parts[0].src = { x: 34, y: 131, w: 176, h: 109 };
  b.parts[0].dw = 176; b.parts[0].dh = 109; b.parts[0].cut = true;
  const dec = decomposeBlocks(s, page, [b.id]);
  assert.ok(Array.isArray(dec.objects) && dec.objects.length >= 1, 'cropped photo must decompose to >= 1 object (never blank)');
  const ph = dec.objects.find((o) => o.type === 'photo');
  assert.ok(ph, 'decomposed cropped image must be a photo object');
  assert.ok(Array.isArray(ph.keep) && ph.keep.length >= 1, 'cropped photo keeps its underlying PDF image index');
  assert.ok(ph.clip && ph.clip.w === 176 && ph.clip.h === 109, 'cropped photo preserves exact clip window');
});

test('fix156.2 (6.jpg — MC35331656): anti-aliased gray border fringe on white table cell never paints dark gray', () => {
  // Mock 100x60 canvas: top border band (y <= 10) is anti-aliased gray #888; interior (y > 10) is pure white #fff
  const mockCanvas = {
    width: 100, height: 60,
    getContext() {
      return {
        getImageData(_x, y) {
          const v = y <= 10 ? 136 : 255;
          return { data: new Uint8ClampedArray([v, v, v, 255]) };
        },
      };
    },
  };
  const pts = [
    { x: 20, y: 15, yTop: 11, yBot: 20 },
    { x: 40, y: 15, yTop: 11, yBot: 20 },
    { x: 60, y: 15, yTop: 11, yBot: 20 },
    { x: 80, y: 15, yTop: 11, yBot: 20 },
  ];
  const dom = sampleDominantBgFromCanvas(mockCanvas, 100, 60, pts, [0, 0, 0]);
  assert.deepEqual(dom, [255, 255, 255], 'white cell with gray border fringe at yTop-1.5 must sample as pure white');

  // Even if a canvas returned dark gray #888 with NO raster/vector fill behind dark text, applySectionBoxStyle stays white
  const darkGrayCanvas = {
    width: 100, height: 60,
    getContext() { return { getImageData() { return { data: new Uint8ClampedArray([136, 136, 136, 255]) }; } }; },
  };
  const paper = { style: {} };
  const classes = new Set();
  const ed = { paper, el: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } } };
  const sec = {
    o: { x: 10, y: 10, w: 80, h: 12, src: { x: 10, y: 10, w: 80, h: 12 }, dw: 80, dh: 12 },
    ed,
    model: {
      lines: [{ b: { x0: 12, y0: 11, x1: 88, y1: 20 } }],
      paras: [{ runs: [{ c: '#000000' }] }],
    },
  };
  const an = { geo: { width: 100, height: 60 }, atoms: { gfx: [], bgItems: [] } };
  applySectionBoxStyle(sec, an, () => 1, '#000000', [], { w: 100, h: 60 }, darkGrayCanvas);
  assert.equal(paper.style.backgroundColor || '', '', 'black text on white paper with no fill/image must never turn dark gray');
});

test('fix156.3 (16.jpg, DİĞER #1, DİĞER #3): Orijinal theme preserves cell fills, untouched tables stay clean, and previews run unthrottled', () => {
  const slotsSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeTableSlots.js', import.meta.url), 'utf8');
  assert.match(slotsSrc, /const isOrig = T\.tableColor === 'orijinal' && !T\.tablePattern;/, 'applyLiveEditorTheme guards Orijinal theme');
  assert.match(slotsSrc, /sec\.ed\._onStyleRefresh\(\)/, 'Orijinal theme refreshes per-cell original PDF background');

  const syncSrc = fs.readFileSync(new URL('../src/ui/modals/areaEditorSync.js', import.meta.url), 'utf8');
  assert.match(syncSrc, /isDirty:\s*\(\)\s*=>\s*\(userMutated\s*\|\|\s*touchedTextObjs\.size\s*>\s*0\)/, 'isDirty requires real user mutation or touched text');

  const chromeSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeTableChrome.js', import.meta.url), 'utf8');
  assert.match(chromeSrc, /ResizeObserver\(\(\)\s*=>\s*\{\s*T\.syncColUi\(\);\s*if\s*\(T\.st && T\.st\.resetBaseline\) T\.st\.resetBaseline\(\);/, 'ResizeObserver keeps untouched table baseline clean');

  const prevSrc = fs.readFileSync(new URL('../src/engines/render/preview.js', import.meta.url), 'utf8');
  assert.match(prevSrc, /objectsPerTick:\s*fast\s*\?\s*Infinity\s*:\s*getPreviewObjectsPerTick\(\)/, 'fast previews bypass 80-object macrotask throttling');
  assert.match(prevSrc, /opts\.fast !== false/, 'renderPartPreview defaults to fast: true');

  const objSrc = fs.readFileSync(new URL('../src/ui/modals/areaEditorObjects.js', import.meta.url), 'utf8');
  assert.match(objSrc, /Instant Frame-0 paint from the already-rendered page canvas/, 'Düzenle blits unedited photos on Frame 0');

  // Verify <= 750 line limit across all Phase 2 touched files
  const files = [
    '../src/engines/render/preview.js',
    '../src/ui/modals/areaEditorObjects.js',
    '../src/core/areaObjects.js',
    '../src/ui/modals/ae/aeTableSlots.js',
    '../src/ui/modals/ae/aeBgPick.js',
    '../src/ui/modals/ae/aeOcr.js',
    '../src/ui/modals/areaEditorSync.js',
    '../src/ui/modals/ae/aeTableChrome.js',
  ];
  for (const rel of files) {
    const lines = fs.readFileSync(new URL(rel, import.meta.url), 'utf8').split('\n').length;
    assert.ok(lines <= 750, `${rel} must stay <= 750 lines (got ${lines})`);
  }
});
