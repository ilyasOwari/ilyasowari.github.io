// Live workspace smart snap guides (edges & centers of other blocks + page center).
import { blockRect } from '../../model/blockOps.js';

function unionRect(rects) {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x0, y0, x1, y1, cx: (x0 + x1) * 0.5, cy: (y0 + y1) * 0.5 };
}

// A neighbour that touches, overlaps or nests with the moving/resized block
// (closer than CLOSE_PT) is not a snap target: snapping to it glued the two
// together "like twins" (the edge jumped onto the neighbour's edge every time).
const CLOSE_PT = 6;
const nearRect = (a, r) => Math.max(0, a.x - (r.x + r.w), r.x - (a.x + a.w)) < CLOSE_PT && Math.max(0, a.y - (r.y + r.h), r.y - (a.y + a.h)) < CLOSE_PT;
function collectTargets(page, movingSet) {
  const xs = [{ pos: page.w * 0.5, center: true, y0: 0, y1: page.h }];
  const ys = [{ pos: page.h * 0.5, center: true, x0: 0, x1: page.w }];
  const own = (page.blocks || []).filter((b) => movingSet.has(b.id)).map(blockRect);
  for (const b of page.blocks || []) {
    if (movingSet.has(b.id) || b._cleanBg || b._ghostBg) continue;
    const r = blockRect(b);
    if (own.some((a) => nearRect(a, r))) continue;
    xs.push(
      { pos: r.x, y0: r.y, y1: r.y + r.h },
      { pos: r.x + r.w * 0.5, y0: r.y, y1: r.y + r.h },
      { pos: r.x + r.w, y0: r.y, y1: r.y + r.h },
    );
    ys.push(
      { pos: r.y, x0: r.x, x1: r.x + r.w },
      { pos: r.y + r.h * 0.5, x0: r.x, x1: r.x + r.w },
      { pos: r.y + r.h, x0: r.x, x1: r.x + r.w },
    );
  }
  return { xs, ys };
}

function bestAxisSnap(probes, targets, thresholdPt) {
  let best = null;
  for (const p of probes) {
    for (const t of targets) {
      const d = t.pos - p.pos;
      const ad = Math.abs(d);
      if (ad > thresholdPt) continue;
      if (!best || ad < best.ad - 0.05 || (Math.abs(ad - best.ad) <= 0.05 && t.center && !best.center)) {
        best = { ad, delta: d, line: t.pos, center: !!t.center, ref: t };
      }
    }
  }
  if (!best) return null;
  const matches = targets.filter((t) => Math.abs(t.pos - best.line) <= 0.2);
  return { delta: best.delta, line: best.line, center: best.center, matches };
}

/**
 * Compute snapped drag deltas (dx, dy) in page pt for `movingIds`.
 */
export function computeWorkspaceSnap(page, movingIds, rawDx, rawDy, { thresholdPt = 4.5, disableSnap = false } = {}) {
  if (!page || disableSnap) return { dx: rawDx, dy: rawDy, gx: null, gy: null, baseBox: null };
  const movingSet = new Set(movingIds);
  const moving = (page.blocks || []).filter((b) => movingSet.has(b.id));
  if (!moving.length) return { dx: rawDx, dy: rawDy, gx: null, gy: null, baseBox: null };

  const baseBox = unionRect(moving.map(blockRect));
  const cand = {
    x0: baseBox.x0 + rawDx, y0: baseBox.y0 + rawDy,
    x1: baseBox.x1 + rawDx, y1: baseBox.y1 + rawDy,
    cx: baseBox.cx + rawDx, cy: baseBox.cy + rawDy,
  };
  const { xs, ys } = collectTargets(page, movingSet);
  const gx = bestAxisSnap(
    [{ pos: cand.x0 }, { pos: cand.cx }, { pos: cand.x1 }],
    xs, thresholdPt,
  );
  const gy = bestAxisSnap(
    [{ pos: cand.y0 }, { pos: cand.cy }, { pos: cand.y1 }],
    ys, thresholdPt,
  );
  return {
    dx: gx ? rawDx + gx.delta : rawDx,
    dy: gy ? rawDy + gy.delta : rawDy,
    gx,
    gy,
    baseBox,
  };
}

/**
 * Filter snap lines against the actual collision-clamped drag delta so we never display a false guide.
 */
export function verifyActualGuides(snapRes, actualDx, actualDy, page) {
  if (!snapRes || !snapRes.baseBox) return { vLines: [], hLines: [] };
  const b = snapRes.baseBox;
  const eps = 0.4;
  const vLines = [];
  const hLines = [];
  if (snapRes.gx) {
    const px = [b.x0 + actualDx, b.cx + actualDx, b.x1 + actualDx];
    if (px.some((v) => Math.abs(v - snapRes.gx.line) <= eps)) {
      const yMin = Math.min(b.y0 + actualDy, ...snapRes.gx.matches.map((m) => m.y0));
      const yMax = Math.max(b.y1 + actualDy, ...snapRes.gx.matches.map((m) => m.y1));
      vLines.push({
        pos: snapRes.gx.line,
        center: snapRes.gx.center,
        from: snapRes.gx.center ? 0 : Math.max(0, yMin - 8),
        to: snapRes.gx.center ? page.h : Math.min(page.h, yMax + 8),
      });
    }
  }
  if (snapRes.gy) {
    const py = [b.y0 + actualDy, b.cy + actualDy, b.y1 + actualDy];
    if (py.some((v) => Math.abs(v - snapRes.gy.line) <= eps)) {
      const xMin = Math.min(b.x0 + actualDx, ...snapRes.gy.matches.map((m) => m.x0));
      const xMax = Math.max(b.x1 + actualDx, ...snapRes.gy.matches.map((m) => m.x1));
      hLines.push({
        pos: snapRes.gy.line,
        center: snapRes.gy.center,
        from: snapRes.gy.center ? 0 : Math.max(0, xMin - 8),
        to: snapRes.gy.center ? page.w : Math.min(page.w, xMax + 8),
      });
    }
  }
  return { vLines, hLines };
}

