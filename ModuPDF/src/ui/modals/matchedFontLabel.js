// fix187: readable name of the font a text section is actually drawn with when it has
// no explicit font override (st.f): the matched Google twin / bundled library font for
// original PDF text, or the Story / inserted font. Used by the "Düzenle" modal toolbar.
import { matchFont, getManifest } from '../../engines/text/fontMatch.js';
import { isGoogleFontFile, parseGoogleFontFile, findGoogleFontEntry } from '../../engines/text/googleFontLoader.js';

function readableFamily(fam, fonts) {
  const hit = fonts && (fonts.lib || []).find((f) => f.family === fam);
  return (hit && hit.name) || String(fam || '').replace(/([a-z])([A-Z])/g, '$1 $2');
}

async function labelOfFile(file, man, fonts) {
  if (!file) return null;
  if (isGoogleFontFile(file)) {
    const pf = parseGoogleFontFile(file);
    return pf && pf.id ? readableFamily(pf.id, fonts) : null;
  }
  if (file.startsWith('lib:')) {
    const fam = file.slice(4);
    const m = man && man.find((x) => x.family === fam);
    if (m) return labelOfFile(m.file, man, fonts);
    const e = await findGoogleFontEntry(fam).catch(() => null);
    return e ? readableFamily(e.id, fonts) : readableFamily(fam, fonts);
  }
  if (file.startsWith('orig:')) {
    const f = fonts && (fonts.orig || []).find((x) => x.id === file);
    return f ? f.name : null;
  }
  const m = man && man.find((x) => x.file === file);
  return m && m.family ? readableFamily(m.family, fonts) : null;
}

// Returns the readable matched font label of one SectionEditor model, or null.
export async function matchedFontLabelOf(model, fonts, man = null) {
  if (!model) return null;
  if (!man) { try { man = await getManifest(); } catch { man = null; } }
  const primaryInfo = (model.refGlyph && model.refGlyph.g && model.refGlyph.g.font)
    || ((model.charGlyph || []).find((g) => g && !g.space && g.g && g.g.font)?.g?.font) || null;
  if (primaryInfo) {
    const m = await matchFont(primaryInfo).catch(() => null);
    if (!m) return null;
    return (await labelOfFile(m.file, man, fonts)) || (m.family ? readableFamily(m.family, fonts) : null);
  }
  // Inserted / Story text: paragraph styles carry the font actually drawn.
  const styleFonts = new Set((model.paras || []).flatMap((p) => (p.st || []).map((r) => r.s && r.s.f)).filter(Boolean));
  const styleFont = styleFonts.size === 1 ? [...styleFonts][0] : null;
  if (styleFont) return labelOfFile(styleFont, man, fonts);
  if (styleFonts.size > 1) return null;
  if (model.insFont) return labelOfFile(model.insFont, man, fonts);
  return null;
}

// Common matched label of several editors' models: the label when all agree,
// otherwise null (mixed or unknown -> caller falls back to "Orijinal Yazı Tipi").
export async function matchedFontLabelOfEditors(eds, fonts, man = null) {
  const models = [...new Set((eds || []).filter((e) => e && e.model && !e.badge).map((e) => e.model))];
  if (!models.length) return null;
  const labels = await Promise.all(models.map((m) => matchedFontLabelOf(m, fonts, man).catch(() => null)));
  if (labels.some((l) => !l)) return null;
  return labels.every((l) => l === labels[0]) ? labels[0] : null;
}
