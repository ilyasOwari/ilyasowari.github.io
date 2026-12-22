// Universal vertical line-spacing preservation for "Tek hücre yap":
// computes exact per-paragraph extra line spacing (ls, in pt, matching Düzenle
// "Satır aralığı") from each line's original PDF baseline position so merged
// lines stay at their exact original Y positions even when the font changes,
// while keeping Düzenle's spacing control 100% editable.

export function computeMergedExtraLs(bands, baseStep, paraGap = 0, scale = 1) {
  if (!Array.isArray(bands) || bands.length < 2) return 0;
  const sc = scale > 0.01 ? scale : 1;
  const step = Number(baseStep) > 0 ? Number(baseStep) : 14;
  const pGap = Number(paraGap) > 0 ? Number(paraGap) : 0;

  const singlePitches = [];
  const multiExtras = [];
  for (let i = 0; i + 1 < bands.length; i++) {
    const a = bands[i], b = bands[i + 1];
    const ah = Math.max(1, (a.y1 - a.y0) / sc);
    const dy = (b.y0 - a.y0) / sc;
    if (dy <= 0.5) continue;
    if (ah <= step * 1.65) {
      singlePitches.push(dy);
    } else {
      const gap = (b.y0 - a.y1) / sc;
      if (gap > 0) multiExtras.push(gap);
    }
  }
  let extra = 0;
  if (singlePitches.length) {
    singlePitches.sort((x, y) => x - y);
    const med = singlePitches[singlePitches.length >> 1];
    extra = Math.round(med - step - pGap);
  } else if (multiExtras.length) {
    multiExtras.sort((x, y) => x - y);
    const medGap = multiExtras[multiExtras.length >> 1];
    extra = Math.round(medGap - step * 0.25 - pGap);
  }
  if (!Number.isFinite(extra) || extra < 1) return 0;
  return Math.min(30, extra);
}

/**
 * Extracts exact page-space `{ firstY, lastY }` baseline spans for every paragraph
 * of a native PDF text model (using `model.lines`, `model.paraStartsAt`, `model.lineEndAt`).
 */
export function modelParaSpans(model, cellY, scale = 1, cellX = null) {
  const paras = (model && Array.isArray(model.paras)) ? model.paras : [];
  if (!paras.length) return [];
  const sc = scale > 0.01 ? scale : 1;
  const area = model && model.area;
  const lines = (model && Array.isArray(model.lines)) ? model.lines : [];
  const top = area && Number.isFinite(area.top) ? area.top : (lines[0] ? (lines[0].baseline - 0.8 * (lines[0].size || 11)) : 0);
  const left0 = area && Number.isFinite(area.left) ? area.left : (lines[0] && Number.isFinite(lines[0].left) ? lines[0].left : 0);
  const toStageY = (bl) => cellY + (bl - top) * sc;
  const toStageR = (l) => (Number.isFinite(cellX) && l && Number.isFinite(l.right) ? cellX + (l.right - left0) * sc : null);

  if (lines.length === paras.length) {
    return lines.map((l) => {
      const y = toStageY(l.baseline);
      const rX = toStageR(l);
      return { firstY: y, lastY: y, ...(rX !== null ? { rightX: rX } : {}) };
    });
  }
  if (lines.length && Array.isArray(model.paraStartsAt) && Array.isArray(model.lineEndAt) && model.paraStartsAt.length === paras.length) {
    const out = [];
    for (let pi = 0; pi < paras.length; pi++) {
      const pStart = model.paraStartsAt[pi];
      const pEnd = pi + 1 < paras.length ? model.paraStartsAt[pi + 1] : Infinity;
      const own = [];
      for (let li = 0; li < lines.length; li++) {
        const lEnd = model.lineEndAt[li];
        const lStart = li === 0 ? 0 : model.lineEndAt[li - 1];
        if (lEnd >= pStart && lStart < pEnd && (li === 0 || lEnd > pStart || pStart === pEnd)) {
          own.push(lines[li]);
        }
      }
      if (own.length) {
        const rX = toStageR(own[own.length - 1]);
        out.push({ firstY: toStageY(own[0].baseline), lastY: toStageY(own[own.length - 1].baseline), ...(rX !== null ? { rightX: rX } : {}) });
      } else {
        const fallbackBl = lines[Math.min(pi, lines.length - 1)].baseline;
        const y = toStageY(fallbackBl);
        out.push({ firstY: y, lastY: y });
      }
    }
    return out;
  }
  if (lines.length && paras.length === 1) {
    return [{ firstY: toStageY(lines[0].baseline), lastY: toStageY(lines[lines.length - 1].baseline) }];
  }
  const step = (area && area.step > 0 ? area.step : 14) * sc;
  const pGap = (area && area.paraGap > 0 ? area.paraGap : 0) * sc;
  let y = area && Number.isFinite(area.firstBaseline) ? toStageY(area.firstBaseline) : (cellY + step * 0.76);
  return paras.map((_, i) => {
    if (i > 0) y += step + pGap;
    return { firstY: y, lastY: y };
  });
}

/**
 * Extracts exact page-space `{ firstY, lastY }` baseline spans for every paragraph
 * of a Story or user-inserted text block. Uses exact PDF baselines (`ins.paraYs`)
 * when captured by Story mode, otherwise reconstructs baselines from `lineStep` & `ls`.
 */
