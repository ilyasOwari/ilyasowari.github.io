// Automatic detection of multi-layer illustrated / story / Canva / InDesign PDFs
// so they can be converted into a lightweight ghost JPEG backdrop + editable text/vectors
// without affecting normal Word/table documents or flat scanned PDFs.

export const DESIGN_TOOL_RE = /canva|figma|piktochart|venngage|visme|procreate|sketch/i;

export function readDocMeta(workDoc) {
  if (!workDoc) return { producer: '', creator: '' };
  let producer = '', creator = '';
  try { producer = String((workDoc.getProducer && workDoc.getProducer()) || ''); } catch { /* ignore */ }
  try { creator = String((workDoc.getCreator && workDoc.getCreator()) || ''); } catch { /* ignore */ }
  return { producer, creator };
}

const isColoredFill = (a) => {
  if (!a || !a.fill || !Array.isArray(a.rgb)) return false;
  const [r, g, b] = a.rgb;
  if (Math.min(r, g, b) > 235) return false; // near-white paper fill
  if (Math.max(r, g, b) < 35) return false;  // near-black standard fill
  return true;
};

const interArea = (a, b) => {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return ix * iy;
};

/**
 * Inspect a single analyzed PDF page for layered illustrations, translucent overlays,
 * text over images, rotated/curved text, and colorful design vectors.
 */
