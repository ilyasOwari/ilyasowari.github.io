import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('fix109.1: splitToolbar no longer exposes L-Kesim (sc-mode-l)', () => {
  const src = fs.readFileSync('src/ui/workspace/splitToolbar.js', 'utf8');
  assert.doesNotMatch(src, /sc-mode-l/);
  assert.doesNotMatch(src, /data-m="lcut"/);
});

test('fix109.2: irregularTable skips extracting/erasing vector illustrations that overlap real text lines', () => {
  const src = fs.readFileSync('src/engines/text/irregularTable.js', 'utf8');
  assert.match(src, /const hitsRealText = blkLines\.some\(/);
  assert.match(src, /const crossesEdge = l\.b\.x0 < reg\.ub\.x0 - 4 \|\| l\.b\.x1 > reg\.ub\.x1 \+ 4/);
  assert.match(src, /if \(hitsRealText\) continue;/);
});

test('fix109.3: diagramIslands skips vector components that slice across multiple real text lines', () => {
  const src = fs.readFileSync('src/engines/segmentation/diagramIslands.js', 'utf8');
  assert.match(src, /const crossingTextLines = textAtoms\.filter\(/);
  assert.match(src, /if \(crossingTextLines\.length >= 2\) continue;/);
});
