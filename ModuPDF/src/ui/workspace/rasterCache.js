// Page rasters from pdf.js (original, clean background, or with background removed), per scale.
import { renderPage } from '../../engines/render/pdfjs.js';
import { dropClippedAway } from '../../engines/render/glyphGeom.js';
import { renderWhitePage, renderCleanPage } from '../../engines/render/preview.js';

// rasters that fell out of the cache, kept as PNG blobs: revisiting a page
// decodes one image instead of rendering the whole page again
const DEFAULT_RASTER_BUDGET = detectRasterBudget();
const stash = new Map(); let stashBytes = 0;
export function clearRasterStash() { stash.clear(); stashBytes = 0; }
export function _rasterStashSizeForTest() { return stash.size; }
export function detectRasterBudget(env = null) {
  const nav = (env && env.navigator) || (typeof navigator !== 'undefined' ? navigator : {});
  const mem = Number(nav.deviceMemory);
  if (Number.isFinite(mem) && mem > 0 && mem <= 4) {
    return { limit: 6, maxPixels: 24e6, stashMax: 32e6 };
  }
  return { limit: 10, maxPixels: 40e6, stashMax: 56e6 };
}
function stashRaster(k, c, stashMax = DEFAULT_RASTER_BUDGET.stashMax, onDone = null) {
  if (!c || !c.width || typeof c.toBlob !== 'function' || stash.has(k)) {
    if (onDone) onDone();
    return;
  }
  const g = c._glyphs || null;
  c.toBlob((blob) => {
    try {
      if (blob && !stash.has(k)) {
        stash.set(k, { blob, g }); stashBytes += blob.size;
        while (stashBytes > stashMax && stash.size > 1) { const [ok, ov] = stash.entries().next().value; stash.delete(ok); stashBytes = Math.max(0, stashBytes - ov.blob.size); }
      }
    } finally {
      if (onDone) onDone();
    }
  }, 'image/png');
}
async function unstashRaster(k, c) {
  const e = stash.get(k); if (!e) return null;
  stash.delete(k); stashBytes -= e.blob.size;
  const bm = await createImageBitmap(e.blob);
  c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); bm.close();
  if (e.g) c._glyphs = e.g;
  return c;
}

export class RasterCache {
  constructor(session, budget = null) {
    clearRasterStash();
    const b = budget || DEFAULT_RASTER_BUDGET;
    this.s = session;
    this.map = new Map();
    this.order = [];
    this.limit = b.limit || 10;
    this.maxPixels = b.maxPixels || 40e6;
    this.stashMax = b.stashMax || 56e6;
  }
  key(page, scale, mode) {
    const tag = mode === 'cleanWhite' ? 'cw' : (mode === 'clean' ? 'c' : (mode === 'live' ? 'L' : (mode ? '1' : '0')));
    return `${page.id}|${scale.toFixed(3)}|${tag}|${page.srcIndex ?? 'n'}|${Math.round(page.w)}x${Math.round(page.h)}`;
  }
  _release(p, k = null) {
    if (!p || !p.then) return;
    p.then((c) => {
      if (!c || typeof c.width !== 'number') return;
      const drop = () => {
        // Defer releasing backing store so any in-flight PageView.render still holding `orig` never sees 0x0
        setTimeout(() => { try { c.width = 0; c.height = 0; } catch { /* ignore */ } }, 600);
      };
      if (k) stashRaster(k, c, this.stashMax, drop);
      else drop();
    }).catch(() => {});
  }
  get(page, scale, mode = false) {
    const k = this.key(page, scale, mode);
    if (this.map.has(k)) { this.touch(k); return this.map.get(k); }
    const p = (stash.has(k) ? unstashRaster(k, document.createElement('canvas')).then((c) => c || this.make(page, scale, mode)) : this.make(page, scale, mode)).catch((e) => { this.map.delete(k); throw e; });
    this.map.set(k, p); this.touch(k);
    return p;
  }
  touch(k) {
    this.order = this.order.filter((x) => x !== k); this.order.push(k);
    while (this.order.length > this.limit) {
      const old = this.order.shift();
      this._release(this.map.get(old), old);
      this.map.delete(old);
    }
    let px = 0;
    for (const key of this.order) px += this.pixels(key);
    while (this.order.length > 3 && px > this.maxPixels) {
      const old = this.order.shift();
      px -= this.pixels(old);
      this._release(this.map.get(old), old);
      this.map.delete(old);
    }
  }
  pixels(key) {
    const [id, sc] = key.split('|');
    const p = this.s.pages.find((q) => q.id === id);
    return p ? p.w * p.h * (+sc) * (+sc) : 0;
  }
  async make(page, scale, mode) {
    const c = document.createElement('canvas');
    if (page.srcIndex === null) {
      c.width = Math.round(page.w * scale); c.height = Math.round(page.h * scale);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      return c;
    }
    if (mode === 'clean' || mode === 'cleanWhite' || mode === 'cleanNoWm' || mode === 'cleanWhiteNoWm') {
      return renderCleanPage(this.s, this.s.analysis(page.srcIndex), scale, c, {
        whiteBg: mode === 'cleanWhite' || mode === 'cleanWhiteNoWm',
        hideWatermark: mode === 'cleanNoWm' || mode === 'cleanWhiteNoWm',
      });
    }
    const pdfjs = this.s && this.s.pdfjs;
    if (!pdfjs || page.srcIndex < 0 || page.srcIndex + 1 > (pdfjs.numPages || 0)) {
      c.width = Math.max(1, Math.round(page.w * scale)); c.height = Math.max(1, Math.round(page.h * scale));
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      return c;
    }
    if (mode === 'live') {
      const pg = await pdfjs.getPage(page.srcIndex + 1);
      try {
        await renderPage(pg, scale, c, false, true);
      } finally {
        try { pg.cleanup(); } catch { /* ignore */ }
      }
      // letters wholly outside their clip are invisible in the original: no live copy of them
      try { if (c._glyphs) c._glyphs = dropClippedAway(c._glyphs, this.s.analysis(page.srcIndex)); } catch { /* keep all */ }
      return c;
    }
    if (mode) return renderWhitePage(this.s, this.s.analysis(page.srcIndex), scale, c);
    const pg = await pdfjs.getPage(page.srcIndex + 1);
    try {
      return await renderPage(pg, scale, c);
    } finally {
      try { pg.cleanup(); } catch { /* ignore */ }
    }
  }
  dropPage(id, { keepOrig = false } = {}) {
    for (const [k, e] of [...stash]) if (k.startsWith(id + '|') && !(keepOrig && k.split('|')[2] === '0')) { stash.delete(k); stashBytes -= e.blob.size; }
    for (const k of [...this.map.keys()]) {
      if (!k.startsWith(id + '|')) continue;
      if (keepOrig && k.split('|')[2] === '0') continue;
      this._release(this.map.get(k));
      this.map.delete(k);
    }
    this.order = this.order.filter((k) => this.map.has(k));
  }
}
