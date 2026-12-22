// pdf.js wrapper (local vendor copy, works offline).
import * as pdfjsLib from '../../../vendor/pdfjs/pdf.min.mjs';
import { rootUrl } from '../../core/rootUrl.js';
import { installGlyphCapture, CaptureCanvasFactory, beginCapture, endCapture } from './glyphCapture.js';
import { installSmaskFilterPolyfill } from './smaskFilterPolyfill.js';
import { installBackgroundSafeRaf } from '../story/storyScheduler.js';

const base = new URL('vendor/pdfjs/', rootUrl());
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;

const workerPool = []; // [{ worker, active }]
let maxWorkerPoolSize = 1;
const bgWorkerPool = []; // [{ worker, active }] dedicated background Story lane
let maxBgWorkerPoolSize = 0;

function prunePool(list, cap) {
  for (let i = list.length - 1; i >= cap; i--) {
    if (list[i].active === 0) {
      try { list[i].worker.destroy(); } catch { /* ignore */ }
      list.splice(i, 1);
    }
  }
}

function pruneExtraWorkers() {
  prunePool(workerPool, maxWorkerPoolSize);
  prunePool(bgWorkerPool, maxBgWorkerPoolSize);
}

export function setPdfjsWorkerPoolSize(size) {
  maxWorkerPoolSize = Math.max(1, Math.min(5, Math.floor(Number(size) || 1)));
  pruneExtraWorkers();
}

export function getPdfjsWorkerPoolSize() {
  return maxWorkerPoolSize;
}

export function setPdfjsBackgroundPoolSize(size) {
  maxBgWorkerPoolSize = Math.max(0, Math.min(5, Math.floor(Number(size) || 0)));
  pruneExtraWorkers();
}

export function getPdfjsBackgroundPoolSize() {
  return maxBgWorkerPoolSize;
}

function pickFromPool(list, cap, prefix) {
  if (cap < 1 || typeof Worker === 'undefined' || typeof pdfjsLib.PDFWorker !== 'function') return null;
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i].worker || list[i].worker.destroyed) list.splice(i, 1);
  }
  let best = null;
  for (let i = 0; i < Math.min(list.length, cap); i++) {
    const slot = list[i];
    if (!best || slot.active < best.active) best = slot;
  }
  if ((!best || best.active > 0) && list.length < cap) {
    const slot = { worker: new pdfjsLib.PDFWorker({ name: `${prefix}-${list.length}` }), active: 0 };
    list.push(slot);
    return slot;
  }
  return best;
}

function pickWorkerSlot(backgroundLane = false) {
  if (backgroundLane && maxBgWorkerPoolSize > 0) {
    return pickFromPool(bgWorkerPool, maxBgWorkerPoolSize, 'pdfflow-pdfjs-bg');
  }
  return pickFromPool(workerPool, maxWorkerPoolSize, 'pdfflow-pdfjs');
}

