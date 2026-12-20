// Zero-risk streaming PDF compressor:
// - Never touches text, fonts, vector paths, tables, or layout coordinates.
// - Re-encodes ONLY opaque, unmasked 8-bit RGB/Gray raster images (DeviceRGB,
//   DeviceGray, or 1/3-channel ICCBased) one at a time via OffscreenCanvas/Canvas
//   to keep peak extra RAM minimal.
// - Replaces an image ONLY when the new JPEG is at least 10% smaller.
// - Strips redundant XObject/object XML /Metadata streams and saves with
//   PDF 1.5 object streams (`useObjectStreams: true`).
import {
  PDFDocument, PDFDict, PDFArray, PDFName, PDFNumber, PDFRef, PDFRawStream,
  decodePDFRawStream,
} from '../../../vendor/pdf-lib.esm.min.js';
import { resolve, dget, num, nameOf } from '../pdf/pdfobj.js';
import { fastYield } from '../story/storyScheduler.js';

export const COMPRESS_PRESETS = [
  { id: 'small', quality: 60, maxDim: 1150 },
  { id: 'balanced', quality: 75, maxDim: 1600 },
  { id: 'high', quality: 88, maxDim: 2100 },
];

export function clampQuality(q) {
  const n = Math.round(Number(q) || 75);
  return Math.max(50, Math.min(92, n));
}

export function maxDimForQuality(q) {
  const cq = clampQuality(q);
  // Smoothly maps 50 -> 1000 px, 60 -> 1150 px, 75 -> 1600 px, 88 -> 2100 px, 92 -> 2300 px
  if (cq <= 60) return Math.round(1000 + ((cq - 50) / 10) * 150);
  if (cq <= 75) return Math.round(1150 + ((cq - 60) / 15) * 450);
  if (cq <= 88) return Math.round(1600 + ((cq - 75) / 13) * 500);
  return Math.round(2100 + ((cq - 88) / 4) * 200);
}

