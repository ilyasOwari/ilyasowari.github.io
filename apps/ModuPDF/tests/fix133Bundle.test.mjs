import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import {
  FLUENT_EMOJI_KEYS,
  EMOJI_SPRITE_URL,
  EMOJI_SPRITE_COLS,
  EMOJI_SPRITE_ROWS,
  fluentEmojiSpritePos,
  emojiCodeKey,
} from '../src/engines/text/emojiGlyphs.js';
import { hasVectorGlyph, vectorGlyphOps } from '../src/engines/text/vectorGlyphs.js';
import { EMOJI_CATEGORIES } from '../src/ui/modals/ae/aeSymbolEmojiPop.js';
import {
  SYMBOL_CATEGORIES,
  SYMBOL_TIPS,
  symbolTooltip,
  RECENT_SYMBOLS_KEY,
  MAX_RECENT_SYMBOLS,
  loadRecentSymbols,
  recordRecentSymbol,
} from '../src/ui/modals/ae/aeSymbolCatalog.js';
import {
  mergeCellsIntoOneCell,
  classifyProximity,
  readingOrderBands,
} from '../src/ui/modals/ae/aeAdjacentMerge.js';
import {
  filterMergeableTextBlocks,
  mergeInsertedTextBlocksInPage,
} from '../src/app/mergeTextCellCommand.js';
import { Controller } from '../src/core/controller.js';
import { History } from '../src/core/history.js';

const cell = (id, x, y, w, h, text, st = null) => ({
  id, x, y, w, h,
  paras: text == null ? [] : [{ text, marker: false, ...(st ? { st } : {}) }],
});

// ---- Part 1: Emoji Sprite + High-Res PDF Export ----
test('Part 1: Emoji sprite PNG exists and every one of 186 emojis maps deterministically', () => {
  const spritePath = new URL('../' + EMOJI_SPRITE_URL, import.meta.url);
  assert.equal(fs.existsSync(spritePath), true, 'emoji-sprite.png must exist');
  const bytes = fs.readFileSync(spritePath);
  // PNG magic header
  assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(FLUENT_EMOJI_KEYS.size, 186);
  const allEmojis = EMOJI_CATEGORIES.flatMap((c) => c.items);
  assert.equal(allEmojis.length, 186);
  const seenIdx = new Set();
  for (const em of allEmojis) {
    const pos = fluentEmojiSpritePos(em);
    assert.ok(pos, 'missing sprite pos for ' + em + ' (' + emojiCodeKey(em) + ')');
    assert.ok(pos.col >= 0 && pos.col < EMOJI_SPRITE_COLS);
    assert.ok(pos.row >= 0 && pos.row < EMOJI_SPRITE_ROWS);
    seenIdx.add(pos.idx);
  }
  assert.equal(seenIdx.size, 186);
  // High-res 256px PDF export path stays untouched
  const egSrc = fs.readFileSync(new URL('../src/engines/text/emojiGlyphs.js', import.meta.url), 'utf8');
  assert.match(egSrc, /rasterizeEmojiPngAsync\(emoji,\s*256\)/);
  // Popover caches DOM (hides instead of destroying) and uses sprite
  const popSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeSymbolEmojiPop.js', import.meta.url), 'utf8');
  assert.match(popSrc, /cachedPops/);
  assert.match(popSrc, /ae-emoji-spr/);
  // Stage SVG uses cached bitmap URL instead of raw SVG
  const svgSrc = fs.readFileSync(new URL('../src/ui/workspace/insertedSvg.js', import.meta.url), 'utf8');
  assert.match(svgSrc, /ensureFluentEmojiBitmapUrl/);
});

// ---- Part 2: Symbols Upgrade (~87 symbols, 5 categories, tooltips, recents, PDF vector glyphs) ----
test('Part 2: Symbols catalog has 5 categories, 87 symbols, 2-char °C/°F, and 100% TR/EN tooltips', () => {
  assert.equal(SYMBOL_CATEGORIES.length, 5);
  const all = SYMBOL_CATEGORIES.flatMap((c) => c.items);
  assert.equal(all.length, 87);
  assert.ok(all.includes('°C') && all.includes('°F'));
  assert.ok(!all.includes('℃') && !all.includes('℉'), 'must not use single-char ℃/℉');
  for (const sym of all) {
    const tip = SYMBOL_TIPS[sym];
    assert.ok(tip && tip.tr && tip.en, 'missing bilingual tooltip for ' + sym);
    assert.equal(symbolTooltip(sym, 'tr'), tip.tr);
    assert.equal(symbolTooltip(sym, 'en'), tip.en);
  }
  for (const cat of SYMBOL_CATEGORIES) {
    assert.equal(typeof tr[cat.key], 'string');
    assert.equal(typeof en[cat.key], 'string');
  }
});