// Every document draws its text as glyph outlines (disableFontFace), so a
// render can lift the text into a live vector layer (glyphCapture.js).
export async function openPdfjs(bytes, password, extraOpts = null) {
  installBackgroundSafeRaf();
  installSmaskFilterPolyfill();
  const plainCanvas = !!(extraOpts && extraOpts.plainCanvas);
  const dedicatedWorker = !!(extraOpts && extraOpts.dedicatedWorker);
  const backgroundLane = !!(extraOpts && extraOpts.backgroundLane);
  let forwardedOpts = extraOpts;
  if (extraOpts && ('plainCanvas' in extraOpts || 'dedicatedWorker' in extraOpts || 'backgroundLane' in extraOpts)) {
    const { plainCanvas: _pc, dedicatedWorker: _dw, backgroundLane: _bg, ...rest } = extraOpts;
    forwardedOpts = rest;
  }
  if (!plainCanvas) installGlyphCapture();
  let slot = null;
  let tempWorker = null;
  if (dedicatedWorker && typeof Worker !== 'undefined' && typeof pdfjsLib.PDFWorker === 'function') {
    tempWorker = new pdfjsLib.PDFWorker({ name: `pdfflow-peek-${Date.now().toString(36)}` });
  } else {
    slot = pickWorkerSlot(backgroundLane);
    if (slot) slot.active++;
  }
  const worker = tempWorker || (slot ? slot.worker : null);
  const task = pdfjsLib.getDocument({
    data: bytes.slice(0), password: password || undefined,
    cMapUrl: new URL('cmaps/', base).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', base).href,
    isEvalSupported: false, enableXfa: false, fontExtraProperties: false,
    disableFontFace: !plainCanvas,
    ...(plainCanvas ? {} : { CanvasFactory: CaptureCanvasFactory }),
    ...(worker ? { worker } : {}),
    ...(forwardedOpts || {}),
  });
  try {
    const pdf = await task.promise;
    if (plainCanvas) pdf._plainCanvas = true;
    if (slot || tempWorker) {
      let released = false;
      const origDestroy = pdf.destroy.bind(pdf);
      pdf.destroy = async () => {
        try { return await origDestroy(); } finally {
          if (!released) {
            released = true;
            if (slot) {
              slot.active = Math.max(0, slot.active - 1);
              pruneExtraWorkers();
            }
            if (tempWorker) {
              try { tempWorker.destroy(); } catch { /* ignore */ }
            }
          }
        }
      };
    }
    if (plainCanvas) {
      const origGetPage = pdf.getPage.bind(pdf);
      pdf.getPage = async (num) => {
        const pg = await origGetPage(num);
        if (pg) pg._plainCanvas = true;
        return pg;
      };
    }
    return pdf;
  } catch (err) {
    if (slot) {
      slot.active = Math.max(0, slot.active - 1);
      pruneExtraWorkers();
    }
    if (tempWorker) {
      try { tempWorker.destroy(); } catch { /* ignore */ }
    }
    throw err;
  }
}
export function isPasswordError(e) { return e && (e.name === 'PasswordException' || /password/i.test(e.message || '')); }

// Mode barrier: live-capture renders can run in parallel with each other, and
// plain renders (capture=false) can run in parallel with each other, but never
// overlap across modes so CaptureCanvasFactory never intercepts plain renders.
let activeCap = 0, activePlain = 0;
const modeWaiters = [];
function wakeModeWaiters() {
  for (let i = modeWaiters.length - 1; i >= 0; i--) {
    const w = modeWaiters[i];
    if ((w.capture && activePlain === 0) || (!w.capture && activeCap === 0)) {
      modeWaiters.splice(i, 1);
      w.resolve();
    }
  }
}
async function enterRenderMode(capture) {
  while ((capture && activePlain > 0) || (!capture && activeCap > 0)) {
    await new Promise((resolve) => modeWaiters.push({ capture, resolve }));
  }
  if (capture) activeCap++; else activePlain++;
}
function leaveRenderMode(capture) {
  if (capture) activeCap = Math.max(0, activeCap - 1); else activePlain = Math.max(0, activePlain - 1);
  wakeModeWaiters();
}

