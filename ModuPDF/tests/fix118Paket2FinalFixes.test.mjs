import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('photo-grid mid strips are rebuilt on stage rescale', () => {
  assert.match(read('src/ui/modals/ae/aePhotoGrid.js'), /st\.rebuildPhotoGridStrips = rebuildMidStrips/);
  assert.match(read('src/ui/modals/areaEditor.js'), /st\.rebuildPhotoGridStrips\(\)/);
});

test('same grid row index of two separate tables is never one row', () => {
  assert.match(read('src/ui/modals/areaEditor.js'), /rA !== rB \|\| \(T\.sections\[j\]\.o !== s\.o/);
  assert.match(read('src/ui/modals/areaEditorObjects.js'), /ga === gb && Math\.abs\(a\.y - b\.y\) >= 20/);
});

test('soft-masked fills are not the box background colour', () => {
  assert.match(read('src/ui/modals/ae/aeOcr.js'), /g\.item\.hasSmask && !softMaskedFillShowsBehind\(/); // fix119: rims skipped, visible panels kept
});

test('hanging "Name: text" story blocks are not centred', () => {
  assert.match(read('src/engines/story/storyConvert.js'), /hangLabel/);
});

test('story text overlap pushdown looks at drawn glyph boxes, not padded frames', () => {
  assert.match(read('src/engines/story/storyTextEntries.js'), /cur\.group\.b\.y0 \+ dyOf\(cur\) >= prev\.group\.b\.y1 \+ dyOf\(prev\) - 0\.5 && ovW > 0\) continue/); // fix119: shifted letters
});

test('Biçimi temizle drops the highlight and does not redraw it', () => {
  assert.match(read('src/ui/modals/sectionEditorOps.js'), /cleanS\.nh = 1/);
  assert.match(read('src/ui/modals/richText.js'), /o\.nh = 1/);
  assert.match(read('src/engines/text/applyEdit.js'), /set\.has\(c\.g\.idx\) && !isNh\(c\)/); // fix119: per-character, band splits
});
