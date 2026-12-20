// fix157: 3s Story bar pause, zero click/scroll stall, 10-page standard + eco background & active-page isolation,
// stay-on-page Önceki/Sonraki gönder, and Next-page downward compaction fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StoryQueue, STORY_STANDARD_PAGES, STORY_ECO_DELAY_MS } from '../src/app/storyQueue.js';
import { STORY_BAR_MAX_PAUSE_MS } from '../src/ui/modals/storyConvertBar.js';
import { tryPlaceNext, tryPlacePrev } from '../src/core/pageOps.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mkBlk = (id, x, y, bw, bh, extra = {}) => ({
  id, x, y, bw, bh, s: 1, parts: [{ dx: 0, dy: 0, dw: bw, dh: bh, sc: 1 }], ...extra,
});

test('fix157.1: Story bar pauses 3s on click; active-page isolation skips off-screen render/autosave; 10-page standard -> eco', async () => {
  assert.equal(STORY_BAR_MAX_PAUSE_MS, 3000, 'Hazırlanıyor click pause is 3 seconds');
  assert.equal(STORY_STANDARD_PAGES, 10);
  assert.ok(STORY_ECO_DELAY_MS >= 1000);

  const pages = Array.from({ length: 12 }, (_, i) => ({
    id: `p${i + 1}`, srcIndex: i, w: 595, h: 842, blocks: null, deleted: [], erase: [],
    whiteBg: false, version: 0, storyPending: true, _targetTier: 'flatBg',
  }));
  const rendered = [];
  let saveCalls = 0;
  const views = new Map(pages.map((p, i) => [p.id, {
    visible: i === 0, // only p1 is on screen; p2..p12 are off-screen
    setPreparing() {},
    purge() {},
    render() { rendered.push(p.id); },
  }]));
  const app = {
    session: { pages, evictAnalysis() {}, images: null },
    rasters: { dropPage() {} },
    bus: { emit() {} },
    workspace: { currentPageId: () => 'p1', view: (id) => views.get(id) },
    scheduleSave() { saveCalls++; },
  };
  const q = new StoryQueue(app, {
    yieldMs: 1,
    autoTrickle: false,
    convertPage: async (_s, pg) => { pg._storyConverted = true; pg.storyPending = false; pg.version = 1; },
  });

  // First 9 pages -> not eco yet
  assert.equal(q._isEcoBackground(), false);
  q.enqueuePages(['p1', 'p2']);
  await q.activePromise;
  assert.deepEqual(rendered, ['p1'], 'off-screen p2 must NOT waste main-thread render(true) while user edits p1');
  assert.equal(saveCalls, 1, 'scheduleSave runs for visible p1 only, not off-screen background p2');

  // After 10 converted pages -> eco background turns on (but fastMode overrides it)
  for (let i = 0; i < 10; i++) pages[i]._storyConverted = true;
  assert.equal(q._isEcoBackground(), true, 'eco background activates after 10 standard pages');
  q.setFastMode(true);
  assert.equal(q._isEcoBackground(), false, 'fastMode bypasses eco throttle');
  q.reset();
});

