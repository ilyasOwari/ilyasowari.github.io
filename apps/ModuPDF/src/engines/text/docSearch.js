// Document-wide Turkish-aware text search across original PDF glyphs, edited text runs,
// OCR blocks, and inserted text boxes, returning exact page-coordinate highlight boxes.
import { srcIndexOf, isForeign } from '../../model/blockState.js';
import { insParas, insPadding, getCachedInsertedLayout } from './insertedLayout.js';
import { origValid } from './origText.js';

export function normSearch(s) {
  return String(s || '').toLocaleLowerCase('tr-TR');
}

function chWeight(ch) {
  if ("ilI1!|.,;:'`’‘".includes(ch)) return 0.42;
  if (" fjrt()-[]{}\"/\\".includes(ch)) return 0.56;
  if ('mwMW@%&'.includes(ch)) return 1.48;
  if (/[A-ZÇĞİÖŞÜ0-9]/.test(ch)) return 1.18;
  return 0.96;
}

/** Matches placementMatrix() in partBuilder.js so scaled/widened/cropped parts map 1:1. */
function partMapper(b, p) {
  const bs = b.s || 1;
  const sc = bs * (p.sc || 1);
  const ox = p.clip ? p.clip.x : (p.src ? p.src.x : 0);
  const oy = p.clip ? p.clip.y : (p.src ? p.src.y : 0);
  const dx = b.x + (p.dx || 0) * bs;
  const dy = b.y + (p.dy || 0) * bs;
  return {
    sc,
    x: (sx) => dx + (sx - ox) * sc,
    y: (sy) => dy + (sy - oy) * sc,
  };
}

function buildIndexedNorm(items, getChar) {
  let norm = '';
  const map = [];
  for (let i = 0; i < items.length; i++) {
    const lc = normSearch(getChar(items[i]));
    for (let k = 0; k < lc.length; k++) {
      norm += lc[k];
      map.push(i);
    }
  }
  return { norm, map };
}

function weightedSpan(str, xStart, totalW) {
  const arr = Array.from(str || '');
  const wts = arr.map(chWeight);
  const tot = Math.max(0.1, wts.reduce((s, v) => s + v, 0));
  const out = [];
  let acc = 0;
  for (let j = 0; j < arr.length; j++) {
    const x0 = xStart + (acc / tot) * totalW;
    acc += wts[j];
    const x1 = xStart + (acc / tot) * totalW;
    out.push({ ch: arr[j], x0, x1 });
  }
  return out;
}

function inAnyHole(cx, cy, holes) {
  return holes.some((e) => cx >= e.x + 0.5 && cx <= e.x + e.w - 0.5 && cy >= e.y + 0.5 && cy <= e.y + e.h - 0.5);
}

function spanBoxInOrigLine(ln, c0, c1) {
  const arr = Array.from(ln.text || '');
  let x0 = Infinity, x1 = -Infinity;
  for (const [wa, wb, wx0, wx1] of ln.words || []) {
    const oa = Math.max(wa, c0), ob = Math.min(wb, c1 + 1);
    if (ob <= oa) continue;
    const wCols = weightedSpan(arr.slice(wa, wb).join(''), wx0, Math.max(1, wx1 - wx0));
    const sx0 = wCols[oa - wa] ? wCols[oa - wa].x0 : wx0;
    const sx1 = wCols[ob - 1 - wa] ? wCols[ob - 1 - wa].x1 : wx1;
    if (sx0 < x0) x0 = sx0;
    if (sx1 > x1) x1 = sx1;
  }
  if (!Number.isFinite(x0) || !Number.isFinite(x1) || x1 <= x0) return null;
  return { x0, y0: ln.y0, x1, y1: ln.y1 };
}

