// fix121 + fix149: an edited paragraph (cell) whose ORIGINAL font cannot draw a
// typed character (subset / WinAnsi-only fonts: e.g. Turkish ğ ş ı İ Ğ Ş or missing
// uppercase letter like 'S') is drawn entirely in the matched bundled font, so the
// cell reads as one face instead of original letters mixed with fallback letters.
// General rule: only characters in the font's own native face (no explicit font,
// bold, or italic override relative to the PDF font's own weight/italic), only
// fonts that really miss a typed character, only when the bundled font has every letter.
import { fallbackHas } from './fontMatch.js';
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

// Rewrites chars in place; returns how many original-font characters switched.
export function unifyCellFont(chars, ctx) {
  const miss = missingFonts(chars, ctx && ctx.avail);
  if (!miss.size) return 0;
  let n = 0;
  for (const [id, e] of miss) {
    const fb = (e.fb && e.fb.fb) || (ctx.fallbackFor ? ctx.fallbackFor(e.info) : null);
    if (!fb) continue;
    const synB = !!(e.fb && e.fb.bold);
    const synI = !!(e.fb && e.fb.italic);
    const mine = chars.filter((c) => c.g && c.g.g && c.g.g.font && c.g.g.font.id === id && isNativeFace(c, e.info));
    // the bundled font must draw every visible letter of this font in the cell
    if (mine.some((c) => visible(c.ch) && c.draw && c.draw.kind !== 'vec' && c.draw.kind !== 'emoji' && c.draw.kind !== 'skip' && !fallbackHas(c.draw.kind === 'fb' && c.draw.fb ? c.draw.fb : fb, c.ch))) continue;
    for (const c of mine) {
      if (!c.draw) continue;
      if (c.draw.kind === 'orig' && !c.draw.info) {
        c.draw = { kind: 'fb', fb, uni: true, ...(c.draw.synB || synB ? { synB: true } : {}), ...(synI ? { synI: true } : {}) };
        n++;
      } else if (c.draw.kind === 'fb') c.draw = { ...c.draw, uni: true };
    }
  }
  return n;
}
