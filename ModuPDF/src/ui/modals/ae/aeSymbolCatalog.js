// Curated 87-symbol catalog (5 categories), bilingual tooltips (tr/en),
// and localStorage recently-used symbol tracking (pdfflow.recentSymbols).
import { getLang } from '../../../i18n/i18n.js';

export const RECENT_SYMBOLS_KEY = 'pdfflow.recentSymbols';
export const MAX_RECENT_SYMBOLS = 9;

export const SYMBOL_CATEGORIES = [
  { key: 'symCatChecks', items: ['✓', '✔', '✕', '✖', '☐', '☑', '☒', '⊘'] },
  { key: 'symCatMath', items: ['×', '÷', '±', '≠', '≈', '≡', '≤', '≥', '√', '∛', '·', 'π', '∞', '∑', '∫', 'Δ', '‰', '¼', '½', '¾', '²', '³'] },
  { key: 'symCatScience', items: ['°', '°C', '°F', '∠', '⊥', '∥', '△', '≅', '∼', '∈', '∉', '∪', '∩', '⊂', '∅', '⇌', 'Ω', 'μ', 'α', 'β', 'γ', 'θ', 'λ'] },
  { key: 'symCatArrows', items: ['→', '←', '↑', '↓', '↔', '⇒', '⇐', '⇔', '↗', '↘', '•', '○', '■', '□', '▲', '▼', '★', '☆'] },
  { key: 'symCatCurrency', items: ['₺', '€', '$', '£', '¥', '©', '®', '™', '§', '—', '–', '…', '«', '»', '№', '¶'] },
];

export const SYMBOL_TIPS = {
  // 1. Checks & Boxes
  '✓': { tr: 'Onay / Tik', en: 'Check mark' },
  '✔': { tr: 'Kalın onay / Tik', en: 'Heavy check mark' },
  '✕': { tr: 'Çarpı / Yanlış', en: 'Multiplication X / Wrong' },
  '✖': { tr: 'Kalın çarpı', en: 'Heavy multiplication X' },
  '☐': { tr: 'Boş onay kutusu', en: 'Empty ballot box' },
  '☑': { tr: 'İşaretli onay kutusu', en: 'Checked ballot box' },
  '☒': { tr: 'Çarpılı kutu', en: 'Crossed ballot box' },
  '⊘': { tr: 'Yasak / Boş daire', en: 'Circled division slash / Prohibited' },
  // 2. Math
  '×': { tr: 'Çarpma', en: 'Multiplication' },
  '÷': { tr: 'Bölme', en: 'Division' },
  '±': { tr: 'Artı eksi', en: 'Plus-minus' },
  '≠': { tr: 'Eşit değil', en: 'Not equal to' },
  '≈': { tr: 'Yaklaşık eşit', en: 'Approximately equal' },
  '≡': { tr: 'Özdeş / Denklik', en: 'Identical to / Equivalent' },
  '≤': { tr: 'Küçük veya eşit', en: 'Less than or equal' },
  '≥': { tr: 'Büyük veya eşit', en: 'Greater than or equal' },
  '√': { tr: 'Karekök', en: 'Square root' },
  '∛': { tr: 'Küpkök', en: 'Cube root' },
  '·': { tr: 'Çarpma noktası / Orta nokta', en: 'Middle dot / Multiplication dot' },
  'π': { tr: 'Pi sayısı', en: 'Pi' },
  '∞': { tr: 'Sonsuz', en: 'Infinity' },
  '∑': { tr: 'Toplam sembolü (Sigma)', en: 'Summation (Sigma)' },
  '∫': { tr: 'İntegral', en: 'Integral' },
  'Δ': { tr: 'Delta (Değişim / Fark)', en: 'Delta (Change / Difference)' },
  '‰': { tr: 'Binde', en: 'Per mille' },
  '¼': { tr: 'Dörtte bir (1/4)', en: 'One quarter (1/4)' },
  '½': { tr: 'Yarım (1/2)', en: 'One half (1/2)' },
  '¾': { tr: 'Dörtte üç (3/4)', en: 'Three quarters (3/4)' },
  '²': { tr: 'Kare (Üs 2)', en: 'Superscript two (Squared)' },
  '³': { tr: 'Küp (Üs 3)', en: 'Superscript three (Cubed)' },
  // 3. Science, Geometry & Sets
  '°': { tr: 'Derece', en: 'Degree' },
  '°C': { tr: 'Santigrat derece', en: 'Degrees Celsius' },
  '°F': { tr: 'Fahrenhayt derece', en: 'Degrees Fahrenheit' },
  '∠': { tr: 'Açı', en: 'Angle' },
  '⊥': { tr: 'Diklik (Dik açı)', en: 'Perpendicular' },
  '∥': { tr: 'Paralellik', en: 'Parallel to' },
  '△': { tr: 'Üçgen', en: 'Triangle' },
  '≅': { tr: 'Eşlik / Eşittir', en: 'Congruent to' },
  '∼': { tr: 'Benzerlik', en: 'Similar to' },
  '∈': { tr: 'Elemanıdır', en: 'Element of' },
  '∉': { tr: 'Elemanı değildir', en: 'Not an element of' },
  '∪': { tr: 'Birleşim kümesi', en: 'Set union' },
  '∩': { tr: 'Kesişim kümesi', en: 'Set intersection' },
  '⊂': { tr: 'Alt küme', en: 'Subset of' },
  '∅': { tr: 'Boş küme', en: 'Empty set' },
  '⇌': { tr: 'Tersinir tepkime (Denge)', en: 'Reversible reaction (Equilibrium)' },
  'Ω': { tr: 'Ohm (Omega)', en: 'Ohm (Omega)' },
  'μ': { tr: 'Mikro (Mü)', en: 'Micro (Mu)' },
  'α': { tr: 'Alfa', en: 'Alpha' },
  'β': { tr: 'Beta', en: 'Beta' },
  'γ': { tr: 'Gama', en: 'Gamma' },
  'θ': { tr: 'Teta', en: 'Theta' },
  'λ': { tr: 'Lambda (Dalga boyu)', en: 'Lambda (Wavelength)' },
  // 4. Arrows & Shapes
  '→': { tr: 'Sağ ok', en: 'Right arrow' },
  '←': { tr: 'Sol ok', en: 'Left arrow' },
  '↑': { tr: 'Yukarı ok', en: 'Up arrow' },
  '↓': { tr: 'Aşağı ok', en: 'Down arrow' },
  '↔': { tr: 'Çift yönlü ok', en: 'Left-right arrow' },
  '⇒': { tr: 'İse / Gerektirir (Sağ çift ok)', en: 'Implies (Right double arrow)' },
  '⇐': { tr: 'Sol çift ok', en: 'Left double arrow' },
  '⇔': { tr: 'Ancak ve ancak (Çift yönlü çift ok)', en: 'If and only if (Double arrow)' },
  '↗': { tr: 'Sağ yukarı ok (Artış)', en: 'Up-right arrow' },
  '↘': { tr: 'Sağ aşağı ok (Azalış)', en: 'Down-right arrow' },
  '•': { tr: 'Madde işareti', en: 'Bullet' },
  '○': { tr: 'Boş daire', en: 'White circle' },
  '■': { tr: 'Dolu kare', en: 'Black square' },
  '□': { tr: 'Boş kare', en: 'White square' },
  '▲': { tr: 'Yukarı üçgen', en: 'Up-pointing triangle' },
  '▼': { tr: 'Aşağı üçgen', en: 'Down-pointing triangle' },
  '★': { tr: 'Dolu yıldız', en: 'Filled star' },
  '☆': { tr: 'Boş yıldız', en: 'Outline star' },
  // 5. Currency, Legal & Typography
  '₺': { tr: 'Türk Lirası', en: 'Turkish Lira' },
  '€': { tr: 'Euro', en: 'Euro' },
  '$': { tr: 'Dolar', en: 'Dollar' },
  '£': { tr: 'Sterlin', en: 'Pound Sterling' },
  '¥': { tr: 'Yen / Yuan', en: 'Yen / Yuan' },
  '©': { tr: 'Telif hakkı (Copyright)', en: 'Copyright' },
  '®': { tr: 'Tescilli marka', en: 'Registered trademark' },
  '™': { tr: 'Ticari marka', en: 'Trademark' },
  '§': { tr: 'Madde / Bölüm işareti', en: 'Section sign' },
  '—': { tr: 'Uzun tire (Konuşma çizgisi)', en: 'Em dash' },
  '–': { tr: 'Kısa tire (Aralık çizgisi)', en: 'En dash' },
  '…': { tr: 'Üç nokta', en: 'Ellipsis' },
  '«': { tr: 'Sol açılı tırnak', en: 'Left guillemet' },
  '»': { tr: 'Sağ açılı tırnak', en: 'Right guillemet' },
  '№': { tr: 'Numara işareti (No)', en: 'Numero sign' },
  '¶': { tr: 'Paragraf işareti', en: 'Pilcrow (Paragraph sign)' },
};