function origLinesBoxForMatch(origLines, paras, pi, i0, i1) {
  if (!Array.isArray(origLines) || !origLines.length) return null;
  if (origLines.length === paras.length) {
    return spanBoxInOrigLine(origLines[pi], i0, i1);
  }
  if (paras.length === 1 && pi === 0) {
    let off = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let li = 0; li < origLines.length; li++) {
      if (li > 0) off += 1; // joinStyledLines joins with a single space
      const len = Array.from(origLines[li].text || '').length;
      const a = Math.max(0, i0 - off), b = Math.min(len - 1, i1 - off);
      if (b >= a) {
        const bx = spanBoxInOrigLine(origLines[li], a, b);
        if (bx) {
          if (bx.x0 < x0) x0 = bx.x0;
          if (bx.y0 < y0) y0 = bx.y0;
          if (bx.x1 > x1) x1 = bx.x1;
          if (bx.y1 > y1) y1 = bx.y1;
        }
      }
      off += len;
    }
    if (Number.isFinite(x0) && x1 > x0) return { x0, y0, x1, y1 };
  }
  return null;
}

function laidBoxForMatch(laid, pi, i0, i1) {
  if (!laid || !laid.L || !laid.F || !Array.isArray(laid.L.lines)) return null;
  const { ox, oy } = laid.F;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ln of laid.L.lines) {
    if (ln.pi !== pi) continue;
    for (const r of ln.runs || []) {
      if (!r || r.ci0 == null || r.ci1 == null) continue;
      const oa = Math.max(r.ci0, i0), ob = Math.min(r.ci1, i1 + 1);
      if (ob <= oa) continue;
      const cols = weightedSpan(r.text, ox + r.x, Math.max(1, r.w));
      const sx0 = cols[oa - r.ci0] ? cols[oa - r.ci0].x0 : (ox + r.x);
      const sx1 = cols[ob - 1 - r.ci0] ? cols[ob - 1 - r.ci0].x1 : (ox + r.x + r.w);
      const sz = r.size || 11;
      const sy0 = oy + ln.baseline - sz * 0.88;
      const sy1 = sy0 + sz * 1.15;
      if (sx0 < x0) x0 = sx0;
      if (sy0 < y0) y0 = sy0;
      if (sx1 > x1) x1 = sx1;
      if (sy1 > y1) y1 = sy1;
    }
  }
  return Number.isFinite(x0) && x1 > x0 ? { x0, y0, x1, y1 } : null;
}

