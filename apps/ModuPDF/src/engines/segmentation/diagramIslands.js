// Locked diagram, coordinate grid, math formula, and vector-artwork island extractor.
// Packages vector/image diagrams and mathematical expressions together with their short
// labels/symbols into single non-editable graphic blocks (`_diagram: true`) so they
// never fuse with surrounding prose or shatter during editing.
// Flag semantics (one meaning each, every corridor):
//  `_diagram`       = island: the drawing and its own labels are ONE block (modular grouping).
//  `_diagramLocked` = only ever ON a `_diagram` block: a schema diagram (>=65x65pt, curvy or
//                     diagonal, radial labels) whose label layout carries meaning, so Story mode keeps
//                     it whole as a modular block. Every other island on a Story page follows the
//                     general rule: its art goes to the picture layer, its labels become live text on top.
import { unionBox, boxArea } from '../../core/geometry.js';
import { isStructuralLineStart, lineFontFamily } from './cluster.js';

const PAD = 1.2;
const hGap = (a, b) => Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
const vGap = (a, b) => Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
const hOv = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
const vOv = (a, b) => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const boxIn = (o, i, t = 1) => i.x0 >= o.x0 - t && i.y0 >= o.y0 - t && i.x1 <= o.x1 + t && i.y1 <= o.y1 + t;
const cxOf = (b) => (b.x0 + b.x1) * 0.5;
export const isLockedDiagram = (b) => !!(b && b._diagram && b._diagramLocked);
const cyOf = (b) => (b.y0 + b.y1) * 0.5;
const boxDist = (a, b) => Math.hypot(Math.max(0, hGap(a, b)), Math.max(0, vGap(a, b)));

