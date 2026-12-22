// Paragraph joining for "Tek hücre yap": left-to-right, line-preserving, with per-paragraph PDF baseline meta.
// Split out of aeAdjacentMerge.js to keep every file under the 750-line limit.

function clonePara(p) {
  const out = { text: p && typeof p.text === 'string' ? p.text : '', marker: !!(p && p.marker) };
  if (p && p.align) out.align = p.align;
  if (p && p.cb) out.cb = { ...p.cb };
  if (p && Array.isArray(p.st) && p.st.length) {
    out.st = p.st.map((r) => ({ a: r.a, b: r.b, s: { ...(r.s || {}) } }));
  }
  return out;
}

function concatParasWithSpace(parasList) {
  let text = '';
  const st = [];
  let first = null;
  for (const p of parasList) {
    if (!p) continue;
    if (!first) first = p;
    let raw = typeof p.text === 'string' ? p.text : '';
    let lead = 0;
    if (text.length) {
      while (lead < raw.length && /\s/.test(raw[lead])) lead++;
      raw = raw.slice(lead);
    }
    if (!raw) continue;
    if (text.length) {
      if (!/[\s-]$/.test(text)) text += ' ';
    }
    const off = text.length;
    text += raw;
    if (Array.isArray(p.st)) {
      for (const r of p.st) {
        const a = Math.max(0, r.a - lead);
        const b = Math.min(raw.length, r.b - lead);
        if (b > a) st.push({ a: off + a, b: off + b, s: { ...(r.s || {}) } });
      }
    }
  }
  const out = { text, marker: false };
  if (first && first.align) out.align = first.align;
  if (st.length) out.st = st.filter((r) => r.b > r.a);
  return out;
}

// Flatten paragraphs of several cells into ONE paragraph (kept for fix132 single-para compatibility).
export function joinCellParas(cellParasList) {
  const flat = [];
  for (const paras of cellParasList || []) {
    for (const p of paras || []) flat.push(p);
  }
  return concatParasWithSpace(flat);
}

function concatParasWithGap(basePara, gapStr, nextPara) {
  const a = clonePara(basePara);
  const b = clonePara(nextPara);
  const rawB = typeof b.text === 'string' ? b.text : '';
  let lead = 0;
  if (a.text.length) {
    while (lead < rawB.length && /\s/.test(rawB[lead])) lead++;
  }
  const trimmedB = rawB.slice(lead);
  const gap = a.text.length && trimmedB.length ? gapStr : '';
  const off = a.text.length + gap.length;
  const text = a.text + gap + trimmedB;
  const st = [];
  if (Array.isArray(a.st)) {
    for (const r of a.st) {
      if (r && r.b > r.a) st.push({ a: r.a, b: Math.min(a.text.length, r.b), s: { ...(r.s || {}) } });
    }
  }
  if (Array.isArray(b.st)) {
    for (const r of b.st) {
      const ra = Math.max(0, r.a - lead);
      const rb = Math.min(trimmedB.length, r.b - lead);
      if (rb > ra) st.push({ a: off + ra, b: off + rb, s: { ...(r.s || {}) } });
    }
  }
  const out = { text, marker: !!a.marker };
  if (a.align) out.align = a.align;
  if (a.cb) out.cb = { ...a.cb };
  if (st.length) out.st = st.filter((r) => r.b > r.a);
  return out;
}

function prependSpacesToPara(p, nSpaces) {
  if (!(nSpaces > 0)) return p;
  const pad = ' '.repeat(nSpaces);
  const out = clonePara(p);
  out.text = pad + out.text;
  if (Array.isArray(out.st)) {
    out.st = out.st.map((r) => ({ a: r.a + nSpaces, b: r.b + nSpaces, s: { ...(r.s || {}) } }));
  }
  return out;
}

function estimateLineRightX(box, text, fs, span) {
  if (span && Number.isFinite(span.rightX)) return span.rightX;
  const len = Array.from(String(text || '').replace(/\s+$/, '')).length;
  const estW = Math.max(fs * 0.5, len * fs * 0.48);
  return Math.min(box.x1, box.x0 + estW);
}

