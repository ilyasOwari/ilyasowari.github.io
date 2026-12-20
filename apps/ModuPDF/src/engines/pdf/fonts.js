import fontkit from '../../../vendor/fontkit.esm.js';
// Reads everything we need about a PDF font resource: code splitting, widths,
// Unicode mapping (both directions), style hints and the embedded program.
import { dget, num, nameOf, arr, numArr, streamBytes, resolve, PDFDict, PDFRef } from './pdfobj.js';
import { parseToUnicode } from './cmap.js';
import { winAnsiToUnicode, macRomanToUnicode, glyphNameToUnicode } from './encodings.js';
import { std14For, std14Width } from './std14.js';
import { makeRecoverer, glyphSource, detectBraille } from './glyphRecover.js';

const WEIGHT_WORDS = [
  [/thin|hairline/i, 100], [/extralight|ultralight/i, 200], [/light/i, 300], [/medium/i, 500],
  [/semibold|demibold|demi/i, 600], [/extrabold|ultrabold/i, 800], [/black|heavy/i, 900], [/bold/i, 700],
];

const WINGDINGS_PUA = {
  0xFC: '✓', 0xFB: '✗', 0xFE: '☑', 0xFD: '☒', 0xA8: '☐', 0x6F: '☐',
  0xA7: '■', 0x6E: '■', 0x6C: '●', 0xA1: '○', 0x75: '◆',
  0xD8: '→', 0xE0: '→', 0xE8: '→', 0xDF: '←', 0xE7: '←', 0xE1: '↑', 0xE9: '↑', 0xE2: '↓', 0xEA: '↓',
};
const WINGDINGS2_PUA = {
  0x50: '✓', 0x51: '✗', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0xA3: '☐', 0xA2: '■',
};
const SYMBOL_PUA = {
  0xB7: '•', 0xAE: '→', 0xAC: '←', 0xAD: '↑', 0xAF: '↓',
  0xB4: '×', 0xB8: '÷', 0xB1: '±', 0xB9: '≠', 0xA3: '≤', 0xB3: '≥', 0xBB: '≈', 0xB0: '°', 0xD6: '√',
};
const WEBDINGS_PUA = { 0x61: '✓', 0x72: '✗', 0x63: '☐' };
const ZAPF_MAP = { 0x33: '✓', 0x34: '✔', 0x35: '✕', 0x36: '✖', 0x37: '✗', 0x38: '✘', 0x6C: '●', 0x6E: '■', 0x6F: '☐' };
const GENERIC_SYMBOL_PUA = { 0xFC: '✓', 0xFB: '✗', 0xFE: '☑', 0xFD: '☒', 0xA8: '☐', 0xA7: '■', 0xB7: '•', 0xD8: '→' };

export function normalizeSymbolPua(u, baseFont = '', code = null) {
  if (!u || u.length !== 1) return u;
  const cp = u.charCodeAt(0);
  const clean = (baseFont || '').replace(/^[A-Z]{6}\+/, '');
  const isPua = cp >= 0xF000 && cp <= 0xF0FF;
  const low = isPua ? (cp - 0xF000) : cp;
  if (/zapfdingbats|dingbats/i.test(clean)) {
    const key = isPua ? low : (code != null && code >= 0 && code <= 0xFF ? code : cp);
    return ZAPF_MAP[key] || u;
  }
  if (/wingdings\s*2/i.test(clean)) {
    const key = isPua ? low : (code != null && code >= 0 && code <= 0xFF ? code : null);
    return (key != null && WINGDINGS2_PUA[key]) || (isPua && GENERIC_SYMBOL_PUA[low]) || u;
  }
  if (/wingdings(?![\s_-]*[23])/i.test(clean)) {
    const key = isPua ? low : (code != null && code >= 0 && code <= 0xFF ? code : null);
    return (key != null && WINGDINGS_PUA[key]) || u;
  }
  if (/webdings/i.test(clean)) {
    const key = isPua ? low : (code != null && code >= 0 && code <= 0xFF ? code : null);
    return (key != null && WEBDINGS_PUA[key]) || u;
  }
  if (/(?:^|[\s_\-+])symbol(?:mt|ps|regular|-|$)/i.test(clean)) {
    return (isPua && SYMBOL_PUA[low]) || u;
  }
  if (isPua && GENERIC_SYMBOL_PUA[low]) return GENERIC_SYMBOL_PUA[low];
  return u;
}

