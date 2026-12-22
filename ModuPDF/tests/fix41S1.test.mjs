// fix41 (S1): selection frame from the real glyph box, one shared hit-test,
// Düzenle background under the letters, Öncesi-Sonrası drawn only while held,
// and invisible (Tr 3/7) text of scanned PDFs staying out of live text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fitBlockToOrig } from '../src/engines/story/storyGlyphs.js';
import { topBlockAt } from '../src/model/blockOps.js';
import { fillCovers, pickBgShape } from '../src/ui/modals/ae/aeBgPick.js';
import { setBeforeAfter } from '../src/ui/workspace/beforeAfter.js';
import { dedupShadowGlyphs } from '../src/engines/story/storyConvert.js';

const origBlock = (bw, bh, bbox, extra = {}) => ({
  id: 'b1', kind: 'inserted', x: 100, y: 50, s: 1, bw, bh, rot: 0,
  inserted: { type: 'text', orig: { sig: 's', runs: [{ d: `M${bbox[0]} ${bbox[1]}L${bbox[2]} ${bbox[1]}L${bbox[2]} ${bbox[3]}Z`, fill: '#000' }], bbox: [...bbox] }, ...extra },
});

test('#3 the block frame holds the original glyph box (wider than the bundled-font layout)', () => {
  const b = fitBlockToOrig(origBlock(148.7, 40, [3.46, 4.09, 183.65, 37.27]));
  assert.ok(b.bw >= 183.65, `frame ${b.bw} must reach the last glyph`);
  assert.equal(b.x, 100);
  const [x0, , x1] = b.inserted.orig.bbox;
  assert.ok(x0 >= 0 && x1 <= b.bw);
});

test('#3 glyphs left of the frame shift the block origin and the outlines together', () => {
  const b = fitBlockToOrig(origBlock(50, 20, [-6, 2, 40, 18]));
  assert.ok(Math.abs(b.x - (100 - 6.5)) < 1e-6);
  assert.ok(b.inserted.orig.bbox[0] >= 0);
  assert.match(b.inserted.orig.runs[0].d, /^M0\.5 /);
  // page coordinates of the glyphs did not move
  assert.ok(Math.abs((b.x + b.inserted.orig.bbox[0]) - 94) < 1e-6);
});

test('#3 a frame that already holds the glyphs, or a drawn bubble box, is left alone', () => {
  const a = fitBlockToOrig(origBlock(200, 40, [3, 4, 180, 30]));
  assert.equal(a.bw, 200);
  const c = fitBlockToOrig(origBlock(50, 20, [0, 0, 90, 18], { box: { shape: 'oval', fc: [255, 255, 255] } }));
  assert.equal(c.bw, 50);
});

test('#3 a turned block grows evenly so its turning centre stays put', () => {
  const b = origBlock(50, 20, [1, 1, 60, 19]); b.rot = 30;
  const cx0 = b.x + b.bw / 2;
  fitBlockToOrig(b);
  assert.ok(Math.abs(b.x + b.bw / 2 - cx0) < 1e-6);
});

test('#4 hit-test picks what is drawn on top (tier), not the model order', () => {
  const blocks = [
    { id: 'txt', x: 0, y: 0, bw: 100, bh: 20, s: 1 },
    { id: 'img', x: 0, y: 0, bw: 200, bh: 200, s: 1 },
  ];
  const tier = { txt: 3, img: 1 };
  assert.equal(topBlockAt(blocks, { x: 10, y: 10 }, (b) => tier[b.id]).id, 'txt');
  assert.equal(topBlockAt(blocks, { x: 10, y: 10 }).id, 'img', 'same tier → later block wins');
  assert.equal(topBlockAt(blocks, { x: 150, y: 150 }, (b) => tier[b.id]).id, 'img');
  assert.equal(topBlockAt(blocks, { x: 10, y: 10 }, (b) => tier[b.id], (b) => b.id === 'txt').id, 'img');
  assert.equal(topBlockAt(blocks, { x: 500, y: 5 }), null);
});

