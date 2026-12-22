// Normalizes merged portrait PDF pages to match the host document's portrait page
// dimensions while keeping landscape pages landscape.
import { PDFName, PDFArray, PDFNumber, PDFRef } from '../../../vendor/pdf-lib.esm.min.js';
import { pageGeometry } from './interpreter.js';
import { fmtNum } from './lexer.js';
import { mul, apply } from '../../core/geometry.js';

const A4_PORTRAIT = { w: 595.28, h: 841.89 };

/** Returns the reference portrait { w, h } of the open session. */
export function getDocPortraitSize(session, refPage = null) {
  if (refPage && refPage.w > 40 && refPage.h >= refPage.w) {
    return { w: refPage.w, h: refPage.h };
  }
  const pages = (session && session.pages) || [];
  const firstPortrait = pages.find((p) => p && p.w > 40 && p.h >= p.w);
  if (firstPortrait) return { w: firstPortrait.w, h: firstPortrait.h };
  const ref = (refPage && refPage.w > 40 && refPage.h > 40 ? refPage : null) || pages[0];
  if (ref && ref.w > 40 && ref.h > 40) {
    return { w: Math.min(ref.w, ref.h), h: Math.max(ref.w, ref.h) };
  }
  return { ...A4_PORTRAIT };
}

/**
 * Uniformly scales and centers a copied PDF page inside the host document's paper
 * dimensions without cropping or distorting content:
 * - Portrait pages fit into (portraitW, portraitH) (e.g. 595x842).
 * - Landscape pages (width > height * 1.02) stay landscape and fit into the host's
 *   swapped landscape dimensions (portraitH, portraitW) (e.g. 842x595), preventing
 *   oversized 2535x1650 spreads from bloating RAM and print output.
 */
export function fitCopiedPdfPageToPortrait(doc, page, targetW, targetH, outMeta = null) {
  if (!doc || !page || !(targetW > 40) || !(targetH > 40)) return false;
  const geo = pageGeometry(page);
  const isLand = geo.width > geo.height * 1.02;
  const dstW = isLand ? Math.max(targetW, targetH) : Math.min(targetW, targetH);
  const dstH = isLand ? Math.min(targetW, targetH) : Math.max(targetW, targetH);
  if (Math.abs(geo.width - dstW) <= 1.2 && Math.abs(geo.height - dstH) <= 1.2) return false;

  const k = Math.min(dstW / Math.max(1, geo.width), dstH / Math.max(1, geo.height));
  const scaledW = geo.width * k;
  const scaledH = geo.height * k;
  const tx = (dstW - scaledW) / 2;
  const ty = (dstH - scaledH) / 2;
  // mul(m1, m2) applies m1 first, then m2:
  // 1) geo.M: source PDF -> upright UI (0..geo.width, 0..geo.height, y-down)
  // 2) scale by k and center by (tx, ty) inside (dstW, dstH) UI coords
  // 3) flip UI y-down -> target PDF y-up (0..dstW, 0..dstH)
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
  if (outMeta && typeof outMeta === 'object') {
    Object.assign(outMeta, { fitted: true, dstW, dstH, scaledW, scaledH, tx, ty });
  }
  return true;
}
