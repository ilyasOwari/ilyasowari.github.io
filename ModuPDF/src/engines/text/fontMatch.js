// Chooses the closest bundled open font (or on-demand Google Font twin) for an
// original PDF font, using twin mapping, name hints, serif/mono class, weight,
// italic and width / x-height metrics.
import { loadJson, loadBytes } from '../../core/assets.js';
import fontkit from '../../../vendor/fontkit.esm.js';
import {
  resolveFontTwin, isGoogleFontFile, makeGoogleFontFile,
  findGoogleFontEntry, loadGoogleFontEmbedBytes,
} from './googleFontLoader.js';

let manifestP = null;
const parsed = new Map();
export function getManifest() {
  if (!manifestP) manifestP = loadJson('assets/fonts/manifest.json');
  return manifestP;
}
export async function loadFallbackFont(file) {
  if (parsed.has(file)) return parsed.get(file);
  const p = (async () => {
    if (isGoogleFontFile(file)) {
      const res = await loadGoogleFontEmbedBytes(file);
      const fk = fontkit.create(res.bytes);
      return { file, bytes: res.bytes, fk, upm: fk.unitsPerEm, remote: res.remote, actualFile: res.file };
    }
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
  const rawName = `${info.baseFont || ''} ${st.family || ''} ${(info.descriptor && info.descriptor.family) || ''}`;
  const name = rawName.toLowerCase().replace(/^[a-z]{6}\+/, '');
  const twin = resolveFontTwin(rawName);
  if (twin && twin.google) {
    const entry = await findGoogleFontEntry(twin.google);
    if (entry) {
      const wantW = st.weight || 400;
      const w = entry.weights.slice().sort((a, b) => Math.abs(a - wantW) - Math.abs(b - wantW))[0] || 400;
      const it = !!(st.italic && entry.italic);
      return {
        file: makeGoogleFontFile(entry.id, w, it),
        family: entry.id,
        style: w >= 600 ? (it ? 'BoldItalic' : 'Bold') : (it ? 'Italic' : 'Regular'),
        weight: w,
        italic: it,
        serif: entry.category === 'serif',
        mono: entry.category === 'monospace',
        remote: true,
        fallbackFile: entry.fallbackFile,
        aliases: entry.aliases || [],
      };
    }
  }
  const avg = origAvgWidth(info);
  const xh = info.descriptor && info.descriptor.xHeight ? info.descriptor.xHeight / 1000 : 0;
  const twinLocal = twin && twin.local ? twin.local.toLowerCase() : '';
  let best = null, bestScore = -Infinity;
  for (const f of man) {
    let s = 0;
    const weightMismatch = (st.weight || 400) < 600 && (f.weight || 400) >= 700;
    const twinHit = !!(twinLocal && f.family.toLowerCase() === twinLocal);
    const famHit = twinHit || (!weightMismatch && (f.aliases.some((a) => name.includes(a)) || name.replace(/\s/g, '').includes(f.family.toLowerCase())));
    if (twinHit) s += 85;
    else if (famHit) s += 60;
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

// The bundled (or Google twin) font file closest to the most used original font of `glyphs`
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
  if (m.remote) {
    const entry = await findGoogleFontEntry(m.family);
    if (entry) {
      const wantW = bold ? 700 : 400;
      const w = entry.weights.slice().sort((a, b) => Math.abs(a - wantW) - Math.abs(b - wantW))[0] || 400;
      return makeGoogleFontFile(entry.id, w, !!(italic && entry.italic));
    }
    return m.file;
  }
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
    const raw = `${info.baseFont || ''} ${st.family || ''} ${(info.descriptor && info.descriptor.family) || ''}`;
    const twin = resolveFontTwin(raw);
    let fam = null;
    if (twin && twin.google && hasLib(twin.google)) fam = twin.google;
    else if (twin && twin.local && hasLib(twin.local)) fam = twin.local;
    else if (twin && twin.fallback && hasLib(twin.fallback)) fam = twin.fallback;
    else {
      const name = raw.toLowerCase();
      if (/times|tinos|georgia|garamond|cambria|minion|palatino|serif/i.test(name)) fam = 'Tinos';
      else if (/gelasio/i.test(name)) fam = 'Gelasio';
      else if (/courier|consolas|menlo|cousine|mono/i.test(name)) fam = 'Cousine';
      else if (/arial|helvetica|arimo|roboto|inter|segoe/i.test(name)) fam = 'LiberationSans';
      else if (/calibri|carlito|aptos|tahoma|verdana/i.test(name)) fam = 'Carlito';
      else if (st.mono) fam = 'Cousine';
      else if (st.serif) fam = 'Tinos';
      else fam = 'Carlito';
    }
    scores.set(fam, (scores.get(fam) || 0) + 1);
  }
  if (scores.size) {
    const bestFam = [...scores.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return pickFam([bestFam, 'Carlito', 'LiberationSans', 'Tinos']);
  }
  return pickFam(['Carlito', 'LiberationSans', 'Tinos']);
}
