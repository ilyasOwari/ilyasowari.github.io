// Color emoji grapheme detection, lazy-loaded MIT-licensed Microsoft Fluent Emoji
// Color (SVG) assets, and high-DPI PNG XObject embedding for PDF export.
// Zero external dependencies and zero startup overhead: SVGs live in assets/emojis/
// and are fetched only when the Emoji menu opens, an emoji renders, or PDF exports.
import { mul } from '../../core/geometry.js';

const segm = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

export const EMOJI_FONT_STACK = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

export const FLUENT_EMOJI_KEYS = new Set([
  '1f600', '1f603', '1f604', '1f601', '1f606', '1f605', '1f923', '1f602', '1f642', '1f643', '1f609', '1f60a',
  '1f607', '1f970', '1f60d', '1f929', '1f618', '1f617', '1f61a', '1f60b', '1f61b', '1f61c', '1f92a', '1f61d',
  '1f917', '1f92d', '1f92b', '1f914', '1f60e', '1f913', '1f9d0', '1f973', '1f910', '1f928', '1f610', '1f611',
  '1f636', '1f60f', '1f612', '1f644', '1f62c', '1f60c', '1f614', '1f62a', '1f924', '1f634', '1f637', '1f912',
  '1f915', '1f922', '1f92e', '1f927', '1f975', '1f976', '1f635', '1f92f', '1f615', '1f61f', '1f641', '1f62e',
  '1f62f', '1f632', '1f633', '1f97a', '1f628', '1f630', '1f625', '1f613', '1f622', '1f62d', '1f631', '1f616',
  '1f624', '1f620', '1f621', '1f92c', '1f920', '1f921', '1f47b', '1f916', '1f44d', '1f44e', '1f44f', '1f64c',
  '1f91d', '1f64f', '1f44b', '270c', '1f91e', '1f91f', '1f918', '1f44c', '1f90f', '1f448', '1f449', '1f446',
  '1f447', '261d', '1f4aa', '270d', '1f4da', '1f4d6', '1f4dd', '270f', '1f58a', '1f58d', '1f4cf', '1f4d0',
  '1f4ce', '1f4cc', '2702', '1f5c2', '1f4c5', '1f3eb', '1f393', '1f52c', '1f52d', '1f9ea', '1f9ec', '1f30d',
  '1f9ed', '1f4a1', '1f9e0', '1f9ee', '1f3c6', '1f947', '1f948', '1f949', '1f3c5', '1f396', '2b50', '1f31f',
  '2728', '1f4ab', '1f389', '1f38a', '1f388', '1f381', '1f380', '1f451', '1f48e', '1f525', '1f4af', '1f3af',
  '2764', '1f9e1', '1f49b', '1f49a', '1f499', '1f49c', '1f5a4', '1f90d', '1f90e', '1f494', '1f495', '1f496',
  '1f497', '1f493', '1f498', '1f49d', '1f534', '1f7e0', '1f7e1', '1f7e2', '1f535', '1f7e3', '2600', '1f324',
  '26c5', '1f327', '26c8', '1f308', '2744', '1f338', '1f33b', '1f339', '1f340', '1f333', '1f34e', '1f355',
  '2615', '26bd', '1f3c0', '1f3b5', '1f3a8', '1f680',
]);

export function splitGraphemes(str) {
  if (!str) return [];
  if (segm) return Array.from(segm.segment(str), (s) => s.segment);
  return Array.from(str);
}