function pushInsertedMatches(out, page, pageIdx, blockId, rect, ins, q, { kind = 'inserted', partId = null, scale = 1 } = {}) {
  const paras = insParas(ins);
  if (!paras.length) return;
  const bs = scale > 0 ? scale : 1;
  const sz = (ins.size || 11) * bs;
  const pad = insPadding(ins) * bs;
  const stepY = (ins.lineStep ? Math.max((ins.size || 11) * 0.9, ins.lineStep) : ((ins.size || 11) * 1.25)) * bs;
  const hasOrig = origValid(ins);
  const origLines = hasOrig && ins.orig && Array.isArray(ins.orig.lines) && ins.orig.lines.length ? ins.orig.lines : null;
  const origBbox = hasOrig && ins.orig && Array.isArray(ins.orig.bbox) ? ins.orig.bbox : null;
  const laid = !origLines ? getCachedInsertedLayout(ins) : null;
  const fb = ins.fixedBox || null;
  const oval = ins.box && (ins.box.fc || ins.box.bc) && ins.box.shape === 'oval';
  const totalLines = Math.max(1, paras.length);
  const contentTop = fb && Number.isFinite(fb.oy)
    ? rect.y + fb.oy * bs
    : (oval ? rect.y + Math.max(pad, (rect.h - totalLines * stepY) * 0.5) : rect.y + pad);

  for (let pi = 0; pi < paras.length; pi++) {
    const txt = paras[pi].text || '';
    if (!txt) continue;
    const arr = Array.from(txt);
    const { norm, map } = buildIndexedNorm(arr, (c) => c);
    let from = 0;
    while (from <= norm.length - q.length) {
      const idx = norm.indexOf(q, from);
      if (idx < 0) break;
      const i0 = map[idx], i1 = map[idx + q.length - 1];
      let exact = origLines ? origLinesBoxForMatch(origLines, paras, pi, i0, i1) : null;
      if (!exact && laid) exact = laidBoxForMatch(laid, pi, i0, i1);
      if (exact) {
        const x0 = rect.x + exact.x0 * bs;
        const y0 = rect.y + exact.y0 * bs;
        const x1 = rect.x + exact.x1 * bs;
        const y1 = rect.y + exact.y1 * bs;
        out.push({
          pageId: page.id, pageIdx, blockId, kind, partId, paraIdx: pi,
          normIdx: idx, matchLen: q.length,
          x: x0, y: y0, w: Math.max(6, x1 - x0), h: Math.max(8, y1 - y0),
        });
      } else {
        const wts = arr.map(chWeight);
        const availW = fb && fb.bodyW > 0 ? Math.max(8, fb.bodyW * bs - 2 * pad) : Math.max(8, rect.w - 2 * pad);
        const estLineW = (origBbox && paras.length === 1)
          ? Math.max(8, (origBbox[2] - origBbox[0]) * bs)
          : Math.min(availW, Math.max(8, wts.reduce((s, v) => s + v, 0) * sz * 0.56));
        const lineLeft = (origBbox && paras.length === 1)
          ? rect.x + origBbox[0] * bs
          : (fb && Number.isFinite(fb.ox)
            ? rect.x + fb.ox * bs
            : (ins.align === 'center' ? rect.x + Math.max(pad, (rect.w - estLineW) * 0.5) : rect.x + pad));
        const cols = weightedSpan(txt, lineLeft, estLineW);
        const x0 = Math.max(rect.x, cols[i0].x0);
        const x1 = Math.min(rect.x + rect.w, cols[i1].x1);
        const y = (origBbox && paras.length === 1)
          ? rect.y + origBbox[1] * bs
          : Math.min(rect.y + Math.max(0, rect.h - sz * 1.2), contentTop + pi * stepY);
        const hBox = (origBbox && paras.length === 1)
          ? Math.max(8, (origBbox[3] - origBbox[1]) * bs)
          : Math.max(8, Math.min(rect.h, sz * 1.22));
        out.push({
          pageId: page.id, pageIdx, blockId, kind, partId, paraIdx: pi,
          normIdx: idx, matchLen: q.length,
          x: x0, y, w: Math.max(6, x1 - x0), h: hBox,
        });
      }
      from = idx + Math.max(1, q.length);
    }
  }
}

