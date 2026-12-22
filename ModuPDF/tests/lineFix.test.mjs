import test from 'node:test';
import assert from 'node:assert/strict';
import { proposeLineFix as fix } from '../src/engines/verify/lineFix.js';

const txt = (...a) => fix(...a)?.text ?? null;

test('broken characters take the letter OCR saw in their place', () => {
  assert.equal(txt('A\u0000le Hek\u0000ml\u0000ğ\u0000', 'Aile Hekimliği'), 'Aile Hekimliği');
  assert.equal(txt('Ale Hek\u0000ml\u0000ğ\u0000', 'Aile Hekimliği'), 'Ale Hekimliği', 'no letter is added where nothing was flagged');
});

test('flagged gaps get the one letter OCR saw, with its spacing', () => {
  assert.equal(txt('D str ct Health D rector', 'District Health Director', { gaps: [1, 5, 17] }), 'District Health Director');
  assert.equal(txt('Mal ve', 'Mali ve', { gaps: [3] }), 'Mali ve');
  assert.equal(txt('Hastanes', 'Hastanesi', { gaps: [8] }), 'Hastanesi');
});

test('the drawn shape must fit the letter (short stem is not an "l")', () => {
  const g = [{ pos: 1, bodyH: 0.53 }, { pos: 5, bodyH: 0.53 }];
  assert.equal(txt('D str ct', 'Dlstrict', { gaps: g }), 'D strict');
  assert.equal(txt('D str ct', 'District', { gaps: g }), 'District');
});

test('correct text is never changed', () => {
  assert.equal(txt('Hastanes', 'Hastanesi'), null, 'no flag, no insertion');
  assert.equal(txt('McIntosh rules', 'Mclntosh ruIes'), null, 'OCR mistakes elsewhere are ignored');
  assert.equal(txt('Diş Poliklniği', 'Diş Polikliniği'), null, 'a typo in the document stays');
  assert.equal(txt('Ab\u0000cd', 'xyz qq'), null, 'readings that disagree overall: hands off');
});