export function symbolTooltip(sym, lang = null) {
  const l = lang || (typeof getLang === 'function' ? getLang() : 'tr');
  const tip = SYMBOL_TIPS[sym];
  if (!tip) return sym;
  return tip[l] || tip.tr || tip.en || sym;
}

function getStorage(storage) {
  if (storage) return storage;
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function loadRecentSymbols(storage = null) {
  const st = getStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(RECENT_SYMBOLS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const s of arr) {
      if (typeof s === 'string' && s && !out.includes(s)) out.push(s);
      if (out.length >= MAX_RECENT_SYMBOLS) break;
    }
    return out;
  } catch { return []; }
}

export function recordRecentSymbol(sym, storage = null) {
  if (typeof sym !== 'string' || !sym) return [];
  const prev = loadRecentSymbols(storage).filter((x) => x !== sym);
  const next = [sym, ...prev].slice(0, MAX_RECENT_SYMBOLS);
  const st = getStorage(storage);
  if (st) {
    try { st.setItem(RECENT_SYMBOLS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }
  return next;
}

const RECENT_EMOJIS_KEY = 'pdfflow.recentEmojis';
const MAX_RECENT_EMOJIS = 12;

export function loadRecentEmojis(storage = null) {
  const st = getStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const s of arr) {
      if (typeof s === 'string' && s && !out.includes(s)) out.push(s);
      if (out.length >= MAX_RECENT_EMOJIS) break;
    }
    return out;
  } catch { return []; }
}

export function recordRecentEmoji(emoji, storage = null) {
  if (typeof emoji !== 'string' || !emoji) return [];
  const prev = loadRecentEmojis(storage).filter((x) => x !== emoji);
  const next = [emoji, ...prev].slice(0, MAX_RECENT_EMOJIS);
  const st = getStorage(storage);
  if (st) {
    try { st.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }
  return next;
}
