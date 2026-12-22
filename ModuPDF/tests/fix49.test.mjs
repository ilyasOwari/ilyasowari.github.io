import test from 'node:test';
import assert from 'node:assert/strict';
import { applySingleInsertedEdit, linkedInnerArea } from '../src/core/insertedBlocks.js';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';
import { matchFont } from '../src/engines/text/fontMatch.js';

async function bubbleText(paras, extra = {}) {
  const ins = { type: 'text', paras: paras.map((text) => ({ text })), size: 11, font: 'Carlito-Regular.ttf', align: 'center', lineStep: 11.3, maxW: 0, box: null };
  const F = insFrame(ins, await layoutInserted(ins));
  return { id: 'b', x: 168, y: 653, bw: F.bw, bh: F.bh, s: 1, inserted: ins, _link: 'L1', ...extra };
}
const edited = (paras) => [{ type: 'text', deleted: false, edit: { clusters: [{ paras: paras.map((text) => ({ text })), k: 1 }] } }];
// a speech bubble picture with its tail below: 157 x 68, text near the body middle
const mate = { id: 'm', x: 132, y: 642, bw: 157, bh: 68, s: 1, _link: 'L1' };

test('fix49: inner area of a linked bubble is symmetric around the text centre (tail not counted), with a margin', async () => {
  const t = await bubbleText(['I have music on', 'Tuesday.']);
  const fr = linkedInnerArea(t, mate);
  assert.ok(fr.w > 120 && fr.w < 157, 'wider than the text, inside the bubble');
  assert.ok(fr.y > mate.y && fr.y + fr.h < 700, 'the tail below is not counted');
  assert.equal(linkedInnerArea(t, null), null);
});

test('fix49: a linked edit wraps at the bubble inner width and stays (near) its size inside the bubble', async () => {
  const b = await bubbleText(['I have music on', 'Tuesday.']);
  const fr = linkedInnerArea(b, mate);
  const cx = b.x + b.bw / 2;
  await applySingleInsertedEdit(b, edited(['I have music on', 'Tuesday. and Friday afternoon']), undefined, fr);
  assert.ok(b.inserted.size >= 10.5, 'no big shrink: ' + b.inserted.size);
  assert.ok(b.x >= fr.x - 0.01 && b.x + b.bw <= fr.x + fr.w + 0.6 && b.y >= fr.y - 0.01 && b.y + b.bh <= fr.y + fr.h + 0.6, 'inside the inner area (0.5 pt layout tolerance)');
  assert.ok(Math.abs(b.x + b.bw / 2 - cx) < 1, 'centre kept');
});

test('fix49: a much longer linked edit shrinks only as much as needed to stay inside', async () => {
  const b = await bubbleText(['Oh, you are', 'Michael!']);
  const fr = linkedInnerArea(b, mate);
  await applySingleInsertedEdit(b, edited(['Oh, you are', 'Michael! I thought you were Ahmet from the other class, sorry about that']), undefined, fr);
  assert.ok(b.inserted.size < 11 && b.inserted.size >= 5.5);
  assert.ok(b.y >= fr.y - 0.01 && b.y + b.bh <= fr.y + fr.h + 0.6, 'inside the inner area');
});

test('fix49: an edited story text switches to its closest bundled font (editFont), styled runs follow', async () => {
  const b = await bubbleText(['I have music on', 'Tuesday.']);
  b.inserted.editFont = 'ComicRelief-Regular.ttf';
  const objs = [{ type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text: 'I have music on' , st: [{ a: 0, b: 15, s: { f: 'lib:Carlito' } }] }, { text: 'Monday.' }], k: 1 }] } }];
  await applySingleInsertedEdit(b, objs, undefined, null);
  assert.equal(b.inserted.font, 'ComicRelief-Regular.ttf');
  assert.equal(b.inserted.paras[0].st[0].s.f, 'lib:ComicRelief');
});

test('fix49: casual handwriting font names map to the comic-style bundled font', async () => {
  const info = { baseFont: 'BAAAAA+ShantellSans-Regular', style: { family: 'Shantell Sans', weight: 400, italic: false, serif: false, mono: false }, fromUni: new Map(), widthOf: () => 0 };
  assert.equal((await matchFont(info)).family, 'ComicRelief');
});