function glyphPolyArea(cmds) {
  let area = 0, x0 = 0, y0 = 0, cx = 0, cy = 0;
  for (const c of cmds) {
    const p = c.args;
    if (c.command === 'moveTo') { x0 = cx = p[0]; y0 = cy = p[1]; }
    else if (c.command === 'lineTo') { area += (cx * p[1] - p[0] * cy) * 0.5; cx = p[0]; cy = p[1]; }
    else if (c.command === 'quadraticCurveTo') {
      for (let t = 0.25; t <= 1.001; t += 0.25) {
        const u = 1 - t, nx = u * u * cx + 2 * u * t * p[0] + t * t * p[2], ny = u * u * cy + 2 * u * t * p[1] + t * t * p[3];
        area += (cx * ny - nx * cy) * 0.5; cx = nx; cy = ny;
      }
    } else if (c.command === 'bezierCurveTo') {
      for (let t = 0.25; t <= 1.001; t += 0.25) {
        const u = 1 - t;
        const nx = u * u * u * cx + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t * t * t * p[4];
        const ny = u * u * u * cy + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t * t * t * p[5];
        area += (cx * ny - nx * cy) * 0.5; cx = nx; cy = ny;
      }
    } else if (c.command === 'closePath') { area += (cx * y0 - x0 * cy) * 0.5; cx = x0; cy = y0; }
  }
  return Math.abs(area);
}

function measureFontBoldSignals(fk) {
  if (!fk) return { os2Weight: 0, subWeight: 400, inkDensity: 0 };
  const os2Weight = fk['OS/2']?.usWeightClass || 0;
  const subWeight = styleFromName(`${fk.subfamilyName || ''} ${fk.fullName || ''}`).weight;
  const upm = fk.unitsPerEm || 1000;
  const nGlyphs = fk.numGlyphs || 0;
  const step = nGlyphs > 120 ? Math.max(1, Math.floor(nGlyphs / 80)) : 1;
  const vals = [];
  for (let gid = 1; gid < nGlyphs && vals.length < 10; gid += step) {
    let g;
    try { g = fk.getGlyph(gid); } catch { continue; }
    const bb = g && g.bbox;
    if (!bb) continue;
    const bw = bb.maxX - bb.minX, bh = bb.maxY - bb.minY;
    if (bw < upm * 0.18 || bh < upm * 0.35 || !g.path?.commands?.length) continue;
    vals.push(glyphPolyArea(g.path.commands) / (bw * bh));
  }
  vals.sort((a, b) => a - b);
  const inkDensity = vals.length >= 2 ? vals[vals.length >> 1] : 0;
  return { os2Weight, subWeight, inkDensity };
}

