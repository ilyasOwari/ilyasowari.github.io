import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { extractWatermarks } from '../src/engines/segmentation/watermarks.js';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { detectOrphanInkRects, hasVisibleInkInRect } from '../src/engines/segmentation/orphanInk.js';
import { punchScanOriginIfNeeded } from '../src/engines/image/scanRegionOps.js';

function makeLine(text, x0, y0, x1, y1, size = 10, rgb = [0, 0, 0]) {
  const glyphs = [...text].map((uni, i) => ({
    uni,
    space: /\s/.test(uni),
    bbox: { x0: x0 + i * 5, y0, x1: x0 + (i + 1) * 5, y1 },
    size,
    fillRgb: rgb,
  }));
  return {
    b: { x0, y0, x1, y1 },
    baseline: y1 - 2,
    size,
    rgb,
    text,
    glyphs,
  };
}

test('Faz 3.1: opaque diagram image with short labels (GUNES/DUNYA/AY) is NOT swallowed as watermark; translucent prose bg IS', () => {
  const geo = { width: 595, height: 842 };
  const opaqueDiagram = {
    kind: 'image',
    ca: 1,
    CA: 1,
    b: { x0: 60, y0: 200, x1: 260, y1: 340 },
    area: 200 * 140,
    item: { kind: 'image', sid: 's1', opIndex: 1 },
  };
  const labels = [
    makeLine('GUNES', 120, 210, 160, 222),
    makeLine('DUNYA', 165, 225, 205, 237),
    makeLine('AY_MODEL', 210, 255, 252, 267),
  ];
  const res1 = extractWatermarks(labels, [opaqueDiagram], geo);
  assert.equal(res1.wmBlocks.length, 0, 'opaque labeled diagram must stay selectable');
  assert.equal(res1.gfx.length, 1);

  const translucentBg = {
    kind: 'image',
    ca: 0.3,
    CA: 0.3,
    b: { x0: 80, y0: 220, x1: 420, y1: 420 },
    area: 340 * 200,
    item: { kind: 'image', sid: 's2', opIndex: 2 },
  };
  const prose = [
    makeLine('Bu paragraf yari saydam filigran uzerinde yer alan uzun bir soru metnidir.', 90, 260, 480, 274),
  ];
  const res2 = extractWatermarks(prose, [translucentBg], geo);
  assert.equal(res2.wmBlocks.length, 1, 'translucent image behind prose should still be extracted as watermark');
});

test('Faz 3.2: localized dense vector diagram stays modular; full-page dense vectors still trigger flatBg', () => {
  const baseAn = {
    geo: { width: 595, height: 842 },
    interp: {
      glyphs: Array.from({ length: 80 }, (_, i) => ({
        uni: 'a', Tr: 0, size: 11,
        bbox: { x0: 50 + (i % 30) * 8, y0: 80, x1: 57 + (i % 30) * 8, y1: 91 },
      })),
      failed: false,
    },
    atoms: {
      textAtoms: [makeLine('5. Hasan kalemleri kullanarak model olusturmustur.', 50, 80, 400, 95)],
      bgItems: [],
      gfx: [],
    },
    seg: { textAtoms: [makeLine('5. Hasan kalemleri kullanarak model olusturmustur.', 50, 80, 400, 95)], blocks: [] },
  };

  // 700 paths confined inside 200x130pt (< 42% of page) -> modular
  const localGfx = Array.from({ length: 700 }, (_, i) => ({
    kind: 'path',
    fill: true,
    stroke: false,
    ca: 1,
    b: { x0: 60 + (i % 20) * 8, y0: 200 + Math.floor(i / 20) * 3, x1: 88 + (i % 20) * 8, y1: 222 + Math.floor(i / 20) * 3 },
    area: 616,
    item: { nSub: 1 },
  }));
  const localRes = classifyPageTier({ ...baseAn, atoms: { ...baseAn.atoms, gfx: localGfx } });
  assert.equal(localRes.tier, 'modular', 'localized 700-path diagram must not force whole page into flatBg');

  // 700 paths spread across 500x750pt (>= 42% of page) -> flatBg
  const spreadGfx = Array.from({ length: 700 }, (_, i) => ({
    kind: 'path',
    fill: true,
    stroke: false,
    ca: 1,
    b: { x0: 40 + (i % 25) * 20, y0: 40 + Math.floor(i / 25) * 26, x1: 75 + (i % 25) * 20, y1: 62 + Math.floor(i / 25) * 26 },
    area: 770,
    item: { nSub: 1 },
  }));
  const spreadRes = classifyPageTier({ ...baseAn, atoms: { ...baseAn.atoms, gfx: spreadGfx } });
  assert.equal(spreadRes.tier, 'flatBg');
});

