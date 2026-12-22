// Splits an inserted/Story text block into real, editable inserted text blocks
// (never rasterizing text to PNG) using whole-word SPLIT_WORD_THRESHOLD (0.5)
// ownership across rect, horizontal/vertical line, 4-way cross, and lasso cuts.
import { newId, blockRect } from '../model/blockOps.js';
import { layoutInserted, insFrame, insParas } from '../engines/text/insertedLayout.js';
import { SPLIT_WORD_THRESHOLD, overlapRatio } from './boxSplitText.js';

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function sliceStyleRuns(stArr, ci0, ci1) {
  if (!Array.isArray(stArr) || !stArr.length) return [];
  const out = [];
  for (const r of stArr) {
    if (!r || !r.s) continue;
    const a = Math.max(ci0, r.a);
    const b = Math.min(ci1, r.b);
    if (b > a) out.push({ a: a - ci0, b: b - ci0, s: { ...r.s } });
  }
  return out;
}

function collectLineWords(ins, L, F, block) {
  const s = block.s || 1;
  const paras = insParas(ins);
  const szDefault = ins.size || 12;
  const words = [];

  for (let li = 0; li < L.lines.length; li++) {
    const ln = L.lines[li];
    const pi = Number.isInteger(ln.pi) ? ln.pi : 0;
    const p = paras[pi] || { text: '' };
    const runs = ln.runs || [];
    let cur = null;

    const flush = () => {
      if (!cur || !cur.text.length) { cur = null; return; }
      const x0 = block.x + (F.ox + cur.x0) * s;
      const x1 = block.x + (F.ox + cur.x1) * s;
      const h = (cur.maxSz || szDefault) * 1.15;
      const yTop = F.oy + ln.baseline - (cur.maxSz || szDefault) * 0.92;
      const y0 = block.y + yTop * s;
      const y1 = block.y + (yTop + h) * s;
      words.push({
        pi,
        lineIdx: li,
        ci0: cur.ci0,
        ci1: cur.ci1,
        text: cur.text,
        st: sliceStyleRuns(p.st, cur.ci0, cur.ci1),
        xInLine: cur.x0,
        lineW: ln.width || 0,
        baselineUi: block.y + (F.oy + ln.baseline) * s,
        pageBox: { x0, y0, x1, y1 },
        cx: (x0 + x1) * 0.5,
        cy: (y0 + y1) * 0.5,
      });
      cur = null;
    };

    for (const r of runs) {
      const chs = Array.from(r.text || '');
      if (!chs.length) continue;
      const ciStart = Number.isInteger(r.ci0) ? r.ci0 : 0;
      const ciEnd = Number.isInteger(r.ci1) ? r.ci1 : ciStart + chs.length;
      const avgAdv = chs.length > 0 ? (r.w || 0) / chs.length : 0;
      const rSz = r.size || szDefault;
      for (let k = 0; k < chs.length; k++) {
        const ch = chs[k];
        const cx0 = (r.x || 0) + k * avgAdv;
        const cx1 = cx0 + avgAdv;
        const gCi = ciStart + Math.min(k, Math.max(0, ciEnd - ciStart - 1));
        const isSpace = /\s/.test(ch);
        if (isSpace) {
          flush();
          continue;
        }
        if (!cur) {
          cur = {
            ci0: gCi,
            ci1: gCi + 1,
            text: ch,
            x0: cx0,
            x1: cx1,
            maxSz: rSz,
          };
        } else {
          cur.text += ch;
          cur.ci1 = Math.max(cur.ci1, gCi + 1);
          cur.x1 = Math.max(cur.x1, cx1);
          cur.maxSz = Math.max(cur.maxSz, rSz);
        }
      }
    }
    flush();
  }
  return words;
}

function buildParaFromWords(ws) {
  const ordered = ws.slice().sort((a, b) => a.pageBox.x0 - b.pageBox.x0);
  let text = '';
  const st = [];
  for (let i = 0; i < ordered.length; i++) {
    const w = ordered[i];
    if (i > 0) {
      text += ' ';
    }
    const off = Array.from(text).length;
    text += w.text;
    for (const r of w.st || []) {
      st.push({ a: r.a + off, b: r.b + off, s: { ...r.s } });
    }
  }
  return st.length ? { text, st } : { text };
}

