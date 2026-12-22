// Shared glyph/run purging helpers used when erasing, covering, cropping, or splitting block parts.
export function purgeRunText(r, sBox) {
  const h = Math.max(4, r.m ? Math.hypot(r.m[2], r.m[3]) : (r.size || 12));
  const x0 = r.x, w = Math.max(1, r.w || 1), x1 = x0 + w;
  const y0 = r.y - 0.85 * h, y1 = r.y + 0.25 * h;
  const iy = Math.max(0, Math.min(y1, sBox.y1) - Math.max(y0, sBox.y0));
  const ix = Math.max(0, Math.min(x1, sBox.x1) - Math.max(x0, sBox.x0));
  if (iy < h * 0.35 || ix <= 0.5) return [r];
  if (sBox.x0 <= x0 + 1 && sBox.x1 >= x1 - 1) return [];
  const t = r.text || '';
  const n = t.length;
  if (!n || (ix / w) >= 0.85) return [];
  const i0 = Math.max(0, Math.floor(((sBox.x0 - x0) / w) * n));
  const i1 = Math.min(n, Math.ceil(((sBox.x1 - x0) / w) * n));
  const out = [];
  if (i0 > 0) out.push({ ...r, w: w * (i0 / n), text: t.slice(0, i0), codes: r.codes ? r.codes.slice(0, i0) : [] });
  if (i1 < n) out.push({ ...r, x: x0 + w * (i1 / n), w: w * ((n - i1) / n), text: t.slice(i1), codes: r.codes ? r.codes.slice(i1) : [] });
  return out;
}

function keepRunInside(r, kBox, bounds, { wordThreshold = null, rawBox = null, excludeRawBox = null } = {}) {
  const h = Math.max(4, r.m ? Math.hypot(r.m[2], r.m[3]) : (r.size || 12));
  const x0 = r.x, w = Math.max(1, r.w || 1), x1 = x0 + w;
  const y0 = r.y - 0.85 * h, y1 = r.y + 0.25 * h;
  const t = r.text || '';
  const n = t.length;
  if (!n) return [];
  if (wordThreshold != null) {
    const refBox = rawBox || kBox;
    const tokens = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(t)) !== null) {
      const i0 = m.index, i1 = i0 + m[0].length;
      const wx0 = x0 + w * (i0 / n), wx1 = x0 + w * (i1 / n);
      const wArea = Math.max(1e-4, (wx1 - wx0) * (y1 - y0));
      const fracOf = (bx) => {
        const ix = Math.max(0, Math.min(wx1, bx.x1) - Math.max(wx0, bx.x0));
        const iy = Math.max(0, Math.min(y1, bx.y1) - Math.max(y0, bx.y0));
        return (ix * iy) / wArea;
      };
      let keep;
      if (excludeRawBox) {
        keep = fracOf(excludeRawBox) < wordThreshold && fracOf(kBox) > 0.05;
      } else {
        keep = fracOf(refBox) >= wordThreshold;
      }
      tokens.push({ i0, i1, keep });
    }
    const kept = tokens.filter((tk) => tk.keep);
    if (!kept.length) return [];
    if (kept.length === tokens.length) return [r];
    return kept.map((tk) => ({
      ...r,
      x: x0 + w * (tk.i0 / n),
      w: Math.max(0.5, w * ((tk.i1 - tk.i0) / n)),
      text: t.slice(tk.i0, tk.i1),
      codes: r.codes ? r.codes.slice(tk.i0, tk.i1) : [],
    }));
  }
  const cy = r.y - 0.3 * h;
  const bx1 = bounds.x + bounds.w, by1 = bounds.y + bounds.h;
  const inY = cy >= kBox.y0 && (kBox.y1 >= by1 - 0.2 ? cy <= kBox.y1 + 2 : cy < kBox.y1);
  if (!inY) return [];
  if (kBox.x1 <= x0 + 0.2 || kBox.x0 >= x1 - 0.2) return [];
  const fullLeft = kBox.x0 <= bounds.x + 0.2 || kBox.x0 <= x0 + 0.2;
  const fullRight = kBox.x1 >= bx1 - 0.2 || kBox.x1 >= x1 - 0.2;
  const i0 = fullLeft ? 0 : Math.max(0, Math.min(n, Math.round(((kBox.x0 - x0) / w) * n)));
  const i1 = fullRight ? n : Math.max(0, Math.min(n, Math.round(((kBox.x1 - x0) / w) * n)));
  if (i1 <= i0) return [];
  if (i0 === 0 && i1 === n) return [r];
  return [{
    ...r,
    x: x0 + w * (i0 / n),
    w: Math.max(0.5, w * ((i1 - i0) / n)),
    text: t.slice(i0, i1),
    codes: r.codes ? r.codes.slice(i0, i1) : [],
  }];
}

