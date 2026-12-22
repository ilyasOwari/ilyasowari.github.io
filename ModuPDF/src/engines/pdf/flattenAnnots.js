// Universal PDF /FreeText annotation flattener (PDF 1.7 Section 12.5.5).
// Merges printable /FreeText appearance streams (/AP /N Form XObjects) directly
// into each page's /Contents at their exact /Rect transform so typewriter-typed
// PDF text renders, segments into native editable blocks, and exports cleanly.
import {
  resolve, dget, num, nameOf, numArr,
  PDFDict, PDFArray, PDFName, PDFRef, PDFStream,
} from './pdfobj.js';
import { fmtNum as f } from './lexer.js';

function isPrintableFreeText(ctx, annotDict) {
  if (!(annotDict instanceof PDFDict)) return false;
  if (nameOf(dget(ctx, annotDict, 'Subtype')) !== 'FreeText') return false;
  const flags = num(dget(ctx, annotDict, 'F'), 0);
  // Skip Hidden (bit 2) or NoView (bit 6) annotations
  if (flags & (2 | 32)) return false;
  return true;
}

function appearanceTransform(rect, bbox, mat) {
  const rx0 = Math.min(rect[0], rect[2]), rx1 = Math.max(rect[0], rect[2]);
  const ry0 = Math.min(rect[1], rect[3]), ry1 = Math.max(rect[1], rect[3]);
  const rw = rx1 - rx0, rh = ry1 - ry0;
  if (!(rw > 0.1 && rh > 0.1)) return null;

  const [m0, m1, m2, m3, m4, m5] = mat && mat.length === 6 ? mat : [1, 0, 0, 1, 0, 0];
  const bx0 = bbox[0], by0 = bbox[1], bx1 = bbox[2], by1 = bbox[3];
  const corners = [
    [bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1],
  ].map(([x, y]) => [m0 * x + m2 * y + m4, m1 * x + m3 * y + m5]);

  const tx0 = Math.min(...corners.map((c) => c[0]));
  const tx1 = Math.max(...corners.map((c) => c[0]));
  const ty0 = Math.min(...corners.map((c) => c[1]));
  const ty1 = Math.max(...corners.map((c) => c[1]));
  const tw = tx1 - tx0, th = ty1 - ty0;
  if (!(tw > 0.05 && th > 0.05)) return null;

  const sx = rw / tw;
  const sy = rh / th;
  const tx = rx0 - tx0 * sx;
  const ty = ry0 - ty0 * sy;
  return [sx, 0, 0, sy, tx, ty];
}

function ensurePageXObjectDict(ctx, pageNode) {
  let res = dget(ctx, pageNode, 'Resources');
  if (!(res instanceof PDFDict)) {
    res = ctx.obj({});
    pageNode.set(PDFName.of('Resources'), res);
  }
  let xobj = dget(ctx, res, 'XObject');
  if (!(xobj instanceof PDFDict)) {
    xobj = ctx.obj({});
    res.set(PDFName.of('XObject'), xobj);
  }
  return xobj;
}

export function flattenFreeTextAnnots(doc) {
  if (!doc) return 0;
  const ctx = doc.context;
  const pages = doc.getPages();
  let totalFlattened = 0;

  for (let pi = 0; pi < pages.length; pi++) {
    const pageNode = pages[pi].node;
    const annotsArr = dget(ctx, pageNode, 'Annots');
    if (!(annotsArr instanceof PDFArray)) continue;
    const rawEntries = annotsArr.asArray();
    if (!rawEntries.length) continue;

    const keptEntries = [];
    const ops = [];
    let xobjDict = null;
    let pageFlatCount = 0;

    for (let ai = 0; ai < rawEntries.length; ai++) {
      const entry = rawEntries[ai];
      const annot = resolve(ctx, entry);
      if (!isPrintableFreeText(ctx, annot)) {
        keptEntries.push(entry);
        continue;
      }
      const rect = numArr(ctx, dget(ctx, annot, 'Rect'));
      const ap = dget(ctx, annot, 'AP');
      const apNRaw = ap instanceof PDFDict ? ap.get(PDFName.of('N')) : null;
      const apN = resolve(ctx, apNRaw);
      if (rect.length !== 4 || !(apN instanceof PDFStream)) {
        keptEntries.push(entry);
        continue;
      }
      const bbox = numArr(ctx, dget(ctx, apN.dict, 'BBox'));
      if (bbox.length !== 4) {
        keptEntries.push(entry);
        continue;
      }
      const mat = numArr(ctx, dget(ctx, apN.dict, 'Matrix'));
      const cm = appearanceTransform(rect, bbox, mat);
      if (!cm) {
        keptEntries.push(entry);
        continue;
      }

      if (!xobjDict) xobjDict = ensurePageXObjectDict(ctx, pageNode);
      let name = `FlatAnnP${pi}_${ai}`;
      let suffix = 0;
      while (xobjDict.has(PDFName.of(name))) name = `FlatAnnP${pi}_${ai}_${++suffix}`;

      const formRef = apNRaw instanceof PDFRef ? apNRaw : ctx.register(apN);
      xobjDict.set(PDFName.of(name), formRef);
      ops.push(`q ${cm.map((v) => f(v)).join(' ')} cm /${name} Do Q`);
      pageFlatCount++;
    }

    if (!pageFlatCount) continue;

    // Wrap existing page Contents in q ... Q so flattened annotations execute with a clean CTM
    const existingRaw = pageNode.get(PDFName.of('Contents'));
    const existingRes = resolve(ctx, existingRaw);
    const streamRefs = [];
    if (existingRes instanceof PDFArray) {
      for (const r of existingRes.asArray()) streamRefs.push(r instanceof PDFRef ? r : ctx.register(r));
    } else if (existingRaw) {
      streamRefs.push(existingRaw instanceof PDFRef ? existingRaw : ctx.register(existingRaw));
    }
    const prefixRef = ctx.register(ctx.flateStream('q\n'));
    const suffixRef = ctx.register(ctx.flateStream(`\nQ\n${ops.join('\n')}\n`));
    const newContents = PDFArray.withContext(ctx);
    newContents.push(prefixRef);
    for (const r of streamRefs) newContents.push(r);
    newContents.push(suffixRef);
    pageNode.set(PDFName.of('Contents'), newContents);

    if (keptEntries.length) {
      const nextAnnots = PDFArray.withContext(ctx);
      for (const e of keptEntries) nextAnnots.push(e);
      pageNode.set(PDFName.of('Annots'), nextAnnots);
    } else {
      pageNode.delete(PDFName.of('Annots'));
    }
    totalFlattened += pageFlatCount;
  }

  return totalFlattened;
}
