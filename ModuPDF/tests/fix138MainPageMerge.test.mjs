import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(root, 'src/app/mergeTextCellCommand.js'), 'utf8');

test('fix138: main-page Tek hucre yap expands area.bottom, wraps po.edit.clusters, and resizes po.dw/dh/w/h', () => {
  assert.match(src, /import\s*\{\s*computeEditedTextBox\s*\}\s*from\s*'\.\.\/ui\/modals\/areaEditorShared\.js'/);
  assert.match(src, /area\.bottom\s*=\s*area\.top\s*\+\s*wantH/);
  assert.match(src, /po\.edit\s*=\s*\{\s*clusters:\s*\[e0\]/);
  assert.match(src, /po\.dw\s*=\s*Math\.max\(dw,\s*wantW\)/);
  assert.match(src, /po\.dh\s*=\s*Math\.max\(dh,\s*wantH\)/);
  assert.match(src, /po\.w\s*=\s*po\.dw\s*\*\s*sc/);
  assert.match(src, /po\.h\s*=\s*po\.dh\s*\*\s*sc/);
});
