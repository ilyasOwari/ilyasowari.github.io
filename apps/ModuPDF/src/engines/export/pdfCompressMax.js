// Maximum PDF compression engine: flattens each page's non-text artwork (images,
// masks, shadows, shadings, heavy vectors) into a single clean JPEG at user-chosen
// 150-250 DPI, while preserving the PDF's original vector text layer (original fonts,
// coordinates, searchability, selectability) and clickable /Link annotations on top.
// Any page whose content stream cannot be safely parsed falls back silently to an
// untouched copy of the source page.
import {
  PDFDocument, PDFObjectCopier, PDFName, PDFDict, PDFArray, PDFNumber,
} from '../../../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../pdf/fonts.js';
import { analyzePage } from '../pdf/analyze.js';
import { filterStream, cloneResources, addXObjects, bytesToLatin1 } from '../pdf/filter.js';
import { resolve, streamBytes } from '../pdf/pdfobj.js';
import { fmtNum as f } from '../pdf/lexer.js';
import { openPdfjs, renderPage } from '../render/pdfjs.js';
import { findSuspectOccludedGlyphs, markPixelOccludedGlyphs } from '../story/storyOcclusion.js';
import { fastYield } from '../story/storyScheduler.js';

export const MAX_COMPRESS_MIN_DPI = 150;
export const MAX_COMPRESS_MAX_DPI = 250;
export const MAX_COMPRESS_DEFAULT_DPI = 150;
export const MAX_SHOW_MIN_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_SHOW_MIN_PER_PAGE = 400 * 1024; // 400 KB/page
const LIGHT_STREAM_MAX_BYTES = 20 * 1024;
const LIGHT_PATH_MAX_COUNT = 80;
const MAX_CANVAS_PIXELS = 10e6; // hard safety cap for oversized posters

export function shouldShowMaxCompression({ isStoryDoc = false, isFlatScan = false, hasSafePatch = false, origBytes = 0, pageCount = 1 } = {}) {
  if (isStoryDoc || isFlatScan || hasSafePatch) return true;
  const bytes = Number(origBytes) || 0;
  const pages = Math.max(1, Number(pageCount) || 1);
  return bytes >= MAX_SHOW_MIN_BYTES && (bytes / pages) >= MAX_SHOW_MIN_PER_PAGE;
}

export function isLightweightVectorPage(an) {
  if (!an || !an.interp || !an.rec) return false;
  const items = an.interp.items || [];
  let pathCount = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it) continue;
    if (it.kind === 'image' || it.kind === 'shading') return false;
    if (it.kind === 'path' && !it.isClip) {
      pathCount++;
      if (pathCount >= LIGHT_PATH_MAX_COUNT) return false;
    }
  }
  const streamLen = an.rec.bytes ? an.rec.bytes.byteLength : 0;
  return streamLen < LIGHT_STREAM_MAX_BYTES;
}

export function clampMaxDpi(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return MAX_COMPRESS_DEFAULT_DPI;
  return Math.max(MAX_COMPRESS_MIN_DPI, Math.min(MAX_COMPRESS_MAX_DPI, n));
}

export function jpegQualityForDpi(dpi) {
  const d = clampMaxDpi(dpi);
  const t = (d - MAX_COMPRESS_MIN_DPI) / (MAX_COMPRESS_MAX_DPI - MAX_COMPRESS_MIN_DPI);
  return Math.round((0.76 + t * 0.08) * 100) / 100; // 0.76 @ 150 DPI -> 0.84 @ 250 DPI
}

function yieldTick() {
  return fastYield();
}

function setPageBox(pageNode, docCtx, box, rot = 0) {
  const arr = (b) => {
    const a = PDFArray.withContext(docCtx);
    [b.x0, b.y0, b.x1, b.y1].forEach((v) => a.push(PDFNumber.of(v)));
    return a;
  };
  pageNode.set(PDFName.of('MediaBox'), arr(box));
  pageNode.delete(PDFName.of('CropBox'));
  if (rot) pageNode.set(PDFName.of('Rotate'), PDFNumber.of(rot));
  else pageNode.delete(PDFName.of('Rotate'));
}

