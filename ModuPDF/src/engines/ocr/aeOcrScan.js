// High-quality region OCR ("Düzenle -> Metin tara"): always uses Quality mode
// (PaddleOCR on raw color + multi-pass Tesseract on preprocessed B&W fused word-by-word)
// with strict deduplication so stylised badges/headers never spawn double ghost layers.
import { composeRegion } from '../../ui/workspace/compose.js';
import { ocrWords } from './ocr.js';
import {
  mergeWords, groupWords, groupLines, filterIsolatedIconNoise, isCleanOcrWord,
  letterClusters, wordLayerBg, wordErasePatch, sizeFor, lineLook, toHex,
} from './ocrRegion.js';
import { detectPageStructure, preprocessForOcr, pruneRulesPiercingWords } from './pageStructure.js';
import { loadTrDict, restoreTurkishLetters } from './trDict.js';
import { paddleWords, paddleAvailable } from './paddle.js';
import { fuseWords } from './ocrFusion.js';
import { ocrOptions } from './ocrPasses.js';

const wordsOf = (lines) => (lines || []).flatMap((l) => l.words || []);

function boxMetrics(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const areaA = Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
  const areaB = Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
  return { inter, iou: inter / Math.max(1, areaA + areaB - inter), inMin: inter / Math.min(areaA, areaB), inA: inter / areaA };
}

/** Filters duplicate/overlapping words so two engines or passes never leave double ghost layers. */
export function dedupOverlappingWords(words) {
  const list = (words || []).filter((w) => w && w.bbox && (w.text || '').trim() && /[\p{L}\p{N}]/u.test(w.text));
  list.sort((a, b) => {
    const sa = (a.fused ? 12 : 0) + (a.confidence ?? a.conf ?? 0) + Math.min(20, (a.text || '').trim().length * 2);
    const sb = (b.fused ? 12 : 0) + (b.confidence ?? b.conf ?? 0) + Math.min(20, (b.text || '').trim().length * 2);
    return sb - sa;
  });
  const out = [];
  for (const w of list) {
    const dup = out.some((o) => {
      const m = boxMetrics(w.bbox, o.bbox);
      return m.iou > 0.25 || m.inMin > 0.45;
    });
    if (!dup) out.push(w);
  }
  return out;
}

function maskCanvasRects(cv, rects, pad) {
  if (!rects.length) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const d = g.getImageData(0, 0, W, H).data;
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x0 - pad)), y0 = Math.max(0, Math.floor(r.y0 - pad));
    const x1 = Math.min(W, Math.ceil(r.x1 + pad)), y1 = Math.min(H, Math.ceil(r.y1 + pad));
    if (x1 <= x0 || y1 <= y0) continue;
    const ring = [];
    const add = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) { const i = (y * W + x) * 4; ring.push([d[i], d[i + 1], d[i + 2]]); } };
    for (let x = x0; x < x1; x++) { add(x, y0 - 1); add(x, y1); }
    for (let y = y0; y < y1; y++) { add(x0 - 1, y); add(x1, y); }
    const med = [0, 1, 2].map((j) => { const v = ring.map((c) => c[j]).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 255; });
    g.fillStyle = `rgb(${med[0]},${med[1]},${med[2]})`; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
}

const toUrl = (p) => {
  const pc = document.createElement('canvas'); pc.width = p.w; pc.height = p.h;
  pc.getContext('2d').putImageData(new ImageData(p.data, p.w, p.h), 0, 0);
  return pc.toDataURL('image/png');
};