function rebuildClusterState(an, p, c, rmIds) {
  if (rmIds.length) c.removeGlyphs = [...new Set([...(c.removeGlyphs || []), ...rmIds])];
  const rmSet = new Set([...(p.removedG || []), ...(c.removeGlyphs || [])]);
  const keptLines = an && p.src ? an.seg.textAtoms.filter((l) => l.glyphs.some((g) => {
    if (rmSet.has(g.idx)) return false;
    const cx = (g.b.x0 + g.b.x1) / 2, cy = (g.b.y0 + g.b.y1) / 2;
    return cx >= p.src.x && cx <= p.src.x + p.src.w && cy >= p.src.y && cy <= p.src.y + p.src.h;
  })) : [];
  const rows = [];
  for (const l of keptLines) {
    const tx = l.glyphs.filter((g) => !rmSet.has(g.idx)).map((g) => g.uni).join('').trim();
    if (tx) rows.push({ y: l.baseline, x: l.left, text: tx });
  }
  for (const r of (c.runs || [])) {
    const row = rows.find((q) => Math.abs(q.y - r.y) < 3);
    if (row && !row.fromRun) { /* skip duplicate */ }
    else if (row) row.text += r.text;
    else rows.push({ y: r.y, x: r.x, text: r.text, fromRun: true });
  }
  rows.sort((a, b) => a.y - b.y || a.x - b.x);
  const byLine = [];
  for (const rw of rows) {
    const prev = byLine[byLine.length - 1];
    if (prev && Math.abs(prev.y - rw.y) < 3 && rw.fromRun && prev.fromRun) prev.text += rw.text;
    else byLine.push({ ...rw });
  }
  c.paras = byLine.length ? byLine.map((rw) => ({ text: rw.text.trim(), marker: false })) : [{ text: '', marker: false }];
  c.charSrc = [];
  delete c.lineEndAt;
}

export function purgePartText(an, p, sRect) {
  const sBox = { x0: sRect.x, y0: sRect.y, x1: sRect.x + sRect.w, y1: sRect.y + sRect.h };
  const hitBox = (b) => {
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    if (cx >= sBox.x0 && cx <= sBox.x1 && cy >= sBox.y0 && cy <= sBox.y1) return true;
    const ix = Math.max(0, Math.min(b.x1, sBox.x1) - Math.max(b.x0, sBox.x0));
    const iy = Math.max(0, Math.min(b.y1, sBox.y1) - Math.max(b.y0, sBox.y0));
    return (ix * iy) / Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0)) >= 0.4;
  };
  const rmIds = [];
  if (an && p.src) {
    for (const g of an.seg.glyphs) {
      const cx = (g.b.x0 + g.b.x1) / 2, cy = (g.b.y0 + g.b.y1) / 2;
      if (cx >= p.src.x - 2 && cx <= p.src.x + p.src.w + 2 && cy >= p.src.y - 2 && cy <= p.src.y + p.src.h + 2 && hitBox(g.b)) rmIds.push(g.idx);
    }
  }
  if (rmIds.length) p.removedG = [...new Set([...(p.removedG || []), ...rmIds])];
  const rmSet = new Set(p.removedG || []);
  if (p.keepG && rmSet.size) p.keepG = p.keepG.filter((id) => !rmSet.has(id));
  if (p.edit) {
    if (rmIds.length) p.edit.removeGlyphs = [...new Set([...(p.edit.removeGlyphs || []), ...rmIds])];
    const origRuns = p.edit.runs || [];
    const newRuns = origRuns.flatMap((r) => purgeRunText(r, sBox));
    const runsChanged = newRuns.length !== origRuns.length || newRuns.some((r, k) => r.text !== origRuns[k]?.text);
    p.edit.runs = newRuns;
    const scrubCluster = (c) => {
      const cr0 = c.runs || [];
      const cr1 = cr0.flatMap((r) => purgeRunText(r, sBox));
      const ch = cr1.length !== cr0.length || cr1.some((r, k) => r.text !== cr0[k]?.text);
      c.runs = cr1;
      if (ch || rmIds.length) rebuildClusterState(an, p, c, rmIds);
    };
    if (Array.isArray(p.edit.clusters)) p.edit.clusters.forEach(scrubCluster);
    else if (runsChanged || rmIds.length) scrubCluster(p.edit);
  }
}

