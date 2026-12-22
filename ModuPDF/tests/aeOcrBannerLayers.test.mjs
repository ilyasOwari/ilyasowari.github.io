import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCleanOcrWord, filterIsolatedIconNoise, wordLayerBg, groupWords, wordErasePatch,
} from '../src/engines/ocr/ocrRegion.js';
import { fuseWords } from '../src/engines/ocr/ocrFusion.js';

function makeImg(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function buildBannerFixture() {
  // Synthetic banner matching "Ready [refresh icon] to Revise   Revision"
  // Blue Ready pill: x 10..115, y 42..96 (rgb 10,62,155) with 3px black+white border
  // Red circular refresh icon dipping at x 110..154, y 8..58 (white disk + black ring + red arrows)
  // Red to Revise pill: x 122..295, y 48..102 (rgb 242,43,49) with 3px black+white border
  // Right blue Revision bar: x 298..440, y 68..96 (rgb 8,52,168)
  const READY = { x0: 20, y0: 54, x1: 104, y1: 86 };
  // Circular dark-outlined refresh ring dipping slightly down to y=64 (inside TO's halo [63..91])
  const TO = { x0: 132, y0: 66, x1: 164, y1: 88 };
  const REVISE = { x0: 174, y0: 56, x1: 282, y1: 88 };
  const REV = { x0: 350, y0: 74, x1: 422, y1: 90 };

  const inRect = (x, y, r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
  // Dense bold vertical letter bars (>55% white ink coverage inside word boxes)
  const inBoldGlyphs = (x, y, r) => inRect(x, y, r) && (((x - r.x0) % 10) < 6);

  const img = makeImg(450, 115, (x, y) => {
    // Circular refresh icon dipping above "to" down to y=64
    const dx = x - 144, dy = y - 40, d2 = dx * dx + dy * dy;
    if (d2 <= 25 * 25) {
      if (d2 >= 21 * 21) return [20, 20, 20];
      if (d2 <= 16 * 16 && d2 >= 9 * 9) return [242, 43, 49];
      return [255, 255, 255];
    }
    // Blue Ready pill
    if (x >= 10 && x < 115 && y >= 42 && y < 96) {
      if (x < 13 || x >= 112 || y < 45 || y >= 93) return [18, 18, 18];
      if (inBoldGlyphs(x, y, READY)) return [255, 255, 255];
      return [10, 62, 155];
    }
    // Red to Revise pill
    if (x >= 122 && x < 295 && y >= 48 && y < 102) {
      if (x < 125 || x >= 292 || y < 51 || y >= 99) return [18, 18, 18];
      if (inBoldGlyphs(x, y, TO) || inBoldGlyphs(x, y, REVISE)) return [255, 255, 255];
      return [242, 43, 49];
    }
    // Right blue Revision banner
    if (x >= 298 && x < 440 && y >= 68 && y < 96) {
      if (inBoldGlyphs(x, y, REV)) return [255, 255, 255];
      return [8, 52, 168];
    }
    return [255, 255, 255];
  });
  return { img, READY, TO, REVISE, REV };
}

test('Düzenle OCR: drops p=/p- icon noise, separates color layers, merges case-mixed words on same layer, and keeps non-text pixels untouched', () => {
  assert.equal(isCleanOcrWord({ text: 'p=' }), false);
  assert.equal(isCleanOcrWord({ text: 'p-' }), false);
  assert.equal(isCleanOcrWord({ text: 'to' }), true);
  assert.equal(isCleanOcrWord({ text: '1.' }), true);

  const filtered = filterIsolatedIconNoise([
    { text: 'p=', confidence: 70, bbox: { x0: 120, y0: 28, x1: 148, y1: 52 } },
    { text: 'Ready', confidence: 86, bbox: { x0: 20, y0: 54, x1: 104, y1: 86 } },
    { text: 'to', confidence: 84, bbox: { x0: 132, y0: 66, x1: 164, y1: 88 } },
    { text: 'Revise', confidence: 87, bbox: { x0: 174, y0: 56, x1: 282, y1: 88 } },
    { text: 'Revision', confidence: 85, bbox: { x0: 350, y0: 74, x1: 422, y1: 90 } },
  ]);
  assert.deepEqual(filtered.map((w) => w.text), ['Ready', 'to', 'Revise', 'Revision']);

  const { img, READY, TO, REVISE, REV } = buildBannerFixture();
  const bgReady = wordLayerBg(img, READY);
  const bgTo = wordLayerBg(img, TO);
  const bgRevise = wordLayerBg(img, REVISE);
  const bgRev = wordLayerBg(img, REV);
  // Even with >55% white bold glyph coverage, layer bg detects blue/red, NEVER white ink or black border
  assert.ok(bgReady[2] > 130 && bgReady[0] < 30, `expected blue Ready bg, got ${JSON.stringify(bgReady)}`);
  assert.ok(bgTo[0] > 210 && bgTo[2] < 70, `expected red to bg, got ${JSON.stringify(bgTo)}`);
  assert.ok(bgRevise[0] > 210 && bgRevise[2] < 70, `expected red Revise bg, got ${JSON.stringify(bgRevise)}`);
  assert.ok(bgRev[2] > 140 && bgRev[0] < 30, `expected blue Revision bg, got ${JSON.stringify(bgRev)}`);

  // Separate color layers stay separate; same-color lowercase "to" + uppercase "Revise" merge
  const groups = groupWords(filtered, (w) => wordLayerBg(img, w.bbox), img);
  assert.deepEqual(groups.map((g) => g.text), ['Ready', 'to Revise', 'Revision']);

  // Non-destructive patch check around "to" and adjacent refresh icon
  const { patch, ink } = wordErasePatch(img, TO, 20, bgTo);
  assert.ok(ink[0] > 230 && ink[1] > 230 && ink[2] > 230, 'detected white ink on red pill');
  // Every white glyph pixel inside TO must be painted completely opaque with red bg
  for (let y = TO.y0; y < TO.y1; y++) {
    for (let x = TO.x0; x < TO.x1; x++) {
      if ((x - TO.x0) % 10 < 6) {
        const idx = ((y - patch.y) * patch.w + (x - patch.x)) * 4;
        assert.equal(patch.data[idx + 3], 255, `glyph pixel (${x},${y}) must be covered`);
        assert.ok(patch.data[idx] > 210 && patch.data[idx + 2] < 70, 'glyph covered with red pill fill');
      }
    }
  }
  // Every pixel on the refresh icon ring / border touching the halo row (y=64) MUST stay alpha = 0 (untouched!)
  const iconDipY = 64;
  assert.ok(iconDipY >= patch.y && iconDipY < patch.y + patch.h);
  for (let x = 140; x <= 148; x++) {
    const idx = ((iconDipY - patch.y) * patch.w + (x - patch.x)) * 4;
    assert.equal(patch.data[idx + 3], 0, `icon/border pixel at (${x},${iconDipY}) must remain untouched`);
  }
});

test('fuseWords with requireDict=false retains confident Paddle-only words on banners', () => {
  const padd = [
    { text: 'Ready', confidence: 85, bbox: { x0: 20, y0: 54, x1: 104, y1: 86 } },
    { text: 'to', confidence: 81, bbox: { x0: 132, y0: 66, x1: 164, y1: 88 } },
    { text: 'Revise', confidence: 86, bbox: { x0: 174, y0: 56, x1: 282, y1: 88 } },
  ];
  const kept = fuseWords([], padd, null, { paddleOnlyMin: 78, requireDict: false });
  assert.deepEqual(kept.map((w) => w.text), ['Ready', 'to', 'Revise']);
});
