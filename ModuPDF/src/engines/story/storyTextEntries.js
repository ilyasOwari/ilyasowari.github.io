// Builds editable inserted text entries and resolves vertical row overlaps for Story Mode.
import { layoutInserted, insFrame } from '../text/insertedLayout.js';
import { newId } from '../../model/blockOps.js';
import { cxOf, cyOf } from './storyHelpers.js';
import { groupOrig, fitBlockToOrig } from './storyGlyphs.js';
import { closestFontFile, loadFallbackFont, fallbackAdvance } from '../text/fontMatch.js';

export function applyLeftIndentSpaces(paras, rawLines, align, rot, size, origW, spaceW) {
  if (align !== 'left' || Math.abs(rot || 0) >= 1) return { paras, extraIndentW: 0 };
  if (!Array.isArray(paras) || !Array.isArray(rawLines) || paras.length < 2 || paras.length !== rawLines.length) {
    return { paras, extraIndentW: 0 };
  }
  const boxes = rawLines.map((l) => (l && l.b ? l.b : null));
  if (boxes.some((b) => !b)) return { paras, extraIndentW: 0 };
  const minLeft = Math.min(...boxes.map((b) => b.x0));
  if (!boxes.some((b) => b.x0 <= minLeft + 2)) return { paras, extraIndentW: 0 };
  const sz = Math.max(4, size || 12);
  const spW = Math.max(1.5, spaceW || sz * 0.27);
  const minDx = 0.55 * sz;
  const maxDx = Math.max(sz * 6, (origW || 0) * 0.45);
  let extraIndentW = 0;
  let changed = false;
  const out = paras.map((p, i) => {
    const dx = boxes[i].x0 - minLeft;
    const t = p && typeof p.text === 'string' ? p.text : '';
    if (!t || /^\s/.test(t) || dx < minDx || dx > maxDx) return p;
    const n = Math.max(1, Math.min(24, Math.round(dx / spW)));
    const padStr = ' '.repeat(n);
    changed = true;
    extraIndentW += dx;
    if (Array.isArray(p.st) && p.st.length) {
      return {
        ...p,
        text: padStr + t,
        st: p.st.map((r) => ({ ...r, a: r.a + n, b: r.b + n, s: r.s ? { ...r.s } : r.s })),
      };
    }
    return { ...p, text: padStr + t };
  });
  return { paras: changed ? out : paras, extraIndentW };
}

function joinStyledLines(ls) {
  let out = '', off = 0;
  const st = [];
  for (let i = 0; i < ls.length; i++) {
    if (i > 0) { out += ' '; off++; }
    const p = ls[i].para || { text: ls[i].text };
    const t = p.text || '';
    if (Array.isArray(p.st)) for (const r of p.st) st.push({ a: r.a + off, b: r.b + off, s: r.s });
    out += t;
    off += Array.from(t).length;
  }
  return st.length ? { text: out, st } : { text: out };
}

const carlito = (g) => (g.bold && g.italic ? 'Carlito-BoldItalic.ttf' : g.bold ? 'Carlito-Bold.ttf' : g.italic ? 'Carlito-Italic.ttf' : 'Carlito-Regular.ttf');