test('Part 2: Recent symbols localStorage ordering, dedup, and cap (9)', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  assert.deepEqual(loadRecentSymbols(mockStorage), []);
  const seq = ['✓', '→', '±', '°C', '₺', '≅', '‰', '⇌', '∅', '★', '→'];
  for (const s of seq) recordRecentSymbol(s, mockStorage);
  const rec = loadRecentSymbols(mockStorage);
  assert.equal(rec.length, MAX_RECENT_SYMBOLS);
  assert.equal(rec[0], '→');
  assert.equal(rec[1], '★');
  assert.equal(new Set(rec).size, rec.length);
  assert.ok(store.has(RECENT_SYMBOLS_KEY));
});

test('Part 2: Vector glyph fallback covers all rare symbols missing from Carlito', () => {
  const rare = ['⊘', '∛', '⇌', '∅', '⇔', '↗', '↘', '≡', '≅', '☐', '☑', '☒', '✔', '✕', '✖', '★', '☆', '₺'];
  const toUser = (x, y) => [x, y];
  const fillColorOps = () => '0 0 0 rg';
  const f = (n) => Number(n).toFixed(2);
  for (const ch of rare) {
    assert.equal(hasVectorGlyph(ch), true, 'missing vector glyph for ' + ch);
    const ops = vectorGlyphOps(ch, 10, 20, 12, { op: 'rg', args: [0, 0, 0] }, false, '', toUser, null, fillColorOps, f);
    assert.ok(Array.isArray(ops) && ops.length > 0, 'empty vector ops for ' + ch);
  }
});

// ---- Part 3: Tek hücre yap (N) + Proximity Guidance + Main-Page Right-Click ----
test('Part 3: mergeCellsIntoOneCell preserves line structure (same row -> space, stacked -> newline) + bbox union + per-cell origRects', () => {
  const r1a = cell('r1a', 40, 80, 60, 16, 'Line1A', [{ a: 0, b: 6, s: { b: true } }]);
  const r1b = cell('r1b', 110, 80, 70, 16, 'Line1B');
  const r2a = cell('r2a', 40, 106, 80, 16, 'Line2A');
  const r2b = cell('r2b', 130, 106, 60, 16, 'Line2B');
  const plan = mergeCellsIntoOneCell([r2b, r1b, r2a, r1a]);
  assert.deepEqual(plan.order, ['r1a', 'r1b', 'r2a', 'r2b']);
  assert.equal(plan.primaryId, 'r1a');
  assert.equal(plan.paras.length, 2, 'two stacked rows must stay as 2 lines/paras');
  assert.equal(plan.paras[0].text, 'Line1A Line1B');
  assert.equal(plan.paras[1].text, 'Line2A Line2B');
  assert.deepEqual(plan.paras[0].st, [{ a: 0, b: 6, s: { b: true } }]);
  assert.deepEqual(plan.bbox, { x: 40, y: 80, w: 150, h: 42 });
  // origRects lists ONLY the 4 original cells, never the union bbox
  assert.equal(plan.origRects.length, 4);
  assert.deepEqual(plan.origRects.map((r) => r.id), ['r1a', 'r1b', 'r2a', 'r2b']);
});

test('Part 3: classifyProximity marks nearby candidates and dims distant/blocked ones without locking', () => {
  const a = cell('a', 40, 80, 70, 18, 'A');
  const near = cell('near', 120, 80, 70, 18, 'B');
  const far = cell('far', 440, 320, 70, 18, 'Z');
  const p1 = classifyProximity([a], [a, near, far], []);
  assert.equal(p1.nearbyIds.has('near'), true);
  assert.equal(p1.distantIds.has('far'), true);
  assert.equal(p1.needsConfirm, false);
  // Selecting a distant cell sets needsConfirm = true (still allowed with confirmation)
  const p2 = classifyProximity([a, far], [a, near, far], []);
  assert.equal(p2.needsConfirm, true);
  assert.equal(p2.reason, 'gap');
  // Selecting adjacent cells needsConfirm = false
  const p3 = classifyProximity([a, near], [a, near, far], []);
  assert.equal(p3.needsConfirm, false);
});