export function styleFromName(baseName) {
  const clean = (baseName || '').replace(/^[A-Z]{6}\+/, '');
  let weight = 400;
  for (const [re, w] of WEIGHT_WORDS) { if (re.test(clean)) { weight = w; break; } }
  const italic = /italic|oblique|\bit\b|-it$/i.test(clean);
  const family = clean.split(/[-,]/)[0].replace(/(MT|PS|Std|Pro|LT)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return { clean, family, weight, italic };
}

export function loadFontInfo(ctx, fontDict, key) {
  const subtype = nameOf(dget(ctx, fontDict, 'Subtype')) || 'Type1';
  const baseFont = nameOf(dget(ctx, fontDict, 'BaseFont')) || key;
  const info = {
    key, subtype, baseFont, isType0: subtype === 'Type0', isType3: subtype === 'Type3',
    widths: new Map(), defaultWidth: 0, toUni: new Map(), fromUni: new Map(), approxUni: new Set(), bytesPerCode: 1,
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0], program: null, programType: null, descriptor: {},
  };
  attachFontMethods(info);
  let descDict;
  if (info.isType0) {
    info.bytesPerCode = 2;
    const desc = arr(ctx, dget(ctx, fontDict, 'DescendantFonts'))[0];
    descDict = dget(ctx, desc, 'FontDescriptor');
    info.defaultWidth = num(dget(ctx, desc, 'DW'), 1000);
    const W = arr(ctx, dget(ctx, desc, 'W'));
    for (let i = 0; i < W.length;) {
      const first = num(W[i]);
      const next = W[i + 1];
      if (next && next.asArray) {
        next.asArray().forEach((w, k) => info.widths.set(first + k, num(resolve(ctx, w))));
        i += 2;
      } else {
        const last = num(next), w = num(W[i + 2]);
        if (last - first < 70000) for (let c = first; c <= last; c++) info.widths.set(c, w);
        i += 3;
      }
    }
    const c2g = dget(ctx, desc, 'CIDToGIDMap');
    if (c2g && c2g.dict) {
      const m = streamBytes(c2g);
      info._cidToGidBytes = m;
      info.cidToGid = (cid) => (cid * 2 + 1 < m.length ? (m[cid * 2] << 8) | m[cid * 2 + 1] : null);
    }
    const enc = nameOf(dget(ctx, fontDict, 'Encoding')) || '';
    info.encodingName = enc;
    info.identity = /Identity/.test(enc);
  } else {
    descDict = dget(ctx, fontDict, 'FontDescriptor');
    const first = num(dget(ctx, fontDict, 'FirstChar'), 0);
    const ws = numArr(ctx, dget(ctx, fontDict, 'Widths'));
    ws.forEach((w, k) => info.widths.set(first + k, w));
    info.defaultWidth = num(dget(ctx, descDict, 'MissingWidth'), 0);
    if (info.isType3) {
      const fm = numArr(ctx, dget(ctx, fontDict, 'FontMatrix'));
      if (fm.length === 6) info.fontMatrix = fm;
    }
    // base encoding
    const encObj = dget(ctx, fontDict, 'Encoding');
    let baseEnc = nameOf(encObj);
    const diffs = new Map();
    if (encObj instanceof PDFDict) {
      baseEnc = nameOf(dget(ctx, encObj, 'BaseEncoding'));
      let code = 0;
      for (const d of arr(ctx, dget(ctx, encObj, 'Differences'))) {
        if (d && d.asNumber) code = d.asNumber();
        else { const n = nameOf(d); if (n) diffs.set(code++, n); }
      }
    }
    info.encodingName = baseEnc || 'builtin';
    for (let c = 0; c < 256; c++) {
      let u = null;
      if (diffs.has(c)) u = glyphNameToUnicode(diffs.get(c));
      else if (baseEnc === 'MacRomanEncoding') u = macRomanToUnicode(c);
      else u = winAnsiToUnicode(c); // WinAnsi / Standard / builtin approximation
      if (u) info.toUni.set(c, u);
      // fix121: a guess (builtin / Standard, no Differences) - not a real code of the font
      if (u && !diffs.has(c) && baseEnc !== 'WinAnsiEncoding' && baseEnc !== 'MacRomanEncoding') info.approxUni.add(c);
    }
    info.diffs = diffs;
    // standard 14 fonts (or aliases) without /Widths: use the built-in metrics
    if (!ws.length) {
      const m = std14For(nameOf(dget(ctx, fontDict, 'BaseFont')) || '');
      if (m) {
        info.std14 = true;
        for (let c = 0; c < 256; c++) {
          const w = std14Width(m, c, info.toUni.get(c), diffs.get(c));
          if (w !== null) info.widths.set(c, w);
        }
        if (!info.defaultWidth) info.defaultWidth = m.w.space || 500;
      }
    }
  }
  // ToUnicode overrides encoding guesses (only when valid printable Unicode is mapped)
  const tu = dget(ctx, fontDict, 'ToUnicode');
  if (tu && tu.dict) {
    const { map, identityRange } = parseToUnicode(streamBytes(tu));
    if (identityRange) {
      info.identityToUni = true;
      // Populate only active CIDs (from CIDToGIDMap or /W) instead of 65,536 dummy entries
      if (info._cidToGidBytes) {
        const m = info._cidToGidBytes;
        for (let cid = 0; cid * 2 + 1 < m.length; cid++) {
          const gid = (m[cid * 2] << 8) | m[cid * 2 + 1];
          if (gid > 0 && !map.has(cid)) map.set(cid, String.fromCharCode(cid));
        }
      } else {
        info.widths.forEach((_, cid) => { if (!map.has(cid)) map.set(cid, String.fromCharCode(cid)); });
      }
    }
    if (map.size || identityRange) {
      if (info.isType0) {
        info.toUni = map;
      } else {
        map.forEach((v, k) => {
          if (!v || v.charCodeAt(0) < 32 || v === '\uFFFD') return;
          // CorelDRAW bug: if Differences explicitly named a lowercase glyph (e.g. /gbreve, /scedilla) but ToUnicode mapped uppercase, keep Differences
          if (info.diffs && info.diffs.has(k)) {
            const dn = glyphNameToUnicode(info.diffs.get(k));
            if (dn && dn.toLowerCase() === v.toLowerCase() && dn !== v) return;
          }
          info.toUni.set(k, v);
          info.approxUni.delete(k);
        });
      }
      info.hasToUnicode = true;
    }
  }
  // descriptor
  if (descDict instanceof PDFDict) {
    const flags = num(dget(ctx, descDict, 'Flags'));
    info.descriptor = {
      flags, ascent: num(dget(ctx, descDict, 'Ascent'), 750), descent: num(dget(ctx, descDict, 'Descent'), -250),
      capHeight: num(dget(ctx, descDict, 'CapHeight'), 0), xHeight: num(dget(ctx, descDict, 'XHeight'), 0),
      italicAngle: num(dget(ctx, descDict, 'ItalicAngle'), 0), fontWeight: num(dget(ctx, descDict, 'FontWeight'), 0),
      stemV: num(dget(ctx, descDict, 'StemV'), 0), avgWidth: num(dget(ctx, descDict, 'AvgWidth'), 0),
      family: (() => { const f = dget(ctx, descDict, 'FontFamily'); return f && f.decodeText ? f.decodeText() : ''; })(),
    };
    const ff2 = dget(ctx, descDict, 'FontFile2'), ff3 = dget(ctx, descDict, 'FontFile3'), ff1 = dget(ctx, descDict, 'FontFile');
    if (ff2) { info.programRef = ff2; info.programType = 'truetype'; }
    else if (ff3) { info.programRef = ff3; info.programType = nameOf(dget(ctx, ff3.dict, 'Subtype')) === 'OpenType' ? 'opentype' : 'cff'; }
    else if (ff1) { info.programRef = ff1; info.programType = 'type1'; }
  }
  info.embedded = !!info.programRef;
  let boldSignals = { os2Weight: 0, subWeight: 400, inkDensity: 0 };
  // Gömülü TrueType/OpenType font programından eksik veya bozuk (örn. CorelDRAW 'i' harfi) Unicode eşleşmelerini kurtar:
  if (info.programRef && (info.programType === 'truetype' || info.programType === 'opentype')) {
    try {
      const fk = fontkit.create(streamBytes(info.programRef));
      boldSignals = measureFontBoldSignals(fk);
      if (fk && fk.characterSet) {
        const gidToUni = new Map();
        for (const cp of fk.characterSet) {
          if (cp < 32 || cp === 0xFFFD) continue;
          const g = fk.glyphForCodePoint(cp);
          if (g && g.id > 0 && !gidToUni.has(g.id)) gidToUni.set(g.id, String.fromCodePoint(cp));
        }
        const needsFill = (cur) => !cur || cur.charCodeAt(0) < 32 || cur === '\uFFFD';
        if (info.isType0) {
          if (info._cidToGidBytes) {
            // Map through real CID->GID table so GID N never overwrites unrelated CID N (e.g. CID 32 space!)
            const m = info._cidToGidBytes;
            for (let cid = 0; cid * 2 + 1 < m.length; cid++) {
              const gid = (m[cid * 2] << 8) | m[cid * 2 + 1];
              if (gid <= 0) continue;
              const ch = gidToUni.get(gid);
              if (ch && needsFill(info.toUni.get(cid))) info.toUni.set(cid, ch);
            }
          } else {
            gidToUni.forEach((ch, gid) => {
              if (needsFill(info.toUni.get(gid))) info.toUni.set(gid, ch);
            });
          }
        } else {
          for (let c = 0; c < 256; c++) {
            const cur = info.toUni.get(c);
            if (!needsFill(cur)) continue;
            // Önce fontun dahili cmap tablosundan (1-byte code -> glyph), olmazsa doğrudan GID olarak dene:
            let g = null;
            try { g = fk.glyphForCodePoint(c); } catch (e) { /* ignore */ }
            if (!g || !g.id) { try { g = fk.getGlyph(c); } catch (e) { /* ignore */ } }
            if (g && g.id > 0 && gidToUni.has(g.id)) info.toUni.set(c, gidToUni.get(g.id));
          }
        }
      }
    } catch (e) { /* ignore */ }
  } else if (info.programRef) {
    try { boldSignals = measureFontBoldSignals(fontkit.create(streamBytes(info.programRef))); } catch (e) { /* ignore */ }
  }
  // normalize Microsoft Symbol/Wingdings/ZapfDingbats PUA glyphs to standard Unicode
  info.toUni.forEach((u, code) => {
    const nu = normalizeSymbolPua(u, baseFont, code);
    if (nu && nu !== u) info.toUni.set(code, nu);
  });
  // reverse mapping (first code wins; prefer non-zero widths; fix121: a real
  // ToUnicode / Differences code always beats a builtin-encoding guess)
  const ax = info.approxUni || new Set();
  info.toUni.forEach((u, code) => {
    if (!u) return;
    const w = info.widths.has(code) ? info.widths.get(code) : info.defaultWidth;
    const had = info.fromUni.has(u) ? info.fromUni.get(u) : undefined;
    if (had === undefined || (ax.has(had) && !ax.has(code)) || (ax.has(had) === ax.has(code) && w > 0 && info.widthOf(had) <= 0)) info.fromUni.set(u, code);
  });
  // inked glyphs with no / broken Unicode: resolved lazily, once per code
  // (shared lazily-built glyph source; Braille fonts are never "repaired")
  let src;
  const source = () => {
    if (src === undefined) { src = null; try { if (info.programRef) src = glyphSource(info, streamBytes(info.programRef), fontkit, info.cidToGid); } catch (e) { src = null; } }
    return src;
  };
  let braille;
  info.isBraille = () => { if (braille === undefined) { try { braille = detectBraille(info, /braille/i.test(baseFont) ? null : source()); } catch (e) { braille = false; } } return braille; };
  if (info.programRef) {
    let rec;
    info.recovered = new Map(); info.unresolved = new Map();
    info.recoverUni = (code) => {
      if (rec === undefined) { rec = null; if (!info.isBraille() && source()) rec = makeRecoverer(info, source()); }
      return rec ? rec(code) : null;
    };
  }
  // style
  const st = styleFromName(baseFont);
  const fl = info.descriptor.flags || 0;
  const { os2Weight, subWeight, inkDensity } = boldSignals;
  let weight = st.weight;
  const stemV = info.descriptor.stemV || 0;
  // Adobe CFF variable-font / substituted-font bug: BaseFont & FontWeight claim Black/Bold
  // while the actual CFF glyph program is regular (exact CFF StemV <= 95, non-bold FontFamily, no ForceBold).
  let cleanName = st.clean;
  if (weight >= 600 && info.programType === 'cff' && stemV > 0 && stemV <= 95
    && !(fl & (1 << 18)) && !(os2Weight >= 600) && !(inkDensity >= 0.48)
    && !/bold|black|heavy|demi|semibold/i.test(info.descriptor.family || '')) {
    weight = 400;
    cleanName = st.family || cleanName.replace(/[-,\s]*(black|heavy|extrabold|semibold|demi|bold)+$/i, '') || cleanName;
  }
  if (weight === 400) {
    if (subWeight >= 600) weight = subWeight;
    else if (info.descriptor.fontWeight >= 600 && !(info.programType === 'cff' && stemV > 0 && stemV <= 95 && !/bold|black|heavy|demi|semibold/i.test(info.descriptor.family || ''))) weight = info.descriptor.fontWeight;
    else if (os2Weight >= 600) weight = os2Weight;
    else if (fl & (1 << 18)) weight = 700;
    else if (info.descriptor.fontWeight >= 100 && info.descriptor.fontWeight < 600) weight = info.descriptor.fontWeight;
    else if (!/thin|hairline|light/i.test(baseFont) && (stemV >= 185 || inkDensity >= 0.50)) weight = 700;
  }
  info.style = {
    family: st.family || info.descriptor.family || baseFont,
    weight,
    italic: st.italic || !!(fl & 64) || Math.abs(info.descriptor.italicAngle || 0) > 3,
    serif: !!(fl & 2) || /times|serif|georgia|garamond|minion|cambria|book/i.test(baseFont),
    mono: !!(fl & 1) || /mono|courier|consol/i.test(baseFont),
    clean: cleanName,
  };
  return info;
}