// Pair lines across side-by-side multi-line (or wide-gap) columns on the same horizontal
// Y-band, inserting spaces matching the real horizontal pt gap between columns (5.jpg).
function mergeWideSideBySideBand(items, bi) {
  const entries = [];
  const bandX0 = Math.min(...items.map((b) => b.x0));
  let fsSum = 0, fsCnt = 0;
  for (const box of items) {
    const ps = (box.ref && Array.isArray(box.ref.paras) && box.ref.paras.length)
      ? box.ref.paras.map(clonePara)
      : [{ text: '', marker: false }];
    const spans = (box.ref && Array.isArray(box.ref.paraSpans) && box.ref.paraSpans.length === ps.length)
      ? box.ref.paraSpans
      : null;
    const rawFs = Number(box.ref && box.ref.fontSize);
    const fs = Number.isFinite(rawFs) && rawFs >= 6 && rawFs <= 48
      ? rawFs
      : Math.max(8, Math.min(22, (box.h / Math.max(1, ps.length)) * 0.65));
    fsSum += fs; fsCnt++;
    for (let pi = 0; pi < ps.length; pi++) {
      const sp = spans && spans[pi];
      const y = sp && Number.isFinite(sp.firstY)
        ? sp.firstY
        : (box.y0 + ((pi + 0.5) / Math.max(1, ps.length)) * box.h);
      const lastY = sp && Number.isFinite(sp.lastY) ? sp.lastY : y;
      entries.push({
        box,
        cellId: box.id,
        localIdx: pi,
        para: ps[pi],
        x0: box.x0,
        rightX: estimateLineRightX(box, ps[pi].text, fs, sp),
        y,
        lastY,
        fs,
      });
    }
  }
  const avgFs = fsCnt ? fsSum / fsCnt : 11;
  const spaceW = Math.max(2.2, avgFs * 0.27);
  const yTol = Math.max(8, avgFs * 0.78);
  entries.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const subRows = [];
  for (const e of entries) {
    const hit = subRows.find((sr) => !sr.cells.has(e.cellId) && Math.abs(e.y - sr.y) <= yTol);
    if (hit) {
      hit.items.push(e);
      hit.cells.add(e.cellId);
      hit.y = hit.items.reduce((s, q) => s + q.y, 0) / hit.items.length;
    } else {
      subRows.push({ y: e.y, cells: new Set([e.cellId]), items: [e] });
    }
  }
  subRows.sort((a, b) => a.y - b.y);
  const rowParas = [];
  const rowMeta = [];
  for (const sr of subRows) {
    sr.items.sort((a, b) => a.x0 - b.x0);
    let p = sr.items[0].para;
    const leadGap = sr.items[0].x0 - bandX0;
    if (leadGap > spaceW * 2.5) {
      p = prependSpacesToPara(p, Math.min(80, Math.max(2, Math.round(leadGap / spaceW))));
    }
    let prevR = sr.items[0].rightX;
    for (let k = 1; k < sr.items.length; k++) {
      const cur = sr.items[k];
      const gap = Math.max(spaceW * 2, cur.x0 - prevR);
      const nSp = Math.min(80, Math.max(2, Math.round(gap / spaceW)));
      p = concatParasWithGap(p, ' '.repeat(nSp), cur.para);
      prevR = Math.max(prevR + nSp * spaceW, cur.rightX);
    }
    const first = sr.items[0];
    rowParas.push(p);
    rowMeta.push({
      bandIdx: bi,
      cellId: first.cellId,
      localIdx: first.localIdx,
      firstY: sr.y,
      lastY: Math.max(...sr.items.map((q) => q.lastY)),
    });
  }
  return { rowParas, rowMeta };
}

/**
 * Line-preserving merge across row bands (left-to-right within each band):
 * - Two close single-line cells on the same row band join with a single space (' ').
 * - A close single-line prefix (e.g. "1.") aligned with the top line of a multi-line
 *   cell joins onto that first line with ' '.
 * - Side-by-side multi-line columns (or wide column gaps) pair same-Y lines across
 *   columns and pad with spaces matching the exact horizontal gap (5.jpg).
 * - Cells stacked vertically (different row bands) stay on SEPARATE lines.
 */