export async function buildTextEntry(group, enc, page, hasVisuals) {
  const font = carlito(group);
  const hasSubList = Array.isArray(group.rawLines) && group.rawLines.slice(1).some((l) => /^\s*(?:\d{1,2}\s*(?:[.)]|[-–—]\s+\S)|\([a-z0-9]+\)|[a-z][.)]|[•▪▸-]\s)/i.test(l.text || ''));
  const hasBigGap = Array.isArray(group.rawLines) && group.rawLines.length >= 3 && (() => {
    const ys = [];
    for (let i = 1; i < group.rawLines.length; i++) {
      const a = group.rawLines[i - 1], b = group.rawLines[i];
      const dy = (b.baseline ?? b.b?.y0 ?? 0) - (a.baseline ?? a.b?.y0 ?? 0);
      if (dy > 0) ys.push(dy);
    }
    if (ys.length < 2) return false;
    const sorted = ys.slice().sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    return med > 0 && ys.some((dy) => dy > med * 1.35);
  })();
  let paras = (enc && Array.isArray(group.rawLines) && group.rawLines.length >= 2 && !hasSubList && !hasBigGap)
    ? [joinStyledLines(group.rawLines)]
    : group.paras;
  const origW = Math.max(
    10,
    Math.abs(group.rot || 0) >= 1
      ? Math.hypot(group.b.x1 - group.b.x0, group.b.y1 - group.b.y0)
      : (group.b.x1 - group.b.x0),
  );
  const pad = enc ? (Math.max(3, Math.min(10, group.size * 0.4)) + (enc.box.bc ? enc.box.bw || 0 : 0)) : 2;
  const fixedBox = enc && enc.containerRect ? {
    bw: enc.containerRect.w,
    bh: enc.containerRect.h,
    bodyOffX: enc.bodyRect.x - enc.containerRect.x,
    bodyOffY: enc.bodyRect.y - enc.containerRect.y,
    bodyW: enc.bodyRect.w,
    bodyH: enc.bodyRect.h,
  } : null;
  const maxW = enc
    ? Math.max(44, Math.min(page.w - 16, Math.round(enc.bodyRect.w)))
    : 0;

  let encAlign = group.align || 'left';
  if (enc) {
    const raw = Array.isArray(group.rawLines) ? group.rawLines.filter((l) => l && l.b) : [];
    let clearlyLeft = hasSubList;
    if (!clearlyLeft && raw.length >= 2) {
      const ls = raw.map((l) => l.b.x0), cs = raw.map((l) => (l.b.x0 + l.b.x1) * 0.5);
      const spreadL = Math.max(...ls) - Math.min(...ls);
      const spreadC = Math.max(...cs) - Math.min(...cs);
      if (spreadL <= 4 && spreadC > spreadL + 4) clearlyLeft = true;
    } else if (!clearlyLeft && enc.bodyRect && group.b) {
      const leftPad = group.b.x0 - enc.bodyRect.x;
      const rightPad = (enc.bodyRect.x + enc.bodyRect.w) - group.b.x1;
      if (leftPad >= -2 && rightPad >= leftPad * 2.2 + 12) clearlyLeft = true;
    }
    encAlign = clearlyLeft ? 'left' : (group.align === 'right' ? 'right' : 'center');
  }
  // the closest bundled font to the original one; the text keeps Carlito for its
  // first layout (unchanged look) and switches to this one only once edited
  const editFont = await closestFontFile(group.glyphs, !!group.bold, !!group.italic).catch(() => null);
  let extraIndentW = 0;
  if (paras === group.paras && encAlign === 'left' && Array.isArray(group.rawLines) && group.rawLines.length >= 2) {
    let spaceW = (group.size || 12) * 0.27;
    try {
      const fb = await loadFallbackFont(editFont || font);
      const adv = fallbackAdvance(fb, ' ');
      if (adv > 0.05) spaceW = adv * (group.size || 12);
    } catch { /* fallback ratio */ }
    const ind = applyLeftIndentSpaces(paras, group.rawLines, encAlign, group.rot, group.size, origW, spaceW);
    paras = ind.paras;
    extraIndentW = ind.extraIndentW;
  }
  const origTotalW = (Array.isArray(group.rawLines) && group.rawLines.length
    ? group.rawLines.filter((l) => l && l.b).reduce((s, l) => s + Math.max(0, l.b.x1 - l.b.x0), 0)
    : origW) + extraIndentW;
  const ins = {
    type: 'text', paras, size: group.size, font, color: group.color,
    align: encAlign, lineStep: group.lineStep, maxW,
    origW: Math.round(origW * 100) / 100,
    origTotalW: Math.round((origTotalW || origW) * 100) / 100,
    origLineCount: Array.isArray(group.rawLines) && group.rawLines.length ? group.rawLines.length : 1,
    box: enc ? enc.box : null,
    ...(group.textStroke ? { textStroke: group.textStroke } : {}),
    ...(enc && group.rot ? { textRot: group.rot } : {}),
    ...(fixedBox ? { fixedBox } : {}),
  };
  if (editFont && editFont !== font) ins.editFont = editFont;

  let L = await layoutInserted(ins);
  if (enc) {
    const innerW = Math.max(20, enc.bodyRect.w - 2 * pad * 0.8);
    const innerH = Math.max(10, enc.bodyRect.h - 2 * pad * 0.8);
    if (L.w > innerW * 1.02 || L.h > innerH * 1.06) {
      ins.charSpacing = -0.04;
      L = await layoutInserted(ins);
    }
    const minSz = Math.max(5.5, group.size * 0.62);
    let shrinkIter = 0;
    while ((L.w > innerW * 1.02 || L.h > innerH * 1.06) && ins.size > minSz && shrinkIter++ < 24) {
      ins.size = Math.round(Math.max(minSz, ins.size - 0.25) * 100) / 100;
      if (ins.lineStep) ins.lineStep = Math.round(ins.lineStep * (ins.size / Math.max(1, group.size)) * 10) / 10;
      L = await layoutInserted(ins);
    }
  } else {
    if (L.w > origW * 1.06) {
      ins.charSpacing = -0.04;
      ins._autoCharSpacing = true;
      L = await layoutInserted(ins);
      const minSz = Math.max(5.5, group.size * 0.72);
      let shrinkIter = 0;
      while (L.w > origW * 1.14 && ins.size > minSz && shrinkIter++ < 24) {
        ins.size = Math.round(Math.max(minSz, ins.size - 0.25) * 100) / 100;
        L = await layoutInserted(ins);
      }
    }
    const origH = group.b ? Math.max(14, group.b.y1 - group.b.y0) : 0;
    if (origH > 0 && Array.isArray(group.rawLines) && group.rawLines.length >= 3 && L.h > origH * 1.04) {
      const minStep = ins.size * 0.72;
      const targetStep = (ins.lineStep || ins.size * 1.25) * (origH / Math.max(1, L.h));
      ins.lineStep = Math.round(Math.max(minStep, targetStep) * 10) / 10;
      L = await layoutInserted(ins);
      const minSz = Math.max(5.5, group.size * 0.72);
      let hIter = 0;
      while (L.h > origH * 1.06 && ins.size > minSz && hIter++ < 16) {
        ins.size = Math.round(Math.max(minSz, ins.size - 0.25) * 100) / 100;
        ins.lineStep = Math.round(Math.max(ins.size * 0.72, ins.lineStep * (ins.size / Math.max(1, group.size))) * 10) / 10;
        L = await layoutInserted(ins);
      }
    }
  }

  const F = insFrame(ins, L);
  if (enc && enc.containerRect && fixedBox) {
    const cb = enc.containerRect;
    const minPad = Math.max(2.5, (enc.box.bw || 1.5) + 1.5);
    const base0 = (L.lines[0] && L.lines[0].baseline) || (ins.size * 0.95);
    const bOx0 = Number.isFinite(fixedBox.bodyOffX) ? fixedBox.bodyOffX : 0;
    const bOy0 = Number.isFinite(fixedBox.bodyOffY) ? fixedBox.bodyOffY : 0;
    const bOx1 = bOx0 + (Number.isFinite(fixedBox.bodyW) ? fixedBox.bodyW : F.bw);
    const bOy1 = bOy0 + (Number.isFinite(fixedBox.bodyH) ? fixedBox.bodyH : F.bh);
    const rawOx = (cxOf(group.b) - cb.x) - L.w * 0.5;
    const rawOy = Number.isFinite(group.firstBaselineUi) ? (group.firstBaselineUi - cb.y - base0) : ((cyOf(group.b) - cb.y) - L.h * 0.5);
    fixedBox.ox = Math.max(bOx0 + minPad, Math.min(bOx1 - L.w - minPad, rawOx));
    fixedBox.oy = Math.max(bOy0 + minPad, Math.min(bOy1 - L.h - minPad, rawOy));
    fixedBox.textH = L.h;
    F.ox = fixedBox.ox;
    F.oy = fixedBox.oy;
  }
  let bx, by;
  if (enc && enc.containerRect) {
    bx = enc.containerRect.x - Math.max(0, (F.bw - enc.containerRect.w) * 0.5);
    by = enc.containerRect.y - Math.max(0, (F.bh - enc.containerRect.h) * 0.5);
  } else if (enc) {
    bx = enc.bodyRect.x + (enc.bodyRect.w - F.bw) * 0.5;
    by = enc.bodyRect.y + (enc.bodyRect.h - F.bh) * 0.5;
  } else if (group.rot) {
    bx = cxOf(group.b) - F.bw * 0.5;
    by = cyOf(group.b) - F.bh * 0.5;
  } else {
    bx = group.align === 'center' ? cxOf(group.b) - F.bw * 0.5 : group.b.x0 - F.ox;
    const base0 = (L.lines[0] && L.lines[0].baseline) || (ins.size * 0.95);
    by = Number.isFinite(group.firstBaselineUi) ? (group.firstBaselineUi - F.oy - base0) : (group.b.y0 - F.oy);
  }
  bx = Math.max(0, Math.min(page.w - F.bw, bx));
  by = Math.max(0, Math.min(page.h - F.bh, by));
  const orig = groupOrig(group, ins, bx, by, F.bw, F.bh, enc ? 0 : (group.rot || 0));
  if (orig) ins.orig = orig;
  const block = {
    id: newId('b'), kind: 'inserted', x: bx, y: by, s: 1, bw: F.bw, bh: F.bh,
    parts: [], free: !!group.rot || hasVisuals || !!enc, rot: enc ? 0 : (group.rot || 0), _storyText: true, inserted: ins,
  };
  fitBlockToOrig(block, page.w || Infinity, page.h || Infinity);
  const origGlyphIds = Array.isArray(group.glyphs)
    ? [...new Set(group.glyphs.map((g) => g && (g.idx ?? (g.raw && g.raw.idx))).filter((id) => id != null))]
    : [];
  if (origGlyphIds.length && page && page.srcIndex != null) {
    ins.origPdf = {
      srcIndex: page.srcIndex,
      glyphs: origGlyphIds,
      x: block.x,
      y: block.y,
      bw: block.bw,
      bh: block.bh,
      rot: block.rot || 0,
    };
  }
  if (Array.isArray(group.rawLines) && Array.isArray(ins.paras) && group.rawLines.length === ins.paras.length) {
    ins.paraYs = group.rawLines.map((l) => {
      const bl = Number.isFinite(l.baselineUi)
        ? l.baselineUi
        : (l.b ? l.b.y1 - (l.size || ins.size || 11) * 0.2 : block.y + (ins.size || 11) * 0.95);
      return Math.round((bl - block.y) * 100) / 100;
    });
  }
  return { group, enc, block };
}

