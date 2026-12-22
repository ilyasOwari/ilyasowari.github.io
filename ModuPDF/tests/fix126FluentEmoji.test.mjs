import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { EMOJI_CATEGORIES } from '../src/ui/modals/ae/aeSymbolEmojiPop.js';
import {
  FLUENT_EMOJI_KEYS,
  emojiCodeKey,
  fluentEmojiUrl,
  rasterizeEmojiPngAsync,
  setEmojiRasterizer,
  embedEmojiXObject,
} from '../src/engines/text/emojiGlyphs.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('fix126: 100% of curated emojis map to valid MIT-licensed Microsoft Fluent Emoji Color SVGs in assets/emojis/', () => {
  const allEmojis = EMOJI_CATEGORIES.flatMap((c) => c.items);
  assert.equal(allEmojis.length, 186, 'expected 186 curated emojis');
  assert.equal(new Set(allEmojis).size, 186, 'expected all curated emojis to be unique');

  const licPath = path.join(ROOT, 'assets', 'emojis', 'LICENSE');
  assert.ok(fs.existsSync(licPath), 'assets/emojis/LICENSE must exist');
  const licTxt = fs.readFileSync(licPath, 'utf8');
  assert.match(licTxt, /MIT License/i);
  assert.match(licTxt, /Microsoft/i);

  for (const em of allEmojis) {
    const url = fluentEmojiUrl(em);
    assert.ok(url && url.startsWith('assets/emojis/') && url.endsWith('.svg'), `missing Fluent URL for ${em}`);
    const abs = path.join(ROOT, url);
    assert.ok(fs.existsSync(abs), `missing SVG file on disk: ${url} for ${em}`);
    const svg = fs.readFileSync(abs, 'utf8');
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `invalid SVG content in ${url}`);
  }
  assert.equal(FLUENT_EMOJI_KEYS.size, 186);
});

test('fix126: emojiCodeKey strips FE0F consistently and unlisted emojis return null for graceful fallback', () => {
  assert.equal(emojiCodeKey('😀'), '1f600');
  assert.equal(emojiCodeKey('❤️'), '2764');
  assert.equal(emojiCodeKey('❤'), '2764');
  assert.equal(fluentEmojiUrl('❤️'), 'assets/emojis/2764.svg');
  assert.equal(fluentEmojiUrl('❤'), 'assets/emojis/2764.svg');
  assert.equal(fluentEmojiUrl('☀️'), 'assets/emojis/2600.svg');
  assert.equal(fluentEmojiUrl('🦄'), null);
});

test('fix126: lazy-loading — zero emoji SVG markup inlined in src/ and picker uses loading="lazy"', () => {
  const glyphsSrc = fs.readFileSync(path.join(ROOT, 'src/engines/text/emojiGlyphs.js'), 'utf8');
  const popSrc = fs.readFileSync(path.join(ROOT, 'src/ui/modals/ae/aeSymbolEmojiPop.js'), 'utf8');
  assert.equal(glyphsSrc.includes('<svg'), false, 'emojiGlyphs.js must not inline SVG files');
  assert.ok(glyphsSrc.length < 15000, 'emojiGlyphs.js must stay lightweight');
  assert.ok(popSrc.includes("loading: 'lazy'") || popSrc.includes('ae-emoji-spr'), 'aeSymbolEmojiPop.js must lazy-load emoji imgs or use pre-rendered sprite sheet');
  assert.ok(popSrc.includes('fluentEmojiUrl') || popSrc.includes('fluentEmojiSpritePos'), 'aeSymbolEmojiPop.js must use fluentEmojiUrl or fluentEmojiSpritePos');
});

test('fix126: rasterizeEmojiPngAsync and embedEmojiXObject rasterize at 256px and embed valid PNG XObjects', async () => {
  let calledSize = 0;
  const stubPng = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x04,
    0x08, 0x06, 0x00, 0x00, 0x00, 0xa9, 0xf1, 0x9e, 0x7e, 0x00, 0x00, 0x00,
    0x1e, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0xfc, 0xcf, 0xc0, 0xf0,
    0x9f, 0x01, 0x09, 0x30, 0x32, 0x32, 0x32, 0x20, 0x0b, 0x82, 0x39, 0x70,
    0x0e, 0x98, 0x03, 0x17, 0x00, 0x00, 0x2d, 0xfe, 0x04, 0xfd, 0x4e, 0xc7,
    0xfa, 0x42, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
    0x60, 0x82,
  ]);
  setEmojiRasterizer(async (_em, px) => {
    calledSize = px;
    return stubPng;
  });
  try {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Hi', { x: 20, y: 160, size: 12, font: helv });
    const img = await embedEmojiXObject(doc, '😀');
    assert.equal(calledSize, 256, 'embedEmojiXObject should rasterize at 256px');
    assert.ok(img && img.ref, 'embedEmojiXObject must return embedded PNG image');
    const raw = await rasterizeEmojiPngAsync('🥳', 256);
    assert.equal(raw[0], 0x89);
    assert.equal(raw[1], 0x50);
  } finally {
    setEmojiRasterizer(null);
  }
});

test('fix126: i18n tr/en keys stay 1:1 and modified source files stay <= 750 lines', () => {
  const trKeys = Object.keys(tr).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(trKeys, enKeys);
  for (const rel of [
    'src/engines/text/emojiGlyphs.js',
    'src/ui/modals/ae/aeSymbolEmojiPop.js',
    'src/ui/workspace/insertedSvg.js',
    'src/ui/workspace/insertedPaint.js',
    'src/styles/modals.css',
  ]) {
    const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n').length;
    assert.ok(lines <= 750, `${rel} exceeded 750 lines (${lines})`);
  }
});
