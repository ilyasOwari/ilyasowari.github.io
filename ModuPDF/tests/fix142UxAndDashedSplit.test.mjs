// fix142: Ribbon Akış balance & icon, shape bar non-overlapping placement + hold-to-repeat thickness,
// contextMenu hides unavailable bgMenu, and storySplit keeps dashed/dotted border loops intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { stripPlanLayerForWorker } from '../src/engines/story/storyPixelBridge.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';
import { FloatingToolbar } from '../src/ui/workspace/floatingToolbar.js';
import { ShapePropsBar } from '../src/ui/workspace/shapePropsBar.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix142.1: Ribbon buttons share balanced width/gap across groups (fix170) and custom freeFlow icon', () => {
  const css = read('../src/styles/ribbon.css');
  assert.match(css, /\.rb-items\s*\{\s*display:\s*flex;\s*align-items:\s*center;\s*gap:\s*2px;/);
  assert.ok(!css.includes('.rb-group[data-group=flow] .rb-btn'), 'oversized flow width override removed in fix170');
  const icons = read('../assets/icons/icons.js');
  assert.match(icons, /freeFlow:\s*'<path d="M12\.5 11V6/);
});

test('fix142.2: FloatingToolbar places ShapePropsBar outside the shape without overlapping it', () => {
  const src = read('../src/ui/workspace/floatingToolbar.js');
  assert.match(src, /const useAnchor = !isSingleShape &&/);
  assert.match(src, /if \(isSingleShape\) \{/);
  assert.match(src, /if \(!isSingleShape && cornerOverlapArea\(left, top\) > 0\)/);

  // Runtime check with minimal DOM stubs
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNode = globalThis.Node;
  const prevInnerW = globalThis.innerWidth;
  const prevInnerH = globalThis.innerHeight;
  const mkEl = (tag) => {
    const cls = new Set();
    const el = {
      tagName: tag.toUpperCase(), style: { setProperty(k, v) { this[k] = v; } }, dataset: {}, children: [],
      hidden: false, parentNode: null, offsetWidth: 320, offsetHeight: 54,
      classList: { toggle: (k, f) => (f ? cls.add(k) : cls.delete(k)), add: (k) => cls.add(k), remove: (k) => cls.delete(k), contains: (k) => cls.has(k) },
      addEventListener() {}, removeEventListener() {}, setAttribute() {},
      append(...xs) { this.children.push(...xs); for (const x of xs) if (x && typeof x === 'object') x.parentNode = this; },
      querySelector() { return null; }, querySelectorAll() { return []; }, remove() { this.parentNode = null; },
    };
    return el;
  };
  globalThis.Node = function Node() {};
  globalThis.document = { body: mkEl('body'), createElement: mkEl, createTextNode: (t) => ({ textContent: t }) };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.innerWidth = 1280;
  globalThis.innerHeight = 800;
  try {
    const blk = { id: 'sh1', x: 200, y: 300, bw: 180, bh: 140, s: 1, inserted: { type: 'shape', shape: 'rect', stroke: '#2563eb', strokeWidth: 2, opacity: 1 } };
    const pg = { id: 'p1', w: 595, h: 842, blocks: [blk] };
    const app = {
      zoom: 1,
      session: { pages: [pg], selection: { pageId: 'p1', ids: new Set(['sh1']) }, tool: 'select', pageById: () => pg },
      workspace: {
        el: { getBoundingClientRect: () => ({ left: 200, top: 100, right: 1200, bottom: 780, width: 1000, height: 680 }) },
        view: () => ({ z: 1, el: { getBoundingClientRect: () => ({ left: 300, top: 120 }) } }),
      },
      cmdState: () => ({ enabled: true }),
    };
    const ftb = new FloatingToolbar(app);
    ftb.setAnchor('p1', { x: 280, y: 360 }); // click inside shape must be ignored
    ftb.show();
    const barL = parseFloat(ftb.el.style.left);
    const barT = parseFloat(ftb.el.style.top);
    const box = { x0: 500, y0: 420, x1: 680, y1: 560 }; // 300+200..300+380, 120+300..120+440
    const overlaps = !(barL + 320 <= box.x0 || barL >= box.x1 || barT + 54 <= box.y0 || barT >= box.y1);
    assert.equal(overlaps, false, `bar (${barL},${barT}) must not overlap shape box ${JSON.stringify(box)}`);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Node = prevNode;
    globalThis.innerWidth = prevInnerW;
    globalThis.innerHeight = prevInnerH;
  }
});

test('fix142.3: ShapePropsBar thickness stepper repeats on hold and commits a single undo step on release', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNode = globalThis.Node;
  const winListeners = new Map();
  const mkEl = (tag) => {
    const listeners = new Map();
    const cls = new Set();
    const el = {
      tagName: tag.toUpperCase(), style: { setProperty(k, v) { this[k] = v; } }, dataset: {}, children: [],
      hidden: false, disabled: false, textContent: '', value: '',
      classList: { toggle: (k, f) => (f ? cls.add(k) : cls.delete(k)), add: (k) => cls.add(k), remove: (k) => cls.delete(k), contains: (k) => cls.has(k) },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener() {},
      emit(t, ev = {}) { for (const fn of listeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev }); },
      append(...xs) { this.children.push(...xs); },
      setAttribute() {}, setPointerCapture() {}, releasePointerCapture() {},
    };
    return el;
  };
  globalThis.Node = function Node() {};
  globalThis.document = { createElement: mkEl, createTextNode: (t) => ({ textContent: t }) };
  globalThis.window = {
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = winListeners.get(t) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); },
  };
  try {
    const blk = { id: 'sh1', x: 50, y: 50, bw: 100, bh: 100, s: 1, inserted: { type: 'shape', shape: 'rect', stroke: '#000000', strokeWidth: 2, opacity: 1 } };
    const pg = { id: 'p1', w: 595, h: 842, blocks: [blk] };
    let commits = 0;
    const app = {
      session: { pages: [pg] },
      controller: { commit(_p, _lbl, fn) { commits++; return fn(pg); } },
      workspace: { view: () => null },
    };
    const bar = new ShapePropsBar(app);
    bar.sync(pg, blk);
    bar.widthPlus.emit('pointerdown', { button: 0, pointerId: 1 });
    await new Promise((r) => setTimeout(r, 520));
    for (const fn of [...(winListeners.get('pointerup') || [])]) fn({});
    assert.ok(blk.inserted.strokeWidth >= 4, `expected rapid increment >= 4, got ${blk.inserted.strokeWidth}`);
    assert.equal(commits, 1, 'hold-to-repeat must commit as ONE undo step');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Node = prevNode;
  }
});

