// Hidden on-demand Google Fonts lazy loader + commercial-to-open-source twin mapping.
// Zero startup network requests: assets/fonts/font-index.json and remote font files
// are fetched ONLY when a PDF requests a twin or the user picks a display font.
import { loadJson, loadBytes } from '../../core/assets.js';

export const FONT_CACHE_NAME = 'modupdf-fonts-v1';
export const GFONT_PREFIX = 'gfont:';

// Commercial / PDF font name (normalized) -> local bundled family OR on-demand Google Font id.
export const TWIN_MAP = Object.freeze({
  // Deneme.pdf & classroom PDFs
  gluten: { google: 'Gluten', fallback: 'ComicRelief' },
  luckiestguy: { google: 'LuckiestGuy', fallback: 'ArchivoBlack' },
  shantellsans: { google: 'ShantellSans', fallback: 'ComicRelief' },
  aptos: { local: 'Carlito' },
  aptosdisplay: { local: 'Carlito' },
  aptosnarrow: { local: 'Carlito' },
  helveticasinav: { local: 'LiberationSans' },
  texgyrebonum: { local: 'Caladea' },
  minnieplay: { google: 'Fredoka', fallback: 'VarelaRound' },
  brevia: { google: 'Fredoka', fallback: 'Nunito' },

  // Common commercial & system fonts
  calibri: { local: 'Carlito' },
  cambria: { local: 'Caladea' },
  comicsans: { local: 'ComicRelief' },
  comicsansms: { local: 'ComicRelief' },
  arial: { local: 'LiberationSans' },
  arialmt: { local: 'LiberationSans' },
  helvetica: { local: 'LiberationSans' },
  helveticaneue: { local: 'LiberationSans' },
  timesnewroman: { local: 'Tinos' },
  timesnewromanps: { local: 'Tinos' },
  times: { local: 'Tinos' },
  georgia: { google: 'Merriweather', fallback: 'Caladea' },
  verdana: { local: 'OpenSans' },
  tahoma: { local: 'OpenSans' },
  segoeui: { local: 'OpenSans' },
  trebuchetms: { local: 'FiraSans' },
  trebuchet: { local: 'FiraSans' },
  impact: { local: 'ArchivoBlack' },
  futura: { google: 'Poppins', fallback: 'Montserrat' },
  avenir: { google: 'Poppins', fallback: 'Montserrat' },
  avenirnext: { google: 'Poppins', fallback: 'Montserrat' },
  centurygothic: { google: 'Poppins', fallback: 'Montserrat' },
  garamond: { google: 'EBGaramond', fallback: 'Tinos' },
  palatino: { google: 'EBGaramond', fallback: 'Tinos' },
  minionpro: { google: 'EBGaramond', fallback: 'Tinos' },
  bookantiqua: { google: 'EBGaramond', fallback: 'Tinos' },
  couriernew: { local: 'Cousine' },
  courier: { local: 'Cousine' },
  consolas: { local: 'Cousine' },
  myriadpro: { google: 'SourceSans3', fallback: 'OpenSans' },
  bebasneue: { google: 'Oswald', fallback: 'ArchivoBlack' },

  // Direct Google Display & Handwriting families
  fredoka: { google: 'Fredoka', fallback: 'Nunito' },
  patrickhand: { google: 'PatrickHand', fallback: 'ComicRelief' },
  pacifico: { google: 'Pacifico', fallback: 'ComicRelief' },
  londrinasolid: { google: 'LondrinaSolid', fallback: 'ArchivoBlack' },
  baloo2: { google: 'Baloo2', fallback: 'Nunito' },
  bungee: { google: 'Bungee', fallback: 'ArchivoBlack' },
  caveat: { google: 'Caveat', fallback: 'ComicRelief' },
  comfortaa: { google: 'Comfortaa', fallback: 'VarelaRound' },
  dancingscript: { google: 'DancingScript', fallback: 'ComicRelief' },
  indieflower: { google: 'IndieFlower', fallback: 'ComicRelief' },
  lobster: { google: 'Lobster', fallback: 'ArchivoBlack' },
  merriweather: { google: 'Merriweather', fallback: 'Caladea' },
  oswald: { google: 'Oswald', fallback: 'ArchivoBlack' },
  playfairdisplay: { google: 'PlayfairDisplay', fallback: 'Tinos' },
  poppins: { google: 'Poppins', fallback: 'Montserrat' },
  quicksand: { google: 'Quicksand', fallback: 'Nunito' },
  raleway: { google: 'Raleway', fallback: 'Montserrat' },
  rubik: { google: 'Rubik', fallback: 'Nunito' },
  sourcesans3: { google: 'SourceSans3', fallback: 'OpenSans' },
  ubuntu: { google: 'Ubuntu', fallback: 'FiraSans' },
  ebgaramond: { google: 'EBGaramond', fallback: 'Tinos' },
  inter: { google: 'Inter', fallback: 'Carlito' },

  // fix185: common Canva / Word / Adobe / macOS / Windows / textbook PDF fonts
  gotham: { local: 'Montserrat' },
  gothambook: { local: 'Montserrat' },
  gothammedium: { local: 'Montserrat' },
  proximanova: { local: 'Montserrat' },
  proxima: { local: 'Montserrat' },
  montserrat: { local: 'Montserrat' },
  nunito: { local: 'Nunito' },
  nunitosans: { local: 'Nunito' },
  lato: { local: 'OpenSans' },
  roboto: { local: 'Roboto' },
  robotocondensed: { local: 'Roboto' },
  robotoslab: { local: 'Roboto' },
  opensans: { local: 'OpenSans' },
  firasans: { local: 'FiraSans' },
  playfair: { google: 'PlayfairDisplay', fallback: 'Tinos' },
  worksans: { local: 'OpenSans' },
  dmsans: { local: 'OpenSans' },
  mulish: { local: 'OpenSans' },
  karla: { local: 'OpenSans' },
  manrope: { local: 'OpenSans' },
  sourcesanspro: { google: 'SourceSans3', fallback: 'OpenSans' },
  sourcesans: { google: 'SourceSans3', fallback: 'OpenSans' },
  notosans: { local: 'OpenSans' },
  helveticacondensed: { local: 'LiberationSans' },
  swiss721: { local: 'LiberationSans' },
  arialnarrow: { local: 'LiberationSans' },
  liberationsans: { local: 'LiberationSans' },
  carlito: { local: 'Carlito' },
  candara: { local: 'Carlito' },
  corbel: { local: 'Carlito' },
  segoeuisemibold: { local: 'OpenSans' },
  gillsans: { local: 'OpenSans' },
  gillsansmt: { local: 'OpenSans' },
  optima: { local: 'OpenSans' },
  optimaltstd: { local: 'OpenSans' },
  frutiger: { local: 'OpenSans' },
  univers: { local: 'LiberationSans' },
  franklin: { local: 'LiberationSans' },
  franklingothic: { local: 'LiberationSans' },
  franklingothicmedium: { local: 'LiberationSans' },
  tradegothic: { local: 'LiberationSans' },
  newsgothic: { local: 'LiberationSans' },
  din: { local: 'FiraSans' },
  dinalternate: { local: 'FiraSans' },
  dinpro: { local: 'FiraSans' },
  dincondensed: { local: 'FiraSans' },
  myriad: { google: 'SourceSans3', fallback: 'OpenSans' },
  avantgarde: { google: 'Poppins', fallback: 'Montserrat' },
  itcavantgarde: { google: 'Poppins', fallback: 'Montserrat' },
  twcen: { google: 'Poppins', fallback: 'Montserrat' },
  twcenmt: { google: 'Poppins', fallback: 'Montserrat' },
  bankgothic: { local: 'ArchivoBlack' },
  eurostile: { local: 'ArchivoBlack' },
  agencyfb: { google: 'Oswald', fallback: 'ArchivoBlack' },
  anton: { google: 'Oswald', fallback: 'ArchivoBlack' },
  bebas: { google: 'Oswald', fallback: 'ArchivoBlack' },
  haettenschweiler: { local: 'ArchivoBlack' },
  arialblack: { local: 'ArchivoBlack' },
  cooperblack: { local: 'ArchivoBlack' },
  cooper: { local: 'ArchivoBlack' },
  arialroundedmtbold: { local: 'VarelaRound' },
  arialrounded: { local: 'VarelaRound' },
  varela: { local: 'VarelaRound' },
  varelaround: { local: 'VarelaRound' },
  baloo: { google: 'Baloo2', fallback: 'Nunito' },
  fredokaone: { google: 'Fredoka', fallback: 'Nunito' },
  luckiest: { google: 'LuckiestGuy', fallback: 'ArchivoBlack' },
  chalkboard: { local: 'ComicRelief' },
  chalkboardse: { local: 'ComicRelief' },
  chalkduster: { local: 'ComicRelief' },
  markerfelt: { google: 'PatrickHand', fallback: 'ComicRelief' },
  comicneue: { local: 'ComicRelief' },
  kidprint: { local: 'ComicRelief' },
  schoolbell: { google: 'PatrickHand', fallback: 'ComicRelief' },
  brushscript: { google: 'Pacifico', fallback: 'ComicRelief' },
  brushscriptmt: { google: 'Pacifico', fallback: 'ComicRelief' },
  segoeprint: { google: 'PatrickHand', fallback: 'ComicRelief' },
  segoescript: { google: 'DancingScript', fallback: 'ComicRelief' },
  bradleyhand: { google: 'PatrickHand', fallback: 'ComicRelief' },
  kalam: { google: 'PatrickHand', fallback: 'ComicRelief' },
  liberationserif: { local: 'Tinos' },
  caladea: { local: 'Caladea' },
  constantia: { local: 'Caladea' },
  bookman: { local: 'Caladea' },
  bookmanoldstyle: { local: 'Caladea' },
  baskerville: { google: 'EBGaramond', fallback: 'Tinos' },
  baskervilleoldface: { google: 'EBGaramond', fallback: 'Tinos' },
  adobegaramond: { google: 'EBGaramond', fallback: 'Tinos' },
  palatinolinotype: { google: 'EBGaramond', fallback: 'Tinos' },
  charter: { local: 'Tinos' },
  utopia: { local: 'Tinos' },
  caslon: { google: 'EBGaramond', fallback: 'Tinos' },
  perpetua: { google: 'EBGaramond', fallback: 'Tinos' },
  didot: { google: 'PlayfairDisplay', fallback: 'Tinos' },
  bodoni: { google: 'PlayfairDisplay', fallback: 'Tinos' },
  bodonimt: { google: 'PlayfairDisplay', fallback: 'Tinos' },
  rockwell: { local: 'Caladea' },
  lucidasans: { local: 'OpenSans' },
  lucidasansunicode: { local: 'OpenSans' },
  lucidagrande: { local: 'OpenSans' },
  lucidaconsole: { local: 'Cousine' },
  lucidasanstypewriter: { local: 'Cousine' },
  monaco: { local: 'Cousine' },
  menlo: { local: 'Cousine' },
  inconsolata: { local: 'Cousine' },
  sourcecodepro: { local: 'Cousine' },
  liberationmono: { local: 'Cousine' },
  andika: { local: 'Andika' },
  century: { local: 'Caladea' },
  centuryschoolbook: { local: 'Caladea' },
});