async function buildBlockFromBucket(srcBlock, ins, bucketWords, pageBounds) {
  if (!bucketWords || !bucketWords.length) return null;
  const byLine = new Map();
  for (const w of bucketWords) {
    let arr = byLine.get(w.lineIdx);
    if (!arr) { arr = []; byLine.set(w.lineIdx, arr); }
    arr.push(w);
  }
  const lineGroups = [...byLine.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, ws]) => ws.sort((a, b) => a.pageBox.x0 - b.pageBox.x0));
  const paras = lineGroups.map(buildParaFromWords);

  const font = ins.editFont || ins.font || 'Carlito-Regular.ttf';
  const baseSz = ins.size || 12;
  const firstSt = paras.flatMap((p) => p.st || []).map((r) => r.s).find(Boolean) || {};
  const newIns = {
    type: 'text',
    paras,
    size: Number(firstSt.z) > 0 ? Number(firstSt.z) : baseSz,
    font,
    color: Array.isArray(ins.color) ? ins.color.slice(0, 3) : [29, 36, 51],
    align: 'left',
    maxW: 0,
    box: null,
    ...(ins.lineStep ? { lineStep: ins.lineStep } : {}),
    ...(ins.charSpacing ? { charSpacing: ins.charSpacing } : {}),
    ...(ins.textStroke ? { textStroke: { ...ins.textStroke } } : {}),
  };
  const Lnew = await layoutInserted(newIns);
  const Fnew = insFrame(newIns, Lnew);

  const minX = Math.min(...bucketWords.map((w) => w.pageBox.x0));
  const minY = Math.min(...bucketWords.map((w) => w.pageBox.y0));
  const base0 = (Lnew.lines[0] && Lnew.lines[0].baseline) || (newIns.size * 0.95);
  const topLineBase = Math.min(...lineGroups[0].map((w) => w.baselineUi));

  let bx = minX - Fnew.ox;
  let by = Number.isFinite(topLineBase) ? (topLineBase - Fnew.oy - base0) : (minY - Fnew.oy);
  if (pageBounds && pageBounds.w > 0 && pageBounds.h > 0) {
    bx = Math.max(0, Math.min(Math.max(0, pageBounds.w - Fnew.bw), bx));
    by = Math.max(0, Math.min(Math.max(0, pageBounds.h - Fnew.bh), by));
  }
  return {
    id: newId('b'),
    kind: 'inserted',
    x: bx,
    y: by,
    s: 1,
    bw: Fnew.bw,
    bh: Fnew.bh,
    parts: [],
    free: true,
    rot: srcBlock.rot || 0,
    ...(srcBlock._storyText ? { _storyText: true } : {}),
    inserted: newIns,
  };
}

function partitionRect(words, rect, R) {
  const inside = [];
  const outside = [];
  for (const w of words) {
    if (overlapRatio(w.pageBox, rect) >= SPLIT_WORD_THRESHOLD) inside.push(w);
    else outside.push(w);
  }
  if (!inside.length || !outside.length) return null;

  const isFullH = rect.y <= R.y + 1 && rect.y + rect.h >= R.y + R.h - 1;
  const isFullW = rect.x <= R.x + 1 && rect.x + rect.w >= R.x + R.w - 1;
  if (isFullH || isFullW) {
    return { extracted: inside, remaining: [outside] };
  }

  // Group outside words cleanly by side relative to rect (top / bottom / left / right)
  const top = [], bottom = [], left = [], right = [];
  const midY0 = rect.y, midY1 = rect.y + rect.h;
  const midX0 = rect.x;
  for (const w of outside) {
    if (w.cy < midY0) top.push(w);
    else if (w.cy > midY1) bottom.push(w);
    else if (w.cx < midX0) left.push(w);
    else right.push(w);
  }
  const rem = [top, bottom, left, right].filter((arr) => arr.length > 0);
  if (rem.length === 1) return { extracted: inside, remaining: rem };
  return { extracted: inside, remaining: rem };
}

/**
 * Splits a Story/inserted text block into real editable text blocks.
 * Returns { ok: false, reason } when fewer than 2 non-empty word buckets exist.
 */
export async function splitInsertedTextBlock(block, spec, pageBounds = null) {
  if (!block || !block.inserted || block.inserted.type !== 'text' || !spec) {
    return { ok: false, reason: 'nothingHere' };
  }
  const ins = block.inserted;
  const L = await layoutInserted(ins);
  const F = insFrame(ins, L);
  const words = collectLineWords(ins, L, F, block);
  if (words.length < 2) return { ok: false, reason: 'nothingHere' };

  let remainingBuckets = [];
  let extractedWords = null;

  if (spec.mode === 'cross' && Number.isFinite(spec.cutX) && Number.isFinite(spec.cutY)) {
    const tl = [], tr = [], bl = [], br = [];
    for (const w of words) {
      if (w.cy < spec.cutY) {
        if (w.cx < spec.cutX) tl.push(w); else tr.push(w);
      } else if (w.cx < spec.cutX) bl.push(w); else br.push(w);
    }
    const all = [tl, tr, bl, br].filter((arr) => arr.length > 0);
    if (all.length < 2) return { ok: false, reason: 'nothingHere' };
    extractedWords = all[all.length - 1];
    remainingBuckets = all.slice(0, -1);
  } else if (spec.kind === 'lasso' && Array.isArray(spec.pts) && spec.pts.length >= 3) {
    const inside = [], outside = [];
    for (const w of words) {
      if (pointInPoly(w.cx, w.cy, spec.pts)) inside.push(w);
      else outside.push(w);
    }
    if (!inside.length || !outside.length) return { ok: false, reason: 'nothingHere' };
    extractedWords = inside;
    remainingBuckets = [outside];
  } else {
    const rect = spec.kind === 'rect' && spec.r ? spec.r : spec;
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y) || !Number.isFinite(rect.w) || !Number.isFinite(rect.h)) {
      return { ok: false, reason: 'nothingHere' };
    }
    const part = partitionRect(words, rect, blockRect(block));
    if (!part) return { ok: false, reason: 'nothingHere' };
    extractedWords = part.extracted;
    remainingBuckets = part.remaining;
  }

  const remainingBlocks = [];
  for (const ws of remainingBuckets) {
    const nb = await buildBlockFromBucket(block, ins, ws, pageBounds);
    if (nb) remainingBlocks.push(nb);
  }
  const extractedBlock = await buildBlockFromBucket(block, ins, extractedWords, pageBounds);
  if (!extractedBlock || !remainingBlocks.length) {
    return { ok: false, reason: 'nothingHere' };
  }
  // Keep original id on the first remaining piece for clean selection/undo expectations
  remainingBlocks[0].id = block.id;
  return { ok: true, remainingBlocks, extractedBlock };
}