export function joinCellsPreservingLinesWithMeta(bands) {
  const out = [];
  const paraMeta = [];
  const bandList = bands || [];
  for (let bi = 0; bi < bandList.length; bi++) {
    const items = (bandList[bi] && bandList[bi].items) || [];
    if (!items.length) continue;
    const counts = items.map((box) => ((box.ref && Array.isArray(box.ref.paras) && box.ref.paras.length) ? box.ref.paras.length : 1));
    const hasWideGap = items.length >= 2 && items.some((box, idx) => idx > 0 && (box.x0 - items[idx - 1].x1) > Math.max(26, Math.min(box.h, items[idx - 1].h) * 2.2));
    const isClosePrefixOnly = items.length === 2 && counts[0] === 1 && counts[1] > 1
      && (items[1].x0 - items[0].x1) <= Math.max(36, items[0].h * 2.5)
      && Math.abs(items[1].y0 - items[0].y0) <= Math.max(6, items[0].h * 0.6);
    const hasMultiLineColumns = items.length >= 2 && counts.some((c) => c > 1) && !isClosePrefixOnly;

    let rowParas = [];
    let rowMeta = [];
    if (hasMultiLineColumns || (items.length >= 2 && hasWideGap && !isClosePrefixOnly)) {
      const merged = mergeWideSideBySideBand(items, bi);
      rowParas = merged.rowParas;
      rowMeta = merged.rowMeta;
    } else {
      let prevBox = null;
      let prevCellParaCount = 0;
      for (const box of items) {
        const ps = (box.ref && Array.isArray(box.ref.paras) && box.ref.paras.length)
          ? box.ref.paras.map(clonePara)
          : [{ text: '', marker: false }];
        const spans = (box.ref && Array.isArray(box.ref.paraSpans) && box.ref.paraSpans.length === ps.length)
          ? box.ref.paraSpans
          : null;
        const metaFor = (pi) => {
          const sp = spans && spans[pi];
          return {
            bandIdx: bi,
            cellId: box.id,
            localIdx: pi,
            firstY: sp && Number.isFinite(sp.firstY) ? sp.firstY : null,
            lastY: sp && Number.isFinite(sp.lastY) ? sp.lastY : null,
          };
        };
        if (!rowParas.length) {
          for (let i = 0; i < ps.length; i++) {
            rowParas.push(ps[i]);
            rowMeta.push(metaFor(i));
          }
        } else {
          const bothSingle = prevCellParaCount === 1 && ps.length === 1;
          const closeTopPrefix = prevCellParaCount === 1 && ps.length > 1
            && prevBox
            && (box.x0 - prevBox.x1) <= Math.max(36, prevBox.h * 2.5)
            && Math.abs(box.y0 - prevBox.y0) <= Math.max(6, prevBox.h * 0.6);
          if (bothSingle || closeTopPrefix) {
            rowParas[rowParas.length - 1] = concatParasWithSpace([rowParas[rowParas.length - 1], ps[0]]);
            const mPrev = rowMeta[rowMeta.length - 1];
            const mCur = metaFor(0);
            if (mPrev && mCur && Number.isFinite(mCur.lastY)) {
              if (!Number.isFinite(mPrev.firstY)) mPrev.firstY = mCur.firstY;
              mPrev.lastY = mCur.lastY;
            }
            for (let i = 1; i < ps.length; i++) {
              rowParas.push(ps[i]);
              rowMeta.push(metaFor(i));
            }
          } else {
            for (let i = 0; i < ps.length; i++) {
              rowParas.push(ps[i]);
              rowMeta.push(metaFor(i));
            }
          }
        }
        prevBox = box;
        prevCellParaCount = ps.length;
      }
    }
    for (let i = 0; i < rowParas.length; i++) {
      const p = rowParas[i];
      if (p.text.length || out.length === 0) {
        out.push(p);
        paraMeta.push(rowMeta[i]);
      }
    }
  }
  if (!out.length) return { paras: [{ text: '', marker: false }], paraMeta: [{ bandIdx: 0, cellId: null, localIdx: 0, firstY: null, lastY: null }] };
  return { paras: out, paraMeta };
}

export function joinCellsPreservingLines(bands) {
  return joinCellsPreservingLinesWithMeta(bands).paras;
}

