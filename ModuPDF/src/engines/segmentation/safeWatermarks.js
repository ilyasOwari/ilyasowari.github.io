// High-precision universal text watermark detector (100% pure PDF geometry & opacity).
// Deliberately NEVER removes graphic/vector shapes (`wmItemSet`) so colored banners,
// frames, card outlines, and icons are guaranteed untouched.

const lum = (c) => (Array.isArray(c) && c.length >= 3 ? 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] : 0);
const chromaOf = (c) => (Array.isArray(c) && c.length >= 3 ? Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) : 0);
const boxesOverlap = (a, b) => a && b && Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);

function angleDegOf(trm) {
  if (!Array.isArray(trm) || trm.length < 2) return 0;
  return (Math.atan2(trm[1], trm[0]) * 180) / Math.PI;
}

function normAngleAbs(deg) {
  let a = Math.abs(deg) % 180;
  if (a > 90) a = 180 - a;
  return a;
}

function isWatermarkAppearance(g) {
  const ca = g.ca ?? 1;
  if (ca < 0.60) return true;
  if (!Array.isArray(g.fillRgb)) return false;
  const l = lum(g.fillRgb);
  const ch = chromaOf(g.fillRgb);
  return l > 182 && l < 252 && ch <= 26;
}

function hasRepeatedToken(str) {
  const norm = String(str || '').replace(/\s+/g, ' ').trim();
  if (norm.length < 10) return false;
  // Split on common delimiter runs or whitespace and look for any >= 4-char token repeating >= 2 times
  const parts = norm.split(/[\s\-–—•|/\\]+/).filter((t) => t.length >= 4);
  const seen = new Set();
  for (const t of parts) {
    if (seen.has(t)) return true;
    seen.add(t);
  }
  return false;
}

function collectRunCandidates(an) {
  const glyphs = (an && an.interp && Array.isArray(an.interp.glyphs)) ? an.interp.glyphs : [];
  if (!glyphs.length) return [];
  const runs = [];
  let cur = null;
  for (const g of glyphs) {
    if (!g || g.Tr === 3 || g.Tr === 7 || g._occluded || !g.ub) { cur = null; continue; }
    const deg = angleDegOf(g.trm);
    const angleQ = Math.round(deg / 2) * 2;
    const sizeQ = Math.round(g.hsize || 0);
    const caQ = Math.round((g.ca ?? 1) * 20);
    const rgbK = Array.isArray(g.fillRgb) ? g.fillRgb.join(',') : 'none';
    const key = `${g.fontKey || ''}|${angleQ}|${sizeQ}|${caQ}|${rgbK}`;
    if (!cur || cur.key !== key) {
      cur = {
        key,
        angleQ,
        absDeg: normAngleAbs(deg),
        size: g.hsize || 0,
        sizeQ,
        ca: g.ca ?? 1,
        rgb: g.fillRgb || null,
        glyphs: [],
        text: '',
        nonSpace: 0,
        ub: null,
        allWmLook: true,
      };
      runs.push(cur);
    }
    cur.glyphs.push(g);
    const ch = g.space ? ' ' : (g.uni || '');
    cur.text += ch;
    if (!g.space && ch.trim()) cur.nonSpace++;
    if (!isWatermarkAppearance(g)) cur.allWmLook = false;
    const b = g.ub;
    cur.ub = cur.ub
      ? { x0: Math.min(cur.ub.x0, b.x0), y0: Math.min(cur.ub.y0, b.y0), x1: Math.max(cur.ub.x1, b.x1), y1: Math.max(cur.ub.y1, b.y1) }
      : { ...b };
  }
  return runs.filter((r) => r.nonSpace >= 3 && r.ub && r.allWmLook);
}

function runSignature(r) {
  const norm = r.text.replace(/\s+/g, ' ').trim();
  const px = Math.round(r.ub.x0 / 12) * 12;
  const py = Math.round(r.ub.y0 / 12) * 12;
  return `${norm}|${r.angleQ}|${r.sizeQ}|${px},${py}`;
}

