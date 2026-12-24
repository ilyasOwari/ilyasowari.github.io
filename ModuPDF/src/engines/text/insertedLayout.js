// Layout of a user-inserted text box: paragraphs of styled characters (bold,
// italic, underline, colour, size, font, superscript / subscript), measured
// with the bundled font files so the screen and the saved PDF are identical.
import { getManifest, loadFallbackFont, fallbackAdvance, fallbackHas } from './fontMatch.js';
import { pickVariant, styleAt, ensureGoogleFontIndexLoaded } from './richStyle.js';
import { parseGoogleFontFile } from './googleFontLoader.js';
import { VK, vShift } from './layout.js';
import { hasVectorGlyph, vectorGlyphAdvance } from './vectorGlyphs.js';
import { emojiSpanMap, emojiAdvance } from './emojiGlyphs.js';
import { origSig } from './origText.js';

const laidCache = new WeakMap();
export function getCachedInsertedLayout(ins) {
  const rec = ins ? laidCache.get(ins) : null;
  return rec && rec.sig === origSig(ins) ? rec : null;
}

const LH = 1.25;
// old inserted boxes had plain lines
export function insParas(ins) {
  if (ins.paras && ins.paras.length) return ins.paras;
  return (ins.lines || ['']).map((text) => ({ text }));
}
export function insPadding(ins) {
  const box = ins.box;
  return box && (box.fc || box.bc) ? Math.max(3, Math.min(10, ins.size * 0.4)) + (box.bc ? box.bw || 0 : 0) : 2;
}

export async function layoutInserted(ins) {
  const man = await getManifest();
  await ensureGoogleFontIndexLoaded();
  const g = parseGoogleFontFile(ins.font);
  const base = g
    ? { file: ins.font, family: g.id, weight: g.weight || 400, italic: !!g.italic }
    : (man.find((m) => m.file === ins.font) || man.find((m) => m.file === 'Carlito-Regular.ttf') || man[0]);
  const baseBold = (base.weight || 400) >= 600, baseItal = !!base.italic;
  const size = ins.size || 14;
  const pad = insPadding(ins);
  const wrapW = ins.maxW > 0 ? Math.max(20, ins.maxW - 2 * pad) : Infinity;
  const stepMul = ins.lineStep > 0 && size > 0 ? Math.max(0.72, Math.min(1.8, ins.lineStep / size)) : LH;
  const lines = [];
  let y = 0, maxW = 0;

  const splitWrap = (items) => {
    if (wrapW === Infinity || !items.length) return [items];
    const out = [];
    let i = 0;
    while (i < items.length) {
      let lineW = 0, lastSpace = -1, j = i;
      while (j < items.length) {
        const w = items[j].adv;
        if (j > i && lineW + w > wrapW) break;
        lineW += w;
        if (items[j].ch === ' ') lastSpace = j;
        j++;
      }
      if (j < items.length && lastSpace > i) {
        out.push(items.slice(i, lastSpace));
        i = lastSpace + 1;
        while (i < items.length && items[i].ch === ' ') i++;
      } else {
        let end = Math.max(i + 1, j);
        while (end < items.length && items[end].ch !== ' ') end++;
        out.push(items.slice(i, end));
        i = end;
        while (i < items.length && items[i].ch === ' ') i++;
      }
    }
    return out;
  };

  const paras = insParas(ins);
  for (let pi = 0; pi < paras.length; pi++) {
    if (pi > 0 && ins.paraGap > 0) y += ins.paraGap;
    const p = paras[pi];
    const chars = Array.from(p.text || '');
    if (!chars.length) {
      lines.push({ baseline: y + size * 0.95, runs: [], width: 0 });
      y += size * LH;
      continue;
    }
    const items = [];
    const eSpans = emojiSpanMap(p.text || '');
    for (let ci = 0; ci < chars.length; ci++) {
      const st = styleAt(p, ci) || {};
      const k = st.z > 0 ? st.z / size : (st.k || 1);
      const sz = size * k * (st.v ? VK : 1);
      const cs = (st.cs !== undefined ? Number(st.cs) : Number(ins.charSpacing || 0)) || 0;
      const ls = Number(st.ls) || 0;
      if (eSpans.has(ci)) {
        const sp = eSpans.get(ci);
        const adv = emojiAdvance(sp.emoji) * sz + (cs ? cs * sz : 0);
        items.push({ ci, len: sp.len, ch: sp.emoji, kind: 'emoji', adv, sz, k, cs, ls, file: '__emoji__', synB: false, synI: false, color: st.c || null, u: !!st.u, dy: vShift(st, size * k), sig: 'emoji:' + ci });
        ci += sp.len - 1;
        continue;
      }
      const ch = chars[ci];
      const fam = st.f && st.f.startsWith('lib:') ? st.f.slice(4) : base.family;
      let v = pickVariant(man, fam, !!st.b || baseBold, !!st.i || baseItal) || { file: base.file, synB: false, synI: false };
      let fb = await loadFallbackFont(v.file);
      if (!fallbackHas(fb, ch)) {
        v = pickVariant(man, 'Carlito', !!st.b || baseBold, !!st.i || baseItal);
        fb = await loadFallbackFont(v.file);
      }
      if (!fallbackHas(fb, ch)) {
        for (const m of man) {
          const cand = await loadFallbackFont(m.file);
          if (fallbackHas(cand, ch)) { v = { file: m.file, synB: !!st.b && (m.weight || 400) < 600, synI: !!st.i && !m.italic }; fb = cand; break; }
        }
      }
      if (!fallbackHas(fb, ch) && hasVectorGlyph(ch)) {
        const adv0 = vectorGlyphAdvance(ch) * sz;
        const adv = cs ? Math.max(0.12 * sz, adv0 + cs * sz) : adv0;
        items.push({ ci, len: 1, ch, kind: 'vec', adv, sz, k, cs, ls, file: '__vec__', synB: !!st.b, synI: false, color: st.c || null, u: !!st.u, dy: vShift(st, size * k), sig: 'vec:' + ci });
        continue;
      }
      const adv0 = fallbackAdvance(fb, ch) * sz;
      const adv = cs ? Math.max(ch === ' ' ? 0.08 * sz : 0.12 * sz, adv0 + cs * sz) : adv0;
      const sig = [v.file, v.synB, v.synI, sz, st.c || '', st.u ? 1 : 0, st.v || '', cs].join('|');
      items.push({ ci, len: 1, ch, adv, sz, k, cs, ls, file: v.file, synB: v.synB, synI: v.synI, color: st.c || null, u: !!st.u, dy: vShift(st, size * k), sig });
    }
    for (const lineChars of splitWrap(items)) {
      const runs = [];
      let x = 0, big = 1, lineLs = 0;
      for (const it of lineChars) {
        big = Math.max(big, it.k);
        if (!lineLs && it.ls) lineLs = it.ls;
        const last = runs[runs.length - 1];
        if (last && last.sig === it.sig) { last.text += it.ch; last.w += it.adv; last.ci1 = it.ci + it.len; }
        else runs.push({ sig: it.sig, ...(it.kind ? { kind: it.kind } : {}), text: it.ch, x, w: it.adv, size: it.sz, cs: it.cs || 0, file: it.file, synB: it.synB, synI: it.synI, color: it.color, u: it.u, dy: it.dy, ci0: it.ci, ci1: it.ci + it.len });
        x += it.adv;
      }
      const lh = size * big;
      const baseline = y + lh * 0.95;
      const effStep = Math.max(lh * 0.65, lh * stepMul + lineLs);
      lines.push({ pi, baseline, runs, width: x, _ls: lineLs, _effStep: effStep });
      maxW = Math.max(maxW, x);
      y += effStep;
    }
  }
  if (ins.align === 'right' && lines.length) {
    for (const ln of lines) {
      const dx = Math.max(0, maxW - ln.width);
      if (dx > 0) for (const r of ln.runs) r.x += dx;
    }
  }
  if (ins.align === 'center' && lines.length) {
    const targetW = Math.max(maxW, Number.isFinite(wrapW) ? wrapW : maxW);
    maxW = targetW;
    for (const ln of lines) {
      const dx = Math.max(0, (targetW - ln.width) / 2);
      if (dx > 0) for (const r of ln.runs) r.x += dx;
    }
  }
  const lastLn = lines.length ? lines[lines.length - 1] : null;
  const lastStep = lastLn ? (lastLn._effStep ?? (size * stepMul + (lastLn._ls || 0))) : 0;
  const h = Math.max(size * 1.2, y - lastStep + (lines.length ? size * 1.2 : 0));
  return { w: maxW, h, lines };
}