// True for color emoji grapheme clusters; false for monochrome text symbols
// (ticks, arrows, math, geometry, currency, etc.) so they stay crisp vector/font glyphs.
export function isColorEmoji(seg) {
  if (!seg) return false;
  if (/\uFE0F|\u200D|\u20E3/.test(seg)) return /\p{Extended_Pictographic}|[\d#*]/u.test(seg);
  if (/^\p{RI}\p{RI}$/u.test(seg)) return true;
  return /\p{Emoji_Presentation}/u.test(seg);
}

// Normalized lowercase hex codepoint key (stripping FE0F variation selector).
export function emojiCodeKey(emoji) {
  if (!emoji) return '';
  return Array.from(emoji)
    .map((ch) => (ch.codePointAt(0) || 0).toString(16))
    .filter((cp) => cp !== 'fe0f')
    .join('-');
}


// Pre-rendered single PNG sprite sheet (16x12, 48x48px per cell) for instant Emoji popover rendering.
export const EMOJI_SPRITE_URL = 'assets/emojis/emoji-sprite.png';
export const EMOJI_SPRITE_COLS = 16;
export const EMOJI_SPRITE_ROWS = 12;
export const EMOJI_SPRITE_CELL = 48;
const FLUENT_EMOJI_INDEX = new Map([...FLUENT_EMOJI_KEYS].map((k, i) => [k, i]));

export function fluentEmojiSpritePos(emoji) {
  const key = emojiCodeKey(emoji);
  if (!key || !FLUENT_EMOJI_INDEX.has(key)) return null;
  const idx = FLUENT_EMOJI_INDEX.get(key);
  return {
    idx,
    col: idx % EMOJI_SPRITE_COLS,
    row: Math.floor(idx / EMOJI_SPRITE_COLS),
    cols: EMOJI_SPRITE_COLS,
    rows: EMOJI_SPRITE_ROWS,
    cell: EMOJI_SPRITE_CELL,
    url: EMOJI_SPRITE_URL,
  };
}

// Relative URL for a curated MIT-licensed Fluent Emoji Color SVG, or null if unlisted.
export function fluentEmojiUrl(emoji) {
  const key = emojiCodeKey(emoji);
  return key && FLUENT_EMOJI_KEYS.has(key) ? `assets/emojis/${key}.svg` : null;
}

// Maps Array.from(text) start index -> { emoji, len } for every color emoji cluster in text.
export function emojiSpanMap(text) {
  const out = new Map();
  if (!text) return out;
  let ci = 0;
  for (const seg of splitGraphemes(text)) {
    const len = Array.from(seg).length;
    if (isColorEmoji(seg)) out.set(ci, { emoji: seg, len });
    ci += len;
  }
  return out;
}

export function emojiAdvance() {
  return 1.08;
}

const fluentImgPromises = new Map();
const fluentImgReady = new Map();

export function getLoadedFluentEmojiImage(emoji) {
  const key = emojiCodeKey(emoji);
  const img = key ? fluentImgReady.get(key) : null;
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

export function loadFluentEmojiImage(emoji) {
  const url = fluentEmojiUrl(emoji);
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  const key = emojiCodeKey(emoji);
  if (fluentImgPromises.has(key)) return fluentImgPromises.get(key);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      fluentImgReady.set(key, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  fluentImgPromises.set(key, p);
  return p;
}

export async function preloadFluentEmojis(emojis) {
  const unique = new Set();
  for (const em of emojis || []) {
    if (fluentEmojiUrl(em)) unique.add(em);
  }
  if (!unique.size) return;
  await Promise.all([...unique].map((em) => loadFluentEmojiImage(em)));
}


// Cached pre-rasterized bitmaps for smooth 60 FPS stage/canvas rendering & dragging
// (avoids Chrome re-rasterizing complex multi-gradient SVGs on every move frame).
const stageBitmapCache = new Map();
const stageDataUrlCache = new Map();

export function getCachedFluentEmojiBitmap(emoji, px = 128) {
  const key = emojiCodeKey(emoji);
  if (!key || typeof document === 'undefined' || !document.createElement) return null;
  const cKey = `${key}@${px}`;
  if (stageBitmapCache.has(cKey)) return stageBitmapCache.get(cKey);
  const img = getLoadedFluentEmojiImage(emoji);
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const pad = Math.round(px * 0.04);
  ctx.drawImage(img, pad, pad, px - pad * 2, px - pad * 2);
  stageBitmapCache.set(cKey, c);
  return c;
}

export function getCachedFluentEmojiBitmapUrl(emoji, px = 128) {
  const key = emojiCodeKey(emoji);
  if (!key) return null;
  const cKey = `${key}@${px}`;
  if (stageDataUrlCache.has(cKey)) return stageDataUrlCache.get(cKey);
  const bmp = getCachedFluentEmojiBitmap(emoji, px);
  if (!bmp) return null;
  try {
    const url = bmp.toDataURL('image/png');
    if (url && url.startsWith('data:image/png')) {
      stageDataUrlCache.set(cKey, url);
      return url;
    }
  } catch { /* ignore */ }
  return null;
}

export async function ensureFluentEmojiBitmapUrl(emoji, px = 128) {
  const cached = getCachedFluentEmojiBitmapUrl(emoji, px);
  if (cached) return cached;
  const img = await loadFluentEmojiImage(emoji);
  if (!img) return fluentEmojiUrl(emoji);
  return getCachedFluentEmojiBitmapUrl(emoji, px) || fluentEmojiUrl(emoji);
}

// Minimal valid 4x4 amber-gold RGBA PNG fallback for headless Node unit tests (no DOM canvas).
const FALLBACK_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAHklEQVR42mP8z8DwnwEJMDIyMiALgjlwDpgDFwAALf4E/U7H+kIAAAAASUVORK5CYII=';

function base64ToBytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  return new Uint8Array(0);
}

const pngCache = new Map();
let customRasterizer = null;

export function setEmojiRasterizer(fn) {
  customRasterizer = typeof fn === 'function' ? fn : null;
  pngCache.clear();
}

function drawEmojiToCanvasBytes(emoji, px, fluentImg) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, px, px);
  if (fluentImg && fluentImg.naturalWidth > 0) {
    const pad = Math.round(px * 0.04);
    const drawSz = px - pad * 2;
    ctx.drawImage(fluentImg, pad, pad, drawSz, drawSz);
  } else {
    ctx.font = `${Math.round(px * 0.8)}px ${EMOJI_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, px / 2, px * 0.53);
  }
  const url = c.toDataURL('image/png');
  const idx = url.indexOf(',');
  return idx > 0 ? base64ToBytes(url.slice(idx + 1)) : null;
}

// Synchronous PNG rasterizer (uses cached Fluent SVG Image if ready, else system font / Node fallback).
export function rasterizeEmojiPng(emoji, px = 128) {
  const key = `${emoji}@${px}`;
  if (pngCache.has(key)) return pngCache.get(key);
  let bytes = null;
  if (customRasterizer) {
    bytes = customRasterizer(emoji, px);
  } else {
    bytes = drawEmojiToCanvasBytes(emoji, px, getLoadedFluentEmojiImage(emoji));
  }
  if (!bytes || !bytes.length) bytes = base64ToBytes(FALLBACK_PNG_B64);
  pngCache.set(key, bytes);
  return bytes;
}

// Async high-DPI PNG rasterizer: awaits lazy-loaded Fluent Emoji Color SVG before
// drawing onto an offscreen canvas; falls back cleanly to system font for unlisted emojis.
export async function rasterizeEmojiPngAsync(emoji, px = 256) {
  const key = `${emoji}@${px}`;
  if (pngCache.has(key)) return pngCache.get(key);
  let bytes = null;
  if (customRasterizer) {
    bytes = await customRasterizer(emoji, px);
  } else if (typeof document !== 'undefined' && document.createElement) {
    const fluentImg = await loadFluentEmojiImage(emoji);
    bytes = drawEmojiToCanvasBytes(emoji, px, fluentImg);
  }
  if (!bytes || !bytes.length) bytes = base64ToBytes(FALLBACK_PNG_B64);
  pngCache.set(key, bytes);
  return bytes;
}

const docEmbedCache = new WeakMap();

export async function embedEmojiXObject(doc, emoji) {
  let map = docEmbedCache.get(doc);
  if (!map) { map = new Map(); docEmbedCache.set(doc, map); }
  if (!map.has(emoji)) {
    map.set(emoji, (async () => {
      const bytes = await rasterizeEmojiPngAsync(emoji, 256);
      return doc.embedPng(bytes);
    })());
  }
  return map.get(emoji);
}

// PDF draw op for a color emoji placed in UI space, transformed by an.Minv into PDF user space.
export function emojiUserSpaceOp(x, y, size, name, Minv, gs, f) {
  const w = size * 1.04;
  const h = size * 1.04;
  const x0 = x + size * 0.02;
  const y0 = y - size * 0.86;
  const m = mul([w, 0, 0, -h, x0, y0 + h], Minv);
  return `q ${gs}${m.map(f).join(' ')} cm /${name} Do Q`;
}

// PDF draw op for a color emoji inside an inserted text box (already in UI space).
export function emojiUiSpaceOp(x, y, size, name, gs, f) {
  const w = size * 1.04;
  const h = size * 1.04;
  const x0 = x + size * 0.02;
  const y0 = y - size * 0.86;
  return `q ${gs}${f(w)} 0 0 ${f(-h)} ${f(x0)} ${f(y0 + h)} cm /${name} Do Q`;
}