function hasStackedProseParagraph(lines) {
  const body = (lines || []).filter((l) => l && !l.decor && l.b && (l.size || 10) < 17);
  if (body.length < 2) return false;
  // First coalesce same-baseline text fragments (e.g. "Mashed " + "potatoes") into logical lines
  const sortedRaw = [...body].sort((a, b) => a.b.y0 - b.b.y0 || a.b.x0 - b.b.x0);
  const vLines = [];
  for (const l of sortedRaw) {
    const cy = cyOf(l.b);
    const sz = l.size || 10;
    const same = vLines.find((vl) => Math.abs(vl.cy - cy) <= Math.max(3, 0.45 * Math.max(vl.size, sz)) && hGap(vl.b, l.b) <= Math.max(18, 2 * sz));
    if (same) {
      same.b = unionBox(same.b, l.b);
      same.text = `${same.text} ${(l.text || '').trim()}`.trim();
      same.size = Math.max(same.size, sz);
    } else {
      vLines.push({ b: { ...l.b }, cy, size: sz, text: (l.text || '').trim() });
    }
  }
  if (vLines.length < 2) return false;
  vLines.sort((a, b) => a.b.y0 - b.b.y0 || a.b.x0 - b.b.x0);
  const runs = [];
  for (const l of vLines) {
    let hit = null;
    for (let i = runs.length - 1; i >= 0; i--) {
      const last = runs[i][runs[i].length - 1];
      const maxSz = Math.max(last.size || 10, l.size || 10);
      if (hOv(last.b, l.b) >= 4 && vGap(last.b, l.b) >= -2 && vGap(last.b, l.b) <= Math.max(8, 1.25 * maxSz)) {
        hit = runs[i];
        break;
      }
    }
    if (hit) hit.push(l);
    else runs.push([l]);
  }
  return runs.some((r) => {
    if (r.length < 2) return false;
    const joined = r.map((x) => x.text).join(' ');
    const nsLen = joined.replace(/\s+/g, '').length;
    const words = (joined.match(/[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{2,}/g) || []).length;
    if (r.length >= 3) return nsLen >= 20 && words >= 4;
    return nsLen >= 22 && words >= 5;
  });
}

function isFractionTerm(l) {
  if (!isMathAtomCandidate(l)) return false;
  const s = (l.text || '').trim();
  if (/\b\d{1,2}:\d{2}\b/.test(s) || /\b[ap]\.?m\.?\b/i.test(s)) return false;
  return /[0-9=+−\-×÷√π]|^[a-zA-Z]$/.test(s);
}

const MATH_FONT_RE = /cmmi|cmsy|cmex|msbm|cambriamath|mt ?extra|euclid|stix|latinmodern-math/i;
const MATH_OP_RE = /[=+−\-×÷≤≥≠≈√∑∫π±^]/;
const STRONG_OP_RE = /[=×÷≤≥≠≈√∑∫π∞±∈∪∩⊂⇒⇔]/g;
const MATH_WORD_ALLOW = /^(?:sin|cos|tan|cot|sec|csc|log|ln|lim|ebob|ekok|mod|min|max|birim)$/i;

function isLongProseLine(l) {
  if (!l || l.decor) return false;
  const s = (l.text || '').trim();
  const ns = s.replace(/\s+/g, '');
  if (ns.length >= 22) return true;
  const longWords = (s.match(/[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{3,}/g) || []).length;
  return longWords >= 4;
}

function isShortDiagramLabel(l) {
  if (!l || l.decor) return false;
  const s = (l.text || '').trim();
  if (!s || s.length > 18) return false;
  if (isStructuralLineStart(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length > 3) return false;
  if (words.some((w) => /^[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{8,}$/.test(w))) return false;
  const pureAlphaLong = words.filter((w) => /^[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{4,}$/.test(w) && !MATH_WORD_ALLOW.test(w));
  return pureAlphaLong.length <= 1;
}

function isRadialDiagramLabel(l) {
  if (!l || l.decor || !l.b) return false;
  if ((l.size || 10) >= 17) return false;
  if (l.b.x1 - l.b.x0 > 145) return false;
  const s = (l.text || '').trim();
  if (!s || s.endsWith('?')) return false;
  if (isStructuralLineStart(s) || /^\s*(?:\d{1,2}[.)\-]|\(\d{1,2}\)|[a-eA-E][.)])\s*\S/.test(s)) return false;
  const alphaWords = s.match(/[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]+/g) || [];
  return alphaWords.length <= 3;
}

function isMathAtomCandidate(l) {
  if (!l || l.decor || isLongProseLine(l)) return false;
  const s = (l.text || '').trim();
  if (!s || s.length > 26 || isStructuralLineStart(s)) return false;
  const alphaWords = s.match(/[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{4,}/g) || [];
  if (alphaWords.some((w) => !MATH_WORD_ALLOW.test(w))) return false;
  return true;
}

function countAxisClusters(vals, tol = 3) {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  let cnt = 1, cur = s[0];
  for (let i = 1; i < s.length; i++) {
    if (s[i] - cur > tol) { cnt++; cur = s[i]; }
  }
  return cnt;
}

function analyzePathGeometry(comp) {
  let organicCurves = 0, diagSegs = 0, totalSub = 0;
  const hYs = [], vXs = [];
  for (const g of comp) {
    if (g.kind !== 'path') continue;
    const it = g.item || {};
    totalSub += Math.max(1, it.nSub || 1);
    if (!(it.roundR > 0)) organicCurves += (it.nCurves || 0);
    const w = g.b.x1 - g.b.x0, h = g.b.y1 - g.b.y0;
    if (h <= 3.6 && w >= 14) { hYs.push(cyOf(g.b)); continue; }
    if (w <= 3.6 && h >= 10) { vXs.push(cxOf(g.b)); continue; }
    if (Array.isArray(it.cmds) && it.cmds.length >= 2) {
      let cx = 0, cy = 0, sx = 0, sy = 0;
      for (const c of it.cmds) {
        const p = c.pts || [];
        if (c.op === 'M' && p.length >= 2) { cx = sx = p[0]; cy = sy = p[1]; }
        else if (c.op === 'L' && p.length >= 2) {
          const dx = Math.abs(p[0] - cx), dy = Math.abs(p[1] - cy);
          if (dx > 3 && dy > 3) diagSegs++;
          else if (dy <= 1.2 && dx >= 14) hYs.push((cy + p[1]) * 0.5);
          else if (dx <= 1.2 && dy >= 10) vXs.push((cx + p[0]) * 0.5);
          cx = p[0]; cy = p[1];
        } else if (c.op === 'Z') {
          const dx = Math.abs(sx - cx), dy = Math.abs(sy - cy);
          if (dx > 3 && dy > 3) diagSegs++;
          cx = sx; cy = sy;
        } else if (c.op === 'C' && p.length >= 6) { cx = p[4]; cy = p[5]; }
      }
    }
  }
  return {
    organicCurves, diagSegs, totalSub,
    hGroups: countAxisClusters(hYs),
    vGroups: countAxisClusters(vXs),
  };
}

export function extractDiagramIslands(textAtoms, bodyGfx, allGfx, geo, nid) {
  const empty = { diagramBlocks: [], usedTextSet: new Set(), usedGfxSet: new Set(), dividerGfx: [] };
  if (!geo || (!bodyGfx.length && !textAtoms.length)) return empty;
  const pageArea = Math.max(1, geo.width * geo.height);
  const gfxIdxMap = new Map((allGfx || []).map((g, i) => [g, i]));
  // a short line stacked on another line is part of a paragraph / bubble, never a lone diagram label
  // (a tiny 1-2 char badge inside a picture is never "stacked" onto a wide prose line sitting below it)
  const stacked = (l) => {
    const lw = l.b.x1 - l.b.x0;
    const lShort = (l.text || '').trim().length <= 2;
    return textAtoms.some((o) => {
      if (o === l || o.decor || !o.b) return false;
      if (hOv(o.b, l.b) < 2 || vGap(o.b, l.b) > 0.6 * (l.size || 10)) return false;
      const ow = o.b.x1 - o.b.x0;
      if (lShort && ow > Math.max(80, lw * 8)) return false;
      return true;
    });
  };
  const isLabel = (l) => isShortDiagramLabel(l) && !stacked(l);
  const usedTextSet = new Set();
  const usedGfxSet = new Set();
  const tableGridGfx = new Set();
  const islands = [];
  const vRuleList = bodyGfx
    .filter((g) => g && g.kind === 'path' && (g.fill || g.stroke) && g.b && (g.b.x1 - g.b.x0) <= 3.6 && (g.b.y1 - g.b.y0) >= 12)
    .map((g) => ({ x: cxOf(g.b), y0: g.b.y0, y1: g.b.y1 }));
  const barTouchesVRule = (b) => vRuleList.some((v) => (
    (Math.abs(v.x - b.x0) <= 3 || Math.abs(v.x - b.x1) <= 3) && v.y0 <= b.y1 + 3 && v.y1 >= b.y0 - 3
  ));

  const sameBox2 = (a, b, tol = 2) => Math.abs(a.x0 - b.x0) <= tol && Math.abs(a.y0 - b.y0) <= tol
    && Math.abs(a.x1 - b.x1) <= tol && Math.abs(a.y1 - b.y1) <= tol;
  const isNonWhiteArt = (g) => {
    if (!g || !g.b) return false;
    if (g.kind === 'image' || g.kind === 'shading') return true;
    if (g.stroke) return true;
    if (g.fill && Array.isArray(g.rgb)) return g.rgb[0] < 245 || g.rgb[1] < 245 || g.rgb[2] < 245;
    return false;
  };
  const masksEarlierArtwork = (g) => {
    const seq = g.item && g.item.paintSeq;
    const ga = Math.max(1, g.area || boxArea(g.b));
    let cover = 0;
    for (const o of bodyGfx) {
      if (o === g || !isNonWhiteArt(o)) continue;
      if (seq != null && o.item && o.item.paintSeq != null && o.item.paintSeq >= seq) continue;
      const ix = Math.max(0, Math.min(g.b.x1, o.b.x1) - Math.max(g.b.x0, o.b.x0));
      const iy = Math.max(0, Math.min(g.b.y1, o.b.y1) - Math.max(g.b.y0, o.b.y0));
      if (ix > 0 && iy > 0) {
        cover += ix * iy;
        if (cover >= ga * 0.12) return true;
      }
    }
    return false;
  };

  // Exclude large card backgrounds/frames, invisible hitboxes, and unstroked white eraser patches
  // (never drop an opaque white card that masks earlier colored artwork, and keep fill+stroke pairs atomic).
  const excludedCardGfx = new Set();
  const eligibleGfx = bodyGfx.filter((g) => {
    if (!g || !g.b) return false;
    if ((g.ca ?? 1) <= 0.05 && !g.stroke) return false;
    const it = g.item || {};
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    const isCardBox = !!(it.isRect || it.axisBox || (it.roundR > 0 && (it.nSub || 1) <= 2));
    const isWhitePatch = g.kind === 'path' && g.fill && !g.stroke && Array.isArray(g.rgb)
      && g.rgb[0] >= 248 && g.rgb[1] >= 248 && g.rgb[2] >= 248;
    if (isWhitePatch && isCardBox && g.area >= 2500 && !masksEarlierArtwork(g)) {
      excludedCardGfx.add(g);
      return false;
    }
    if (isCardBox && g.area >= 3500) {
      const innerTxt = textAtoms.filter((l) => !l.decor && boxIn(g.b, l.b, 2));
      if (innerTxt.some(isLongProseLine) || innerTxt.length >= 3) {
        excludedCardGfx.add(g);
        return false;
      }
    }
    if (g.area >= pageArea * 0.35) {
      const proseCnt = textAtoms.filter((l) => isLongProseLine(l) && boxIn(g.b, l.b, 2)).length;
      if (proseCnt >= 2) {
        excludedCardGfx.add(g);
        return false;
      }
    }
    void gw; void gh;
    return true;
  });
  // Atomic fill+stroke pairing: if a card's fill or stroke was excluded as a text card,
  // exclude its co-located border/fill sibling too so a box never splits its fill from its border.
  if (excludedCardGfx.size) {
    const exList = [...excludedCardGfx];
    for (let i = eligibleGfx.length - 1; i >= 0; i--) {
      const g = eligibleGfx[i];
      if (g.kind === 'path' && exList.some((ex) => sameBox2(ex.b, g.b, 2))) {
        excludedCardGfx.add(g);
        eligibleGfx.splice(i, 1);
      }
    }
  }

  // Pass A: Connected graphic components (diagrams, grids, curved vector art, labeled visuals)
  const seenG = new Set();
  for (const seed of eligibleGfx) {
    if (seenG.has(seed)) continue;
    const comp = [seed];
    seenG.add(seed);
    let ub = { ...seed.b };
    const seedGeom = analyzePathGeometry([seed]);
    const seedHasArt = seed.kind === 'image' || seedGeom.organicCurves >= 1 || seedGeom.diagSegs >= 1;
    // fix120: grow by real contact with a member, not with the union box: two
    // QR codes beside a photo frame were joined because the growing bounding
    // box reached them although no object of the island touched them
    // an unstroked paper-white patch is invisible: it may join, never bridge
    const paperPatch = (g) => g.kind === 'path' && g.fill && !g.stroke && Array.isArray(g.rgb) && g.rgb[0] >= 248 && g.rgb[1] >= 248 && g.rgb[2] >= 248;
    for (let qi = 0; qi < comp.length; qi++) {
      const m = comp[qi];
      if (qi > 0 && paperPatch(m)) continue;
      for (const g of eligibleGfx) {
        if (seenG.has(g)) continue;
        if (hGap(m.b, g.b) <= 2.5 && vGap(m.b, g.b) <= 2.5) {
          if (seedHasArt && g.kind === 'path') {
            const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
            const isLongRule = (gh <= 3.6 && gw >= 45) || (gw <= 3.6 && gh >= 36);
            if (isLongRule && (g.b.x1 > ub.x1 + 24 || g.b.x0 < ub.x0 - 24 || g.b.y1 > ub.y1 + 24 || g.b.y0 < ub.y0 - 24)) continue;
          }
          seenG.add(g);
          comp.push(g);
          ub = unionBox(ub, g.b);
        }
      }
    }
    const w = ub.x1 - ub.x0, h = ub.y1 - ub.y0, area = w * h;
    if (w < 20 || h < 20 || area < 550) continue;

    const insideLines = textAtoms.filter((l) => !l.decor && l.b && cxOf(l.b) >= ub.x0 - 2 && cxOf(l.b) <= ub.x1 + 2 && cyOf(l.b) >= ub.y0 - 2 && cyOf(l.b) <= ub.y1 + 2);
    const nonEdgeHeading = insideLines.filter((l) => !((l.size || 10) >= 17 && (l.b.y0 > ub.y1 - 30 || l.b.y1 < ub.y0 + 30)));
    if (nonEdgeHeading.some(isLongProseLine)) continue;
    if (hasStackedProseParagraph(nonEdgeHeading)) continue;
    if (insideLines.filter((l) => isStructuralLineStart(l.text || '')).length >= 2) continue;
    // Never rip out a graphic island whose vertical boundary slices across 2+ text lines
    // (e.g. a poster/signboard illustration overlapping the right half of its own text lines).
    const crossingTextLines = textAtoms.filter((l) => !l.decor && l.b
      && (Math.min(l.b.y1, ub.y1) - Math.max(l.b.y0, ub.y0)) >= 4
      && ((l.b.x0 < ub.x0 - 4 && l.b.x1 > ub.x0 + 6) || (l.b.x0 < ub.x1 - 6 && l.b.x1 > ub.x1 + 4)));
    if (crossingTextLines.length >= 2) continue;

    const geom = analyzePathGeometry(comp);
    const cellWords = insideLines.filter((l) => /[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü0-9]{2,}/.test((l.text || '').trim())).length;
    if (geom.organicCurves === 0 && geom.diagSegs === 0 && geom.hGroups >= 3 && geom.vGroups >= 2 && cellWords >= 2) {
      comp.forEach((g) => tableGridGfx.add(g));
      continue; // Keep structured data tables editable
    }
    // a real text table stays a table even when a decorative dotted border touches it
    if (geom.organicCurves < 8 && geom.hGroups >= 3 && geom.vGroups >= 3 && insideLines.filter((l) => /[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{3,}/.test((l.text || '').trim())).length >= 6) {
      comp.forEach((g) => tableGridGfx.add(g));
      continue;
    }

    const inShort = insideLines.filter(isLabel);
    const hasImg = comp.some((g) => g.kind === 'image' && (g.b.x1 - g.b.x0) >= 36 && (g.b.y1 - g.b.y0) >= 30);
    // A grid of >=2 distinct non-overlapping raster photos with no organic vector art
    // or diagonal diagram lines is a multi-photo card exercise (e.g. a..g / 1..6),
    // never a single non-editable diagram island — let clusterAtoms + badgeTemplate handle it.
    const photoImgs = comp.filter((g) => g.kind === 'image' && (g.b.x1 - g.b.x0) >= 36 && (g.b.y1 - g.b.y0) >= 30);
    if (photoImgs.length >= 2 && geom.organicCurves < 3 && geom.diagSegs === 0) {
      let disjoint = true;
      for (let pi = 0; pi < photoImgs.length && disjoint; pi++) {
        for (let pj = pi + 1; pj < photoImgs.length; pj++) {
          const a = photoImgs[pi].b, b = photoImgs[pj].b;
          const ov = hOv(a, b) * vOv(a, b);
          if (ov > Math.min(boxArea(a), boxArea(b)) * 0.25) { disjoint = false; break; }
        }
      }
      if (disjoint) continue;
    }
    const alphaWordCount = insideLines.filter((l) => /[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]{3,}/.test((l.text || '').trim())).length;

    const isVectorArt = geom.organicCurves >= 3 || geom.diagSegs >= 1;
    const isEmptyGrid = geom.hGroups >= 5 && geom.vGroups >= 5 && alphaWordCount === 0;
    const isComplexSetup = (comp.length >= 5 || geom.totalSub >= 6) && !(geom.hGroups >= 3 && geom.vGroups >= 2);
    const isLabeledImg = hasImg && (inShort.length >= 2 || (comp.length >= 2 && (geom.organicCurves + geom.diagSegs) >= 1));
    // artwork spanning most of the page is the page's illustration, not a
    // diagram: locking it would make one immovable block of the whole page
    const isSchemaDiagram = w >= 65 && h >= 65 && area <= 0.55 * geo.width * geo.height
      && (geom.organicCurves >= 4 || geom.diagSegs >= 3) && (comp.length >= 4 || geom.totalSub >= 4);

    if (!isVectorArt && !isEmptyGrid && !isComplexSetup && !isLabeledImg) continue;
    // Small filled/stroked badge shapes carrying short editable text (e.g. circled "A", "B", "1")
    // belong to editable box blocks, not non-editable diagram graphics.
    if (!hasImg && comp.length <= 2 && w <= 48 && h <= 48 && insideLines.length >= 1 && insideLines.length <= 2
      && insideLines.every((l) => /^[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü0-9.)\-]{1,4}$/.test((l.text || '').trim()))) continue;
    // a shape that carries real text (a speech bubble with its sentence) is not
    // an island: it and its text are grouped together by ink overlap later,
    // exactly like a bubble whose sentence happens to be long
    if (!isSchemaDiagram && area < 0.15 * pageArea && insideLines.some((l) => !isLabel(l) && boxIn(ub, l.b, 2))) continue;
    const absorbInside = isSchemaDiagram ? insideLines.filter(isRadialDiagramLabel) : inShort;
    comp.forEach((g) => usedGfxSet.add(g));
    // Also claim any backing/white-patch or co-located border graphics tightly enclosed inside
    // this diagram (or heavily covered >=75% by it with no prose outside it) so clusterAtoms
    // never spawns a duplicate card block underneath — and keep strokes/masking cards in `comp`.
    const absorbSet = new Set(absorbInside);
    const islMinSeq = comp.reduce((m, c) => (c.item && c.item.paintSeq != null ? Math.min(m, c.item.paintSeq) : m), Infinity);
    for (const g of bodyGfx) {
      if (usedGfxSet.has(g) || tableGridGfx.has(g) || !g || !g.b) continue;
      const gArea = Math.max(1, g.area || boxArea(g.b));
      const tightIn = boxIn(ub, g.b, 3) && gArea <= area * 1.08;
      let coveredBacking = false;
      if (!tightIn && excludedCardGfx.has(g) && gArea <= area * 1.35) {
        const gSeq = g.item && g.item.paintSeq != null ? g.item.paintSeq : -1;
        const inter = hOv(ub, g.b) * vOv(ub, g.b);
        if (inter >= gArea * 0.75 && (islMinSeq === Infinity || gSeq < islMinSeq)) {
          const outsideTxt = textAtoms.some((l) => !l.decor && l.b && boxIn(g.b, l.b, 2) && !boxIn(ub, l.b, 4));
          if (!outsideTxt) coveredBacking = true;
        }
      }
      if (tightIn || coveredBacking) {
        const holdsUnabsorbed = !coveredBacking && gArea < area * 0.25 && textAtoms.some((l) => !l.decor && l.b
          && !usedTextSet.has(l) && !absorbSet.has(l)
          && cxOf(l.b) >= g.b.x0 && cxOf(l.b) <= g.b.x1 && cyOf(l.b) >= g.b.y0 - 1 && cyOf(l.b) <= g.b.y1 + 1);
        if (holdsUnabsorbed) continue;
        usedGfxSet.add(g);
        if (coveredBacking || g.stroke || masksEarlierArtwork(g) || comp.some((m) => sameBox2(m.b, g.b, 2))) {
          comp.push(g);
          if (coveredBacking) ub = unionBox(ub, g.b);
        }
      }
    }
    absorbInside.forEach((l) => usedTextSet.add(l));
    let fullUb = { ...ub };
    for (const l of absorbInside) fullUb = unionBox(fullUb, l.b);
    islands.push({ gfx: [...comp], texts: [...absorbInside], ub: fullUb, coreUb: { ...ub }, lockedDiagram: isSchemaDiagram });
  }

  // Pass B1: Fraction-bar math formulas
  for (const bar of bodyGfx) {
    if (usedGfxSet.has(bar) || tableGridGfx.has(bar) || bar.kind !== 'path' || !bar.b) continue;
    const gw = bar.b.x1 - bar.b.x0, gh = bar.b.y1 - bar.b.y0;
    if (gh > 3.2 || gw < 6 || gw > 180) continue;
    if (barTouchesVRule(bar.b)) continue;
    const num = textAtoms.filter((l) => !usedTextSet.has(l) && isFractionTerm(l) && hOv(l.b, bar.b) >= 2 && bar.b.y0 - l.b.y1 >= -2 && bar.b.y0 - l.b.y1 <= 12);
    const den = textAtoms.filter((l) => !usedTextSet.has(l) && isFractionTerm(l) && hOv(l.b, bar.b) >= 2 && l.b.y0 - bar.b.y1 >= -2 && l.b.y0 - bar.b.y1 <= 14);
    if (!num.length || !den.length) continue;

    const fGfx = [bar], fTxt = [...num, ...den];
    let ub = { ...bar.b };
    for (const l of fTxt) ub = unionBox(ub, l.b);
    usedGfxSet.add(bar);
    fTxt.forEach((l) => usedTextSet.add(l));

    for (let added = true; added;) {
      added = false;
      for (const l of textAtoms) {
        if (usedTextSet.has(l) || !isMathAtomCandidate(l)) continue;
        if (hGap(ub, l.b) <= 14 && vGap(ub, l.b) <= 4) {
          usedTextSet.add(l); fTxt.push(l); ub = unionBox(ub, l.b); added = true;
        }
      }
      for (const g2 of bodyGfx) {
        if (usedGfxSet.has(g2) || tableGridGfx.has(g2) || g2.kind !== 'path') continue;
        if ((g2.b.y1 - g2.b.y0) <= 3.5 && (g2.b.x1 - g2.b.x0) <= 180 && hGap(ub, g2.b) <= 14 && vGap(ub, g2.b) <= 4) {
          usedGfxSet.add(g2); fGfx.push(g2); ub = unionBox(ub, g2.b); added = true;
        }
      }
    }
    islands.push({ gfx: fGfx, texts: fTxt, ub, coreUb: { ...ub } });
  }

  // Pass B2: Standalone superscript/subscript or operator-rich math equations
  const mathCands = textAtoms.filter((l) => !usedTextSet.has(l) && isMathAtomCandidate(l));
  const seenM = new Set();
  for (const seed of mathCands) {
    if (seenM.has(seed)) continue;
    const cl = [seed];
    seenM.add(seed);
    let ub = { ...seed.b };
    for (let added = true; added;) {
      added = false;
      for (const l of mathCands) {
        if (seenM.has(l)) continue;
        if (hGap(ub, l.b) <= 10 && vGap(ub, l.b) <= 6) {
          seenM.add(l); cl.push(l); ub = unionBox(ub, l.b); added = true;
        }
      }
    }
    const fullText = cl.map((l) => (l.text || '').trim()).join(' ');
    const hasMathFont = cl.some((l) => MATH_FONT_RE.test(lineFontFamily(l)));
    const hasStrongOps = (fullText.match(STRONG_OP_RE) || []).length >= 2;
    let hasSupSub = false;
    if (cl.length >= 2 && MATH_OP_RE.test(fullText)) {
      for (let i = 0; i < cl.length && !hasSupSub; i++) {
        for (let j = i + 1; j < cl.length; j++) {
          const dy = Math.abs(cl[i].baseline - cl[j].baseline);
          const mxS = Math.max(cl[i].size || 10, cl[j].size || 10);
          if (dy >= 1.2 && dy <= 0.95 * mxS && hGap(cl[i].b, cl[j].b) <= 5) { hasSupSub = true; break; }
        }
      }
    }
    if (!hasMathFont && !hasStrongOps && !hasSupSub) continue;
    cl.forEach((l) => usedTextSet.add(l));
    islands.push({ gfx: [], texts: cl, ub, coreUb: { ...ub } });
  }

  // Pass C: 2-pass absorption of nearby ticks/arrows and short labels (excluding question-number badges)
  // (whether the badge box itself was already taken must not matter: Pass C
  // used to absorb the badge box first and then no longer saw the badge)
  const isBadgeBoxText = (l, coreUb) => {
    if (boxIn(coreUb, l.b, 1)) return false;
    const sz = l.size || 10;
    return bodyGfx.some((g) => g.kind === 'path' && (g.fill || g.stroke)
      && g.area < 14 * sz * sz && boxIn(g.b, l.b, 2));
  };
  // A small filled shape that carries text (an exercise-number badge, a
  // highlight behind "e.g.") belongs to that text, never to a nearby picture.
  // (text centre inside the shape; a line box carries ascender room, so it may
  // stick out of a tight highlight by a few points)
  const holdsText = (g) => textAtoms.some((l) => !l.decor && l.b && cxOf(l.b) >= g.b.x0 && cxOf(l.b) <= g.b.x1 && cyOf(l.b) >= g.b.y0 - 1 && cyOf(l.b) <= g.b.y1 + 1);

  const isInSeparateBox = (l, coreUb) => {
    if (boxIn(coreUb, l.b, 1)) return false;
    return bodyGfx.some((g) => {
      if (!g || usedGfxSet.has(g) || g.kind !== 'path' || !(g.fill || g.stroke) || !g.b) return false;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if (gw < 24 || gh < 14 || gw * gh < 350 || gw * gh > pageArea * 0.4) return false;
      if (!boxIn(g.b, l.b, 2)) return false;
      if (boxIn(g.b, coreUb, 4)) return false;
      return vGap(g.b, coreUb) >= -2 || hGap(g.b, coreUb) >= -2;
    });
  };

  for (const isl of islands) {
    const isTopBanner = isl.coreUb && isl.coreUb.y0 < geo.height * 0.18 && (isl.coreUb.y1 - isl.coreUb.y0) <= 110;
    const maxPass = isl.lockedDiagram ? 3 : 2;
    const labelReach = isl.lockedDiagram ? 28 : 8;
    for (let pass = 0; pass < maxPass; pass++) {
      for (const g of bodyGfx) {
        if (usedGfxSet.has(g) || tableGridGfx.has(g) || !g.b) continue;
        if (isTopBanner && g.b.y0 > isl.coreUb.y1 + 2) continue;
        const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
        // reach is measured from the artwork itself (coreUb), not from the box
        // that already grew by earlier absorptions: growing reach chained a
        // highlight box and then an exercise badge 30pt away into a photo
        if (gw <= 28 && gh <= 28 && hGap(isl.coreUb, g.b) <= 8 && vGap(isl.coreUb, g.b) <= 8) {
          if (holdsText(g)) continue;
          // Must sit within <= 8pt of an actual member graphic (not empty corner space of an L-shaped union bbox)
          if (!isl.gfx.some((m) => m && m.b && hGap(m.b, g.b) <= 8 && vGap(m.b, g.b) <= 8)) continue;
          // Never steal an inline icon/pill sitting on the same horizontal row as an unabsorbed prose sentence
          const inlineProse = textAtoms.some((l) => !usedTextSet.has(l) && isLongProseLine(l) && l.b
            && vOv(l.b, g.b) >= Math.min(gh, l.b.y1 - l.b.y0) * 0.5 && hGap(l.b, g.b) <= 14);
          if (inlineProse) continue;
          usedGfxSet.add(g); isl.gfx.push(g); isl.ub = unionBox(isl.ub, g.b);
        }
      }
      for (const l of textAtoms) {
        if (usedTextSet.has(l)) continue;
        const okLabel = isl.lockedDiagram
          ? (isRadialDiagramLabel(l) && hGap(isl.coreUb, l.b) <= 75 && vGap(isl.coreUb, l.b) <= 75)
          : (isLabel(l) && (l.b.x1 - l.b.x0) <= 140 && !isStructuralLineStart(l.text || ''));
        if (!okLabel) continue;
        if (isTopBanner && l.b.y0 > isl.coreUb.y1 + 2) continue;
        const dSelf = boxDist(isl.coreUb, l.b);
        if (/^(?:[A-Ea-e][.)]|\d{1,2}[.)])$/.test((l.text || '').trim()) && !boxIn(isl.coreUb, l.b, 1)) continue;
        const closerOther = islands.some((other) => other !== isl && (
          boxDist(other.coreUb, l.b) + 1 < dSelf || (boxDist(other.coreUb, l.b) <= 4 && dSelf > 8)
        ));
        if (closerOther) continue;
        if (hGap(isl.coreUb, l.b) <= labelReach && vGap(isl.coreUb, l.b) <= labelReach && !isBadgeBoxText(l, isl.coreUb) && !isInSeparateBox(l, isl.coreUb)) {
          usedTextSet.add(l); isl.texts.push(l); isl.ub = unionBox(isl.ub, l.b);
        }
      }
    }
  }

  // Merge touching/overlapping islands (<= 2pt graphic core contact)
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < islands.length && !again; i++) {
      for (let j = i + 1; j < islands.length; j++) {
        if (hGap(islands[i].coreUb, islands[j].coreUb) <= 2 && vGap(islands[i].coreUb, islands[j].coreUb) <= 2) {
          islands[i].gfx.push(...islands[j].gfx);
          islands[i].texts.push(...islands[j].texts);
          islands[i].lockedDiagram = islands[i].lockedDiagram || islands[j].lockedDiagram;
          islands[i].coreUb = unionBox(islands[i].coreUb, islands[j].coreUb);
          islands[i].ub = unionBox(islands[i].ub, islands[j].ub);
          islands.splice(j, 1);
          again = true;
          break;
        }
      }
    }
  }

  const diagramBlocks = [];
  const dividerGfx = [];
  for (const isl of islands) {
    const bx0 = Math.max(0, isl.ub.x0 - PAD), by0 = Math.max(0, isl.ub.y0 - PAD);
    const bx1 = Math.min(geo.width, isl.ub.x1 + PAD), by1 = Math.min(geo.height, isl.ub.y1 + PAD);
    const bw = bx1 - bx0, bh = by1 - by0;
    if (bw < 2 || bh < 2) continue;
    const keep = [...new Set(isl.gfx.map((g) => gfxIdxMap.get(g)).filter((idx) => idx != null))].sort((a, b) => a - b);
    const keepG = [...new Set(isl.texts.flatMap((l) => (l.glyphs || []).filter((x) => !x.invisible && !x.clipped).map((x) => x.idx)))];
    diagramBlocks.push({
      id: nid('b'), kind: 'graphic', _diagram: true,
      ...(isl.lockedDiagram && bw * bh <= 0.55 * geo.width * geo.height ? { _diagramLocked: true } : {}),
      x: bx0, y: by0, s: 1, bw, bh, origin: { x: bx0, y: by0 },
      parts: [{
        id: nid('p'), src: { x: bx0, y: by0, w: bw, h: bh },
        dx: 0, dy: 0, dw: bw, dh: bh,
        kind: 'graphic', editable: false, diagram: true,
        keep, keepG,
      }],
    });
    dividerGfx.push({ kind: 'path', fill: true, stroke: false, b: { x0: bx0, y0: by0, x1: bx1, y1: by1 }, area: boxArea({ x0: bx0, y0: by0, x1: bx1, y1: by1 }), _diagramDivider: true });
  }
  return { diagramBlocks, usedTextSet, usedGfxSet, dividerGfx };
}
