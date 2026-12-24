// Re-flows edited text inside the original text area. Every character keeps the
// style (font, size, colour) of the original character it came from.
import { fallbackAdvance, fallbackHas } from './fontMatch.js';
import { hasVectorGlyph, vectorGlyphAdvance } from './vectorGlyphs.js';
import { emojiSpanMap, emojiAdvance } from './emojiGlyphs.js';
import { styleAt, glyphIsBold, glyphIsItalic, sizeFactor } from './richStyle.js';
import { checkBoxGeom } from './checkBoxOps.js';
import { unifyCellFont } from './cellFontFallback.js';

// superscript / subscript: smaller characters, baseline moved up / down
export const VK = 0.65;
export function vShift(st, size) { return st && st.v ? (st.v === 'sup' ? -0.33 : 0.14) * size : 0; }

export function resolveChars(model, newParas, map, ctx) {
  // newParas: [{text, marker}] ; map: diff map over joined text
  const out = [];
  let j = 0;
  const firstG = model.charGlyph.find((g) => g) || model.refGlyph;
  // Dominant non-space body glyph (preferring regular non-bold/non-italic majority fill)
  // so newly appended/merged paragraphs never inherit a trailing outlier glyph (e.g. blue link "." or bold prefix).
  const bodyG = (() => {
    const counts = new Map();
    let best = null, bestScore = -1;
    for (const g of model.charGlyph || []) {
      if (!g || !g.g || g.space) continue;
      const f = g.g.fill || {};
      const isPlain = !glyphIsBold(g.g) && !glyphIsItalic(g.g);
      const key = `${g.g.font ? g.g.font.id : '?'}|${isPlain ? 1 : 0}|${f.op || ''}:${JSON.stringify(f.args || [])}`;
      const cur = (counts.get(key) || { n: 0, g, isPlain });
      cur.n++;
      counts.set(key, cur);
      const score = cur.n + (isPlain ? 1000 : 0);
      if (score > bestScore) { bestScore = score; best = cur.g; }
    }
    return best || firstG;
  })();
  let prevG = bodyG;
  newParas.forEach((p, pi) => {
    if (pi > 0) prevG = bodyG;
    const chars = [];
    const eSpans = emojiSpanMap(p.text);
    let skipLeft = 0;
    let ci = 0;
    for (const ch of Array.from(p.text)) {
      const idx = ci++;
      const st = styleAt(p, idx);
      const oi = map[j];
      let g = oi >= 0 ? model.charGlyph[oi] : null;
      if (oi >= 0 && !g) { for (let t = oi; t >= 0 && !g; t--) g = model.charGlyph[t]; }
      if (!g) g = prevG || firstG;
      prevG = g;
      let draw;
      if (skipLeft > 0) {
        skipLeft--;
        draw = { kind: 'skip' };
      } else if (eSpans.has(idx)) {
        const sp = eSpans.get(idx);
        skipLeft = sp.len - 1;
        draw = { kind: 'emoji', emoji: sp.emoji };
      } else {
        // a bold / italic original glyph under a character the editor shows plain is drawn plain
        const needStyled = st || (ch.trim() && (glyphIsBold(g.g) || glyphIsItalic(g.g)));
        draw = (needStyled && ctx.styled && ctx.styled(ch, g.g, st, ctx.avail)) || drawFor(ch, g, ctx);
        if (draw.kind === 'fb' && (!draw.fb || !fallbackHas(draw.fb, ch))) {
          const alt = ctx.anyFallback ? ctx.anyFallback(ch) : null;
          if (alt && fallbackHas(alt, ch)) draw = { kind: 'fb', fb: alt };
          else if (hasVectorGlyph(ch)) draw = { kind: 'vec', ch };
        }
      }
      chars.push({ ch, g, draw, oi, st });
      j += ch.length;
    }
    j += 1; // '\n'
    unifyCellFont(chars, ctx, model); // fix121: a cell whose font misses a typed letter -> one bundled face
    out.push({ chars, marker: p.marker, ...(p.align ? { align: p.align } : {}), ...(p.cb ? { cb: { ...p.cb } } : {}) });
  });
  return out;
}

