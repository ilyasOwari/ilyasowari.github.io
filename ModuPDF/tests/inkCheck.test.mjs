import test from 'node:test';
import assert from 'node:assert/strict';
import { makeVectorFixture } from './tools/makeVectorFixture.mjs';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { openAllModels } from '../src/engines/text/editSession.js';
import { findInkGaps } from '../src/engines/verify/inkCheck.js';

async function models() {
  await loadStd14();
  const { doc } = await loadPdfLib(await makeVectorFixture());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const ms = openAllModels(an, { id: 'p', src: { x: 0, y: 0, w: an.w || 595, h: an.h || 420 } });
  return { an, ms };
}
const ctxOf = (m, q) => m.text.slice(0, q.pos).replace(/ +$/, '').split(' ').pop() + '|';

test('letters drawn as vector shapes are flagged at their gaps, nothing else', async () => {
  const { an, ms } = await models();
  const flags = ms.flatMap((m) => findInkGaps(m, an.atoms.gfx, null).map((q) => ({ m, q })));
  assert.equal(flags.length, 11, flags.map(({ m, q }) => ctxOf(m, q)).join(' '));
  for (const { m, q } of flags) assert.ok(!/Minimal|Office|Second|line|text/.test(m.text.slice(q.pos - 3, q.pos + 3)), 'control lines untouched');
  assert.ok(flags.some(({ q }) => q.end), 'word-final i (Poliklinigi) is found');
});

test('the raster must confirm: invisible shapes are not flagged', async () => {
  const { an, ms } = await models();
  const white = { data: new Uint8ClampedArray(600 * 420 * 4).fill(255), width: 600, height: 420, scale: 1, ox: 0, oy: 0 };
  assert.equal(ms.flatMap((m) => findInkGaps(m, an.atoms.gfx, white)).length, 0);
});