test('#4 double-click and single click share the same hit-test', () => {
  const src = fs.readFileSync(new URL('../src/ui/workspace/interactions.js', import.meta.url), 'utf8');
  assert.match(src, /elementsFromPoint/);
  assert.match(src, /topBlockAt\(/);
  assert.match(src, /dblclick[\s\S]{0,400}blockAt\([^)]*e\)/);
});

// a black outline ring (outer + inner contour, same box) under a white fill
const ring = { kind: 'path', fill: true, rgb: [0, 0, 0], b: { x0: 0, y0: 0, x1: 100, y1: 100 },
  item: { op: 'f*', nSub: 2, cmds: [
    { op: 'M', pts: [0, 0] }, { op: 'L', pts: [100, 0] }, { op: 'L', pts: [100, 100] }, { op: 'L', pts: [0, 100] }, { op: 'Z', pts: [] },
    { op: 'M', pts: [6, 6] }, { op: 'L', pts: [94, 6] }, { op: 'L', pts: [94, 94] }, { op: 'L', pts: [6, 94] }, { op: 'Z', pts: [] }] } };
const white = { kind: 'path', fill: true, rgb: [255, 255, 255], b: { x0: 0, y0: 0, x1: 100.01, y1: 100.01 },
  item: { op: 'f', nSub: 1, cmds: [{ op: 'M', pts: [5, 5] }, { op: 'L', pts: [95, 5] }, { op: 'L', pts: [95, 95] }, { op: 'L', pts: [5, 95] }, { op: 'Z', pts: [] }] } };

test('#6 fill coverage follows the fill rule (a ring does not cover its middle)', () => {
  assert.equal(fillCovers(ring.item, null, 50, 50), false);
  assert.equal(fillCovers(ring.item, null, 3, 50), true);
  assert.equal(fillCovers(white.item, null, 50, 50), true);
  assert.equal(fillCovers({ op: 'f' }, null, 1, 1), null);
});

test('#6 the Düzenle background is the fill under the letters, not the black ring', () => {
  const gfx = [white, ring]; // even if the ring were painted later, it misses the text
  assert.equal(pickBgShape([ring, white], gfx, null, [{ x: 50, y: 40 }, { x: 50, y: 60 }]), white);
  // two real fills under the text: the last painted wins
  const blue = { ...white, rgb: [30, 60, 200], item: { ...white.item } };
  assert.equal(pickBgShape([white, blue], [white, blue], null, [{ x: 50, y: 50 }]), blue);
  // a transform maps PDF space onto the box space
  const flip = [1, 0, 0, -1, 0, 100];
  assert.equal(pickBgShape([ring, white], gfx, flip, [{ x: 50, y: 50 }]), white);
});

function fakeDom() {
  const made = [];
  const el = { kids: [], append(c) { this.kids.push(c); c._p = this; },
    querySelector(s) { return s === 'canvas.orig' ? this.kids.find((k) => k.className === 'orig') || null : null; },
    querySelectorAll(s) { return s === 'canvas.orig' ? this.kids.filter((k) => k.className === 'orig') : []; } };
  const cls = new Set();
  globalThis.document = {
    getElementById: () => ({ classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } }),
    createElement: () => { const c = { className: '', width: 0, height: 0, getContext: () => ({ drawImage() {} }), remove() { el.kids = el.kids.filter((k) => k !== c); } }; made.push(c); return c; },
  };
  return { el, cls, made };
}

test('#8 Öncesi-Sonrası shows the original render only while held', async () => {
  const { el, cls } = fakeDom();
  const asked = [];
  const app = { workspace: { views: new Map([['p', { visible: true, page: { id: 'p' }, scale: 2, el }]]) },
    rasters: { get: async (page, scale, mode) => { asked.push(mode); return { width: 10, height: 12 }; } } };
  setBeforeAfter(app, true);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(asked, [false], 'the raster with the original text is used');
  assert.ok(cls.has('show-before'));
  assert.equal(el.querySelectorAll('canvas.orig').length, 1);
  setBeforeAfter(app, false);
  assert.equal(el.querySelectorAll('canvas.orig').length, 0, 'no second raster stays behind');
  assert.ok(!cls.has('show-before'));
  delete globalThis.document;
});