test('fix142.4: blockMenuItems hides Arka planı kaldır when bgMenu is unavailable', () => {
  const b1 = { id: 'b1', x: 50, y: 50, bw: 100, bh: 40, s: 1, parts: [] };
  const pg = { id: 'p1', w: 595, h: 842, blocks: [b1] };
  const mkApp = (bgEnabled) => ({
    session: { freeFlow: true, pages: [pg], selection: { pageId: pg.id, ids: new Set(['b1']) } },
    selBlocks: () => [b1],
    cmdState: (c) => ({ enabled: c === 'bgMenu' ? bgEnabled : true }),
  });
  const hidden = blockMenuItems(mkApp(false), pg, true).filter((x) => x !== '-');
  assert.equal(hidden.some((x) => x.label === 'Arka planı kaldır'), false);
  const shown = blockMenuItems(mkApp(true), pg, true).filter((x) => x !== '-');
  assert.equal(shown.some((x) => x.label === 'Arka planı kaldır'), true);
});

test('fix142.5: splitPieces keeps dashed rounded rectangle built from 8 separate segments as 1 intact island', () => {
  const W = 120, H = 120;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const paintSeg = (x0, y0, x1, y1, dash = true) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (dash && ((x + y) % 5 >= 3)) continue; // dashed pattern with 2px gaps
        const i = (y * W + x) * 4;
        rgba[i] = 30; rgba[i + 1] = 30; rgba[i + 2] = 30; rgba[i + 3] = 255;
      }
    }
  };
  // 8 separate dashed stroke segments around (30,30)-(70,70), leaving 3px gaps at corners/sides
  const segs = [
    [34, 30, 48, 30], [52, 30, 66, 30], // top
    [34, 70, 48, 70], [52, 70, 66, 70], // bottom
    [30, 34, 30, 48], [30, 52, 30, 66], // left
    [70, 34, 70, 48], [70, 52, 70, 66], // right (thin 1px edge)
  ];
  segs.forEach(([x0, y0, x1, y1]) => paintSeg(x0, y0, x1, y1, true));
  const objs = segs.map(([x0, y0, x1, y1], idx) => ({
    kind: 'path', op: idx, fill: false, stroke: true, dash: true, rgb: [30, 30, 30], lw: 1, evenOdd: false,
    b: { x0, y0, x1: x1 + 1, y1: y1 + 1 }, subs: [[[x0 + 0.5, y0 + 0.5], [x1 + 0.5, y1 + 0.5]]],
  }));
  const res = splitPieces(rgba, W, H, W, H, { objs });
  assert.equal(res.islands.length, 1, `expected 1 intact dashed box island, got ${JSON.stringify(res.islands)}`);
  const box = res.islands[0];
  assert.ok(box.x <= 30 && box.y <= 30 && box.x + box.w >= 70 && box.y + box.h >= 70, `full box preserved: ${JSON.stringify(box)}`);
});