export function recHasGlyphs(rec) {
  if (!rec || !rec.info) return false;
  for (let i = 0; i < rec.info.length; i++) {
    const info = rec.info[i];
    if (!info) continue;
    if (info.kind === 'text' && info.glyphs && info.glyphs.length > 0) return true;
    if (info.kind === 'form' && info.child && recHasGlyphs(info.child)) return true;
  }
  return false;
}

function collectUntouchedTextFormNames(rec, out) {
  if (!rec || !rec.info) return;
  for (let i = 0; i < rec.info.length; i++) {
    const info = rec.info[i];
    if (info && info.kind === 'form' && info.name && recHasGlyphs(info.child)) {
      out.add(info.name);
    }
  }
}

function collectReferencedPatterns(bytes) {
  const out = new Set();
  if (!bytes || !bytes.length) return out;
  const txt = bytesToLatin1(bytes);
  for (const m of txt.matchAll(/\/([A-Za-z0-9_+.-]+)\s+(?:scn|SCN)\b/g)) {
    out.add(m[1]);
  }
  return out;
}

// Builds a lean Resource dict for the text-only overlay: keeps Fonts, ColorSpace,
// ProcSet, SMask-free ExtGState, referenced Patterns, and ONLY text-bearing Form XObjects.
export function buildTextOnlyResources(srcCtx, dstCtx, copier, srcRes, extraXObjects, keptFormNames = null, keptPatternNames = null) {
  const out = dstCtx.obj({});
  const res = resolve(srcCtx, srcRes);
  if (res instanceof PDFDict) {
    for (const key of ['Font', 'ColorSpace', 'ProcSet']) {
      const val = res.get(PDFName.of(key));
      if (val) out.set(PDFName.of(key), copier.copy(val));
    }
    if (keptPatternNames && keptPatternNames.size) {
      const pat = resolve(srcCtx, res.get(PDFName.of('Pattern')));
      if (pat instanceof PDFDict) {
        const patOut = dstCtx.obj({});
        let patCount = 0;
        for (const [k, v] of pat.entries()) {
          if (keptPatternNames.has(k.decodeText())) {
            patOut.set(k, copier.copy(v));
            patCount++;
          }
        }
        if (patCount > 0) out.set(PDFName.of('Pattern'), patOut);
      }
    }
    const ext = resolve(srcCtx, res.get(PDFName.of('ExtGState')));
    if (ext instanceof PDFDict) {
      const cleanExt = dstCtx.obj({});
      let count = 0;
      for (const [k, v] of ext.entries()) {
        const gs = resolve(srcCtx, v);
        if (gs instanceof PDFDict) {
          const gCopy = dstCtx.obj({});
          for (const [gk, gv] of gs.entries()) {
            const gName = gk.decodeText();
            // Never drag heavy SMask Form/Image trees into the text overlay
            if (gName === 'SMask') continue;
            gCopy.set(gk, copier.copy(gv));
          }
          cleanExt.set(k, gCopy);
          count++;
        }
      }
      if (count > 0) out.set(PDFName.of('ExtGState'), cleanExt);
    }
  }

  const xobjOut = dstCtx.obj({});
  let hasXobj = false;
  if (keptFormNames && keptFormNames.size && res instanceof PDFDict) {
    const srcXo = resolve(srcCtx, res.get(PDFName.of('XObject')));
    if (srcXo instanceof PDFDict) {
      for (const [k, v] of srcXo.entries()) {
        if (keptFormNames.has(k.decodeText())) {
          xobjOut.set(k, copier.copy(v));
          hasXobj = true;
        }
      }
    }
  }
  if (extraXObjects && extraXObjects.size) {
    for (const [nm, ref] of extraXObjects.entries()) {
      const formObj = resolve(srcCtx, ref);
      if (formObj && formObj.dict) {
        const cleanedForm = copier.copy(ref);
        const dstForm = dstCtx.lookup(cleanedForm);
        if (dstForm && dstForm.dict) {
          const innerRes = formObj.dict.get(PDFName.of('Resources'));
          if (innerRes) {
            // Strip unused image/shading XObjects from nested text forms while keeping nested PFx* forms
            const innerXo = resolve(srcCtx, resolve(srcCtx, innerRes)?.get?.(PDFName.of('XObject')));
            const nestedKeep = new Set();
            if (innerXo instanceof PDFDict) {
              for (const [ik] of innerXo.entries()) {
                const name = ik.decodeText();
                if (name.startsWith('PFx')) nestedKeep.add(name);
              }
            }
            const nestedPatterns = collectReferencedPatterns(streamBytes(formObj));
            dstForm.dict.set(
              PDFName.of('Resources'),
              buildTextOnlyResources(srcCtx, dstCtx, copier, innerRes, null, nestedKeep, nestedPatterns),
            );
          }
        }
        xobjOut.set(PDFName.of(nm), cleanedForm);
      } else {
        xobjOut.set(PDFName.of(nm), copier.copy(ref));
      }
      hasXobj = true;
    }
  }
  if (hasXobj) out.set(PDFName.of('XObject'), xobjOut);
  return out;
}