export function resolveVerticalTextOverlaps(entries, pageH = 842, pageW = 595) {
  const plain = (entries || [])
    .filter((e) => e && !e.enc && e.block && !e.block.rot && e.group && e.group.b)
    .sort((a, b) => a.block.y - b.block.y || a.block.x - b.block.x);
  const placed = [];
  // how far each line has been pushed down so far: a pushed line's letters moved with it,
  // so the next line of a cascade is checked against where they are now, not where they were
  const origY = new Map(plain.map((e) => [e, e.block.y]));
  const dyOf = (e) => e.block.y - origY.get(e);
  for (const cur of plain) {
    // letters in their original font sit exactly where they were drawn: nothing to dodge
    if (cur.block.inserted && cur.block.inserted.orig) { placed.push(cur); continue; }
    for (const prev of placed) {
      const prevBot = prev.block.y + prev.block.bh;
      const curBot = cur.block.y + cur.block.bh;
      const ovH = Math.min(prevBot, curBot) - Math.max(prev.block.y, cur.block.y);
      const ovW = Math.min(prev.block.x + prev.block.bw, cur.block.x + cur.block.bw) - Math.max(prev.block.x, cur.block.x);
      if (ovH <= 1 || ovW <= 1) continue;
      const minW = Math.min(prev.block.bw, cur.block.bw);
      const minH = Math.min(prev.block.bh, cur.block.bh);
      const sameRow = Math.abs(cur.group.b.y0 - prev.group.b.y0) <= Math.max(4, minH * 0.45)
        && cur.group.b.x0 >= prev.group.b.x0 + 2;
      if (sameRow && ovW < minW * 0.65) {
        const rightGap = prev.block.x + prev.block.bw + 2;
        if (rightGap + cur.block.bw <= pageW - 2) {
          cur.block.x = rightGap;
          continue;
        }
        const maxAllow = pageW - 2 - rightGap;
        if (maxAllow >= Math.max(24, cur.block.bw * 0.6)) {
          cur.block.x = rightGap;
          cur.block.bw = maxAllow;
          continue;
        }
      }
      const verticallyAfter = cur.group.b.y0 > prev.group.b.y0 + 1 || cur.group.b.y0 >= prev.group.b.y1 - 2;
      // the drawn glyph boxes are what must not collide, not the padded block frames
      if (cur.group.b.y0 + dyOf(cur) >= prev.group.b.y1 + dyOf(prev) - 0.5 && ovW > 0) continue;
      if (ovW > minW * 0.35 && verticallyAfter && cur.block.y < prevBot - 1) {
        cur.block.y = Math.min(Math.max(0, pageH - cur.block.bh), prevBot + 1);
      }
    }
    placed.push(cur);
  }
}