test('fix143: stripPlanLayerForWorker preserves dash and hollow dashed box stays separate from adjacent icon', () => {
  const stripped = stripPlanLayerForWorker({
    objs: [{ kind: 'path', b: { x0: 0, y0: 0, x1: 10, y1: 10 }, op: 1, fill: false, stroke: true, dash: true, rgb: [0, 0, 0], lw: 1 }],
  });
  assert.equal(stripped.objs[0].dash, true, 'dash flag must survive worker serialization');

  const W = 140, H = 90;
  const rgba = new Uint8ClampedArray(W * H * 4);
  // Adjacent icon on the left (x: 15..53, y: 20..58)
  for (let y = 20; y <= 58; y++) for (let x = 15; x <= 53; x++) {
    const i = (y * W + x) * 4; rgba[i] = 200; rgba[i + 1] = 150; rgba[i + 2] = 40; rgba[i + 3] = 255;
  }
  // Hollow dashed box 4pt to the right (x: 57..89, y: 24..56), made of 8 dashed strokes
  const segs = [
    [61, 24, 72, 24], [75, 24, 85, 24],
    [61, 56, 72, 56], [75, 56, 85, 56],
    [57, 28, 57, 39], [57, 42, 57, 52],
    [89, 28, 89, 39], [89, 42, 89, 52],
  ];
  for (const [x0, y0, x1, y1] of segs) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if ((x + y) % 5 >= 3) continue;
      const i = (y * W + x) * 4; rgba[i] = 30; rgba[i + 1] = 30; rgba[i + 2] = 30; rgba[i + 3] = 255;
    }
  }
  const objs = [
    { kind: 'image', op: 0, fill: false, stroke: false, dash: false, b: { x0: 15, y0: 20, x1: 54, y1: 59 } },
    ...segs.map(([x0, y0, x1, y1], idx) => ({
      kind: 'path', op: idx + 1, fill: false, stroke: true, dash: true, rgb: [30, 30, 30], lw: 1,
      b: { x0, y0, x1: x1 + 1, y1: y1 + 1 }, subs: [[[x0 + 0.5, y0 + 0.5], [x1 + 0.5, y1 + 0.5]]],
    })),
  ];
  const res = splitPieces(rgba, W, H, W, H, stripPlanLayerForWorker({ objs, groups: [] }));
  assert.equal(res.islands.length, 2, `icon and hollow dashed box stay 2 intact islands: ${JSON.stringify(res.islands)}`);
  const box = res.islands.find((i) => i.x >= 55);
  assert.ok(box && box.w >= 30 && box.h >= 30, `intact independent dashed box: ${JSON.stringify(box)}`);
});