function pushEditedRunMatches(out, page, pageIdx, blockId, part, b, q) {
  const runs = part.edit && part.edit.runs;
  if (!Array.isArray(runs) || !runs.length || !part.src) return;
  const mp = partMapper(b, part);
  const clip = part.clip || null;

  const lines = [];
  for (const r of runs) {
    if (!r || !r.text) continue;
    const hit = lines.find((ln) => Math.abs(ln.y - r.y) <= 2.5);
    if (hit) hit.runs.push(r);
    else lines.push({ y: r.y, runs: [r] });
  }
  for (const ln of lines) {
    ln.runs.sort((a, b2) => a.x - b2.x);
    const chars = [];
    for (let ri = 0; ri < ln.runs.length; ri++) {
      const r = ln.runs[ri];
      const sz = (r.m && (Math.hypot(r.m[2], r.m[3]) || Math.abs(r.m[3]))) || r.size || 11;
      if (ri > 0) {
        const prev = ln.runs[ri - 1];
        if (r.x - (prev.x + (prev.w || 0)) > sz * 0.16 && !/\s$/.test(prev.text || '') && !/^\s/.test(r.text || '')) {
          chars.push({ ch: ' ', x0: prev.x + (prev.w || 0), x1: r.x, y: r.y, sz });
        }
      }
      const arr = Array.from(r.text || '');
      const rw = Math.max(1, r.w || (arr.length * sz * 0.48));
      for (const chObj of weightedSpan(r.text, r.x, rw)) {
        chars.push({ ch: chObj.ch, x0: chObj.x0, x1: chObj.x1, y: r.y, sz });
      }
    }
    const { norm, map } = buildIndexedNorm(chars, (c) => c.ch);
    let from = 0;
    while (from <= norm.length - q.length) {
      const idx = norm.indexOf(q, from);
      if (idx < 0) break;
      const c0 = chars[map[idx]], c1 = chars[map[idx + q.length - 1]];
      const sz = Math.max(c0.sz || 11, c1.sz || 11);
      const sx0 = Math.min(c0.x0, c1.x0), sx1 = Math.max(c0.x1, c1.x1);
      const sy0 = ln.y - sz * 0.88, sy1 = sy0 + sz * 1.15;
      if (clip && (sx1 < clip.x + 0.5 || sx0 > clip.x + clip.w - 0.5 || sy1 < clip.y + 0.5 || sy0 > clip.y + clip.h - 0.5)) {
        from = idx + Math.max(1, q.length);
        continue;
      }
      out.push({
        pageId: page.id, pageIdx, blockId, kind: 'part', partId: part.id,
        x: mp.x(sx0), y: mp.y(sy0),
        w: Math.max(6, (sx1 - sx0) * mp.sc), h: Math.max(8, sz * 1.15 * mp.sc),
      });
      from = idx + Math.max(1, q.length);
    }
  }
}

function pushAtomMatches(out, page, pageIdx, blockId, atoms, q, mapper = null, filterFn = null, partId = null) {
  for (const l of atoms || []) {
    if (!l || l.decor || !Array.isArray(l.glyphs) || !l.glyphs.length) continue;
    const gs = filterFn ? l.glyphs.filter(filterFn) : l.glyphs.filter((g) => g && !g.clippedAway);
    if (!gs.some((g) => !g.space && g.b)) continue;
    const { norm, map } = buildIndexedNorm(gs, (g) => (g.space ? ' ' : (g.uni || ' ')));
    let from = 0;
    while (from <= norm.length - q.length) {
      const idx = norm.indexOf(q, from);
      if (idx < 0) break;
      const span = gs.slice(map[idx], map[idx + q.length - 1] + 1).filter((g) => g && g.b && !g.clippedAway && !g.space);
      if (span.length) {
        const x0 = Math.min(...span.map((g) => g.b.x0));
        const y0 = Math.min(...span.map((g) => g.b.y0));
        const x1 = Math.max(...span.map((g) => g.b.x1));
        const y1 = Math.max(...span.map((g) => g.b.y1));
        const box = mapper ? mapper({ x0, y0, x1, y1 }) : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        if (box.w > 0.5 && box.h > 0.5) out.push({ pageId: page.id, pageIdx, blockId, kind: 'part', partId, ...box });
      }
      from = idx + Math.max(1, q.length);
    }
  }
}

function dedupHits(hits) {
  const out = [];
  for (const ht of hits) {
    const dup = out.some((o) => o.pageId === ht.pageId && Math.abs(o.x - ht.x) < 4 && Math.abs(o.y - ht.y) < 4 && Math.abs(o.w - ht.w) < 6);
    if (!dup) out.push(ht);
  }
  return out;
}