test('#8 releasing before the raster arrives leaves nothing behind', async () => {
  const { el } = fakeDom();
  let done;
  const app = { workspace: { views: new Map([['p', { visible: true, page: {}, scale: 1, el }]]) },
    rasters: { get: () => new Promise((r) => { done = r; }) } };
  setBeforeAfter(app, true); setBeforeAfter(app, false);
  done({ width: 5, height: 5 }); await new Promise((r) => setTimeout(r, 5));
  assert.equal(el.kids.length, 0);
  delete globalThis.document;
});

test('invisible text (Tr 3/7, scanned-PDF OCR layer) never becomes live story text', () => {
  const g = (uni, x, Tr) => ({ uni, Tr, b: { x0: x, y0: 0, x1: x + 5, y1: 8 }, size: 8, fillRgb: [0, 0, 0] });
  const vis = dedupShadowGlyphs([g('A', 0, 3), g('B', 10, 7), g('C', 20, 0), g('D', 30, 2)]);
  assert.deepEqual(vis.map((v) => v.uni), ['C', 'D']);
});

// golden set (S0): only when the local harness output exists
const GOLD = '/workspace/golden';
const haveGold = fs.existsSync(`${GOLD}/latest.json`) && fs.existsSync(`${GOLD}/baseline-fix40/results.json`);
test('golden set: live-text metric does not fall below the fix40 baseline', { skip: !haveGold && 'golden harness output not present' }, () => {
  const base = JSON.parse(fs.readFileSync(`${GOLD}/baseline-fix40/results.json`, 'utf8')).summary;
  const now = JSON.parse(fs.readFileSync(`${GOLD}/latest.json`, 'utf8')).summary;
  assert.ok(now.textMetric >= base.textMetric, `${now.textMetric} < ${base.textMetric}`);
});

test('#6 a dark editor background is never put behind dark letters (readability guard)', async () => {
  const { applySectionBoxStyle } = await import('../src/ui/modals/ae/aeOcr.js');
  const run = (ink) => {
    const cls = new Set();
    const paper = { style: {}, _ink: ink };
    globalThis.NodeFilter = { SHOW_TEXT: 4 };
    globalThis.document = { createTreeWalker: (el) => { let k = 0; const nodes = [{ nodeValue: 'notebooks.', parentElement: { _c: el._ink } }]; return { nextNode: () => nodes[k++] || null }; } };
    globalThis.getComputedStyle = (e) => ({ color: e._c });
    const ed = { paper, el: { classList: { add: (c) => cls.add(c), remove: (...c) => c.forEach((x) => cls.delete(x)) } } };
    applySectionBoxStyle({ o: { w: 400, boxFillHex: '#000000' }, ed, model: { paras: [{}, {}, {}, {}] }, rowEl: null }, {}, () => 1, null);
    delete globalThis.document; delete globalThis.getComputedStyle; delete globalThis.NodeFilter;
    return { bg: paper.style.backgroundColor || '', dark: cls.has('te-bg-dark') };
  };
  // fix100: dark ink on a dark box no longer drops the box; the box keeps its hue family
  // and is lightened just enough (WCAG >= 4.5) so the real ink colour stays readable.
  const dark = run('rgb(27, 32, 48)');
  assert.equal(dark.dark, false);
  assert.match(dark.bg, /^#[0-9a-f]{6}$/);
  const n = parseInt(dark.bg.slice(1), 16);
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const lb = L(n >> 16, (n >> 8) & 255, n & 255), li = L(27, 32, 48);
  assert.ok((Math.max(lb, li) + 0.05) / (Math.min(lb, li) + 0.05) >= 4.5, 'box must contrast the dark ink');
  assert.deepEqual(run('rgb(255, 255, 255)'), { bg: '#000000', dark: true });
});