let indexP = null;
const faceLoaded = new Map();
const bytesCache = new Map();

export function normalizeFontKey(raw) {
  return String(raw || '')
    .replace(/^[A-Z]{6}\+/, '')
    .replace(/[-_,]+/g, ' ')
    .replace(/\b(bold|italic|oblique|regular|medium|semibold|extrabold|black|light|thin|mt|ps|std|pro|lt)\b/gi, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

export function resolveFontTwin(rawName) {
  const norm = normalizeFontKey(rawName);
  if (!norm) return null;
  if (TWIN_MAP[norm]) return { ...TWIN_MAP[norm], key: norm };
  // Substring fallback for compound PostScript names like "HelveticaSinav-Bold" or "TeXGyreBonum-Regular"
  for (const [k, v] of Object.entries(TWIN_MAP)) {
    if (k.length >= 5 && norm.includes(k)) return { ...v, key: k };
  }
  return null;
}

export function isGoogleFontFile(file) {
  return typeof file === 'string' && file.startsWith(GFONT_PREFIX);
}

export function makeGoogleFontFile(id, weight = 400, italic = false) {
  return `${GFONT_PREFIX}${id}-${weight}${italic ? 'i' : ''}`;
}

// fix185: on-demand Google Font faces are registered per weight under one family
// name; a run drawn with e.g. gfont:Fredoka-700 must ask for that weight, otherwise
// the browser picks the 400 face (or the variable font's default instance).
export function googleRunWeight(file) {
  const g = parseGoogleFontFile(file);
  return g && g.weight ? String(g.weight) : undefined;
}

export function parseGoogleFontFile(file) {
  if (!isGoogleFontFile(file)) return null;
  const rest = file.slice(GFONT_PREFIX.length);
  const m = /^([A-Za-z0-9]+)-(\d+)(i)?$/.exec(rest);
  if (!m) return { id: rest, weight: 400, italic: false };
  return { id: m[1], weight: Number(m[2]) || 400, italic: !!m[3] };
}

export function getGoogleFontIndex() {
  if (!indexP) indexP = loadJson('assets/fonts/font-index.json').catch(() => []);
  return indexP;
}

export async function findGoogleFontEntry(idOrFamily) {
  const idx = await getGoogleFontIndex();
  const target = String(idOrFamily || '').toLowerCase().replace(/\s+/g, '');
  return idx.find((e) => e.id.toLowerCase() === target || e.family.toLowerCase().replace(/\s+/g, '') === target) || null;
}

export async function getPickerGoogleFonts() {
  const idx = await getGoogleFontIndex();
  return idx.filter((e) => e && e.picker && e.turkish);
}

export function isTrueTypeOrOpenType(bytes) {
  if (!bytes || bytes.length < 4) return false;
  const b0 = bytes[0], b1 = bytes[1], b2 = bytes[2], b3 = bytes[3];
  // TTF: 00 01 00 00 or 'true' (74 72 75 65); OTF: 'OTTO' (4F 54 54 4F)
  return (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00)
    || (b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f)
    || (b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65);
}

async function cachedFetch(url) {
  if (typeof fetch !== 'function') return null;
  let cache = null;
  try {
    if (typeof caches !== 'undefined' && caches.open) cache = await caches.open(FONT_CACHE_NAME);
  } catch { cache = null; }
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit && hit.ok) return hit;
    } catch { /* ignore */ }
  }
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res || !res.ok) return null;
    if (cache) {
      try { await cache.put(url, res.clone()); } catch { /* ignore */ }
    }
    return res;
  } catch {
    return null;
  }
}

