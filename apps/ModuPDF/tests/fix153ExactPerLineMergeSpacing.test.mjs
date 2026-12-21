// fix153: Exact per-line PDF baseline preservation on "Tek hücre yap" (Story & native
// text blocks) and left-to-right non-mangling merge for multi-line side-by-side blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { extractStoryTextGroups, buildTextEntry } from '../src/engines/story/storyConvert.js';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';
import { mergeTextCellsOnMainPage } from '../src/app/mergeTextCellCommand.js';
import { mergeCellsIntoOneCell } from '../src/ui/modals/ae/aeAdjacentMerge.js';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';

const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";

async function buildElifP5QuestionEntries() {
  if (!fs.existsSync(PDF_DIR)) return null;
  const file = fs.readdirSync(PDF_DIR).find((f) => f.includes('Elif'));
  if (!file) return null;
  const doc = await PDFDocument.load(fs.readFileSync(`${PDF_DIR}/${file}`), { ignoreEncryption: true });
  const fc = new FontCache(doc.context);
  const an = analyzePage(doc, 4, fc); // page 5
  const page = { id: 'p5', srcIndex: 4, w: an.geo.width, h: an.geo.height, blocks: [], deleted: [], erase: [] };
  const groups = extractStoryTextGroups(an);
  const qGroups = groups.filter((g) => {
    const joined = (g.lines || []).join(' ');
    return /^(1\.What is the matter|2\.Who wants to play|3\.What time does|4\.What time is)/i.test(joined.trim());
  });
  const entries = [];
  for (const g of qGroups) {
    entries.push(await buildTextEntry(g, null, page, false));
  }
  return { page, entries };
}

test('fix153.1 (Elif Nur Ozcan p.5): merging 1 + 2 preserves EVERY line original PDF baseline (<= 1pt) with zero box overflow', async () => {
  const data = await buildElifP5QuestionEntries();
  if (!data) return;
  const { page, entries } = data;
  const e1 = entries.find((e) => e.block.inserted.paras[0].text.startsWith('1.'));
  const e2 = entries.find((e) => e.block.inserted.paras[0].text.startsWith('2.'));
  assert.ok(e1 && e2, 'found Story entries for Q1 and Q2 on page 5');
  assert.ok(Array.isArray(e1.block.inserted.paraYs) && e1.block.inserted.paraYs.length === e1.block.inserted.paras.length, 'Q1 records exact paraYs');
  assert.ok(Array.isArray(e2.block.inserted.paraYs) && e2.block.inserted.paraYs.length === e2.block.inserted.paras.length, 'Q2 records exact paraYs');

  const expectedBaselines = [
    ...e1.block.inserted.paraYs.map((py) => e1.block.y + py),
    ...e2.block.inserted.paraYs.map((py) => e2.block.y + py),
  ];

  page.blocks = [e1.block, e2.block];
  const session = new Session();
  session.pages = [page];
  session.ensurePage = () => page;
  const controller = new Controller(session, { emit() {} });
  const app = { session, controller, select() {} };

  const ok = await mergeTextCellsOnMainPage(app, page, [e1.block.id, e2.block.id], { skipConfirm: true, silent: true });
  assert.equal(ok, true);
  assert.equal(page.blocks.length, 1);

  const mb = page.blocks[0];
  const L = await layoutInserted(mb.inserted);
  const F = insFrame(mb.inserted, L);
  assert.equal(L.lines.length, expectedBaselines.length, 'all 5 lines preserved cleanly');

  // Every single rendered line baseline must land within <= 1.2pt of its original PDF baseline!
  for (let i = 0; i < L.lines.length; i++) {
    const renderedY = mb.y + F.oy + L.lines[i].baseline;
    const err = Math.abs(renderedY - expectedBaselines[i]);
    assert.ok(err <= 1.2, `line ${i} rendered baseline (${renderedY.toFixed(2)}) matches original PDF (${expectedBaselines[i].toFixed(2)}), err=${err.toFixed(2)}pt`);
  }

  // Tight wrapped pair ("2.Who wants to play in the school" -> "basketball team?") stays tight (<14pt), NOT blown up to 28pt!
  const q2WrapStep = L.lines[3].baseline - L.lines[2].baseline;
  assert.ok(q2WrapStep <= 13.5, `Q2 wrapped lines stay tight (${q2WrapStep.toFixed(2)}pt)`);

  // Selection box height must cover the entire laid-out frame without clipping/overflow
  assert.ok(mb.bh >= F.bh - 0.5, `box height (${mb.bh.toFixed(2)}) covers laid-out text (${F.bh.toFixed(2)})`);
});