test('Part 3: Main-page text-only filter ignores photos/shapes/locked bg and single Ctrl+Z restores all blocks', () => {
  const bgImg = { id: 'img1', kind: 'inserted', x: 20, y: 20, bw: 300, bh: 200, s: 1, parts: [], inserted: { type: 'image', dataUrl: 'data:image/png;base64,AA==' } };
  const shape = { id: 'sh1', kind: 'inserted', x: 25, y: 25, bw: 80, bh: 40, s: 1, parts: [], inserted: { type: 'shape', shape: 'rect' } };
  const locked = { id: 'lk1', kind: 'inserted', x: 40, y: 40, bw: 100, bh: 20, s: 1, bgLocked: true, parts: [], inserted: { type: 'text', text: 'Locked', paras: [{ text: 'Locked' }] } };
  const t1 = { id: 't1', kind: 'inserted', x: 40, y: 70, bw: 90, bh: 18, s: 1, parts: [], inserted: { type: 'text', text: 'Hello', paras: [{ text: 'Hello', marker: false }] } };
  const t2 = { id: 't2', kind: 'inserted', x: 40, y: 98, bw: 95, bh: 18, s: 1, parts: [], inserted: { type: 'text', text: 'World', paras: [{ text: 'World', marker: false }] } };

  const filtered = filterMergeableTextBlocks([bgImg, shape, locked, t1, t2]);
  assert.deepEqual(filtered.map((b) => b.id), ['t1', 't2']);

  // Test atomic commit + z-order above overlapping image + single-step undo via Controller
  const page = { id: 'p1', blocks: [t1, bgImg, shape, locked, t2], deleted: [] };
  const session = { pages: [page], ensurePage() {}, pageById: () => page, history: new History() };
  const ctrl = new Controller(session, { emit() {} });
  let mergedId = null;
  ctrl.commit(page, 'mergeTextCell', (p) => {
    const out = mergeInsertedTextBlocksInPage(p, ['t1', 't2']);
    mergedId = out && out.id;
    return !!out;
  });
  assert.ok(mergedId);
  // Photo, shape, and locked block are untouched
  assert.ok(page.blocks.some((b) => b.id === 'img1'));
  assert.ok(page.blocks.some((b) => b.id === 'sh1'));
  assert.ok(page.blocks.some((b) => b.id === 'lk1'));
  assert.equal(page.blocks.some((b) => b.id === 't1' || b.id === 't2'), false);
  const mergedIdx = page.blocks.findIndex((b) => b.id === mergedId);
  const imgIdx = page.blocks.findIndex((b) => b.id === 'img1');
  assert.ok(mergedIdx > imgIdx, 'merged text block must sit ABOVE overlapping image');
  assert.equal(page.blocks[mergedIdx].inserted.text, 'Hello\nWorld');
  assert.equal(page.blocks[mergedIdx].inserted.box, undefined, 'transparent background preserved');

  // Single Ctrl+Z restores original t1 & t2 cleanly
  ctrl.undo();
  assert.equal(page.blocks.some((b) => b.id === 't1'), true);
  assert.equal(page.blocks.some((b) => b.id === 't2'), true);
  assert.equal(page.blocks.some((b) => b.id === mergedId), false);
});

test('i18n parity (1:1 tr/en) and 750-line file limit across all touched files', () => {
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  const files = [
    '../src/engines/text/emojiGlyphs.js',
    '../src/engines/text/vectorGlyphs.js',
    '../src/ui/workspace/insertedSvg.js',
    '../src/ui/workspace/insertedPaint.js',
    '../src/ui/modals/ae/aeSymbolCatalog.js',
    '../src/ui/modals/ae/aeSymbolEmojiPop.js',
    '../src/ui/modals/ae/aeAdjacentMerge.js',
    '../src/app/mergeTextCellCommand.js',
    '../src/ui/workspace/contextMenu.js',
    '../src/main.js',
    '../src/styles/workspace.css',
    '../src/i18n/tr.js',
    '../src/i18n/en.js',
  ];
  for (const f of files) {
    const n = fs.readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').length;
    assert.ok(n <= 750, f + ' exceeds 750 lines (' + n + ')');
  }
});