function copyLinkAnnots(srcCtx, dstCtx, copier, srcPageNode, dstPageNode) {
  const annots = resolve(srcCtx, srcPageNode.get(PDFName.of('Annots')));
  if (!(annots instanceof PDFArray) || annots.size() === 0) return;
  const outArr = PDFArray.withContext(dstCtx);
  for (let i = 0; i < annots.size(); i++) {
    const a = resolve(srcCtx, annots.get(i));
    if (!(a instanceof PDFDict)) continue;
    const sub = resolve(srcCtx, a.get(PDFName.of('Subtype')));
    if (sub !== PDFName.of('Link')) continue;
    // Strip /P page back-reference so copied link belongs cleanly to dstPage
    const clean = dstCtx.obj({});
    for (const [k, v] of a.entries()) {
      if (k.decodeText() === 'P') continue;
      clean.set(k, copier.copy(v));
    }
    outArr.push(dstCtx.register(clean));
  }
  if (outArr.size() > 0) dstPageNode.set(PDFName.of('Annots'), outArr);
}

async function canvasToJpegBytes(canvas, quality) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
    if (blob) return new Uint8Array(await blob.arrayBuffer());
  }
  const url = canvas.toDataURL('image/jpeg', quality);
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function buildTextOverlay(srcDoc, outDoc, copier, an, origRes = null) {
  const hasText = recHasGlyphs(an.rec);
  let textBytes = null;
  let extraXo = null;
  const keptForms = new Set();
  if (hasText) {
    const filteredText = filterStream(srcDoc, an.rec, {
      removeGlyph: (g) => !!(g && g._occluded),
      dropUnbounded: true,
      dropItem: (it) => {
        if (!it) return false;
        if (it.kind === 'form') return !recHasGlyphs(it.child);
        return true;
      },
    });
    textBytes = filteredText.bytes;
    extraXo = filteredText.extraXObjects;
    const allTextForms = new Set();
    collectUntouchedTextFormNames(an.rec, allTextForms);
    for (const nm of allTextForms) {
      if (!extraXo || !extraXo.has(nm)) keptForms.add(nm);
    }
  }
  const keptPatterns = hasText ? collectReferencedPatterns(textBytes) : null;
  const res = hasText
    ? buildTextOnlyResources(srcDoc.context, outDoc.context, copier, origRes || an.page.node.Resources(), extraXo, keptForms, keptPatterns)
    : outDoc.context.obj({});
  return { res, textBytes };
}

