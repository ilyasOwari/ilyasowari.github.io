// PDF ops for a user-inserted rich text box (box fill / border + styled runs).
import { fmtNum as f } from '../pdf/lexer.js';
import { mul } from '../../core/geometry.js';
import { layoutInserted, insFrame, hexRgb, colorHexOf } from '../text/insertedLayout.js';
import { boxOps, gsName } from './boxOps.js';
import { mstrOf, uiRotMat } from './uiSpace.js';
import { origValid, origPdfOps } from '../text/origText.js';
import { vectorGlyphOps } from '../text/vectorGlyphs.js';
import { embedEmojiXObject, emojiUiSpaceOp } from '../text/emojiGlyphs.js';

export async function insertedTextOps(env, an, b, extraFonts, extraGs, xobjs = null) {
  const ins = b.inserted, s = b.s || 1;
  const L = await layoutInserted(ins);
  const F = insFrame(ins, L);
  const rotM = uiRotMat(b);
  const uiToPdf = rotM ? mul(rotM, an.Minv) : an.Minv;
  const out = [`q ${mstrOf(uiToPdf)} cm ${f(s)} 0 0 ${f(s)} ${f(b.x)} ${f(b.y)} cm`];
  const box = ins.box;
  if (box && (box.fc || box.bc)) {
    const r = box.shape === 'pill' ? Math.min(F.bw, F.bh) / 2 : (box.shape === 'round' ? Math.min(F.bw, F.bh) * 0.22 : 0);
    out.push(...boxOps(env, extraGs, { x: 0, y: 0, w: F.bw, h: F.bh, r, oval: box.shape === 'oval', shape: box.shape || 'round' }, box));
  }
  const to = box && box.to !== undefined ? box.to : 1;
  const gs = gsName(env, extraGs, to);
  const def = colorHexOf(ins);
  const useOrig = origValid(ins);
  if (ins.textRot && !useOrig) {
    const rad = (ins.textRot * Math.PI) / 180;
    const c0 = Math.cos(rad), s0 = Math.sin(rad);
    const cxT = F.ox + L.w * 0.5, cyT = F.oy + L.h * 0.5;
    out.push(`q ${mstrOf([c0, s0, -s0, c0, cxT - cxT * c0 + cyT * s0, cyT - cxT * s0 - cyT * c0])} cm`);
  }
  if (useOrig) {
    out.push(...origPdfOps(ins, hexRgb, f).map((o) => (to < 1 ? `q ${gs}${o} Q` : o)));
    out.push('Q');
    return out;
  }
  for (const ln of L.lines) for (const r of ln.runs) {
    if (!r.text.trim()) continue;
    const runRgb = hexRgb(r.color || def);
    const col = runRgb.map((v) => f(v / 255)).join(' ');
    const x = F.ox + r.x, y = F.oy + ln.baseline + r.dy, sz = r.size;
    if (r.kind === 'emoji' && xobjs && env.doc) {
      const emImg = await embedEmojiXObject(env.doc, r.text);
      let en = 0; while (xobjs.has('PE' + (++en))) {}
      const ename = 'PE' + en;
      xobjs.set(ename, emImg.ref);
      out.push(emojiUiSpaceOp(x, y, sz, ename, gs, f));
      if (r.u) out.push(`q ${gs}${col} rg ${f(x)} ${f(y + sz * 0.1)} ${f(r.w)} ${f(Math.max(0.5, sz * 0.055))} re f Q`);
      continue;
    }
    if (r.kind === 'vec') {
      const fillObj = { op: 'rg', args: runRgb.map((v) => v / 255) };
      out.push(...vectorGlyphOps(r.text, x, y, sz, fillObj, r.synB, gs, (ux, uy) => [ux, uy], () => false, () => col + ' rg', f));
      if (r.u) out.push(`q ${gs}${col} rg ${f(x)} ${f(y + sz * 0.1)} ${f(r.w)} ${f(Math.max(0.5, sz * 0.055))} re f Q`);
      continue;
    }
    const pf = await env.fonts.get(r.file);
    extraFonts.set(pf.name, pf.font.ref);
    const tr = r.synB ? `${col} RG ${f(sz * 0.035)} w 1 j 2 Tr` : '0 Tr';
    const tc = r.cs ? `${f(r.cs)} Tc ` : '';
    const encoded = pf.font.encodeText(r.text).toString();
    const mat = `${f(sz)} 0 ${f(r.synI ? 0.21 * sz : 0)} ${f(-sz)} ${f(x)} ${f(y)} Tm`;
    const isLight = (0.299 * runRgb[0] + 0.587 * runRgb[1] + 0.114 * runRgb[2]) >= 185;
    if (ins.textStroke && (!ins.textStroke.autoLight || isLight)) {
      const stCol = hexRgb(ins.textStroke.color || '#1e2430').map((v) => f(v / 255)).join(' ');
      const stW = f(Math.max(0.7, sz * (ins.textStroke.widthRatio || 0.05)));
      out.push(`q ${gs}${stCol} RG ${stW} w 1 j 2 M BT ${tc}1 Tr /${pf.name} 1 Tf ${mat} ${encoded} Tj ET Q`);
    }
    out.push(`q ${gs}${col} rg BT ${tc}${tr} /${pf.name} 1 Tf ${mat} ${encoded} Tj ET Q`);
    if (r.u) out.push(`q ${gs}${col} rg ${f(x)} ${f(y + sz * 0.1)} ${f(r.w)} ${f(Math.max(0.5, sz * 0.055))} re f Q`);
  }
  if (ins.textRot) out.push('Q');
  out.push('Q');
  return out;
}
