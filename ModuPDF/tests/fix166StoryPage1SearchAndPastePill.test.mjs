import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StoryQueue } from '../src/app/storyQueue.js';
import { searchDocumentText } from '../src/engines/text/docSearch.js';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';
import { origSig } from '../src/engines/text/origText.js';
import { ensureViewVisibleIfOnScreen } from '../src/ui/workspace/pageViewHelpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix166.1: StoryQueue._finishConvertedPage purges before page:changed and heals view.visible on Page 1', () => {
  const order = [];
  const page = { id: 'p1', srcIndex: 0, _storyConverted: true, version: 0 };
  const view = {
    visible: false, // IntersectionObserver has not ticked yet on initial open
    el: { getBoundingClientRect: () => ({ top: 0, bottom: 800, height: 800 }) },
    purge() { order.push('purge'); },
    setPreparing(on) { order.push(`prep:${on}`); },
    render(force) { order.push(`render:${force}:${this.visible}`); },
  };
  const app = {
    session: { pages: [page], selection: { pageId: null, ids: new Set() } },
    workspace: { currentPageId: () => 'p1', el: { getBoundingClientRect: () => ({ top: 0, bottom: 900, height: 900 }) } },
    bus: { emit: (ev) => order.push(`emit:${ev}`) },
    scheduleSave: () => order.push('save'),
  };
  const q = new StoryQueue(app);
  q._finishConvertedPage(page, view);

  assert.equal(view.visible, true, 'open page must heal visible=true before forced render');
  assert.ok(order.indexOf('purge') < order.indexOf('render:true:true'), 'purge must run before forced render');
  assert.ok(order.indexOf('purge') < order.indexOf('emit:page:changed'), 'purge must run before page:changed so blocks are never wiped after render');

  // ensureViewVisibleIfOnScreen also heals forced renders when view intersects workspace
  const v2 = {
    visible: false,
    app: { workspace: { el: { getBoundingClientRect: () => ({ top: 0, bottom: 800, height: 800 }) } } },
    el: { getBoundingClientRect: () => ({ top: 10, bottom: 600, height: 590 }) },
  };
  assert.equal(ensureViewVisibleIfOnScreen(v2, false), false);
  assert.equal(ensureViewVisibleIfOnScreen(v2, true), true);
  assert.equal(v2.visible, true);
});

test('fix166.2: searchDocumentText aligns highlights accurately on unedited Story word boxes and edited TTF layouts', async () => {
  // 1) Unedited Story block with wide font (232.1pt line where 0.52*sz heuristic drifted ~32pt left)
  const text = "What time does Alex's English lesson start";
  const insOrig = {
    type: 'text',
    paras: [{ text }],
    size: 11,
    font: 'Carlito-Regular.ttf',
    align: 'left',
  };
  insOrig.orig = {
    sig: origSig(insOrig),
    runs: [{ d: 'M0 0', fill: '#000' }],
    bbox: [2, 2, 234.1, 14],
    lines: [{
      text,
      y0: 2,
      y1: 14,
      words: [
        [0, 4, 2, 32],
        [5, 9, 36, 58],
        [10, 14, 62, 86],
        [15, 21, 90, 124],
        [22, 29, 128, 166],
        [30, 36, 170, 204],
        [37, 42, 208, 234.1], // "start" exact PDF box
      ],
    }],
  };
  const page = {
    id: 'p5',
    w: 595,
    h: 842,
    blocks: [{ id: 'b1', x: 318.9, y: 400, s: 1, bw: 236, bh: 18, inserted: insOrig }],
  };
  const hitsOrig = searchDocumentText({ pages: [page] }, 'Art');
  assert.equal(hitsOrig.length, 1);
  // "art" is chars 2..5 of "start" (208..234.1 in block-local => 526.9..553.0 on page)
  assert.ok(hitsOrig[0].x >= 318.9 + 214 && hitsOrig[0].x <= 318.9 + 225, `expected "art" inside "start", got x=${hitsOrig[0].x}`);
  assert.ok(hitsOrig[0].x + hitsOrig[0].w >= 318.9 + 232, `expected right edge near end of "start", got x1=${hitsOrig[0].x + hitsOrig[0].w}`);

  // 2) Edited / user-inserted block uses cached layoutInserted TTF measurements + scale
  const insEdited = {
    type: 'text',
    paras: [{ text: 'When does Alex have Art?' }],
    size: 12,
    font: 'Carlito-Regular.ttf',
    align: 'left',
  };
  const L = await layoutInserted(insEdited);
  const F = insFrame(insEdited, L);
  const page2 = {
    id: 'p6',
    w: 595,
    h: 842,
    blocks: [{ id: 'b2', x: 100, y: 200, s: 1.5, bw: F.bw, bh: F.bh, inserted: insEdited }],
  };
  const hitsEd = searchDocumentText({ pages: [page2] }, 'Art');
  assert.equal(hitsEd.length, 1);
  assert.ok(hitsEd[0].x > 100 + F.ox * 1.5 + L.w * 0.65 * 1.5, 'scaled edited hit should land near end of line');
});

test('fix166.3: modified fix166 files stay <= 750 lines (floating mobile paste pill removed in fix167)', () => {
  const shellSrc = read('src/ui/mobile/mobileShell.js');
  assert.doesNotMatch(shellSrc, /m-paste-pill/);
  assert.match(shellSrc, /dismissPastePill\(\)/);

  const pasteOpsSrc = read('src/app/pasteOps.js');
  assert.match(pasteOpsSrc, /dismissPastePill/);
  const editCmdSrc = read('src/app/editCommands.js');
  assert.match(editCmdSrc, /dismissPastePill/);

  for (const rel of [
    'src/app/storyQueue.js',
    'src/ui/workspace/pdfPageView.js',
    'src/ui/workspace/pageViewHelpers.js',
    'src/engines/story/storyGlyphs.js',
    'src/engines/text/insertedLayout.js',
    'src/engines/text/docSearch.js',
    'src/ui/mobile/mobileShell.js',
    'src/main.js',
  ]) {
    const lines = read(rel).split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} must stay <= 750 lines (got ${lines})`);
  }
});