export function formatBytes(n) {
  const bytes = Math.max(0, Number(n) || 0);
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 1 : 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function getSafeColorChannels(ctx, dict) {
  const cs = dget(ctx, dict, 'ColorSpace');
  if (cs instanceof PDFName) {
    const nm = cs.decodeText();
    if (nm === 'DeviceRGB') return 3;
    if (nm === 'DeviceGray') return 1;
    return 0;
  }
  if (cs instanceof PDFArray) {
    const arr = cs.asArray();
    if (arr.length >= 2 && nameOf(resolve(ctx, arr[0])) === 'ICCBased') {
      const prof = resolve(ctx, arr[1]);
      if (prof && prof.dict) {
        const ch = num(dget(ctx, prof.dict, 'N'), 0);
        if (ch === 3 || ch === 1) return ch;
      }
    }
  }
  return 0;
}

function getSingleFilterName(ctx, dict) {
  const flt = dget(ctx, dict, 'Filter');
  if (!flt) return 'None';
  if (flt instanceof PDFName) return flt.decodeText();
  if (flt instanceof PDFArray) {
    const arr = flt.asArray();
    if (arr.length === 1) return nameOf(resolve(ctx, arr[0])) || null;
  }
  return null;
}

function hasUnsafeDecodeParms(ctx, dict) {
  const dp = dget(ctx, dict, 'DecodeParms');
  if (!dp) return false;
  const d0 = dp instanceof PDFArray ? resolve(ctx, dp.asArray()[0]) : dp;
  if (!(d0 instanceof PDFDict)) return false;
  const pred = num(dget(ctx, d0, 'Predictor'), 1);
  return pred > 1;
}

function isSafeCompressibleImage(ctx, obj) {
  if (!(obj instanceof PDFRawStream) || !obj.dict) return null;
  const dict = obj.dict;
  if (nameOf(dget(ctx, dict, 'Subtype')) !== 'Image') return null;
  if (obj.contents.length < 12 * 1024) return null;

  const w = num(dget(ctx, dict, 'Width'), 0);
  const h = num(dget(ctx, dict, 'Height'), 0);
  if (w < 96 && h < 96) return null;
  if (w <= 0 || h <= 0) return null;
  if (num(dget(ctx, dict, 'BitsPerComponent'), 8) !== 8) return null;

  // Strictly skip any masked, transparent, stencil, or custom-decoded image
  if (dget(ctx, dict, 'SMask') || dget(ctx, dict, 'Mask') || dget(ctx, dict, 'Decode')) return null;
  const imMask = dget(ctx, dict, 'ImageMask');
  if (imMask && imMask.toString && imMask.toString() === 'true') return null;

  const channels = getSafeColorChannels(ctx, dict);
  if (!channels) return null;

  const filter = getSingleFilterName(ctx, dict);
  if (filter === 'DCTDecode') {
    return { kind: 'jpeg', w, h, channels };
  }
  if (filter === 'FlateDecode' || filter === 'None') {
    if (hasUnsafeDecodeParms(ctx, dict)) return null;
    return { kind: filter === 'FlateDecode' ? 'flate' : 'raw', w, h, channels };
  }
  return null;
}

async function encodeCanvasToJpeg(canvas, quality01) {
  if (typeof canvas.convertToBlob === 'function') {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: quality01 });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const blob = await new Promise((resolveBlob, rejectBlob) => {
    canvas.toBlob((b) => (b ? resolveBlob(b) : rejectBlob(new Error('toBlob failed'))), 'image/jpeg', quality01);
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  throw new Error('No canvas available for image compression');
}

async function defaultReencodeImage(info, obj, { quality01, maxDim }) {
  const { kind, w, h, channels } = info;
  const scale = Math.max(w, h) > maxDim ? (maxDim / Math.max(w, h)) : 1;
  const nw = Math.max(1, Math.round(w * scale));
  const nh = Math.max(1, Math.round(h * scale));

  let dstCanvas = null;
  let srcCanvas = null;
  let bitmap = null;
  try {
    if (kind === 'jpeg') {
      if (typeof createImageBitmap !== 'function') return null;
      const blob = new Blob([obj.contents], { type: 'image/jpeg' });
      bitmap = await createImageBitmap(blob);
      dstCanvas = makeCanvas(nw, nh);
      const dctx = dstCanvas.getContext('2d');
      dctx.fillStyle = '#ffffff';
      dctx.fillRect(0, 0, nw, nh);
      dctx.imageSmoothingEnabled = true;
      dctx.imageSmoothingQuality = 'high';
      dctx.drawImage(bitmap, 0, 0, nw, nh);
    } else {
      const raw = kind === 'flate' ? decodePDFRawStream(obj).decode() : obj.contents;
      const expected = w * h * channels;
      if (!raw || raw.length < expected) return null;
      const rgba = new Uint8ClampedArray(w * h * 4);
      if (channels === 3) {
        for (let i = 0, p = 0; i < expected; i += 3, p += 4) {
          rgba[p] = raw[i];
          rgba[p + 1] = raw[i + 1];
          rgba[p + 2] = raw[i + 2];
          rgba[p + 3] = 255;
        }
      } else {
        for (let i = 0, p = 0; i < expected; i++, p += 4) {
          const v = raw[i];
          rgba[p] = v; rgba[p + 1] = v; rgba[p + 2] = v; rgba[p + 3] = 255;
        }
      }
      srcCanvas = makeCanvas(w, h);
      srcCanvas.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
      if (nw === w && nh === h) {
        dstCanvas = srcCanvas;
        srcCanvas = null;
      } else {
        dstCanvas = makeCanvas(nw, nh);
        const dctx = dstCanvas.getContext('2d');
        dctx.imageSmoothingEnabled = true;
        dctx.imageSmoothingQuality = 'high';
        dctx.drawImage(srcCanvas, 0, 0, nw, nh);
      }
    }
    const jpegBytes = await encodeCanvasToJpeg(dstCanvas, quality01);
    return { bytes: jpegBytes, w: nw, h: nh };
  } catch {
    return null;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') { try { bitmap.close(); } catch { /* ignore */ } }
    if (srcCanvas) { srcCanvas.width = 0; srcCanvas.height = 0; }
    if (dstCanvas) { dstCanvas.width = 0; dstCanvas.height = 0; }
  }
}

function stripRedundantMetadata(doc) {
  const ctx = doc.context;
  const catalogMetaRef = doc.catalog.get(PDFName.of('Metadata'));
  let stripped = 0;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : (obj && obj.dict instanceof PDFDict ? obj.dict : null);
    if (!dict || obj === doc.catalog) continue;
    const mRef = dict.get(PDFName.of('Metadata'));
    if (mRef && mRef !== catalogMetaRef) {
      dict.delete(PDFName.of('Metadata'));
      stripped++;
    }
  }
  return stripped;
}

export async function compressPdfBytes(pdfBytes, opts = {}) {
  const quality = clampQuality(opts.quality ?? 75);
  const quality01 = quality / 100;
  const maxDim = opts.maxDim || maxDimForQuality(quality);
  const stripMetadata = opts.stripMetadata !== false;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const reencodeImage = typeof opts.reencodeImage === 'function' ? opts.reencodeImage : defaultReencodeImage;

  const origLen = pdfBytes.length;
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false, throwOnInvalidObject: false });
  const ctx = doc.context;

  const metadataStripped = stripMetadata ? stripRedundantMetadata(doc) : 0;

  // Never touch any Image XObject referenced as an /SMask or /Mask (PDF requires DeviceGray alpha masks)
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
    const info = isSafeCompressibleImage(ctx, obj);
    if (info) candidates.push({ ref, obj, info });
  }

  let imagesCompressed = 0;
  let savedImageBytes = 0;
  const total = candidates.length;
  if (onProgress) onProgress({ done: 0, total, compressedCount: 0, savedImageBytes: 0 });

  for (let i = 0; i < total; i++) {
    const { ref, obj, info } = candidates[i];
    const oldLen = obj.contents.length;
    const res = await reencodeImage(info, obj, { quality, quality01, maxDim });
    if (res && res.bytes && res.bytes.length > 0 && res.bytes.length < oldLen * 0.90) {
      const nextDict = ctx.obj({
        Type: 'XObject',
        Subtype: 'Image',
        Width: PDFNumber.of(res.w || info.w),
        Height: PDFNumber.of(res.h || info.h),
        ColorSpace: PDFName.of('DeviceRGB'),
        BitsPerComponent: PDFNumber.of(8),
        Filter: PDFName.of('DCTDecode'),
        Length: PDFNumber.of(res.bytes.length),
      });
      const interp = obj.dict.get(PDFName.of('Interpolate'));
      if (interp) nextDict.set(PDFName.of('Interpolate'), interp);
      ctx.assign(ref, PDFRawStream.of(nextDict, res.bytes));
      imagesCompressed++;
      savedImageBytes += (oldLen - res.bytes.length);
    }
    if (onProgress) onProgress({ done: i + 1, total, compressedCount: imagesCompressed, savedImageBytes });
    if ((i & 1) === 1) await fastYield();
  }

  const outBytes = await doc.save({ useObjectStreams: true, objectsPerTick: Infinity });
  const finalBytes = outBytes.length < origLen ? outBytes : pdfBytes;
  return {
    bytes: finalBytes,
    originalBytes: origLen,
    compressedBytes: finalBytes.length,
    savedRatio: origLen > 0 ? Math.max(0, (origLen - finalBytes.length) / origLen) : 0,
    imagesScanned: total,
    imagesCompressed,
    metadataStripped,
    quality,
    maxDim,
  };
}
