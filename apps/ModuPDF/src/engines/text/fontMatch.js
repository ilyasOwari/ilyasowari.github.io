// Chooses the closest bundled open font for an original PDF font, using name
// hints, serif/mono class, weight, italic and width / x-height metrics.
import { loadJson, loadBytes } from '../../core/assets.js';
import fontkit from '../../../vendor/fontkit.esm.js';

let manifestP = null;
const parsed = new Map();
export function getManifest() {
  if (!manifestP) manifestP = loadJson('assets/fonts/manifest.json');
  return manifestP;
}
export async function loadFallbackFont(file) {
  if (parsed.has(file)) return parsed.get(file);
  const p = (async () => {
    const bytes = await loadBytes(`assets/fonts/${file}`);
    const fk = fontkit.create(bytes);
    return { file, bytes, fk, upm: fk.unitsPerEm };
  })();
  parsed.set(file, p);
  return p;
}

function origAvgWidth(info) {
  // average advance of lowercase letters present in the original font (em units)
  let sum = 0, n = 0;
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    const code = info.fromUni.get(ch);
    if (code === undefined) continue;
    const w = info.widthOf(code);
    if (w > 0) { sum += info.isType3 ? w * info.fontMatrix[0] : w / 1000; n++; }
  }
  return n >= 5 ? sum / n : 0;
}

export async function matchFont(info) {
  const man = await getManifest();
  const st = info.style || { family: '', weight: 400, italic: false };
  const name = `${info.baseFont} ${st.family} ${info.descriptor && info.descriptor.family || ''}`.toLowerCase().replace(/^[a-z]{6}\+/, '');
  const avg = origAvgWidth(info);
  const xh = info.descriptor && info.descriptor.xHeight ? info.descriptor.xHeight / 1000 : 0;
  let best = null, bestScore = -Infinity;
  for (const f of man) {
    let s = 0;
    const weightMismatch = (st.weight || 400) < 600 && (f.weight || 400) >= 700;
    const famHit = !weightMismatch && (f.aliases.some((a) => name.includes(a)) || name.replace(/\s/g, '').includes(f.family.toLowerCase()));
    if (famHit) s += 60;
    if (!!f.serif === !!st.serif) s += 18; else s -= 25;
    if (!!f.mono === !!st.mono) s += 6; else s -= 40;
    s -= Math.abs((f.weight || 400) - (st.weight || 400)) / 20;
    if (!!f.italic === !!st.italic) s += 10; else s -= 12;
    if (avg) s -= Math.abs(f.avgWidth - avg) / avg * 60;
    if (xh && f.xHeight) s -= Math.abs(f.xHeight - xh) / xh * 25;
    if (s > bestScore) { bestScore = s; best = f; }
  }
  return best;
}

// The bundled font file closest to the most used original font of `glyphs`
// (interpreter glyphs, or items with a `.raw` glyph), in the wanted weight /
// slant when that family has it; null when no font information is known.
export async function closestFontFile(glyphs, bold = false, italic = false) {
  const cnt = new Map();
  for (const it of glyphs || []) {
    const f = it && ((it.raw && it.raw.font) || it.font);
    if (!f || f.id == null || !f.fromUni) continue;
    const e = cnt.get(f.id) || { f, n: 0 }; e.n++; cnt.set(f.id, e);
  }
  const top = [...cnt.values()].sort((x, y) => y.n - x.n)[0];
  if (!top) return null;
  let m = null;
  try { m = await matchFont(top.f); } catch { return null; }
  if (!m) return null;
  const fam = (await getManifest()).filter((f) => f.family === m.family);
  const want = (f) => (/Bold|Black|ExtraBold/.test(f.file) === !!bold) && (/Italic/.test(f.file) === !!italic);
  const hit = fam.find((f) => want(f) && /(Regular|Bold|Italic)\.ttf$/.test(f.file)) || fam.find(want);
  return hit ? hit.file : m.file;
}

// Width of a string in a fallback font, in em
export function fallbackAdvance(fb, ch) {
  const g = fb.fk.glyphForCodePoint(ch.codePointAt(0));
  return g ? g.advanceWidth / fb.upm : 0.5;
}
export function fallbackHas(fb, ch) {
  if (/\s/.test(ch)) return true;
  const g = fb.fk.glyphForCodePoint(ch.codePointAt(0));
  return !!(g && g.id);
}

// Synchronous library font guesser when original PDF fonts are unavailable (e.g. subsetted or Type3).
export function guessLibraryFontId(editors, fonts = null) {
  const lib = (fonts && Array.isArray(fonts.lib)) ? fonts.lib : [];
  const hasLib = (fam) => !lib.length || lib.some((f) => f && f.family === fam);
  const pickFam = (cands) => {
    for (const f of cands) if (hasLib(f)) return `lib:${f}`;
    return (lib[0] && lib[0].id) || 'lib:Carlito';
  };
  const infoList = [];
  for (const ed of editors || []) {
    const m = ed && ed.model;
    if (!m) continue;
    if (m.refGlyph && m.refGlyph.g && m.refGlyph.g.font) infoList.push(m.refGlyph.g.font);
    for (const g of m.charGlyph || m.origCharGlyph || []) {
      if (g && !g.space && g.g && g.g.font) infoList.push(g.g.font);
      if (infoList.length >= 24) break;
    }
  }
  const scores = new Map();
  for (const info of infoList) {
    const st = info.style || {};
    const name = `${info.baseFont || ''} ${st.family || ''} ${(info.descriptor && info.descriptor.family) || ''}`.toLowerCase();
    let fam = null;
    if (/times|tinos|georgia|garamond|cambria|minion|palatino|serif/i.test(name)) fam = 'Tinos';
    else if (/gelasio/i.test(name)) fam = 'Gelasio';
    else if (/courier|consolas|menlo|cousine|mono/i.test(name)) fam = 'Cousine';
    else if (/arial|helvetica|arimo|roboto|inter|segoe/i.test(name)) fam = 'Arimo';
    else if (/calibri|carlito|tahoma|verdana/i.test(name)) fam = 'Carlito';
    else if (st.mono) fam = 'Cousine';
    else if (st.serif) fam = 'Tinos';
    else fam = 'Carlito';
    scores.set(fam, (scores.get(fam) || 0) + 1);
  }
  if (scores.size) {
    const bestFam = [...scores.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return pickFam([bestFam, 'Carlito', 'Arimo', 'Tinos']);
  }
  return pickFam(['Carlito', 'Arimo', 'Tinos']);
}