// block size + where the text starts inside it (oval boxes leave more room)
export function insFrame(ins, L) {
  const pad = insPadding(ins);
  const oval = ins.box && (ins.box.fc || ins.box.bc) && ins.box.shape === 'oval';
  const cw = L.w + 2, ch = L.h;
  const iw = oval ? cw * 1.42 : cw, ih = oval ? ch * 1.42 : ch;
  const fb = ins.fixedBox;
  const bw = fb && fb.bw > 0 ? Math.max(iw + 2 * pad, fb.bw) : iw + 2 * pad;
  const bh = fb && fb.bh > 0 ? Math.max(ih + 2 * pad, fb.bh) : ih + 2 * pad;
  let out;
  if (fb && Number.isFinite(fb.ox) && Number.isFinite(fb.oy)) {
    out = { bw, bh, ox: fb.ox, oy: fb.oy };
  } else {
    const ox = fb && Number.isFinite(fb.bodyOffX) ? fb.bodyOffX + Math.max(0, (fb.bodyW - cw) / 2) + 1 : (bw - cw) / 2 + 1;
    const oy = fb && Number.isFinite(fb.bodyOffY) ? fb.bodyOffY + Math.max(0, (fb.bodyH - ch) / 2) : (bh - ch) / 2;
    out = { bw, bh, ox, oy };
  }
  if (ins && typeof ins === 'object' && L) {
    try { laidCache.set(ins, { sig: origSig(ins), L, F: out }); } catch { /* ignore */ }
  }
  return out;
}
export const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const colorHexOf = (ins) => (ins?.color
  ? '#' + ins.color.map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0')).join('')
  : '#000000');
