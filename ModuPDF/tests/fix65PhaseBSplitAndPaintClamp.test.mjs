import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { splitBoxArea } from '../src/model/splitOps.js';
import { snapBoxRectByWords, partitionPartWordsForBox, SPLIT_WORD_THRESHOLD } from '../src/core/boxSplitText.js';
import { clampRectAgainstCutouts } from '../src/engines/image/scanRegionOps.js';

function makeWordGlyphs(startIdx, word, x0, y0, charW = 8, h = 12) {
  const gs = [];
  for (let i = 0; i < word.length; i++) {
    gs.push({
      idx: startIdx + i,
      uni: word[i],
      space: false,
      b: { x0: x0 + i * charW, y0, x1: x0 + (i + 1) * charW, y1: y0 + h },
    });
  }
  return gs;
}

function makeMockSessionAndPage(linesSpec) {
  const glyphs = [];
  const textAtoms = [];
  let idx = 1;
  for (const line of linesSpec) {
    const lineGs = [];
    for (const w of line.words) {
      const wg = makeWordGlyphs(idx, w.text, w.x, line.y, w.cw || 8, line.h || 12);
      idx += wg.length;
      glyphs.push(...wg);
      lineGs.push(...wg);
    }
    textAtoms.push({
      baseline: line.y + (line.h || 12) - 2,
      left: Math.min(...lineGs.map((g) => g.b.x0)),
      b: {
        x0: Math.min(...lineGs.map((g) => g.b.x0)),
        y0: line.y,
        x1: Math.max(...lineGs.map((g) => g.b.x1)),
        y1: line.y + (line.h || 12),
      },
      glyphs: lineGs,
    });
  }
  const an = { seg: { glyphs, textAtoms }, atoms: { gfx: [] } };
  const session = { analysis: () => an };
  const allG = glyphs.map((g) => g.idx);
  const block = {
    id: 'b_main',
    kind: 'text',
    x: 40,
    y: 40,
    s: 1,
    bw: 220,
    bh: 100,
    parts: [{
      id: 'p_main',
      kind: 'obj',
      obj: 'text',
      src: { x: 40, y: 40, w: 220, h: 100 },
      full: { x: 40, y: 40, w: 220, h: 100 },
      dx: 0,
      dy: 0,
      dw: 220,
      dh: 100,
      sc: 1,
      keep: [],
      keepG: allG.slice(),
    }],
  };
  const page = { id: 'pg1', srcIndex: 0, w: 595, h: 842, blocks: [block], deleted: [], erase: [] };
  return { session, page, an, block, allG };
}

test('Seçerek Böl excludes <50% grazed word and includes >=50% covered word cleanly', () => {
  // Single line at y=60..72: "Hello" (x=50..90, w=40), "World" (x=105..145, w=40)
  const { session, page, an } = makeMockSessionAndPage([
    { y: 60, h: 12, words: [{ text: 'Hello', x: 50, cw: 8 }, { text: 'World', x: 105, cw: 8 }] },
  ]);
  const helloIds = an.seg.textAtoms[0].glyphs.slice(0, 5).map((g) => g.idx);
  const worldIds = an.seg.textAtoms[0].glyphs.slice(5).map((g) => g.idx);

  // Box covers 100% of "Hello" (50..90) and grazes only 30% of "World" (105..117 -> 12/40 = 30% < 50%)
  const res = splitBoxArea(page, { x: 45, y: 55, w: 72, h: 25, blockId: 'b_main', boxSeparate: true }, session);
  assert.equal(res.ok, true);
  const ext = page.blocks.find((b) => b.id === res.extractedId);
  assert.ok(ext);
  const extGlyphs = ext.parts.flatMap((p) => p.keepG || []);
  assert.deepEqual(extGlyphs.sort((a, b) => a - b), helloIds);

  // All remaining blocks combined must own "World" whole and ZERO of "Hello"
  const remGlyphs = page.blocks
    .filter((b) => b.id !== res.extractedId)
    .flatMap((b) => b.parts.flatMap((p) => p.keepG || []))
    .sort((a, b) => a - b);
  assert.deepEqual(remGlyphs, worldIds);
});