export function searchDocumentText(session, query) {
  const q = normSearch(query).trim();
  if (!session || !Array.isArray(session.pages) || !q) return [];
  const hits = [];

  for (let pageIdx = 0; pageIdx < session.pages.length; pageIdx++) {
    const page = session.pages[pageIdx];
    const pageHits = [];
    const pageHoles = [...(page.erase || []), ...(page.deleted || [])];

    if (!page.blocks) {
      if (page.srcIndex !== null && page.srcIndex !== undefined && typeof session.analysis === 'function') {
        const an = session.analysis(page.srcIndex);
        pushAtomMatches(pageHits, page, pageIdx, null, an?.seg?.textAtoms, q, null, (g) => {
          if (!g || g.clippedAway || !g.b) return false;
          const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
          return !inAnyHole(cx, cy, pageHoles);
        });
      }
    } else {
      for (const b of page.blocks) {
        if (!b || b._cleanBg || b.watermark) continue;
        const bs = b.s || 1;
        if (b.inserted) {
          if (b.inserted.type === 'text') {
            pushInsertedMatches(pageHits, page, pageIdx, b.id, { x: b.x, y: b.y, w: b.bw * bs, h: b.bh * bs }, b.inserted, q, { kind: 'inserted', scale: bs });
          }
          continue;
        }
        const si = srcIndexOf(page, b);
        const an = (si !== null && si !== undefined && typeof session.analysis === 'function') ? session.analysis(si) : null;
        const foreign = isForeign(b);
        for (const p of b.parts || []) {
          if (p.decor) continue;
          if (p.kind === 'instext' && p.inserted) {
            const mp = partMapper(b, p);
            pushInsertedMatches(pageHits, page, pageIdx, b.id, { x: mp.x(0), y: mp.y(0), w: p.dw * mp.sc, h: p.dh * mp.sc }, p.inserted, q, { kind: 'instext', partId: p.id, scale: mp.sc });
            continue;
          }
          const hasRuns = !!(p.edit && Array.isArray(p.edit.runs) && p.edit.runs.length);
          if (hasRuns) pushEditedRunMatches(pageHits, page, pageIdx, b.id, p, b, q);
          if (p.src && an && an.seg && p.editable !== false && p.obj !== 'deco' && p.obj !== 'bg' && p.obj !== 'photo') {
            const mp = partMapper(b, p);
            const keepSet = p.keepG && p.keepG.length ? new Set(p.keepG) : null;
            const rmSet = new Set([...((p.removedG) || []), ...((p.edit && p.edit.removeGlyphs) || [])]);
            const erases = p.erase || [];
            const clip = p.clip || null;
            const inPart = (g) => {
              if (!g || !g.b || g.clippedAway || rmSet.has(g.idx)) return false;
              if (keepSet && !keepSet.has(g.idx)) return false;
              const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
              if (!keepSet && (cx < p.src.x - 0.5 || cx > p.src.x + p.src.w + 0.5 || cy < p.src.y - 0.5 || cy > p.src.y + p.src.h + 0.5)) return false;
              if (clip && (cx < clip.x || cx > clip.x + clip.w || cy < clip.y || cy > clip.y + clip.h)) return false;
              if (erases.some((e) => cx >= e.x && cx <= e.x + e.w && cy >= e.y && cy <= e.y + e.h)) return false;
              if (!foreign && page.erase && page.erase.some((e) => !e.baked && cx >= e.x + 0.5 && cx <= e.x + e.w - 0.5 && cy >= e.y + 0.5 && cy <= e.y + e.h - 0.5)) return false;
              return true;
            };
            pushAtomMatches(pageHits, page, pageIdx, b.id, an.seg.textAtoms, q, ({ x0, y0, x1, y1 }) => ({
              x: mp.x(x0),
              y: mp.y(y0),
              w: Math.max(6, (x1 - x0) * mp.sc),
              h: Math.max(8, (y1 - y0) * mp.sc),
            }), inPart, p.id);
          }
        }
      }
    }

    const clean = dedupHits(pageHits);
    clean.sort((a, b) => (Math.round(a.y / 6) - Math.round(b.y / 6)) || (a.x - b.x));
    const occByTarget = new Map();
    for (const ht of clean) {
      const key = `${ht.blockId || ''}|${ht.partId || ''}`;
      const cur = occByTarget.get(key) || 0;
      ht.partOcc = cur;
      occByTarget.set(key, cur + 1);
    }
    hits.push(...clean);
  }
  return hits;
}