// Render one page to a canvas at `scale` (CSS px per pt * devicePixelRatio).
// capture: text is not painted; canvas._glyphs = { recs, scale } (glyphCapture.js)
export async function renderPage(pdfPage, scale, canvas, transparent = false, capture = false, readFrequently = false) {
  installBackgroundSafeRaf();
  const bypassBarrier = !capture && !!(pdfPage && pdfPage._plainCanvas);
  if (!bypassBarrier) await enterRenderMode(!!capture);
  try {
    const vp = pdfPage.getViewport({ scale });
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', { willReadFrequently: !!readFrequently });
    if (!transparent) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    const annMode = (pdfjsLib.AnnotationMode && pdfjsLib.AnnotationMode.ENABLE) ?? 1;
    if (capture) beginCapture(canvas);
    const task = pdfPage.render({ canvasContext: ctx, viewport: vp, background: transparent ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,1)', annotationMode: annMode });
    try { await task.promise; } finally { if (capture) canvas._glyphs = { recs: endCapture(canvas), scale }; }
    // pdf.js keeps the page's operator list and decoded images (ImageBitmaps)
    // alive on the page object until cleanup(); for an image-heavy PDF that is
    // hundreds of MB that nothing reads again (the raster is cached by us).
    // cleanup() is a no-op while another render of this page is still running.
    try { pdfPage.cleanup(); } catch { /* ignore */ }
    return canvas;
  } finally {
    if (!bypassBarrier) leaveRenderMode(!!capture);
  }
}

/** Render only `rect` (UI pt) of `pdfPage` at high DPI `scale` into `canvas` without allocating a full-page raster. */
export async function renderPageRegion(pdfPage, rect, scale, canvas, transparent = false) {
  const rawW = Math.max(1, rect.w * scale), rawH = Math.max(1, rect.h * scale);
  const maxArea = 16e6;
  const effScale = (rawW * rawH > maxArea) ? scale * Math.sqrt(maxArea / (rawW * rawH)) : scale;
  canvas.width = Math.max(1, Math.round(rect.w * effScale));
  canvas.height = Math.max(1, Math.round(rect.h * effScale));
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!transparent) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  const vp = pdfPage.getViewport({ scale: effScale });
  const annMode = (pdfjsLib.AnnotationMode && pdfjsLib.AnnotationMode.ENABLE) ?? 1;
  const ox = -Math.round(rect.x * effScale), oy = -Math.round(rect.y * effScale);
  const task = pdfPage.render({
    canvasContext: ctx,
    viewport: vp,
    transform: [1, 0, 0, 1, ox, oy],
    background: transparent ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,1)',
    annotationMode: annMode,
  });
  try { await task.promise; } finally { try { pdfPage.cleanup(); } catch { /* ignore */ } }
  return canvas;
}

/** Fast coarse canvas renderer for sidebar page thumbnails (skips annotations, respects mode barrier). */
export async function renderPageThumbCanvas(pdfPage, canvas, targetWidthPx = 110) {
  await enterRenderMode(false);
  try {
    const vp1 = pdfPage.getViewport({ scale: 1 });
    const scale = Math.max(0.08, targetWidthPx / Math.max(1, vp1.width));
    const vp = pdfPage.getViewport({ scale });
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvasContext: ctx, viewport: vp, background: 'rgba(255,255,255,1)', annotationMode: 0 }).promise;
    try { pdfPage.cleanup(); } catch { /* ignore */ }
    return canvas;
  } finally {
    leaveRenderMode(false);
  }
}

/** Fast low-memory JPEG thumbnail renderer for multi-page picker previews. */
export async function renderPageThumbFast(pdfPage, targetWidthPx = 156) {
  const vp1 = pdfPage.getViewport({ scale: 1 });
  const scale = Math.min(0.42, targetWidthPx / Math.max(1, vp1.width));
  const vp = pdfPage.getViewport({ scale });
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(vp.width));
  cv.height = Math.max(1, Math.round(vp.height));
  const ctx = cv.getContext('2d', { alpha: false, willReadFrequently: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  await pdfPage.render({ canvasContext: ctx, viewport: vp, background: 'rgba(255,255,255,1)', annotationMode: 0 }).promise;
  try { pdfPage.cleanup(); } catch { /* ignore */ }
  const url = typeof cv.toBlob === 'function'
    ? await new Promise((res) => cv.toBlob((b) => res(b ? URL.createObjectURL(b) : cv.toDataURL('image/jpeg', 0.76)), 'image/jpeg', 0.76))
    : cv.toDataURL('image/jpeg', 0.76);
  cv.width = 0; cv.height = 0;
  return url;
}
export { pdfjsLib };