export function insertedParaSpans(block, rect) {
  const ins = (block && block.inserted) || {};
  const paras = Array.isArray(ins.paras) && ins.paras.length
    ? ins.paras
    : [{ text: String(ins.text || ''), marker: false }];
  const sc = (block && block.s > 0.01) ? block.s : 1;
  const baseY = rect ? rect.y : ((block && block.y) || 0);
  if (Array.isArray(ins.paraYs) && ins.paraYs.length === paras.length) {
    return ins.paraYs.map((py) => {
      const y = baseY + py * sc;
      return { firstY: y, lastY: y };
    });
  }
  const sz = ins.size || 14;
  const stepMul = ins.lineStep > 0 && sz > 0 ? Math.max(0.72, Math.min(1.8, ins.lineStep / sz)) : 1.25;
  const step = sz * stepMul;
  const pGap = Number(ins.paraGap) > 0 ? Number(ins.paraGap) : 0;
  const pad = ins.box && (ins.box.fc || ins.box.bc)
    ? Math.max(3, Math.min(10, sz * 0.4)) + (ins.box.bc ? ins.box.bw || 0 : 0)
    : 2;
  let y = baseY + (pad + sz * 0.95) * sc;
  const out = [];
  for (let i = 0; i < paras.length; i++) {
    if (i > 0) y += pGap * sc;
    out.push({ firstY: y, lastY: y });
    let stLs = 0;
    if (Array.isArray(paras[i]?.st)) {
      for (const r of paras[i].st) {
        if (r && r.s && Number(r.s.ls)) { stLs = Number(r.s.ls); break; }
      }
    }
    y += Math.max(sz * 0.65, step + stLs) * sc;
  }
  return out;
}

/**
 * Computes per-paragraph extra line spacing (ls, in pt) from each merged paragraph's
 * exact original PDF baseline positions (`paraMeta[i] = { bandIdx, cellId, firstY, lastY }`),
 * so every line lands at its exact original PDF Y position even when the font changes.
 */
export function computePerParaLs(paraMeta, bands, baseStep, paraGap = 0, scale = 1) {
  const n = Array.isArray(paraMeta) ? paraMeta.length : 0;
  if (n < 2) return new Array(n).fill(0);
  const sc = scale > 0.01 ? scale : 1;
  const step = Number(baseStep) > 0 ? Number(baseStep) : 14;
  const pGap = Number(paraGap) > 0 ? Number(paraGap) : 0;
  const minLs = Math.max(-8, Math.round(-step * 0.35));
  const clampLs = (v) => {
    if (!Number.isFinite(v)) return 0;
    return Math.max(minLs, Math.min(30, Math.round(v)));
  };

  const fallbackExtra = computeMergedExtraLs(bands, step, pGap, sc);
  const hasCoords = paraMeta.some((m) => m && Number.isFinite(m.firstY));
  if (!hasCoords) return new Array(n).fill(fallbackExtra);

  const out = new Array(n).fill(0);
  for (let i = 0; i + 1 < n; i++) {
    const a = paraMeta[i];
    const b = paraMeta[i + 1];
    const aY = a && Number.isFinite(a.lastY) ? a.lastY : (a && Number.isFinite(a.firstY) ? a.firstY : null);
    const bY = b && Number.isFinite(b.firstY) ? b.firstY : null;
    if (aY === null || bY === null) {
      out[i] = fallbackExtra;
      continue;
    }
    const sameBandJump = a.bandIdx === b.bandIdx && a.cellId !== b.cellId;
    const dy = (bY - aY) / sc;
    if (sameBandJump || dy <= step * 0.45) {
      // Sideways jump across multi-line columns on the same horizontal row-band
      // (left -> right): keep a clean inter-block separation without overlapping.
      out[i] = Math.min(12, Math.max(4, fallbackExtra));
    } else {
      out[i] = clampLs(dy - step - pGap);
    }
  }
  const transitions = out.slice(0, n - 1);
  const allEqual = transitions.length > 0 && transitions.every((v) => v === transitions[0]);
  out[n - 1] = allEqual ? transitions[0] : 0;
  return out;
}

function stampParaLs(p, rawLs) {
  const v = Math.round(Number(rawLs) || 0);
  if (!p || typeof p.text !== 'string' || !p.text.length) return p;
  const len = Array.from(p.text).length;
  const oldSt = Array.isArray(p.st) ? p.st.filter((r) => r && r.b > r.a) : [];
  if (v === 0) {
    if (!oldSt.length) return p;
    const cleaned = oldSt.map((r) => {
      if (!r.s || !('ls' in r.s)) return r;
      const s2 = { ...r.s };
      delete s2.ls;
      return Object.keys(s2).length ? { a: r.a, b: r.b, s: s2 } : null;
    }).filter(Boolean);
    const out = { ...p };
    if (cleaned.length) out.st = cleaned; else delete out.st;
    return out;
  }
  if (!oldSt.length) {
    return { ...p, st: [{ a: 0, b: len, s: { ls: v } }] };
  }
  const pts = new Set([0, len]);
  for (const r of oldSt) {
    pts.add(Math.max(0, Math.min(len, r.a)));
    pts.add(Math.max(0, Math.min(len, r.b)));
  }
  const sorted = [...pts].sort((x, y) => x - y);
  const nextSt = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (b <= a) continue;
    const mergedS = { ls: v };
    for (const r of oldSt) {
      if (r.a <= a && r.b >= b && r.s) Object.assign(mergedS, r.s, { ls: v });
    }
    nextSt.push({ a, b, s: mergedS });
  }
  return { ...p, st: nextSt };
}

export function applyLsToParas(paras, ls) {
  const v = Math.round(Number(ls) || 0);
  if (!(v > 0) || !Array.isArray(paras)) return paras;
  return paras.map((p) => stampParaLs(p, v));
}

export function applyLsPerPara(paras, lsArr) {
  if (!Array.isArray(paras) || !Array.isArray(lsArr)) return paras;
  return paras.map((p, i) => stampParaLs(p, lsArr[i] || 0));
}
