import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleTextPoints, adjustBoxBgForContrast, contrastRatio, sampleDominantBgFromCanvas,
} from '../src/ui/modals/ae/aeBgPick.js';

test('sampleTextPoints stays O(1) (<= 28 pts) for both short labels and long paragraphs', () => {
  const shortPts = sampleTextPoints([{ b: { x0: 10, y0: 10, x1: 120, y1: 24 } }], null, 28);
  assert.equal(shortPts.length, 6);
  const longLines = Array.from({ length: 40 }, (_, i) => ({ b: { x0: 10, y0: 10 + i * 16, x1: 400, y1: 24 + i * 16 } }));
  const longPts = sampleTextPoints(longLines, null, 28);
  assert.ok(longPts.length >= 14 && longPts.length <= 28, `expected 14..28 pts, got ${longPts.length}`);
});

test('adjustBoxBgForContrast preserves box hue while ensuring >= 4.5 WCAG contrast', () => {
  // Light sky blue box + white text -> stays blue, darkened enough for >= 4.5 contrast
  const skyBlue = [147, 197, 253];
  const white = [255, 255, 255];
  const adjDark = adjustBoxBgForContrast(skyBlue, white, 4.5);
  assert.ok(contrastRatio(adjDark, white) >= 4.5, `contrast should be >= 4.5, got ${contrastRatio(adjDark, white)}`);
  assert.ok(adjDark[2] > adjDark[0] + 40, `should stay blue (b > r), got ${adjDark}`);

  // Dark maroon box + near-black text -> stays maroon-tinted light rose, >= 4.5 contrast
  const maroon = [107, 29, 47];
  const black = [20, 24, 34];
  const adjLight = adjustBoxBgForContrast(maroon, black, 4.5);
  assert.ok(contrastRatio(adjLight, black) >= 4.5, `contrast should be >= 4.5, got ${contrastRatio(adjLight, black)}`);
  assert.ok(adjLight[0] > adjLight[1], `should keep warm red hue (r > g), got ${adjLight}`);

  // Already readable cream box + black text -> untouched
  const cream = [250, 255, 207];
  assert.deepEqual(adjustBoxBgForContrast(cream, black, 4.5), cream);
});

test('sampleDominantBgFromCanvas picks dominant non-ink color across distributed points', () => {
  const mockCanvas = {
    width: 100, height: 100,
    getContext() {
      return {
        getImageData(x) {
          // 80% teal box [40, 160, 170], 20% black ink [15, 15, 15]
          const isInk = x < 20;
          return { data: isInk ? [15, 15, 15, 255] : [40, 160, 170, 255] };
        },
      };
    },
  };
  const pts = sampleTextPoints([{ b: { x0: 10, y0: 40, x1: 90, y1: 55 } }], null, 28);
  const dom = sampleDominantBgFromCanvas(mockCanvas, 100, 100, pts, [15, 15, 15]);
  assert.deepEqual(dom, [40, 160, 170]);
});