async function writeFlattenedPage(srcCtx, outDoc, copier, { box, rot, res, textBytes, srcPageNode, jpgBytes }) {
  if (!jpgBytes || jpgBytes.byteLength < 16) throw new Error('empty-bg');
  const wPt = Math.max(1, box.x1 - box.x0);
  const hPt = Math.max(1, box.y1 - box.y0);
  const bgImg = await outDoc.embedJpg(jpgBytes);
  const outPage = outDoc.addPage([wPt, hPt]);
  setPageBox(outPage.node, outDoc.context, box, rot || 0);

  let xobjDict = res.get(PDFName.of('XObject'));
  if (!(xobjDict instanceof PDFDict)) {
    xobjDict = outDoc.context.obj({});
    res.set(PDFName.of('XObject'), xobjDict);
  }
  xobjDict.set(PDFName.of('PFBG'), bgImg.ref);
  outPage.node.set(PDFName.of('Resources'), res);

  const bgDraw = `q ${f(wPt)} 0 0 ${f(hPt)} ${f(box.x0)} ${f(box.y0)} cm /PFBG Do Q\n`;
  const bgU8 = new TextEncoder().encode(bgDraw);
  let contentU8 = bgU8;
  if (textBytes && textBytes.byteLength > 0) {
    const pre = new TextEncoder().encode('q\n');
    const post = new TextEncoder().encode('\nQ\n');
    contentU8 = new Uint8Array(bgU8.length + pre.length + textBytes.length + post.length);
    contentU8.set(bgU8, 0);
    contentU8.set(pre, bgU8.length);
    contentU8.set(textBytes, bgU8.length + pre.length);
    contentU8.set(post, bgU8.length + pre.length + textBytes.length);
  }
  outPage.node.set(PDFName.of('Contents'), outDoc.context.register(outDoc.context.flateStream(contentU8)));
  copyLinkAnnots(srcCtx, outDoc.context, copier, srcPageNode, outPage.node);
}

async function renderPdfJsPageJpeg(pdfPage, box, dpi, quality, canvas) {
  const wPt = Math.max(1, box.x1 - box.x0);
  const hPt = Math.max(1, box.y1 - box.y0);
  let scale = dpi / 72;
  const pxArea = (wPt * scale) * (hPt * scale);
  if (pxArea > MAX_CANVAS_PIXELS) scale *= Math.sqrt(MAX_CANVAS_PIXELS / pxArea);
  await renderPage(pdfPage, scale, canvas, false, false);
  return canvasToJpegBytes(canvas, quality);
}

async function renderPageRgbaAtScale(pdfPage, scale, canvas, rot = 0) {
  const vp = pdfPage.getViewport({ scale, rotation: rot || 0 });
  const w = Math.max(1, Math.round(vp.width));
  const h = Math.max(1, Math.round(vp.height));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  await pdfPage.render({ canvasContext: ctx, viewport: vp, background: 'rgba(255,255,255,1)' }).promise;
  return { rgba: ctx.getImageData(0, 0, w, h).data, w, h };
}