test('fix157.2: moveToPage stays on current page (no goToPage jump) and tryPlaceNext compacts cleanly even with low bottom row or topLim fallback', () => {
  const ecSrc = read('src/app/editCommands.js');
  const fnMatch = ecSrc.match(/async moveToPage[\s\S]*?\n  \},/);
  assert.ok(fnMatch, 'found moveToPage');
  assert.doesNotMatch(fnMatch[0], /goToPage/, 'moveToPage must NOT jump viewport away from current page');
  assert.match(fnMatch[0], /this\.select\(page,\s*\[\]\)/);

  // Case A: Next page bottom block naturally sits at y=680..808 (> default m.bot=795.7),
  // with big gaps above -> sending a 110pt block MUST compact downward and place at TOP!
  const nextA = {
    id: 'p2', w: 595, h: 842,
    blocks: [
      mkBlk('r1', 40, 50, 480, 120),   // 50..170
      mkBlk('r2', 40, 260, 480, 140),  // 260..400 (90pt gap)
      mkBlk('r3', 40, 500, 480, 120),  // 500..620 (100pt gap)
      mkBlk('r4', 40, 680, 480, 128),  // 680..808 (60pt gap, naturally past 795.7)
      mkBlk('vdiv', 295, 40, 2, 740),  // thin tall vertical divider must not fuse rows!
    ],
  };
  const incoming = [mkBlk('in1', 40, 600, 480, 110)];
  const resA = tryPlaceNext(nextA, incoming);
  assert.ok(resA && resA.compacted, 'tryPlaceNext must compact downward instead of creating a blank page');
  assert.ok(incoming[0].y <= 52, 'placed strictly at top of next page, got y=' + incoming[0].y);
  assert.ok(nextA.blocks.find((b) => b.id === 'r1').y >= incoming[0].y + 110 + 11.5, 'r1 pushed below incoming with >=12pt gap');

  // Case B: Tight page that only fits by pulling yPlace up to topLim (24pt)
  const nextB = {
    id: 'p3', w: 595, h: 842,
    blocks: [
      mkBlk('b1', 40, 52, 480, 320),  // 52..372
      mkBlk('b2', 40, 420, 480, 320), // 420..740
    ],
  };
  const incB = [mkBlk('inB', 40, 100, 480, 120)]; // 24 + 120 + 12 + 320 + 12 + 320 = 808 <= 818 (while 52+...=836 > 818 fails!)
  const resB = tryPlaceNext(nextB, incB);
  assert.ok(resB && resB.compacted, 'tryPlaceNext falls back to topLim=24pt when m.top=52pt overflows');
  assert.equal(incB[0].y, 24);

  // Case C: Symmetrically, tryPlacePrev handles first row starting at y=18 (< 24)
  const prevC = {
    id: 'p1', w: 595, h: 842,
    blocks: [
      mkBlk('p1a', 40, 18, 480, 300),
      mkBlk('p1b', 40, 420, 480, 300),
    ],
  };
  const incC = [mkBlk('inC', 40, 50, 480, 120)];
  const resC = tryPlacePrev(prevC, incC);
  assert.ok(resC && resC.compacted, 'tryPlacePrev compacts cleanly even when first row sits at y=18');

  // Case D: Unmoved bottom row naturally sits beside a pinned right-corner footer (lastRow.y1 > ftrTop)
  // while a large gap sits above it -> tryPlaceNext MUST compact upper rows into the gap and place at top!
  const nextD = {
    id: 'p2d', w: 553, h: 780,
    blocks: [
      mkBlk('t1', 54, 51, 340, 20),
      mkBlk('t2', 70, 74, 400, 180),
      mkBlk('t3', 70, 260, 440, 264), // ends at 524 -> 105pt empty gap below!
      mkBlk('b1', 54, 629, 326, 20),
      mkBlk('b2', 260, 690, 144, 38), // ends at 728 (> ftrTop = 727.4 - 6 = 721.4!)
      mkBlk('ftr', 436, 727.4, 58, 17), // pinned footer beside b2 (x=436..494, no X overlap with b2)
    ],
  };
  const incD = [mkBlk('inD', 120, 126, 106, 20.3)];
  const resD = tryPlaceNext(nextD, incD);
  assert.ok(resD && resD.compacted, 'tryPlaceNext must compact upper rows into gap even when unmoved bottom row sits beside pinned footer');
  assert.ok(incD[0].y <= 52, 'incoming block placed strictly at top');
  assert.equal(nextD.blocks.find((b) => b.id === 'b2').y, 690, 'unmoved bottom row beside footer untouched');
});

test('fix157.3: edited source files stay <= 750 lines and tr/en keys stay 1:1', () => {
  for (const rel of [
    'src/ui/modals/storyConvertBar.js',
    'src/app/storyQueue.js',
    'src/app/editCommands.js',
    'src/core/pageOps.js',
  ]) {
    const n = read(rel).split(/\r?\n/).length;
    assert.ok(n <= 750, `${rel} must be <= 750 lines (got ${n})`);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});
