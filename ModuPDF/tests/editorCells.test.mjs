import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlankText } from '../src/engines/text/blank.js';

test('blank text: whitespace, placeholders and private-use marks are not cells', () => {
  for (const s of ['', ' ', '\t\n', '\uF0B7', ' \uF0B7 ', '\uFFFD', '\u200B', '\u25A1']) assert.equal(isBlankText(s), true, JSON.stringify(s));
});
test('blank text: any readable character keeps the cell', () => {
  for (const s of ['a', '•', '1', ' x ', '✓', 'İ', '.']) assert.equal(isBlankText(s), false, JSON.stringify(s));
});