export function drawFor(ch, w, ctx) {
  const g = (w && w.g) || {};
  const code = (g.font && ctx.avail) ? ctx.avail.canDraw(g.font, ch) : -1;
  if (code >= 0) return { kind: 'orig', code };
  let fb = ctx.fallbackFor ? ctx.fallbackFor(g.font) : null;
  if (!fb || !fallbackHas(fb, ch)) {
    const any = ctx.anyFallback ? ctx.anyFallback(ch) : null;
    if (any) fb = any;
  }
  if (fb && fallbackHas(fb, ch)) return { kind: 'fb', fb };
  if (hasVectorGlyph(ch)) return { kind: 'vec', ch };
  return { kind: 'fb', fb: fb || (ctx.anyFallback ? ctx.anyFallback(ch) : null) };
}

export function charAdvance(c) {
  const g = c.g.g;
  const k = sizeFactor(c.st, g) * (c.st && c.st.v ? VK : 1);
  let adv0;
  if (c.draw.kind === 'skip') return 0;
  if (c.draw.kind === 'emoji') adv0 = emojiAdvance(c.draw.emoji) * g.hsize * k;
  else if (c.draw.kind === 'vec') adv0 = vectorGlyphAdvance(c.ch) * g.hsize * k;
  else if (c.draw.kind === 'orig') {
    const font = c.draw.info || g.font;
    const w = font.widthOf(c.draw.code);
    adv0 = (font.isType3 ? w * font.fontMatrix[0] : w / 1000) * g.hsize * k;
  } else {
    const fbScale = (c.draw && c.draw.fbScale > 0) ? c.draw.fbScale : 1;
    adv0 = fallbackAdvance(c.draw.fb, c.ch) * g.hsize * k * fbScale;
  }
  const cs = (c.st && Number(c.st.cs)) || 0;
  if (!cs) return adv0;
  const raw = adv0 + cs * g.hsize * k;
  return c.ch === ' ' ? Math.max(0.08 * g.hsize * k, raw) : Math.max(0.12 * g.hsize * k, raw);
}

export function lineBoundsForY(baseLeft, baseRight, yTop, yBot, exclusions, pad = 4) {
  let left = baseLeft, right = baseRight;
  if (!Array.isArray(exclusions) || !exclusions.length) return { left, right };
  const mid = (baseLeft + baseRight) * 0.5;
  for (const ex of exclusions) {
    if (!ex) continue;
    const ey0 = ex.y0 ?? ex.y ?? 0;
    const ey1 = ex.y1 ?? ((ex.y ?? 0) + (ex.h ?? 0));
    if (ey1 <= yTop || ey0 >= yBot) continue;
    const ex0 = ex.x0 ?? ex.x ?? 0;
    const ex1 = ex.x1 ?? ((ex.x ?? 0) + (ex.w ?? 0));
    const exMid = (ex0 + ex1) * 0.5;
    if (exMid >= mid && ex0 < right && ex0 > baseLeft + 24) {
      right = Math.min(right, ex0 - pad);
    } else if (exMid < mid && ex1 > left && ex1 < baseRight - 24) {
      left = Math.max(left, ex1 + pad);
    }
  }
  if (right - left < 24) return { left: baseLeft, right: baseRight };
  return { left, right };
}