// methods attached lazily to keep loadFontInfo readable
export function attachFontMethods(info) {
  info.widthOf = function widthOf(code) {
    const w = this.widths.has(code) ? this.widths.get(code) : this.defaultWidth;
    return w;
  };
  return info;
}

// split a byte string into character codes
export function splitCodes(info, bytes) {
  const out = [];
  if (info.bytesPerCode === 2) {
    for (let i = 0; i + 1 < bytes.length; i += 2) out.push({ code: (bytes[i] << 8) | bytes[i + 1], len: 2 });
    if (bytes.length % 2) out.push({ code: bytes[bytes.length - 1], len: 1 });
  } else {
    for (let i = 0; i < bytes.length; i++) out.push({ code: bytes[i], len: 1 });
  }
  return out;
}

export class FontCache {
  constructor(ctx) { this.ctx = ctx; this.byRef = new Map(); }
  get(fontRefOrDict, key) {
    const id = fontRefOrDict instanceof PDFRef ? fontRefOrDict.toString() : null;
    if (id && this.byRef.has(id)) return this.byRef.get(id);
    const dict = resolve(this.ctx, fontRefOrDict);
    const info = attachFontMethods({ widthOf() { return 0; } });
    let full;
    try { full = loadFontInfo(this.ctx, dict, key); } catch (e) { full = { key, subtype: 'unknown', baseFont: key, widths: new Map(), defaultWidth: 500, toUni: new Map(), fromUni: new Map(), bytesPerCode: 1, fontMatrix: [0.001, 0, 0, 0.001, 0, 0], descriptor: {}, style: { family: key, weight: 400, italic: false } }; }
    Object.assign(info, full);
    attachFontMethods(info);
    info.ref = fontRefOrDict instanceof PDFRef ? fontRefOrDict : null;
    info.id = id || `inline:${key}:${Math.random().toString(36).slice(2, 8)}`;
    if (id) this.byRef.set(id, info);
    return info;
  }
}