/** Reads a region drawn inside Düzenle at sharp resolution using Quality fused OCR (PaddleOCR + Tesseract). */
export async function runQualityAreaOcr(app, page, rect, { skip = [], textRects = [] } = {}) {
  const view = app.workspace.view(page.id);
  if (!view || rect.w < 3 || rect.h < 3) return { seeds: [] };
  const px = Math.max(2.5, Math.min(5.0, Math.sqrt(6e6 / (rect.w * rect.h))));
  const P = (v) => v / px;
  const baseCv = app.ocrBase ? await app.ocrBase(view, page, px) : view.base;
  const cv = composeRegion(view, rect, px, baseCv);
  const gOrig = cv.getContext('2d', { willReadFrequently: true });
  const orig = gOrig.getImageData(0, 0, cv.width, cv.height);

  const toPx = (r) => ({ x0: (r.x - rect.x) * px, y0: (r.y - rect.y) * px, x1: (r.x + r.w - rect.x) * px, y1: (r.y + r.h - rect.y) * px });
  const real = textRects.map(toPx).filter((b) => b.x1 > 0 && b.y1 > 0 && b.x0 < cv.width && b.y0 < cv.height);
  const padPx = Math.max(1, Math.round(0.6 * px));

  // Masked color input for PaddleOCR (reads stylized white-on-color badges accurately)
  const rawCv = document.createElement('canvas'); rawCv.width = cv.width; rawCv.height = cv.height;
  rawCv.getContext('2d').putImageData(orig, 0, 0);
  maskCanvasRects(rawCv, real, padPx);

  // Preprocessed clean input for Tesseract
  const struct = detectPageStructure(orig, px);
  const cleanImg = preprocessForOcr(orig, struct);
  gOrig.putImageData(new ImageData(cleanImg.data, cleanImg.width, cleanImg.height), 0, 0);
  maskCanvasRects(cv, real, padPx);

  const dict = await loadTrDict().catch(() => null);
  const padPromise = (paddleAvailable() && ocrOptions.fuse !== false)
    ? paddleWords(rawCv)
      .then((lines) => wordsOf(lines).map((w) => ({ ...w, confidence: w.confidence ?? w.conf ?? 82, text: restoreTurkishLetters(w.text, dict) })))
      .catch(() => null)
    : Promise.resolve(null);

  const tessPromise = (async () => {
    const [r3, r11, c3] = await Promise.all([ocrWords(rawCv, 3), ocrWords(rawCv, 11), ocrWords(cv, 3)]);
    let cand = mergeWords([wordsOf(r3), wordsOf(r11), wordsOf(c3)]).filter(isCleanOcrWord);
    // Recover uncovered styled/white-on-color word clusters BEFORE fusion so large/bold headers never get dropped
    const origRawImg = rawCv.getContext('2d').getImageData(0, 0, rawCv.width, rawCv.height);
    for (const g of letterClusters(origRawImg, { minH: Math.round(3 * px) })) {
      if (g.x1 - g.x0 < 3 || g.y1 - g.y0 > cv.height * 0.94) continue;
      const cBox = { x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 };
      if (g.cs.length === 1 && struct.overlapsLogo(cBox, 0.3)) continue;
      const hitAny = cand.some((w) => {
        const m = boxMetrics(cBox, w.bbox);
        return m.inter > 0 && (m.inMin > 0.25 || m.iou > 0.15);
      });
      if (hitAny) continue;
      const c = document.createElement('canvas'); c.width = g.pic.w; c.height = g.pic.h;
      c.getContext('2d').putImageData(new ImageData(g.pic.data, g.pic.w, g.pic.h), 0, 0);
      const got = mergeWords([wordsOf(await ocrWords(c, g.cs.length === 1 ? 10 : 7))], 72).filter(isCleanOcrWord);
      for (const w of got) {
        cand.push({
          ...w,
          bbox: { x0: w.bbox.x0 + g.pic.x, y0: w.bbox.y0 + g.pic.y, x1: w.bbox.x1 + g.pic.x, y1: w.bbox.y1 + g.pic.y },
          cluster: true,
          singleBlob: g.cs.length === 1,
        });
      }
    }
    return cand;
  })();

  const [tw, pw] = await Promise.all([tessPromise, padPromise]);
  let words = pw && pw.length
    ? fuseWords(tw, pw, dict, { paddleOnlyMin: 78, tessOnlyMin: 64, requireDict: false })
    : tw;

  words = dedupOverlappingWords(
    filterIsolatedIconNoise(words.filter(isCleanOcrWord))
      .filter((w) => w.agree || (w.confidence ?? w.conf ?? 0) >= 88 || !struct.overlapsLogo(w.bbox, 0.35)),
  );
  pruneRulesPiercingWords(struct, words);

  const overReal = (bb) => {
    const a = Math.max(1, (bb.x1 - bb.x0) * (bb.y1 - bb.y0));
    let s = 0;
    for (const r of real) s += Math.max(0, Math.min(bb.x1, r.x1) - Math.max(bb.x0, r.x0)) * Math.max(0, Math.min(bb.y1, r.y1) - Math.max(bb.y0, r.y0));
    return s / a > 0.3;
  };
  const inSkip = (bb) => skip.some((r) => {
    const cx = rect.x + P((bb.x0 + bb.x1) / 2), cy = rect.y + P((bb.y0 + bb.y1) / 2);
    return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
  });

  const usable = words.filter((w) => !inSkip(w.bbox) && !overReal(w.bbox));
  const groups = groupWords(usable, (w) => wordLayerBg(orig, w.bbox), orig);

  const lineItems = [];
  for (const g of groups) {
    const hPx = g.bbox.y1 - g.bbox.y0;
    if (hPx < 5) continue;
    const sz = sizeFor(g.text, hPx);
    const layerBg = wordLayerBg(orig, g.bbox);
    const look = lineLook(orig, g.bbox, sz.size);
    const ep = wordErasePatch(orig, g.words[0].bbox, sz.size, layerBg);
    look.dominant = layerBg;
    look.ink = ep.ink;
    lineItems.push({ ...g, sz, look, layerBg });
  }
  const blocks = groupLines(lineItems, orig);
  const seeds = [];
  for (const blk of blocks) {
    const first = blk.lines[0], last = blk.lines[blk.lines.length - 1];
    const avgSzPx = blk.lines.reduce((s, l) => s + l.sz.size, 0) / blk.lines.length;
    const box = { x: rect.x + P(blk.bbox.x0), y: rect.y + P(blk.bbox.y0), w: P(blk.bbox.x1 - blk.bbox.x0), h: P(blk.bbox.y1 - blk.bbox.y0) };
    const size = P(avgSzPx);
    const firstBase = rect.y + P(first.bbox.y1 - first.sz.baselineFromBottom);
    const lastBase = rect.y + P(last.bbox.y1 - last.sz.baselineFromBottom);
    const lineStep = blk.lines.length > 1 ? Math.max(size * 0.9, (lastBase - firstBase) / (blk.lines.length - 1)) : size * 1.25;
    const style = { c: toHex(first.look.ink), f: 'lib:LiberationSans' };
    if (first.look.bold) style.b = true;
    const bgHex = toHex(first.layerBg || first.look.dominant);
    // Strict non-destructive per-word ink patches: icons, borders, and neighboring layers keep alpha = 0
    const patches = blk.lines.flatMap((l) => l.words.map((w) => {
      const { patch } = wordErasePatch(orig, w.bbox, l.sz.size, l.layerBg);
      return { dataUrl: toUrl(patch), x: rect.x + P(patch.x), y: rect.y + P(patch.y), w: P(patch.w), h: P(patch.h) };
    }));
    seeds.push({
      text: blk.lines.map((l) => l.text).join('\n'),
      lines: blk.lines.map((l) => l.text),
      lineCount: blk.lines.length,
      lineStep,
      size,
      x: box.x - 1,
      y: firstBase - 0.82 * size - 1,
      w: Math.max(16, box.w + Math.max(4, size * 0.25)),
      h: box.h,
      style,
      bgHex,
      flat: blk.lines.every((l) => l.look.flat),
      orig: box,
      patch: patches[0],
      patches,
    });
  }
  return { seeds, onlyReal: !seeds.length && real.length > 0 };
}
