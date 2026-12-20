import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { smoothLassoPoints, polygonArea } from '../src/engines/image/maskCrop.js';
import { polyPathOps, coverFillOps } from '../src/engines/export/coverOps.js';
import { punchOriginRect } from '../src/engines/image/scanRegionOps.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { buildStoryGfx, extractStoryTextGroups } from '../src/engines/story/storyConvert.js';
import { pageObjects, planPieces } from '../src/engines/story/storyPieces.js';

const ELIF_PDF = 'F:/İndirilenler/_Elif Nur Özcan kişisinden belge.pdf';

test('smoothLassoPoints preserves sharp rectangle corners without turning into a blobby circle', () => {
  const rect = [
    { x: 10, y: 10 }, { x: 60, y: 10 }, { x: 110, y: 10 },
    { x: 110, y: 60 }, { x: 110, y: 110 },
    { x: 60, y: 110 }, { x: 10, y: 110 },
    { x: 10, y: 60 },
  ];
  const sm = smoothLassoPoints(rect);
  assert.ok(sm.length >= 4 && sm.length <= 8, `expected crisp corners, got ${sm.length}`);
  assert.ok(Math.abs(polygonArea(sm) - 10000) < 100, `area should stay ~10000, got ${polygonArea(sm)}`);
});

test('polyPathOps and coverFillOps emit valid PDF polygon clip/fill ops for freehand holes', () => {
  const an = { Minv: [1, 0, 0, -1, 0, 842] };
  const poly = [{ x: 10, y: 20 }, { x: 50, y: 20 }, { x: 30, y: 60 }];
  const pathOps = polyPathOps(an, poly);
  assert.ok(pathOps.includes('10 822 m') && pathOps.includes('50 822 l') && pathOps.endsWith(' h'));
  const fillOps = coverFillOps(an, { x: 10, y: 20, w: 40, h: 40, poly, fill: { type: 'solid', c: [255, 255, 255] } });
  assert.equal(fillOps.length, 1);
  assert.ok(fillOps[0].includes('h W n'), 'coverFillOps must clip fill to freehand polygon');
});

test('punchOriginRect preserves freehand poly on both page.erase and backdrop b.erase', () => {
  const poly = [{ x: 100, y: 100 }, { x: 180, y: 100 }, { x: 140, y: 160 }];
  const page = { w: 595, h: 842, erase: [], blocks: [{ id: 'bg', x: 50, y: 50, s: 1, bw: 300, bh: 300, _ghostBg: true, inserted: { type: 'image', imgId: 'i1' } }] };
  const ok = punchOriginRect(page, { x: 100, y: 100, w: 80, h: 60, poly });
  assert.equal(ok, true);
  assert.equal(page.erase.length, 1);
  assert.equal(page.erase[0].poly.length, 3);
  assert.equal(page.blocks[0].erase.length, 1);
  assert.deepEqual(page.blocks[0].erase[0].poly[0], { x: 50, y: 50 });
});

test('Elif Page 3: large earlier blackboard stays in BASE behind board marker (not absorbed into Pencil frame)', { skip: !fs.existsSync(ELIF_PDF) }, async () => {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(ELIF_PDF)));
  const an = analyzePage(doc, 2, new FontCache(doc.context));
  const geoW = an.geo.width || 595, geoH = an.geo.height || 842;
  const { gfx, hitBoxes } = buildStoryGfx(an, geoW, geoH);
  const textGroups = extractStoryTextGroups(an, { gfxOverride: gfx });
  const atoms = pageObjects(an, geoW, geoH);
  const plan = planPieces(an, atoms, { textGroups, hitBoxes, pageW: geoW, pageH: geoH });

  const inBase = (seq) => plan.base.objs.some((o) => o.src?.item?.paintSeq === seq);
  const inFrames = (seq) => plan.frames.objs.some((o) => o.src?.item?.paintSeq === seq);
  assert.equal(inBase(315), true, 'Blackboard (seq 315) must stay in BASE');
  assert.equal(inBase(565), true, 'Board marker (seq 565) must stay in BASE');
  assert.equal(inFrames(1880), true, 'Pencil label pill (seq 1880) must stay in FRAMES');
});