export function renderWorkspaceGuides(guidesEl, { vLines, hLines }, zoom) {
  if (!guidesEl) return;
  guidesEl.textContent = '';
  for (const l of vLines) {
    const div = document.createElement('div');
    div.className = 'ws-guide v' + (l.center ? ' center' : '');
    div.style.left = (l.pos * zoom) + 'px';
    div.style.top = (l.from * zoom) + 'px';
    div.style.height = Math.max(1, (l.to - l.from) * zoom) + 'px';
    guidesEl.append(div);
  }
  for (const l of hLines) {
    const div = document.createElement('div');
    div.className = 'ws-guide h' + (l.center ? ' center' : '');
    div.style.top = (l.pos * zoom) + 'px';
    div.style.left = (l.from * zoom) + 'px';
    div.style.width = Math.max(1, (l.to - l.from) * zoom) + 'px';
    guidesEl.append(div);
  }
}

/**
 * Compute snapped scale factor `k` while resizing block `id` with handle `hd` ('nw','n','ne','e','se','s','sw','w').
 */
export function computeResizeSnap(page, id, rawK, hd, { thresholdPt = 4.5, disableSnap = false } = {}) {
  if (!page || disableSnap || !Number.isFinite(rawK) || rawK <= 0) return { k: rawK, gx: null, gy: null };
  const b = (page.blocks || []).find((x) => x.id === id);
  if (!b) return { k: rawK, gx: null, gy: null };
  const R = blockRect(b);
  const { xs, ys } = collectTargets(page, new Set([id]));
  const w = R.w * rawK, h = R.h * rawK;
  const x = hd.includes('w') ? R.x + R.w - w : R.x;
  const y = hd.includes('n') ? R.y + R.h - h : R.y;

  let kx = null, gx = null;
  if (hd.includes('w') || hd.includes('e')) {
    const probeX = hd.includes('w') ? x : x + w;
    gx = bestAxisSnap([{ pos: probeX }], xs, thresholdPt);
    if (gx) {
      const ck = hd.includes('w') ? (R.x + R.w - gx.line) / Math.max(1, R.w) : (gx.line - R.x) / Math.max(1, R.w);
      if (ck > 0.1) kx = ck; else gx = null;
    }
  }
  let ky = null, gy = null;
  if (hd.includes('n') || hd.includes('s')) {
    const probeY = hd.includes('n') ? y : y + h;
    gy = bestAxisSnap([{ pos: probeY }], ys, thresholdPt);
    if (gy) {
      const ck = hd.includes('n') ? (R.y + R.h - gy.line) / Math.max(1, R.h) : (gy.line - R.y) / Math.max(1, R.h);
      if (ck > 0.1) ky = ck; else gy = null;
    }
  }
  if (kx != null && ky != null) {
    return Math.abs(kx - rawK) <= Math.abs(ky - rawK) ? { k: kx, gx, gy: null } : { k: ky, gx: null, gy };
  }
  if (kx != null) return { k: kx, gx, gy: null };
  if (ky != null) return { k: ky, gx: null, gy };
  return { k: rawK, gx: null, gy: null };
}

/**
 * Compute alignment guide segments for an active resize plan against neighboring blocks.
 */
export function verifyResizeGuides(page, id, plan, hd) {
  if (!page || !plan || plan.unchanged) return { vLines: [], hLines: [] };
  const { xs, ys } = collectTargets(page, new Set([id]));
  const eps = 0.45;
  const vLines = [], hLines = [];

  if (hd.includes('w') || hd.includes('e')) {
    const edgeX = hd.includes('w') ? plan.x : (plan.x + plan.w);
    const matches = xs.filter((t) => Math.abs(t.pos - edgeX) <= eps);
    if (matches.length) {
      const isC = matches.some((m) => m.center);
      const yMin = Math.min(plan.y, ...matches.map((m) => m.y0));
      const yMax = Math.max(plan.y + plan.h, ...matches.map((m) => m.y1));
      vLines.push({ pos: matches[0].pos, center: isC, from: isC ? 0 : Math.max(0, yMin - 8), to: isC ? page.h : Math.min(page.h, yMax + 8) });
    }
  }
  if (hd.includes('n') || hd.includes('s')) {
    const edgeY = hd.includes('n') ? plan.y : (plan.y + plan.h);
    const matches = ys.filter((t) => Math.abs(t.pos - edgeY) <= eps);
    if (matches.length) {
      const isC = matches.some((m) => m.center);
      const xMin = Math.min(plan.x, ...matches.map((m) => m.x0));
      const xMax = Math.max(plan.x + plan.w, ...matches.map((m) => m.x1));
      hLines.push({ pos: matches[0].pos, center: isC, from: isC ? 0 : Math.max(0, xMin - 8), to: isC ? page.w : Math.min(page.w, xMax + 8) });
    }
  }
  return { vLines, hLines };
}