function uprightBodyLines(an) {
  const lines = (an && an.atoms && Array.isArray(an.atoms.textAtoms)) ? an.atoms.textAtoms : [];
  return lines.filter((l) => {
    if (!l || !l.b || !Array.isArray(l.glyphs) || !l.glyphs.length) return false;
    const g0 = l.glyphs[0].g || l.glyphs[0];
    const ca = g0.ca ?? 1;
    if (ca < 0.85) return false;
    return normAngleAbs(angleDegOf(g0.trm)) < 5;
  });
}

export function detectSafeWatermarkGlyphs(an, crossPageSigSet = null) {
  const out = new Set();
  if (!an || !an.interp || an.interp.failed) return out;
  const pw = (an.geo && an.geo.width) || 595;
  const ph = (an.geo && an.geo.height) || 842;
  const runs = collectRunCandidates(an);
  if (!runs.length) return out;
  const body = uprightBodyLines(an);

  for (const r of runs) {
    const rw = r.ub.x1 - r.ub.x0, rh = r.ub.y1 - r.ub.y0;
    const overlapsBodyCount = body.reduce((n, l) => (boxesOverlap(r.ub, l.b) ? n + 1 : n), 0);

    // Gate 2A: diagonal watermark (strictly excludes horizontal 0° body & vertical 90° table headers)
    const isDiagonal = r.absDeg >= 12 && r.absDeg <= 78;
    const diagProof = isDiagonal && (
      rw >= pw * 0.40
      || rh >= ph * 0.40
      || r.ub.x0 < -4 || r.ub.y0 < -4 || r.ub.x1 > pw + 4 || r.ub.y1 > ph + 4
      || hasRepeatedToken(r.text)
      || overlapsBodyCount >= 2
    );

    // Gate 2B: cross-page identical translucent/large watermark stamp
    const crossProof = !!(
      crossPageSigSet && crossPageSigSet.size
      && crossPageSigSet.has(runSignature(r))
      && (r.ca < 0.60 || r.size >= 22 || overlapsBodyCount >= 1)
    );

    if (diagProof || crossProof) {
      for (const g of r.glyphs) out.add(g.idx);
    }
  }
  return out;
}

export function buildCrossPageWatermarkSigSet(session) {
  const out = new Set();
  if (!session || !Array.isArray(session.pages)) return out;
  const pdfPages = session.pages.filter((p) => p && p.srcIndex !== null && p.srcIndex !== undefined);
  if (pdfPages.length < 2) return out;
  const pageCountBySig = new Map();
  for (const p of pdfPages) {
    const an = session.analysis(p.srcIndex);
    if (!an || !an.interp || an.interp.failed) continue;
    const seenOnPage = new Set();
    for (const r of collectRunCandidates(an)) {
      if (r.text.replace(/\s+/g, ' ').trim().length < 4) continue;
      const sig = runSignature(r);
      if (seenOnPage.has(sig)) continue;
      seenOnPage.add(sig);
      pageCountBySig.set(sig, (pageCountBySig.get(sig) || 0) + 1);
    }
  }
  const minPages = Math.max(2, Math.ceil(pdfPages.length * 0.5));
  for (const [sig, count] of pageCountBySig) {
    if (count >= minPages) out.add(sig);
  }
  return out;
}

export function getSafeWatermarkGlyphSet(session, pageIndex, crossPageSigSet = null) {
  if (!session || pageIndex === null || pageIndex === undefined) return new Set();
  const an = typeof session.analysis === 'function' ? session.analysis(pageIndex) : null;
  if (!an) return new Set();
  const sigSet = crossPageSigSet || session._safeWmSigs || null;
  const cacheKey = sigSet && sigSet.size ? sigSet.size : 0;
  if (an._safeWmGlyphs && an._safeWmKey === cacheKey) return an._safeWmGlyphs;
  const res = detectSafeWatermarkGlyphs(an, sigSet);
  an._safeWmGlyphs = res;
  an._safeWmKey = cacheKey;
  return res;
}
