// Independent PDF export page-size scaling (Original / A4 / A3) with embedded image downsampling.
import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream,
} from '../../../vendor/pdf-lib.esm.min.js';
import { A4_W, A4_H, A3_W, A3_H } from '../pdf/hugePdf.js';
import { fitCopiedPdfPageToPortrait } from '../pdf/normalizePageSize.js';
import { fastYield } from '../story/storyScheduler.js';

export const EXPORT_PAGE_SIZES = Object.freeze({
  original: { id: 'original', w: null, h: null },
  a4: { id: 'a4', w: A4_W, h: A4_H },
  a3: { id: 'a3', w: A3_W, h: A3_H },
});

export const EXPORT_IMAGE_DPI = 190;
export const EXPORT_IMAGE_QUALITY = 85;

export function normalizeExportPageSize(size) {
  const s = String(size || 'original').toLowerCase();
  if (s === 'a4' || s === 'a3') return s;
  return 'original';
}

/** Computes target page dimensions & uniform fit scale for original / a4 / a3, preserving orientation. */
export function computeExportTargetSize(origW, origH, pageSize = 'original') {
  const mode = normalizeExportPageSize(pageSize);
  const pw = Math.max(1, Number(origW) || A4_W);
  const ph = Math.max(1, Number(origH) || A4_H);
  const isLand = pw > ph * 1.02;
  if (mode === 'original') {
    return { pageSize: 'original', dstW: pw, dstH: ph, isLand, scale: 1, changed: false };
  }
  const spec = EXPORT_PAGE_SIZES[mode];
  const dstW = isLand ? Math.max(spec.w, spec.h) : Math.min(spec.w, spec.h);
  const dstH = isLand ? Math.min(spec.w, spec.h) : Math.max(spec.w, spec.h);
  const scale = Math.min(dstW / pw, dstH / ph);
  const changed = Math.abs(pw - dstW) > 1.2 || Math.abs(ph - dstH) > 1.2;
  return { pageSize: mode, dstW, dstH, isLand, scale, changed };
}

/** Max pixel dimension needed for crisp print (~180-200 DPI) on target A4/A3 paper. */
export function computeExportImageMaxDim(pageSize, dpi = EXPORT_IMAGE_DPI) {
  const mode = normalizeExportPageSize(pageSize);
  const safeDpi = Math.max(120, Math.min(300, Math.round(Number(dpi) || EXPORT_IMAGE_DPI)));
  if (mode === 'a4') {
    const shortPx = Math.round((A4_W / 72) * safeDpi);
    const longPx = Math.round((A4_H / 72) * safeDpi);
    return { shortPx, longPx, maxSide: longPx, dpi: safeDpi };
  }
  if (mode === 'a3') {
    const shortPx = Math.round((A3_W / 72) * safeDpi);
    const longPx = Math.round((A3_H / 72) * safeDpi);
    return { shortPx, longPx, maxSide: longPx, dpi: safeDpi };
  }
  return { shortPx: Infinity, longPx: Infinity, maxSide: Infinity, dpi: safeDpi };
}

/** Determines whether an embedded image exceeds the target A4/A3 print pixel cap. */
export function computeImageDownsampleTarget(imgW, imgH, maxSide) {
  const w = Math.max(0, Number(imgW) || 0);
  const h = Math.max(0, Number(imgH) || 0);
  const longest = Math.max(w, h);
  if (!(maxSide > 0) || !Number.isFinite(maxSide) || longest <= maxSide * 1.04) {
    return { shouldDownsample: false, nw: w, nh: h, scale: 1 };
  }
  const scale = maxSide / longest;
  return {
    shouldDownsample: true,
    nw: Math.max(1, Math.round(w * scale)),
    nh: Math.max(1, Math.round(h * scale)),
    scale,
  };
}

function dget(ctx, dict, key) {
  const v = dict.get(PDFName.of(key));
  return v ? ctx.lookup(v) : undefined;
}

function getSafeColorChannels(ctx, dict) {
  const cs = dget(ctx, dict, 'ColorSpace');
  if (!cs) return 0;
  if (cs instanceof PDFName) {
    const n = cs.asString();
    if (n === '/DeviceRGB') return 3;
    if (n === '/DeviceGray') return 1;
    return 0;
  }
  if (cs instanceof PDFArray && cs.size() >= 1) {
    const first = ctx.lookup(cs.get(0));
    if (first instanceof PDFName) {
      const n = first.asString();
      if (n === '/ICCBased' && cs.size() >= 2) {
        const prof = ctx.lookup(cs.get(1));
        const nNum = prof && prof.dict ? dget(ctx, prof.dict, 'N') : null;
        const c = nNum && typeof nNum.asNumber === 'function' ? nNum.asNumber() : 0;
        if (c === 3 || c === 1) return c;
      }
      if (n === '/CalRGB') return 3;
      if (n === '/CalGray') return 1;
    }
  }
  return 0;
}