test('Seçerek Böl keeps whole words intact on staggered/indented lines without slicing letters', () => {
  // Staggered layout where straight right edge x=118 cuts:
  // Line 1 (y=50..62): "Alpha" x=50..90 (100% inside), "Beta" x=100..132 (18/32 = 56.25% >= 50% -> INSIDE!)
  // Line 2 (y=72..84): "Gamma" x=108..148 (10/40 = 25% < 50% -> OUTSIDE!)
  // Notice x=108..132 overlaps horizontally between Beta (inside) and Gamma (outside),
  // so no straight vertical line can separate them — Stage 2 per-glyph ownership MUST keep both whole!
  const { session, page, an, allG } = makeMockSessionAndPage([
    { y: 50, h: 12, words: [{ text: 'Alpha', x: 50, cw: 8 }, { text: 'Beta', x: 100, cw: 8 }] },
    { y: 72, h: 12, words: [{ text: 'Gamma', x: 108, cw: 8 }] },
  ]);
  const alphaBetaIds = an.seg.textAtoms[0].glyphs.map((g) => g.idx);
  const gammaIds = an.seg.textAtoms[1].glyphs.map((g) => g.idx);

  const res = splitBoxArea(page, { x: 45, y: 46, w: 73, h: 42, blockId: 'b_main', boxSeparate: true }, session);
  assert.equal(res.ok, true);
  const ext = page.blocks.find((b) => b.id === res.extractedId);
  assert.ok(ext);

  const extGlyphs = ext.parts.flatMap((p) => p.keepG || []).sort((a, b) => a - b);
  const remGlyphs = page.blocks
    .filter((b) => b.id !== res.extractedId)
    .flatMap((b) => b.parts.flatMap((p) => p.keepG || []))
    .sort((a, b) => a - b);

  // Beta (56%) stays whole in extracted; Gamma (25%) stays whole in remaining
  assert.deepEqual(extGlyphs, alphaBetaIds);
  assert.deepEqual(remGlyphs, gammaIds);
  // Disjoint & complete partition (zero dropped, zero duplicated)
  assert.deepEqual([...extGlyphs, ...remGlyphs].sort((a, b) => a - b), allG);
  // Extracted part src/dw expands enough to visually cover "Beta" (x1=132) without clipping its tail
  assert.ok(ext.parts[0].src.x + ext.parts[0].src.w >= 132);
});

test('snapBoxRectByWords and partitionPartWordsForBox enforce 0.5 threshold cleanly', () => {
  assert.equal(SPLIT_WORD_THRESHOLD, 0.5);
  const R = { x: 0, y: 0, w: 200, h: 100 };
  const words = [
    { glyphIds: [1, 2], pageBox: { x0: 10, y0: 20, x1: 50, y1: 32 } },
    { glyphIds: [3, 4], pageBox: { x0: 60, y0: 20, x1: 100, y1: 32 } },
  ];
  // 70% of word 1 (10..50 -> 22..50 is 28/40=70%) and 25% of word 2 (60..70 is 10/40=25%)
  const snapped = snapBoxRectByWords(R, { x: 22, y: 18, w: 48, h: 18 }, words);
  assert.ok(snapped.x <= 10, 'left edge expands to include 70%-covered word 1');
  assert.ok(snapped.x + snapped.w <= 60, 'right edge shrinks past 25%-grazed word 2');

  const partMock = { src: { x: 0, y: 0, w: 200, h: 100 }, dx: 0, dy: 0, dw: 200, dh: 100, sc: 1 };
  const anMock = { seg: { textAtoms: [] } };
  const emptyPart = partitionPartWordsForBox(anMock, { x: 0, y: 0, s: 1 }, partMock, snapped, []);
  assert.equal(emptyPart.length, 1);
});

test('clampRectAgainstCutouts stops Paint marquee cleanly at moved _scanCutout boundaries', () => {
  const page = {
    w: 595,
    h: 842,
    blocks: [
      { id: 'bg', x: 0, y: 0, s: 1, bw: 595, bh: 842, _safePatchEmbedded: true },
      { id: 'cut1', x: 200, y: 100, s: 1, bw: 100, bh: 80, _scanCutout: true },
      { id: 'transient', x: 50, y: 50, s: 1, bw: 40, bh: 40, _scanCutout: true, _scanOrigin: { unpunched: true } },
    ],
  };

  // 1. Horizontal drag from left (100, 140) across cut1 (200..300) -> stops at x=200
  const rRight = clampRectAgainstCutouts(page, { x: 100, y: 140 }, { x: 260, y: 170 });
  assert.equal(rRight.clamped, true);
  assert.equal(rRight.x, 100);
  assert.equal(rRight.x + rRight.w, 200);

  // 2. Horizontal drag from right (360, 140) leftward into cut1 -> stops at x=300
  const rLeft = clampRectAgainstCutouts(page, { x: 360, y: 140 }, { x: 250, y: 170 });
  assert.equal(rLeft.clamped, true);
  assert.equal(rLeft.x, 300);
  assert.equal(rLeft.w, 60);

  // 3. Vertical drag from above (240, 40) downward into cut1 (y=100..180) -> stops at y=100
  const rDown = clampRectAgainstCutouts(page, { x: 240, y: 40 }, { x: 280, y: 150 });
  assert.equal(rDown.clamped, true);
  assert.equal(rDown.y, 40);
  assert.equal(rDown.y + rDown.h, 100);

  // 4. Unpunched transient cutout does NOT block dragging
  const rClear = clampRectAgainstCutouts(page, { x: 20, y: 60 }, { x: 80, y: 80 });
  assert.equal(rClear.clamped, false);
  assert.equal(rClear.w, 60);

  // 5. composeRegion supports excludeCutouts and extractScanRegion passes it
  const compSrc = fs.readFileSync(new URL('../src/ui/workspace/compose.js', import.meta.url), 'utf8');
  assert.match(compSrc, /excludeCutouts\s*=\s*false/);
  const scanSrc = fs.readFileSync(new URL('../src/engines/image/scanRegionOps.js', import.meta.url), 'utf8');
  assert.match(scanSrc, /excludeCutouts:\s*true/);
});