// Keep ONLY text inside keepRect using exact half-open [k0, k1) intervals so
// adjacent split pieces never drop or duplicate glyphs/characters on cut lines.
// Optional `glyphOwnership` ({ keepSet, dropSet }) overrides geometric glyph checks
// for whole-word ownership on staggered/indented box splits.
export function purgePartOutside(an, p, bounds, keepRect, opts = null) {
  const bx0 = bounds.x, by0 = bounds.y, bx1 = bounds.x + bounds.w, by1 = bounds.y + bounds.h;
  const kBox = { x0: keepRect.x, y0: keepRect.y, x1: keepRect.x + keepRect.w, y1: keepRect.y + keepRect.h };
  const incX = kBox.x1 >= bx1 - 0.2, incY = kBox.y1 >= by1 - 0.2;
  const leX = kBox.x0 <= bx0 + 0.2, leY = kBox.y0 <= by0 + 0.2;
  const inKeep = (cx, cy) => {
    const okX = (leX ? cx >= kBox.x0 - 2 : cx >= kBox.x0) && (incX ? cx <= kBox.x1 + 2 : cx < kBox.x1);
    const okY = (leY ? cy >= kBox.y0 - 2 : cy >= kBox.y0) && (incY ? cy <= kBox.y1 + 2 : cy < kBox.y1);
    return okX && okY;
  };
  const forceKeep = opts && opts.keepSet instanceof Set ? opts.keepSet : null;
  const forceDrop = opts && opts.dropSet instanceof Set ? opts.dropSet : null;
  const rmIds = [];
  if (an && p.src) {
    for (const g of an.seg.glyphs) {
      if (forceKeep && forceKeep.has(g.idx)) continue;
      if (forceDrop && forceDrop.has(g.idx)) { rmIds.push(g.idx); continue; }
      const cx = (g.b.x0 + g.b.x1) / 2, cy = (g.b.y0 + g.b.y1) / 2;
      if (cx >= p.src.x - 2 && cx <= p.src.x + p.src.w + 2 && cy >= p.src.y - 2 && cy <= p.src.y + p.src.h + 2) {
        if (!inKeep(cx, cy)) rmIds.push(g.idx);
      }
    }
  }
  if (rmIds.length) p.removedG = [...new Set([...(p.removedG || []), ...rmIds])];
  const rmSet = new Set(p.removedG || []);
  if (p.keepG && rmSet.size) p.keepG = p.keepG.filter((id) => !rmSet.has(id));
  if (p.edit) {
    if (rmIds.length) p.edit.removeGlyphs = [...new Set([...(p.edit.removeGlyphs || []), ...rmIds])];
    const runOpts = opts && opts.wordThreshold != null
      ? { wordThreshold: opts.wordThreshold, rawBox: opts.rawBox || null, excludeRawBox: opts.excludeRawBox || null }
      : {};
    const origRuns = p.edit.runs || [];
    const newRuns = origRuns.flatMap((r) => keepRunInside(r, kBox, bounds, runOpts));
    const runsChanged = newRuns.length !== origRuns.length || newRuns.some((r, k) => r.text !== origRuns[k]?.text);
    p.edit.runs = newRuns;
    const scrubCluster = (c) => {
      const cr0 = c.runs || [];
      const cr1 = cr0.flatMap((r) => keepRunInside(r, kBox, bounds, runOpts));
      const ch = cr1.length !== cr0.length || cr1.some((r, k) => r.text !== cr0[k]?.text);
      c.runs = cr1;
      if (ch || rmIds.length) rebuildClusterState(an, p, c, rmIds);
    };
    if (Array.isArray(p.edit.clusters)) p.edit.clusters.forEach(scrubCluster);
    else if (runsChanged || rmIds.length) scrubCluster(p.edit);
  }
}