function getSingleFilterName(ctx, dict) {
  const f = dget(ctx, dict, 'Filter');
  if (!f) return 'None';
  if (f instanceof PDFName) return f.asString().replace(/^\//, '');
  if (f instanceof PDFArray && f.size() === 1) {
    const one = ctx.lookup(f.get(0));
    if (one instanceof PDFName) return one.asString().replace(/^\//, '');
  }
  return 'Multi';
}

function hasUnsafeDecodeParms(ctx, dict) {
  const dp = dget(ctx, dict, 'DecodeParms');
  if (!dp) return false;
  const check = (d) => {
    if (!(d instanceof PDFDict)) return false;
    const pred = dget(ctx, d, 'Predictor');
    return !!(pred && typeof pred.asNumber === 'function' && pred.asNumber() > 1);
  };
  if (dp instanceof PDFDict) return check(dp);
  if (dp instanceof PDFArray) {
    for (let i = 0; i < dp.size(); i++) if (check(ctx.lookup(dp.get(i)))) return true;
  }
  return false;
}

function inspectImageXObject(ctx, obj) {
  if (!(obj instanceof PDFRawStream) || !obj.dict) return null;
  const dict = obj.dict;
  const sub = dget(ctx, dict, 'Subtype');
  if (!(sub instanceof PDFName) || sub.asString() !== '/Image') return null;
  const wObj = dget(ctx, dict, 'Width');
  const hObj = dget(ctx, dict, 'Height');
  const w = wObj && typeof wObj.asNumber === 'function' ? wObj.asNumber() : 0;
  const h = hObj && typeof hObj.asNumber === 'function' ? hObj.asNumber() : 0;
  if (w < 64 || h < 64) return null;
  const bpcObj = dget(ctx, dict, 'BitsPerComponent');
  const bpc = bpcObj && typeof bpcObj.asNumber === 'function' ? bpcObj.asNumber() : 8;
  if (bpc !== 8) return null;
  if (dget(ctx, dict, 'SMask') || dget(ctx, dict, 'Mask')) return null;
  const imMask = dget(ctx, dict, 'ImageMask');
  if (imMask && imMask.toString && imMask.toString() === 'true') return null;
  const channels = getSafeColorChannels(ctx, dict);
  if (!channels) return null;
  const filter = getSingleFilterName(ctx, dict);
  if (filter === 'DCTDecode') return { kind: 'jpeg', w, h, channels };
  if (filter === 'FlateDecode' || filter === 'None') {
    if (hasUnsafeDecodeParms(ctx, dict)) return null;
    return { kind: filter === 'FlateDecode' ? 'flate' : 'raw', w, h, channels };
  }
  return null;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

async function encodeJpeg(canvas, quality01) {
  if (typeof canvas.convertToBlob === 'function') {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: quality01 });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', quality01);
  });
  return new Uint8Array(await blob.arrayBuffer());
}

async function defaultDownsampleImage(info, obj, { nw, nh, quality01 }) {
  const { kind, w, h, channels } = info;
  let dst = null;
  let src = null;
  let bitmap = null;
  try {
    dst = makeCanvas(nw, nh);
    if (!dst) return null;
    const dctx = dst.getContext('2d');
    dctx.fillStyle = '#ffffff';
    dctx.fillRect(0, 0, nw, nh);
    dctx.imageSmoothingEnabled = true;
    dctx.imageSmoothingQuality = 'high';
    if (kind === 'jpeg') {
      if (typeof createImageBitmap !== 'function') return null;
      bitmap = await createImageBitmap(new Blob([obj.contents], { type: 'image/jpeg' }));
      dctx.drawImage(bitmap, 0, 0, nw, nh);
    } else {
      const raw = kind === 'flate' ? decodePDFRawStream(obj).decode() : obj.contents;
      const expected = w * h * channels;
      if (!raw || raw.length < expected || typeof ImageData === 'undefined') return null;
      const rgba = new Uint8ClampedArray(w * h * 4);
      if (channels === 3) {
        for (let i = 0, p = 0; i < expected; i += 3, p += 4) {
          rgba[p] = raw[i]; rgba[p + 1] = raw[i + 1]; rgba[p + 2] = raw[i + 2]; rgba[p + 3] = 255;
        }
      } else {
        for (let i = 0, p = 0; i < expected; i++, p += 4) {
          const v = raw[i]; rgba[p] = v; rgba[p + 1] = v; rgba[p + 2] = v; rgba[p + 3] = 255;
        }
      }
      src = makeCanvas(w, h);
      if (!src) return null;
      src.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
      dctx.drawImage(src, 0, 0, nw, nh);
    }
    const bytes = await encodeJpeg(dst, quality01);
    return { bytes, w: nw, h: nh };
  } catch {
    return null;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') { try { bitmap.close(); } catch { /* ignore */ } }
    if (src) { src.width = 0; src.height = 0; }
    if (dst) { dst.width = 0; dst.height = 0; }
  }
}