export async function compressPdfMaximum(pdfBytes, {
  dpi = MAX_COMPRESS_DEFAULT_DPI,
  onProgress = null,
  renderBgJpeg = null,
  verifyOccludedGlyphs = null,
  skipLightweight = true,
  allowLarger = false,
} = {}) {
  const srcU8 = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
  const originalBytes = srcU8.byteLength;
  const effDpi = clampMaxDpi(dpi);
  const quality = jpegQualityForDpi(effDpi);

  const srcDoc = await PDFDocument.load(srcU8, { ignoreEncryption: true, updateMetadata: false });
  await yieldTick();
  const outDoc = await PDFDocument.create({ updateMetadata: false });
  const pageCount = srcDoc.getPageCount();
  const fontCache = new FontCache(srcDoc.context);
  // Single shared copier across all pages so embedded Fonts & ColorSpaces are deduplicated
  const copier = PDFObjectCopier.for(srcDoc.context, outDoc.context);

  let pagesFlattened = 0;
  let pagesFallback = 0;
  let pagesSkippedLight = 0;

  if (typeof renderBgJpeg === 'function') {
    for (let i = 0; i < pageCount; i++) {
      try {
        const an = analyzePage(srcDoc, i, fontCache);
        if (!an || (an.interp && an.interp.failed)) throw new Error('unparseable');
        if (skipLightweight && isLightweightVectorPage(an)) {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          pagesSkippedLight++;
        } else {
          const jpgBytes = await renderBgJpeg(srcDoc, an, effDpi, quality);
          if (typeof verifyOccludedGlyphs === 'function') {
            const suspects = findSuspectOccludedGlyphs(an, an.geo.width, an.geo.height);
            if (suspects.length > 0) await verifyOccludedGlyphs(an, suspects);
          }
          const { res, textBytes } = buildTextOverlay(srcDoc, outDoc, copier, an);
          await writeFlattenedPage(srcDoc.context, outDoc, copier, {
            box: an.geo.box, rot: an.geo.rot || 0, res, textBytes, srcPageNode: an.page.node, jpgBytes,
          });
          pagesFlattened++;
        }
      } catch {
        const [copied] = await outDoc.copyPages(srcDoc, [i]);
        outDoc.addPage(copied);
        pagesFallback++;
      }
      if (typeof onProgress === 'function') onProgress({ done: i + 1, total: pageCount, phase: 'pages' });
      await yieldTick();
    }
  } else {
    // 2-pass single-PDF pipeline: avoids N separate PDFDocument.create / PDFObjectCopier / openPdfjs calls
    const slots = [];
    for (let i = 0; i < pageCount; i++) {
      try {
        const an = analyzePage(srcDoc, i, fontCache);
        if (!an || (an.interp && an.interp.failed)) throw new Error('unparseable');
        if (skipLightweight && isLightweightVectorPage(an)) {
          slots.push({ kind: 'light', index: i });
        } else {
          const origRes = an.page.node.Resources();
          const suspects = findSuspectOccludedGlyphs(an, an.geo.width, an.geo.height);
          const filteredBg = filterStream(srcDoc, an.rec, { removeGlyph: () => true, dropItem: () => false });
          const bgRes = filteredBg.extraXObjects.size > 0 ? cloneResources(srcDoc.context, origRes) : null;
          if (bgRes) addXObjects(srcDoc.context, bgRes, filteredBg.extraXObjects);

          let suspectPageIdx = -1;
          let overlay = null;
          if (suspects.length > 0) {
            const susIdxSet = new Set(suspects.map((g) => g.idx));
            const filteredSus = filterStream(srcDoc, an.rec, {
              removeGlyph: (g) => !(g && susIdxSet.has(g.idx)),
              dropItem: () => false,
            });
            const susRes = filteredSus.extraXObjects.size > 0 ? cloneResources(srcDoc.context, origRes) : origRes;
            if (filteredSus.extraXObjects.size > 0) addXObjects(srcDoc.context, susRes, filteredSus.extraXObjects);
            const susPg = srcDoc.addPage([10, 10]);
            setPageBox(susPg.node, srcDoc.context, an.geo.box, 0);
            const grp = an.page.node.get(PDFName.of('Group'));
            if (grp) susPg.node.set(PDFName.of('Group'), grp);
            if (susRes) susPg.node.set(PDFName.of('Resources'), susRes);
            susPg.node.set(PDFName.of('Contents'), srcDoc.context.register(srcDoc.context.flateStream(filteredSus.bytes)));
            suspectPageIdx = srcDoc.getPageCount() - 1;
          } else {
            overlay = buildTextOverlay(srcDoc, outDoc, copier, an, origRes);
          }

          // Mutate srcDoc page in-place ONLY after all fallible steps succeeded
          if (bgRes) an.page.node.set(PDFName.of('Resources'), bgRes);
          setPageBox(an.page.node, srcDoc.context, an.geo.box, 0);
          an.page.node.set(PDFName.of('Contents'), srcDoc.context.register(srcDoc.context.flateStream(filteredBg.bytes)));
          slots.push({
            kind: 'flatten', index: i, box: an.geo.box, rot: an.geo.rot || 0,
            pageW: an.geo.width, pageH: an.geo.height,
            res: overlay ? overlay.res : null,
            textBytes: overlay ? overlay.textBytes : null,
            srcPageNode: an.page.node,
            origRes,
            an: suspectPageIdx >= 0 ? an : null,
            suspects: suspectPageIdx >= 0 ? suspects : null,
            suspectPageIdx,
          });
        }
      } catch {
        slots.push({ kind: 'fallback', index: i });
      }
      await yieldTick();
    }

    const anyFlatten = slots.some((s) => s.kind === 'flatten');
    const anySuspects = slots.some((s) => s.kind === 'flatten' && s.suspectPageIdx >= 0);
    let pdf = null;
    let origFallbackDoc = null;
    const canvas = anyFlatten && typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const occCanvasA = anySuspects && typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const occCanvasB = anySuspects && typeof document !== 'undefined' ? document.createElement('canvas') : null;
    try {
      if (anyFlatten) {
        let bgPdfBytes = await srcDoc.save({ useObjectStreams: false, objectsPerTick: Infinity });
        await yieldTick();
        pdf = await openPdfjs(bgPdfBytes, undefined, { plainCanvas: true });
        bgPdfBytes = null;
      }
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i];
        if (sl.kind === 'light') {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          pagesSkippedLight++;
        } else if (sl.kind === 'fallback') {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          pagesFallback++;
        } else {
          try {
            const p = await pdf.getPage(i + 1);
            let jpgBytes;
            let res = sl.res;
            let textBytes = sl.textBytes;
            try {
              jpgBytes = await renderPdfJsPageJpeg(p, sl.box, effDpi, quality, canvas);
              if (sl.suspectPageIdx >= 0 && sl.an && sl.suspects) {
                if (occCanvasA && occCanvasB) {
                  const sp = await pdf.getPage(sl.suspectPageIdx + 1);
                  try {
                    const bg1 = await renderPageRgbaAtScale(p, 1.0, occCanvasA, sl.rot || 0);
                    const sus1 = await renderPageRgbaAtScale(sp, 1.0, occCanvasB, sl.rot || 0);
                    if (bg1.w === sus1.w && bg1.h === sus1.h) {
                      markPixelOccludedGlyphs(sl.suspects, sus1.rgba, bg1.rgba, bg1.w, bg1.h, sl.pageW, sl.pageH);
                    }
                  } finally {
                    try { sp.cleanup(); } catch { /* ignore */ }
                  }
                }
                const built = buildTextOverlay(srcDoc, outDoc, copier, sl.an, sl.origRes);
                res = built.res;
                textBytes = built.textBytes;
              }
            } finally {
              try { p.cleanup(); } catch { /* ignore */ }
            }
            await writeFlattenedPage(srcDoc.context, outDoc, copier, { ...sl, res, textBytes, jpgBytes });
            pagesFlattened++;
          } catch {
            if (!origFallbackDoc) origFallbackDoc = await PDFDocument.load(srcU8, { ignoreEncryption: true, updateMetadata: false });
            const [copied] = await outDoc.copyPages(origFallbackDoc, [i]);
            outDoc.addPage(copied);
            pagesFallback++;
          }
        }
        if (typeof onProgress === 'function') onProgress({ done: i + 1, total: pageCount, phase: 'pages' });
        await yieldTick();
      }
    } finally {
      if (canvas) { canvas.width = 0; canvas.height = 0; }
      if (occCanvasA) { occCanvasA.width = 0; occCanvasA.height = 0; }
      if (occCanvasB) { occCanvasB.width = 0; occCanvasB.height = 0; }
      if (pdf) await pdf.destroy().catch(() => {});
    }
  }

  const outBytes = await outDoc.save({ useObjectStreams: true, objectsPerTick: Infinity });
  const keptOriginal = !allowLarger && outBytes.byteLength >= originalBytes;
  const finalBytes = keptOriginal ? srcU8 : outBytes;
  const compressedBytes = finalBytes.byteLength;
  const savedBytes = Math.max(0, originalBytes - compressedBytes);
  const savedRatio = originalBytes > 0 ? savedBytes / originalBytes : 0;

  return {
    bytes: finalBytes,
    originalBytes,
    compressedBytes,
    savedBytes,
    savedRatio,
    keptOriginal,
    pagesFlattened,
    pagesFallback,
    pagesSkippedLight,
    dpi: effDpi,
    quality,
  };
}