export function resolveGoogleFontTtfUrl(entry, weight = 400, italic = false) {
  if (!entry) return null;
  const map = entry.ttfUrls;
  if (map && typeof map === 'object') {
    const kExact = `${weight}${italic ? 'i' : ''}`;
    if (map[kExact]) return map[kExact];
    if (italic && map.i) return map.i;
    if (map[String(weight)]) return map[String(weight)];
    if (map.default) return map.default;
  }
  return entry.ttfUrl || null;
}

export function parseMatchingFontFaces(cssText, weight = 400, italic = false) {
  if (!cssText) return [];
  const blocks = cssText.match(/@font-face\s*\{[^}]+\}/g) || [];
  const parsed = [];
  for (const b of blocks) {
    const u = /url\((https:\/\/fonts\.gstatic\.com\/[^)'"]+)\)/.exec(b);
    if (!u) continue;
    const isItalic = /font-style:\s*italic/i.test(b);
    const wMatch = /font-weight:\s*(\d+)(?:\s+(\d+))?/i.exec(b);
    const wMin = wMatch ? Number(wMatch[1]) : 400;
    const wMax = wMatch && wMatch[2] ? Number(wMatch[2]) : wMin;
    const urMatch = /unicode-range:\s*([^;]+)/i.exec(b);
    const unicodeRange = urMatch ? urMatch[1].trim() : '';
    const wDist = weight >= wMin && weight <= wMax ? 0 : Math.min(Math.abs(weight - wMin), Math.abs(weight - wMax));
    parsed.push({ url: u[1], unicodeRange, isItalic, wMin, wMax, wDist });
  }
  if (!parsed.length) return [];
  const styleMatched = parsed.filter((x) => x.isItalic === !!italic);
  const pool = styleMatched.length ? styleMatched : parsed;
  const minDist = Math.min(...pool.map((x) => x.wDist));
  return pool.filter((x) => x.wDist === minDist);
}

export async function fetchGoogleFontBytes(file) {
  if (bytesCache.has(file)) return bytesCache.get(file);
  const p = (async () => {
    const parsed = parseGoogleFontFile(file);
    if (!parsed) return { bytes: null, entry: null };
    const entry = await findGoogleFontEntry(parsed.id);
    if (!entry) return { bytes: null, entry };
    // Prefer direct static/variable TTF URL (works in both fontkit/pdf-lib and FontFace)
    const ttfUrl = resolveGoogleFontTtfUrl(entry, parsed.weight, parsed.italic);
    if (ttfUrl) {
      const ttfRes = await cachedFetch(ttfUrl);
      if (ttfRes) {
        const buf = await ttfRes.arrayBuffer();
        const bytes = new Uint8Array(buf);
        if (isTrueTypeOrOpenType(bytes)) return { bytes, entry };
      }
    }
    if (!entry.css2Url) return { bytes: null, entry };
    const cssRes = await cachedFetch(entry.css2Url);
    if (!cssRes) return { bytes: null, entry };
    const cssText = await cssRes.text();
    const faces = parseMatchingFontFaces(cssText, parsed.weight, parsed.italic);
    if (!faces.length) return { bytes: null, entry };
    const fontRes = await cachedFetch(faces[0].url);
    if (!fontRes) return { bytes: null, entry };
    const buf = await fontRes.arrayBuffer();
    return { bytes: new Uint8Array(buf), entry };
  })();
  bytesCache.set(file, p);
  return p;
}

// Loads bytes safe for fontkit / pdf-lib embedding (TTF/OTF), silently falling back
// to the entry's bundled local TTF when offline or when remote TTF cannot be fetched.
export async function loadGoogleFontEmbedBytes(file) {
  const { bytes, entry } = await fetchGoogleFontBytes(file);
  if (bytes && isTrueTypeOrOpenType(bytes)) return { bytes, file, remote: true, entry };
  const fbFile = (entry && entry.fallbackFile) || 'Carlito-Regular.ttf';
  const fbBytes = await loadBytes(`assets/fonts/${fbFile}`);
  return { bytes: fbBytes, file: fbFile, remote: false, entry };
}

// Lazily registers ALL matching @font-face subsets (latin, latin-ext, etc.) in
// document.fonts so both ASCII (a-z, A-Z) and Turkish (ğ, ı, ş, ö, ü, ç) render
// in the actual Google Font during live editing and preview.
export async function ensureGoogleFontFace(idOrFamily, weight = 400, italic = false) {
  if (typeof document === 'undefined' || !document.fonts || typeof FontFace === 'undefined') return false;
  const entry = await findGoogleFontEntry(idOrFamily);
  if (!entry) return false;
  const w = entry.weights.includes(weight) ? weight : entry.weights[0] || 400;
  const it = !!(italic && entry.italic);
  const key = `${entry.id}-${w}-${it ? 'i' : 'n'}`;
  if (faceLoaded.has(key)) return faceLoaded.get(key);
  const p = (async () => {
    let added = 0;
    if (entry.css2Url) {
      const cssRes = await cachedFetch(entry.css2Url);
      if (cssRes) {
        const cssText = await cssRes.text();
        const faces = parseMatchingFontFaces(cssText, w, it);
        for (const f of faces) {
          const res = await cachedFetch(f.url);
          if (!res) continue;
          try {
            const bytes = new Uint8Array(await res.arrayBuffer());
            const desc = { weight: String(w), style: it ? 'italic' : 'normal' };
            if (f.unicodeRange) desc.unicodeRange = f.unicodeRange;
            const ff = new FontFace(`PFL ${entry.id}`, bytes, desc);
            await ff.load();
            document.fonts.add(ff);
            added++;
          } catch { /* try next subset */ }
        }
      }
    }
    if (added > 0) return true;
    const ttfUrl = resolveGoogleFontTtfUrl(entry, w, it);
    if (!ttfUrl) return false;
    const ttfRes = await cachedFetch(ttfUrl);
    if (!ttfRes) return false;
    try {
      const bytes = new Uint8Array(await ttfRes.arrayBuffer());
      const ff = new FontFace(`PFL ${entry.id}`, bytes, { weight: String(w), style: it ? 'italic' : 'normal' });
      await ff.load();
      document.fonts.add(ff);
      return true;
    } catch {
      return false;
    }
  })();
  faceLoaded.set(key, p);
  return p;
}