/**
 * Scales an exported PDF to Original / A4 / A3 (preserving orientation & centering content)
 * and downsamples oversized embedded raster images to crisp A4/A3 print DPI (~190 DPI).
 */
export async function applyExportPageSize(pdfBytes, opts = {}) {
  const mode = normalizeExportPageSize(opts.pageSize);
  const origLen = pdfBytes ? pdfBytes.length : 0;
  if (mode === 'original') {
    return {
      bytes: pdfBytes,
      pageSize: 'original',
      pagesScaled: 0,
      imagesScanned: 0,
      imagesDownsampled: 0,
      originalBytes: origLen,
      outputBytes: origLen,
    };
  }

  const spec = EXPORT_PAGE_SIZES[mode];
  const dpi = opts.dpi || EXPORT_IMAGE_DPI;
  const quality01 = Math.max(0.5, Math.min(0.95, (opts.quality ?? EXPORT_IMAGE_QUALITY) / 100));
  const downsample = opts.downsampleImages !== false;
  const reencodeImage = typeof opts.reencodeImage === 'function' ? opts.reencodeImage : defaultDownsampleImage;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false, throwOnInvalidObject: false });
  const n = doc.getPageCount();
  let pagesScaled = 0;
  for (let i = 0; i < n; i++) {
    if (fitCopiedPdfPageToPortrait(doc, doc.getPage(i), spec.w, spec.h)) pagesScaled++;
  }

  let imagesScanned = 0;
  let imagesDownsampled = 0;
  if (downsample) {
    const ctx = doc.context;
    const { maxSide } = computeExportImageMaxDim(mode, dpi);
    const maskRefs = new Set();
    for (const [, obj] of ctx.enumerateIndirectObjects()) {
      const d = obj instanceof PDFDict ? obj : (obj && obj.dict instanceof PDFDict ? obj.dict : null);
      if (!d) continue;
      const sm = d.get(PDFName.of('SMask'));
      if (sm instanceof PDFRef) maskRefs.add(sm);
      const mk = d.get(PDFName.of('Mask'));
      if (mk instanceof PDFRef) maskRefs.add(mk);
    }

    const candidates = [];
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (maskRefs.has(ref)) continue;
      const info = inspectImageXObject(ctx, obj);
      if (info) candidates.push({ ref, obj, info });
    }
    imagesScanned = candidates.length;

    for (let i = 0; i < candidates.length; i++) {
      const { ref, obj, info } = candidates[i];
      const target = computeImageDownsampleTarget(info.w, info.h, maxSide);
      if (!target.shouldDownsample) continue;
      const oldLen = obj.contents.length;
      const res = await reencodeImage(info, obj, { nw: target.nw, nh: target.nh, maxSide, quality01 });
      if (res && res.bytes && res.bytes.length > 0 && res.bytes.length < oldLen) {
        const nextDict = ctx.obj({
          Type: 'XObject',
          Subtype: 'Image',
          Width: PDFNumber.of(res.w || target.nw),
          Height: PDFNumber.of(res.h || target.nh),
          ColorSpace: PDFName.of('DeviceRGB'),
          BitsPerComponent: PDFNumber.of(8),
          Filter: PDFName.of('DCTDecode'),
          Length: PDFNumber.of(res.bytes.length),
        });
        const interp = obj.dict.get(PDFName.of('Interpolate'));
        if (interp) nextDict.set(PDFName.of('Interpolate'), interp);
        ctx.assign(ref, PDFRawStream.of(nextDict, res.bytes));
        imagesDownsampled++;
      }
      if (onProgress) onProgress({ done: i + 1, total: candidates.length, imagesDownsampled });
      if ((i & 1) === 1) await fastYield();
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true, objectsPerTick: Infinity });
  return {
    bytes: outBytes,
    pageSize: mode,
    pagesScaled,
    imagesScanned,
    imagesDownsampled,
    originalBytes: origLen,
    outputBytes: outBytes.length,
  };
}