test('Faz 3.3: detectOrphanInkRects finds unsegmented illustration while ignoring covered blocks, outer frame & thin rules', () => {
  const W = 200, H = 280;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255; rgba[i + 3] = 255;
  }
  const paintRect = (x0, y0, w, h, r = 30, g = 40, b = 180) => {
    for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++) {
      for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = r; rgba[idx + 1] = g; rgba[idx + 2] = b; rgba[idx + 3] = 255;
      }
    }
  };

  // Covered text block
  paintRect(20, 20, 150, 25, 0, 0, 0);
  // Stripped outer frame perimeter (1px border)
  paintRect(14, 14, 172, 2, 80, 80, 80);
  paintRect(14, 264, 172, 2, 80, 80, 80);
  paintRect(14, 14, 2, 252, 80, 80, 80);
  paintRect(184, 14, 2, 252, 80, 80, 80);
  // Thin horizontal answer rule
  paintRect(24, 230, 145, 2, 90, 90, 90);
  // Uncovered orphan illustration at (45, 90, 85, 65)
  paintRect(45, 90, 85, 65, 210, 60, 40);

  const rects = detectOrphanInkRects(
    rgba, W, H, W, H,
    [{ x: 20, y: 20, w: 150, h: 25 }],
    [{ x: 14, y: 14, w: 172, h: 252 }],
    [255, 255, 255],
  );
  assert.equal(rects.length, 1, `expected 1 orphan rect, got ${JSON.stringify(rects)}`);
  assert.ok(rects[0].x <= 46 && rects[0].x + rects[0].w >= 129);
  assert.ok(rects[0].y <= 91 && rects[0].y + rects[0].h >= 154);

  // hasVisibleInkInRect sanity on mock canvas
  const mockCanvas = {
    width: W,
    height: H,
    getContext: () => ({
      getImageData: (px, py, pw, ph) => {
        const out = new Uint8ClampedArray(pw * ph * 4);
        for (let y = 0; y < ph; y++) {
          for (let x = 0; x < pw; x++) {
            const s = ((py + y) * W + (px + x)) * 4;
            const d = (y * pw + x) * 4;
            out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
          }
        }
        return { data: out };
      },
    }),
  };
  assert.equal(hasVisibleInkInRect(mockCanvas, W, H, { x: 45, y: 90, w: 85, h: 65 }), true);
  assert.equal(hasVisibleInkInRect(mockCanvas, W, H, { x: 140, y: 170, w: 40, h: 40 }), false);
});

test('Faz 3.4: punchScanOriginIfNeeded punches both page.erase and _ghostBg backdrop erase', () => {
  const ghostBlock = {
    id: 'bg1',
    kind: 'inserted',
    _ghostBg: true,
    _cleanBg: true,
    x: 0,
    y: 0,
    s: 1,
    bw: 595,
    bh: 842,
    parts: [],
    inserted: { type: 'image', imgId: 'im_bg' },
  };
  const cutout = {
    id: 'cut1',
    kind: 'inserted',
    x: 110,
    y: 210,
    s: 1,
    bw: 150,
    bh: 100,
    parts: [],
    _scanCutout: true,
    _scanOrigin: { x: 80, y: 180, w: 150, h: 100, unpunched: true },
    inserted: { type: 'image', imgId: 'im_cut' },
  };
  const page = { id: 'pg1', w: 595, h: 842, erase: [], blocks: [ghostBlock, cutout] };
  const punched = punchScanOriginIfNeeded(page, cutout, null, null);
  assert.equal(punched, true);
  assert.equal(cutout._scanOrigin, undefined);
  assert.equal(page.erase.length, 1);
  assert.equal(ghostBlock.erase.length, 1);
  assert.deepEqual(
    { x: ghostBlock.erase[0].x, y: ghostBlock.erase[0].y, w: ghostBlock.erase[0].w, h: ghostBlock.erase[0].h },
    { x: 80, y: 180, w: 150, h: 100 },
  );
});

test('Faz 3.5: radial /Shading painted with sh operator without clip produces bounded graphic item', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Soru metni', { x: 50, y: 740, size: 11, font });

  const fnDict = doc.context.obj({
    FunctionType: 2,
    Domain: [0, 1],
    C0: [1, 0.2, 0.2],
    C1: [0.2, 0.4, 1],
    N: 1,
  });
  const shDict = doc.context.obj({
    ShadingType: 3,
    ColorSpace: PDFName.of('DeviceRGB'),
    Coords: [150, 500, 5, 150, 500, 55],
    Function: fnDict,
    Extend: [true, true],
  });
  const shRef = doc.context.register(shDict);
  const res = page.node.Resources();
  res.set(PDFName.of('Shading'), doc.context.obj({ Sh1: shRef }));
  const shStream = doc.context.stream('q /Sh1 sh Q\n');
  const shStreamRef = doc.context.register(shStream);
  page.node.addContentStream(shStreamRef);

  const bytes = await doc.save({ useObjectStreams: false });
  const { doc: workDoc } = await loadPdfLib(bytes);
  const an = analyzePage(workDoc, 0, new FontCache(workDoc.context));
  const shadings = an.atoms.gfx.filter((g) => g.kind === 'shading');
  assert.ok(shadings.length >= 1, 'radial shading without clip must produce a bounded shading item');
  const sh = shadings[0];
  assert.ok(sh.b.x1 - sh.b.x0 >= 95 && sh.b.x1 - sh.b.x0 <= 120);
  assert.ok(sh.b.y1 - sh.b.y0 >= 95 && sh.b.y1 - sh.b.y0 <= 120);
});