export function analyzeVisualLayers(an) {
  if (!an || !an.geo) {
    return { isStoryPage: false, isFlatScan: false, score: 0, reasons: [], metrics: { visibleGlyphs: 0 } };
  }
  const pageArea = Math.max(1, (an.geo.width || 595) * (an.geo.height || 842));
  const glyphs = (an.interp && an.interp.glyphs) || [];
  let visibleGlyphs = 0;
  for (const g of glyphs) {
    if (!g || g.Tr === 3 || g.Tr === 7) continue;
    if (g.uni && !/^\s*$/.test(g.uni)) visibleGlyphs++;
  }
  if (visibleGlyphs < 25) {
    return {
      isStoryPage: false,
      isFlatScan: true,
      score: 0,
      reasons: ['flatScan'],
      metrics: { visibleGlyphs },
    };
  }

  const bgList = (an.atoms && an.atoms.bgItems) || [];
  const bgItemSet = an.bgItemSet || new Set(bgList.map((a) => a && a.item).filter(Boolean));
  const allGfx = [...((an.atoms && an.atoms.gfx) || []), ...bgList];
  const images = allGfx.filter((a) => a && a.kind === 'image' && a.b);
  const imageCoverage = images.reduce((s, im) => s + (im.area || 0), 0) / pageArea;
  const whiteCards = ((an.atoms && an.atoms.gfx) || []).filter((a) => (
    a && a.kind === 'path' && a.fill && (a.ca ?? 1) >= 0.9 && a.b && a.area >= 800
    && Array.isArray(a.rgb) && a.rgb[0] >= 246 && a.rgb[1] >= 246 && a.rgb[2] >= 246
  ));
  const bgImages = images.filter((im) => bgItemSet.has(im.item));
  const fgImages = images.filter((im) => !bgItemSet.has(im.item));
  const hasWhiteCardOverBg = bgImages.length === 1 && whiteCards.some((wc) => {
    const bgIm = bgImages[0];
    const seqOk = wc.item?.paintSeq == null || bgIm.item?.paintSeq == null || wc.item.paintSeq > bgIm.item.paintSeq;
    return seqOk && interArea(wc.b, bgIm.b) >= Math.min(wc.area, bgIm.area) * 0.25;
  });

  let overlappingImagePairs = 0;
  let fgOverlappingImagePairs = 0;
  for (let i = 0; i < images.length; i++) {
    for (let j = i + 1; j < images.length; j++) {
      const ov = interArea(images[i].b, images[j].b);
      const minA = Math.max(1, Math.min(images[i].area || 1, images[j].area || 1));
      if (ov > 0.10 * minA) {
        overlappingImagePairs++;
        if (!bgItemSet.has(images[i].item) && !bgItemSet.has(images[j].item)) fgOverlappingImagePairs++;
      }
    }
  }

  const pageW = an.geo.width || 595;
  const textAtoms = (an.seg && an.seg.textAtoms) || [];
  let textOverImageCount = 0;
  let rotatedTextAtoms = 0;
  let nonMarginRotatedAtoms = 0;
  let decorTextAtoms = 0;
  let qNumCount = 0;
  let choiceCount = 0;
  let arrowListCount = 0;
  let leftColCount = 0;
  let rightColCount = 0;
  for (const ta of textAtoms) {
    if (!ta || !ta.b) continue;
    if (ta.decor) decorTextAtoms++;
    const cx = (ta.b.x0 + ta.b.x1) * 0.5;
    const cy = (ta.b.y0 + ta.b.y1) * 0.5;
    if (ta.b.x1 < pageW * 0.52) leftColCount++;
    if (ta.b.x0 > pageW * 0.48) rightColCount++;
    const txt = typeof ta.text === 'string'
      ? ta.text
      : (ta.glyphs || []).map((x) => (x && (x.uni || (x.g && x.g.uni))) || '').join('');
    if (/^\s*\d{1,2}\s*[.)\-]\s*\S/.test(txt)) qNumCount++;
    if (/(?:^|\s)[A-E]\)\s*\S/.test(txt)) choiceCount++;
    if (/^\s*(?:[➔➜➤►▸•●▪▫–—\-]\s*\S|\S.{1,36}:\s+\S)/.test(txt)) arrowListCount++;
    const onOpaqueWhiteCard = (im) => whiteCards.some((wc) => (
      cx >= wc.b.x0 && cx <= wc.b.x1 && cy >= wc.b.y0 && cy <= wc.b.y1
      && (wc.item?.paintSeq == null || im.item?.paintSeq == null || wc.item.paintSeq > im.item.paintSeq)
    ));
    if (images.some((im) => cx >= im.b.x0 && cx <= im.b.x1 && cy >= im.b.y0 && cy <= im.b.y1 && !onOpaqueWhiteCard(im))) {
      textOverImageCount++;
    }
    const hasRotated = (ta.glyphs || []).some((x) => {
      if (!x || x.space || !x.g || !Array.isArray(x.g.trm)) return false;
      const trm = x.g.trm;
      return Math.abs(trm[1]) > 0.08 * Math.max(1, Math.abs(trm[0]));
    });
    if (hasRotated) {
      rotatedTextAtoms++;
      if (cx >= pageW * 0.10 && cx <= pageW * 0.90) nonMarginRotatedAtoms++;
    }
  }

  let translucentGfx = 0;
  let coloredFills = 0;
  for (const a of allGfx) {
    if (!a) continue;
    if ((a.ca ?? 1) < 0.96 || (a.CA ?? 1) < 0.96) translucentGfx++;
    if (a.kind === 'path' && isColoredFill(a)) coloredFills++;
  }

  // A single faint letterhead/statement watermark image in bgItems covered by opaque white cards
  // with zero coloured fills/translucency/rotated text is a clean document, not layered Story art.
  if (hasWhiteCardOverBg && fgOverlappingImagePairs === 0 && coloredFills <= 2 && translucentGfx === 0 && rotatedTextAtoms === 0 && decorTextAtoms === 0) {
    overlappingImagePairs = 0;
    const fgOverText = textAtoms.filter((ta) => {
      if (!ta || !ta.b) return false;
      const cx = (ta.b.x0 + ta.b.x1) * 0.5, cy = (ta.b.y0 + ta.b.y1) * 0.5;
      return fgImages.some((im) => cx >= im.b.x0 && cx <= im.b.x1 && cy >= im.b.y0 && cy <= im.b.y1);
    }).length;
    textOverImageCount = fgOverText;
  }

  let isDisjointPhotoGrid = false;
  if (images.length >= 3 && overlappingImagePairs === 0 && textOverImageCount === 0 && rotatedTextAtoms === 0) {
    const ws = images.map((im) => im.b.x1 - im.b.x0).sort((a, b) => a - b);
    const hs = images.map((im) => im.b.y1 - im.b.y0).sort((a, b) => a - b);
    const mw = ws[ws.length >> 1], mh = hs[hs.length >> 1];
    const sim = images.filter((im) => {
      const w = im.b.x1 - im.b.x0, h = im.b.y1 - im.b.y0;
      return mw >= 30 && mh >= 24 && w >= mw * 0.65 && w <= mw * 1.5 && h >= mh * 0.65 && h <= mh * 1.5;
    });
    if (sim.length >= 3) isDisjointPhotoGrid = true;
  }

  const isTwoCol = textAtoms.length >= 10 && leftColCount >= 4 && rightColCount >= 4;
  const isExamOrMultiCol = (qNumCount >= 2 && choiceCount >= 4)
    || (isTwoCol && choiceCount >= 4)
    || (isTwoCol && visibleGlyphs >= 450 && imageCoverage < 0.22 && overlappingImagePairs === 0);
  const isWordOrArrowList = overlappingImagePairs === 0
    && textOverImageCount <= 1
    && imageCoverage < 0.18
    && (arrowListCount >= 5 || (isTwoCol && textAtoms.length >= 12 && visibleGlyphs >= 180));

  let score = 0;
  const reasons = [];
  if (overlappingImagePairs >= 1) { score += 3; reasons.push('overlappingImages'); }
  if (images.length >= 3 && imageCoverage >= 0.30 && (overlappingImagePairs >= 1 || textOverImageCount >= 2 || rotatedTextAtoms >= 1)) { score += 3; reasons.push('richIllustrations'); }
  if (images.length >= 2 && textOverImageCount >= 2) { score += 3; reasons.push('textOverImages'); }
  if (textOverImageCount >= 4) { score += 2; reasons.push('denseTextOverImages'); }
  if (translucentGfx >= 4) { score += 2; reasons.push('translucentLayers'); }
  if (coloredFills >= 18 && images.length >= 1) { score += 2; reasons.push('colorfulVectors'); }
  if (nonMarginRotatedAtoms >= 1 || rotatedTextAtoms >= 2 || (rotatedTextAtoms >= 1 && (textOverImageCount >= 1 || overlappingImagePairs >= 1))) { score += 2; reasons.push('rotatedText'); }
  if (decorTextAtoms >= 2 && (images.length >= 2 || coloredFills >= 10)) { score += 1; reasons.push('decorDisplayText'); }

  return {
    isStoryPage: score >= 4,
    isFlatScan: false,
    score,
    reasons,
    metrics: {
      visibleGlyphs,
      imageCount: images.length,
      imageCoverage: Math.round(imageCoverage * 1000) / 1000,
      overlappingImagePairs,
      textOverImageCount,
      translucentGfx,
      coloredFills,
      rotatedTextAtoms,
      decorTextAtoms,
      isDisjointPhotoGrid,
      isExamOrMultiCol,
      isWordOrArrowList,
    },
  };
}

