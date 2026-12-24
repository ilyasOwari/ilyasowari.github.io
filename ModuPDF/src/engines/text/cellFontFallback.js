// fix121 + fix149: an edited paragraph (cell) whose ORIGINAL font cannot draw a
// typed character (subset / WinAnsi-only fonts: e.g. Turkish ğ ş ı İ Ğ Ş or missing
// uppercase letter like 'S') is drawn entirely in the matched bundled font, so the
// cell reads as one face instead of original letters mixed with fallback letters.
// General rule: only characters in the font's own native face (no explicit font,
// bold, or italic override relative to the PDF font's own weight/italic), only
// fonts that really miss a typed character, only when the bundled font has every letter.
import { fallbackHas, fallbackAdvance } from './fontMatch.js';
import { fontIsBold, fontIsItalic } from './richStyle.js';

const visible = (ch) => !!ch && /\S/.test(ch);
const isNativeFace = (c, info) => !(c.st && c.st.f)
  && !!(c.st && c.st.b) === fontIsBold(info)
  && !!(c.st && c.st.i) === fontIsItalic(info);

// fonts of a paragraph's characters that miss at least one typed character
export function missingFonts(chars, avail) {
  const out = new Map();
  if (!avail || typeof avail.canDraw !== 'function') return out;
  for (const c of chars) {
    if (!visible(c.ch)) continue;
    const info = c.g && c.g.g && c.g.g.font;
    if (!info || info.isType3 || !isNativeFace(c, info)) continue;
    if (c.draw && (c.draw.kind === 'orig' || c.draw.kind === 'emoji' || c.draw.kind === 'skip')) continue;
    if (avail.canDraw(info, c.ch) >= 0) continue;
    if (!out.has(info.id)) out.set(info.id, { info, fb: null });
    const e = out.get(info.id);
    if (!e.fb && c.draw && c.draw.kind === 'fb' && c.draw.fb) e.fb = { fb: c.draw.fb, bold: !!c.draw.synB, italic: !!c.draw.synI };
  }
  return out;
}

// Measure original PDF font width vs bundled replacement font width over the block's
// own original characters so switching to a wider fallback font preserves line capacity.
export function computeFontWidthScale(model, fontId, fb) {
  if (!model || !fontId || !fb) return 1;
  let origSum = 0, fbSum = 0, count = 0;
  for (const ol of model.lines || []) {
    for (const x of (ol && ol.glyphs) || []) {
      if (!x || x.space || !x.g || !x.g.font || x.g.font.id !== fontId || !(x.g.w0 > 0) || !x.uni) continue;
      if (!fallbackHas(fb, x.uni)) continue;
      origSum += x.g.w0;
      fbSum += fallbackAdvance(fb, x.uni);
      count++;
    }
  }
  if (count < 4 || !(origSum > 0) || !(fbSum > 0)) return 1;
  const ratio = origSum / fbSum;
  if (ratio >= 0.985) return 1;
  return Math.max(0.76, Math.min(1, Math.round(ratio * 1000) / 1000));
}

// Rewrites chars in place; returns how many original-font characters switched.
export function unifyCellFont(chars, ctx, model = null) {
  const miss = missingFonts(chars, ctx && ctx.avail);
  if (!miss.size) return 0;
  let n = 0;
  for (const [id, e] of miss) {
    const mine = chars.filter((c) => c.g && c.g.g && c.g.g.font && c.g.g.font.id === id && isNativeFace(c, e.info));
    const visMine = mine.filter((c) => visible(c.ch) && c.draw && c.draw.kind !== 'vec' && c.draw.kind !== 'emoji' && c.draw.kind !== 'skip');
    const coversAll = (cand) => !!cand && !visMine.some((c) => !fallbackHas(cand, c.ch));
    const primaryFb = (ctx.fallbackFor ? ctx.fallbackFor(e.info) : null) || (e.fb && e.fb.fb) || null;
    const twinTrFb = ctx.turkishFallbackFor ? ctx.turkishFallbackFor(e.info) : null;
    const anyFb = (e.fb && e.fb.fb) || null;
    const fb = coversAll(primaryFb) ? primaryFb : (coversAll(twinTrFb) ? twinTrFb : (coversAll(anyFb) ? anyFb : null));
    if (!fb) continue;
    const synB = !!(e.fb && e.fb.bold);
    const synI = !!(e.fb && e.fb.italic);
    const fbScale = model ? computeFontWidthScale(model, id, fb) : 1;
    for (const c of mine) {
      if (!c.draw) continue;
      const scaleTag = (fbScale < 1 && !(c.st && c.st.z > 0)) ? { fbScale } : {};
      if (c.draw.kind === 'orig' && !c.draw.info) {
        c.draw = { kind: 'fb', fb, uni: true, ...(c.draw.synB || synB ? { synB: true } : {}), ...(synI ? { synI: true } : {}), ...scaleTag };
        n++;
      } else if (c.draw.kind === 'fb') {
        c.draw = { ...c.draw, fb, uni: true, ...scaleTag };
      }
    }
  }
  return n;
}