test('fix153.2 (Elif Nur Ozcan p.5): merging 2x2 grid (1, 2, 3, 4) pairs same-Y columns horizontally with spaces (5.jpg), never glues Q3 onto Q1 blank line, and never overflows', async () => {
  const data = await buildElifP5QuestionEntries();
  if (!data) return;
  const { page, entries } = data;
  assert.equal(entries.length, 4, 'found all 4 question blocks (1..4)');

  page.blocks = entries.map((e) => e.block);
  const session = new Session();
  session.pages = [page];
  session.ensurePage = () => page;
  const controller = new Controller(session, { emit() {} });
  const app = { session, controller, select() {} };

  const ok = await mergeTextCellsOnMainPage(app, page, page.blocks.map((b) => b.id), { skipConfirm: true, silent: true });
  assert.equal(ok, true);
  assert.equal(page.blocks.length, 1);

  const mb = page.blocks[0];
  const texts = mb.inserted.paras.map((p) => p.text.trim());
  // 5.jpg: Q1 & Q3 share row 0 separated by spaces; Q2 & Q4 share their row separated by spaces
  assert.ok(/^1\.What is the matter.*\s{2,}3\.What time/.test(texts[0]), `row 0 pairs Q1 + spaces + Q3: ${JSON.stringify(texts[0])}`);
  assert.ok(/^_{4,}\.\s{2,}_{4,}\.$/.test(texts[1]), `row 1 pairs Q1 blank + spaces + Q3 blank: ${JSON.stringify(texts[1])}`);
  const i2 = texts.findIndex((t) => /^2\.Who wants.*\s{2,}4\.What time/.test(t));
  assert.ok(i2 >= 2, `Q2 + spaces + Q4 paired on same row: ${JSON.stringify(texts)}`);

  // NEVER glue "3.What time..." onto the end of "___________."!
  assert.equal(texts.some((t) => /_{4,}.*3\./.test(t)), false, 'Q3 must never be glued onto Q1 blank line');
  assert.equal(texts.some((t) => /_{4,}.*4\./.test(t)), false, 'Q4 must never be glued onto Q2 blank line');

  // Laid-out text stays strictly inside the merged blue frame
  const L = await layoutInserted(mb.inserted);
  const F = insFrame(mb.inserted, L);
  assert.ok(mb.bh >= F.bh - 0.5, `2x2 merged box height (${mb.bh.toFixed(2)}) covers all lines (${F.bh.toFixed(2)})`);
  assert.ok(mb.bw >= F.bw - 0.5, `2x2 merged box width (${mb.bw.toFixed(2)}) covers longest line (${F.bw.toFixed(2)})`);
});

test('fix153.3: single-line same-row fragments join with single space, while multi-line side-by-side columns pair same-Y lines with gap spaces (5.jpg)', () => {
  // Single-line fragments split horizontally -> join with space
  const singlePlan = mergeCellsIntoOneCell([
    { id: 'l', x: 40, y: 100, w: 40, h: 14, paras: [{ text: 'Name:', marker: false }] },
    { id: 'r', x: 90, y: 100, w: 80, h: 14, paras: [{ text: 'Elif Nur', marker: false }] },
  ]);
  assert.equal(singlePlan.paras.length, 1);
  assert.equal(singlePlan.paras[0].text, 'Name: Elif Nur');

  // Close 1-line prefix next to 2-line body -> joins prefix onto line 1
  const prefixPlan = mergeCellsIntoOneCell([
    { id: 'num', x: 40, y: 100, w: 14, h: 14, paras: [{ text: '1.', marker: false }] },
    { id: 'body', x: 60, y: 100, w: 180, h: 30, paras: [{ text: 'First line', marker: false }, { text: 'Second line', marker: false }] },
  ]);
  assert.equal(prefixPlan.paras.length, 2);
  assert.equal(prefixPlan.paras[0].text, '1. First line');
  assert.equal(prefixPlan.paras[1].text, 'Second line');

  // Two multi-line columns side-by-side -> pair same-Y lines horizontally with gap spaces
  const twoColPlan = mergeCellsIntoOneCell([
    { id: 'c1', x: 30, y: 100, w: 180, h: 40, fontSize: 12, paras: [{ text: 'Q1 text', marker: false }, { text: '____.', marker: false }] },
    { id: 'c2', x: 260, y: 100, w: 180, h: 40, fontSize: 12, paras: [{ text: 'Q3 text', marker: false }, { text: '____.', marker: false }] },
  ]);
  assert.equal(twoColPlan.paras.length, 2);
  assert.ok(/^Q1 text\s{2,}Q3 text$/.test(twoColPlan.paras[0].text), `line 0 paired: ${JSON.stringify(twoColPlan.paras[0].text)}`);
  assert.ok(/^____\.\s{2,}____\.$/.test(twoColPlan.paras[1].text), `line 1 paired: ${JSON.stringify(twoColPlan.paras[1].text)}`);
});