/**
 * Determine whether an opened PDF is a layered story/design document.
 */
export function detectStoryDocument({ workDoc = null, srcBytes = null, pageCount = 1, firstPageAnalysis = null } = {}) {
  const meta = readDocMeta(workDoc);
  const totalBytes = srcBytes && srcBytes.length ? srcBytes.length : 0;
  const bytesPerPage = totalBytes / Math.max(1, pageCount);
  const layer = analyzeVisualLayers(firstPageAnalysis);
  if (layer.isFlatScan) {
    return { isStoryDoc: false, score: 0, docBonus: 0, reasons: ['flatScan'], meta, bytesPerPage, layer };
  }
  if (layer.metrics.isExamOrMultiCol) {
    return { isStoryDoc: false, score: 0, docBonus: 0, reasons: ['examOrMultiCol'], meta, bytesPerPage, layer };
  }

  let docBonus = 0;
  const reasons = layer.reasons.slice();
  const isDesignTool = DESIGN_TOOL_RE.test(`${meta.producer} ${meta.creator}`);
  if (layer.metrics.isWordOrArrowList && (!isDesignTool || (layer.metrics.overlappingImagePairs === 0 && layer.metrics.textOverImageCount === 0))) {
    return { isStoryDoc: false, score: 0, docBonus: 0, reasons: ['wordOrArrowList'], meta, bytesPerPage, layer };
  }
  if (layer.metrics.isDisjointPhotoGrid && !isDesignTool) {
    return { isStoryDoc: false, score: 0, docBonus: 0, reasons: ['worksheetPhotoGrid'], meta, bytesPerPage, layer };
  }
  const hasVisualElements = (layer.metrics.imageCount || 0) >= 1
    || (layer.metrics.coloredFills || 0) >= 8
    || (layer.metrics.rotatedTextAtoms || 0) >= 1;
  if (isDesignTool && hasVisualElements) {
    docBonus += 2;
    reasons.push('designTool');
  }
  if ((layer.score >= 2 || isDesignTool) && bytesPerPage >= 900_000 && (layer.metrics.imageCount || 0) >= 2) {
    docBonus += 2;
    reasons.push('heavyVisualPages');
  } else if ((layer.score >= 2 || isDesignTool) && bytesPerPage >= 300_000 && (layer.metrics.imageCount || 0) >= 1) {
    docBonus += 1;
    reasons.push('mediumVisualPages');
  }

  const score = layer.score + docBonus;
  return {
    isStoryDoc: score >= 4,
    score,
    docBonus,
    reasons,
    meta,
    bytesPerPage,
    layer,
  };
}