// forcedBreaks: Set of char indexes (per paragraph: `${pi}:${ci}`) where a line must end
export function layoutText(model, paras, k, opts = {}) {
  const A = model.area;
  const top = A.top;
  const hasJustifyBox = !!(model.container && !model.badge && !model.cell && paras.some((p) => (p.align || model.align) === 'justify'));
  const b0 = top + (A.firstBaseline - top) * k + (hasJustifyBox ? 3 * k : 0);
  const step = A.step * k;
  const lines = [];
  const forced = opts.forced || new Set();
  const baseSz = modelBaseSize(model);
  let estBaseline = b0;
  paras.forEach((p, pi) => {
    const effPAlign = p.align || model.align || 'left';
    const indent = (effPAlign === 'left' || effPAlign === 'justify') && p.marker && model.indent > 0 ? model.indent : 0;
    const chars = p.chars.map((c, ci) => ({ ...c, w: charAdvance(c) * k, ci }));
    const pFs = (chars[0] && chars[0].g && chars[0].g.g && chars[0].g.g.hsize) || baseSz;
    const cbG = (p.cb && p.cb.pos) ? checkBoxGeom(p.cb, pFs) : null;
    const cbPadL = (cbG && p.cb.pos === 'left') ? (cbG.w + cbG.gap) * k : 0;
    const colonIdx = model.colonAlignX != null ? chars.findIndex((c, idx) => idx > 0 && idx <= 22 && c.ch === ':') : -1;
    const isSpeaker = colonIdx > 0 && chars.slice(0, colonIdx).some((c) => c.ch !== ' ');
    const jBox = effPAlign === 'justify' && model.container && !model.badge && !model.cell;
    const jPadX = jBox ? Math.max(8, Math.min(14, (A.left - model.container.x0) + 4)) : 0;
    const paraBaseLeft = jBox ? Math.max(A.left, model.container.x0 + jPadX) : A.left;
    let i = 0;
    let firstLine = true;
    if (pi > 0 && A.paraGap > 0) estBaseline += A.paraGap * k;
    if (!chars.length) { lines.push({ pi, items: [], left: paraBaseLeft + cbPadL + indent, first: true, align: p.align || null }); estBaseline += step; return; }
    while (i < chars.length) {
      const hang = isSpeaker && !firstLine && model.hangIndent > 0 ? model.hangIndent * k : 0;
      let left = paraBaseLeft + cbPadL + (firstLine ? indent : hang);
      let rightBound = A.right;
      if (jBox) {
        rightBound = Math.min(rightBound, model.container.x1 - jPadX);
      }
      if (cbG && p.cb.pos === 'right') {
        if (p.cb.alignX != null) rightBound = Math.min(A.right, p.cb.alignX - cbG.gap * k);
        else if (opts.cbRightReserve > 0) rightBound = Math.max(left + 20, A.right - opts.cbRightReserve * k);
      }
      if (Array.isArray(model.exclusions) && model.exclusions.length) {
        const exB = lineBoundsForY(left, rightBound, estBaseline - 0.8 * pFs * k, estBaseline + 0.25 * pFs * k, model.exclusions);
        left = exB.left;
        rightBound = exB.right;
      }
      const maxW = Math.max(12, rightBound - left + 0.01);
      let w = 0, lastBreak = -1, j = i;
      let forcedEnd = -1;
      while (j < chars.length) {
        const c = chars[j];
        if (forced.has(`${pi}:${j}`)) { forcedEnd = j; break; }
        if (c.ch === ' ') lastBreak = j;
        let cw = c.w;
        if (isSpeaker && firstLine && j === colonIdx) {
          const targetX = A.left + (model.colonAlignX - A.left) * k;
          if (left + w < targetX) {
            const padBefore = targetX - (left + w);
            chars[j - 1].w += padBefore;
            w += padBefore;
          }
          const nextNonSp = chars.slice(j + 1).find((q) => q.ch !== ' ');
          if (nextNonSp && model.hangIndent > 0) {
            const targetAfter = A.left + model.hangIndent * k;
            const curAfter = left + w + cw + (chars[j + 1] && chars[j + 1].ch === ' ' ? chars[j + 1].w : 0);
            if (curAfter < targetAfter && chars[j + 1] && chars[j + 1].ch === ' ') {
              chars[j + 1].w += (targetAfter - curAfter);
            }
          }
        }
        if (!opts.keepLineBreaks && w + cw > maxW && c.ch !== ' ' && j > i) break;
        w += cw; j++;
      }
      let end;
      if (forcedEnd >= 0) end = forcedEnd + 1;
      else if (j >= chars.length) end = chars.length;
      else if (lastBreak >= i) end = lastBreak + 1;
      else end = Math.max(j, i + 1);
      const items = chars.slice(i, end);
      // drop trailing spaces from measure
      lines.push({ pi, items, left, rightBound, first: firstLine, align: p.align || null });
      const lss0 = items.map((c) => (c.st && c.st.ls) || 0).find((v) => v !== 0) || 0;
      const ks0 = items.filter((c) => c.ch !== ' ').map((c) => (c.st && c.st.z > 0 ? c.st.z / baseSz : (c.st && c.st.k) || 1));
      const big0 = ks0.length ? Math.max(...ks0) : 1;
      estBaseline += step * (big0 >= 1 ? big0 : Math.max(big0, 0.5)) + lss0 * k;
      i = end;
      firstLine = false;
    }
  });
  // positions
  let prevBase = null, prevLs = 0;
  lines.forEach((ln, li) => {
    // a line with enlarged characters gets more room above it
    // a line made only of smaller characters keeps its top where it was and
    // takes less room (the text never slides down)
    const ks = ln.items.filter((c) => c.ch !== ' ').map((c) => (c.st && c.st.z > 0 ? c.st.z / baseSz : (c.st && c.st.k) || 1));
    const big = ks.length ? Math.max(...ks) : 1;
    const pExtra = (ln.first && ln.pi > 0 && A.paraGap > 0) ? A.paraGap * k : 0;
    if (big >= 1) ln.baseline = prevBase === null ? b0 + (big - 1) * step * 0.75 : prevBase + step * big + prevLs * k + pExtra;
    else ln.baseline = prevBase === null ? top + (b0 - top) * big : prevBase + step * Math.max(big, 0.5) + prevLs * k + pExtra;
    prevBase = ln.baseline;
    const lss = ln.items.map((c) => (c.st && c.st.ls) || 0);
    prevLs = lss.find((v) => v !== 0) || 0;
    void li;
    const trimmed = ln.items.slice();
    while (trimmed.length && trimmed[trimmed.length - 1].ch === ' ') trimmed.pop();
    const width = trimmed.reduce((s, c) => s + c.w, 0);
    const effAlign = ln.align || model.align || 'left';
    let x = ln.left;
    // re-centre on the container only when the original text really was centred in it (keeps no-op Uygula identical)
    const l0 = model.lines && model.lines[0];
    const cBox = (model.container && l0 && Math.abs((l0.left + l0.right) / 2 - (model.container.x0 + model.container.x1) / 2) <= 1.5) ? model.container : null;
    const cW = cBox ? (cBox.x1 - cBox.x0) : (A.right - A.left);
    const cMid = cBox ? (cBox.x0 + cBox.x1) / 2 : (A.left + A.right) / 2;
    const cLeft = cBox ? cBox.x0 : A.left;
    if (effAlign === 'center') x = (ln.align && width > cW) ? cLeft : cMid - width / 2;
    else if (effAlign === 'right') x = (ln.align && width > A.right - A.left) ? A.left : A.right - width;
    if (!ln.align && model.align === 'center' && model.lines.length === 1) {
      const c0 = cBox ? cMid : (model.lines[0].left + model.lines[0].right) / 2;
      x = c0 - width / 2;
    }
    let effW = width;
    if (effAlign === 'justify') {
      const nextLn = lines[li + 1];
      const isLastOfPara = !nextLn || nextLn.pi !== ln.pi;
      if (!isLastOfPara) {
        const firstNonSpace = trimmed.findIndex((c) => c.ch !== ' ');
        const spaces = firstNonSpace >= 0
          ? trimmed.filter((c, idx) => c.ch === ' ' && idx > firstNonSpace && idx < trimmed.length - 1)
          : [];
        const targetW = (ln.rightBound ?? A.right) - x;
        const extra = targetW - width;
        if (extra > 0.2 && spaces.length > 0) {
          const add = extra / spaces.length;
          for (const sp of spaces) sp.w += add;
          effW = targetW;
        }
      }
    }
    ln.x = x; ln.width = effW;
    let cx = x;
    for (const c of ln.items) { c.x = cx; cx += c.w; }
    ln.text = ln.items.map((c) => c.ch).join('');
  });
  return { lines, k, step, b0 };
}

// the text's usual size (pt): median size of the original glyphs
export function modelBaseSize(model) {
  if (model.baseSize > 0) return model.baseSize;
  const out = [];
  for (const g of (model.origCharGlyph || model.charGlyph || [])) if (g && !g.space && g.g && (g.g.size || g.g.hsize)) out.push(g.g.size || g.g.hsize);
  if (!out.length && model.refGlyph && model.refGlyph.g) out.push(model.refGlyph.g.size || model.refGlyph.g.hsize || 11);
  if (!out.length) return 11;
  out.sort((a, b) => a - b);
  return out[out.length >> 1];
}
