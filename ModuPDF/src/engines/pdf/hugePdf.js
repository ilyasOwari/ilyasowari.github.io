// Huge PDF (>2x A3) detection and lossless vector A3 lightweight scaling.
import { PDFDocument, PDFName, PDFArray, PDFNumber, PDFRef } from '../../../vendor/pdf-lib.esm.min.js';
import { pageGeometry } from './interpreter.js';
import { fmtNum } from './lexer.js';
import { mul, apply } from '../../core/geometry.js';

export const A4_W = 595.28;
export const A4_H = 841.89;
export const A3_W = 841.89;
export const A3_H = 1190.55;
export const A3_AREA = A3_W * A3_H;
export const HUGE_MAX_SIDE = 2 * A3_H; // 2381.1 pt
export const HUGE_MAX_AREA = 2 * A3_AREA * 1.005; // strictly > 2x A3 area (~2,014,647 pt^2)

/** Returns true if a page's dimensions are strictly larger than 2x A3. */
export function isHugePageSize(w, h) {
  const pw = Number(w) || 0;
  const ph = Number(h) || 0;
  if (pw <= 0 || ph <= 0) return false;
  return Math.max(pw, ph) > HUGE_MAX_SIDE || (pw * ph) > HUGE_MAX_AREA;
}

/** Inspects every page in a pdf-lib PDFDocument for oversized (>2x A3) pages. */
export function detectHugePages(doc) {
  const totalPages = doc ? doc.getPageCount() : 0;
  let hugePageCount = 0;
  let maxW = 0;
  let maxH = 0;
  let maxArea = 0;
  let largestPageIndex = 0;
  const pages = [];
  for (let i = 0; i < totalPages; i++) {
    const geo = pageGeometry(doc.getPage(i));
    const w = geo.width;
    const h = geo.height;
    const area = w * h;
    const huge = isHugePageSize(w, h);
    if (huge) hugePageCount++;
    if (area > maxArea) {
      maxArea = area;
      maxW = w;
      maxH = h;
      largestPageIndex = i;
    }
    pages.push({ index: i, w, h, isHuge: huge });
  }
  return {
    isHuge: hugePageCount > 0,
    hugePageCount,
    totalPages,
    maxW,
    maxH,
    maxArea,
    largestPageIndex,
    pages,
  };
}

/**
 * Computes A3-capped working dimensions preserving exact aspect ratio and orientation.
 * Never upscales pages that already fit inside A3.
 */
export function computeA3LightweightSize(w, h) {
  const pw = Math.max(1, Number(w) || A3_W);
  const ph = Math.max(1, Number(h) || A3_H);
  const isLand = pw > ph * 1.02;
  const maxW = isLand ? A3_H : A3_W;
  const maxH = isLand ? A3_W : A3_H;
  const scale = Math.min(1, maxW / pw, maxH / ph);
  const dstW = Math.round(pw * scale * 100) / 100;
  const dstH = Math.round(ph * scale * 100) / 100;
  return { scale, dstW, dstH, isLand };
}

/**
 * Uniformly scales a PDF page's vector content stream and boxes to exact (dstW, dstH)
 * without rasterizing or distorting content.
 */
export function scalePdfPageToExactSize(doc, page, dstW, dstH) {
  if (!doc || !page || !(dstW > 40) || !(dstH > 40)) return false;
  const geo = pageGeometry(page);
  if (Math.abs(geo.width - dstW) <= 1.2 && Math.abs(geo.height - dstH) <= 1.2) return false;

  const k = Math.min(dstW / Math.max(1, geo.width), dstH / Math.max(1, geo.height));
  const tx = (dstW - geo.width * k) / 2;
  const ty = (dstH - geo.height * k) / 2;
  const C = mul(mul(geo.M, [k, 0, 0, k, tx, ty]), [1, 0, 0, -1, 0, dstH]);
  const bx = geo.box;
  const prefixStr = `q ${C.map(fmtNum).join(' ')} cm ${fmtNum(bx.x0)} ${fmtNum(bx.y0)} ${fmtNum(bx.x1 - bx.x0)} ${fmtNum(bx.y1 - bx.y0)} re W n\n`;
  const preRef = doc.context.register(doc.context.flateStream(prefixStr));
  const sufRef = doc.context.register(doc.context.flateStream('\nQ'));

  const contents = page.node.get(PDFName.of('Contents'));
  const arr = PDFArray.withContext(doc.context);
  arr.push(preRef);
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) arr.push(contents.get(i));
  } else if (contents) {
    arr.push(contents instanceof PDFRef ? contents : doc.context.register(contents));
  }
  arr.push(sufRef);
  page.node.set(PDFName.of('Contents'), arr);

  const mb = PDFArray.withContext(doc.context);
  [0, 0, dstW, dstH].forEach((v) => mb.push(PDFNumber.of(Math.round(v * 100) / 100)));
  page.node.set(PDFName.of('MediaBox'), mb);
  for (const kName of ['CropBox', 'BleedBox', 'TrimBox', 'ArtBox']) {
    page.node.delete(PDFName.of(kName));
  }
  page.node.set(PDFName.of('Rotate'), PDFNumber.of(0));

  const annots = doc.context.lookupMaybe(page.node.get(PDFName.of('Annots')), PDFArray);
  if (annots) {
    for (let i = 0; i < annots.size(); i++) {
      const aDict = doc.context.lookup(annots.get(i));
      const rect = aDict && aDict.get && doc.context.lookupMaybe(aDict.get(PDFName.of('Rect')), PDFArray);
      if (!rect || rect.size() < 4) continue;
      const nums = [0, 1, 2, 3].map((idx) => {
        const n = doc.context.lookup(rect.get(idx));
        return n && n.asNumber ? n.asNumber() : 0;
      });
      const p0 = apply(C, nums[0], nums[1]);
      const p1 = apply(C, nums[2], nums[3]);
      const nextR = PDFArray.withContext(doc.context);
      [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])]
        .forEach((v) => nextR.push(PDFNumber.of(Math.round(v * 100) / 100)));
      aDict.set(PDFName.of('Rect'), nextR);
    }
  }
  return true;
}

/** Scales every huge (>2x A3) page in a pdf-lib PDFDocument down to fit A3 in place. */
export function scaleHugePdfDocToA3(doc) {
  const info = detectHugePages(doc);
  let scaledPages = 0;
  for (const p of info.pages) {
    if (!p.isHuge) continue;
    const { dstW, dstH } = computeA3LightweightSize(p.w, p.h);
    if (scalePdfPageToExactSize(doc, doc.getPage(p.index), dstW, dstH)) scaledPages++;
  }
  return { scaledPages, origMaxW: info.maxW, origMaxH: info.maxH, totalPages: info.totalPages };
}

/** Convenience wrapper: loads PDF bytes, scales huge pages to A3, and returns new bytes. */
export async function scaleHugePdfBytesToA3(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  const res = scaleHugePdfDocToA3(doc);
  if (res.scaledPages === 0) return { bytes, ...res };
  const outBytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
  return { bytes: outBytes, ...res };
}

/** Formats point dimensions into a clean human-readable cm string (e.g. "235 × 248 cm"). */
export function formatPtsCm(w, h) {
  const cmW = (Number(w) || 0) * 2.54 / 72;
  const cmH = (Number(h) || 0) * 2.54 / 72;
  const fmt = (v) => (v >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString());
  return `${fmt(cmW)} × ${fmt(cmH)} cm`;
}
