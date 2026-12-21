// Compacts movable blocks on a target page toward top/bottom to make room when dragging blocks across pages.
import * as ops from '../model/blockOps.js';

function groupVisualRows(movable) {
  const items = movable.map((b) => ({ b, r: ops.blockRect(b), y0: b.y })).sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
  const rows = [];
  for (const it of items) {
    const last = rows[rows.length - 1];
    if (last && Math.min(last.y1, it.r.y + it.r.h) - Math.max(last.y0, it.r.y) > 1) {
      last.items.push(it);
      last.y0 = Math.min(last.y0, it.r.y);
      last.y1 = Math.max(last.y1, it.r.y + it.r.h);
    } else {
      rows.push({ items: [it], y0: it.r.y, y1: it.r.y + it.r.h });
    }
  }
  for (const rw of rows) rw.h = rw.y1 - rw.y0;
  return rows;
}

/** Compacts rows on `toPage` around user's drop point and updates `cand` coordinates if space opens cleanly. */
export function compactAndFitOnPage(toPage, bs, cand, ignoreSet) {
  const gX0 = Math.min(...cand.map((c) => c.x));
  const gY0 = Math.min(...cand.map((c) => c.y));
  const gX1 = Math.max(...cand.map((c, i) => c.x + ops.blockRect(bs[i]).w));
  const gY1 = Math.max(...cand.map((c, i) => c.y + ops.blockRect(bs[i]).h));
  const gW = gX1 - gX0, gH = gY1 - gY0;

  const pinned = toPage.blocks.filter((b) => !b.free && ops.isPinned(toPage, b)).map(ops.blockRect);
  const topPins = pinned.filter((r) => r.y + r.h < toPage.h * 0.2);
  const botPins = pinned.filter((r) => r.y > toPage.h * 0.75);
  const topLim = Math.max(12, ...topPins.map((r) => r.y + r.h + 4));
  const botLim = Math.min(toPage.h - 12, ...botPins.map((r) => r.y - 4));

  const movable = toPage.blocks.filter((b) => !b.free && !ops.isPinned(toPage, b));
  if (!movable.length) return false;
  const origYs = new Map(movable.map((b) => [b.id, b.y]));
  const restoreOrig = () => { for (const b of movable) b.y = origYs.get(b.id); };

  const rows = groupVisualRows(movable);
  const gap = 6;
  const tryCandAt = (tx, ty) => {
    const dx = tx - gX0, dy = ty - gY0;
    const valid = cand.every((c) => !ops.collides(toPage, c.b, { x: c.x + dx, y: c.y + dy, s: c.b.s }, ignoreSet))
      && movable.every((m) => !ops.collides(toPage, m, { x: m.x, y: m.y, s: m.s }, ignoreSet));
    if (!valid) return false;
    cand.forEach((c) => { c.x += dx; c.y += dy; });
    return true;
  };

  // Order split gaps closest to where the user dropped the block
  const splits = rows.map((_, i) => i).concat([rows.length]);
  splits.sort((a, b) => {
    const ay = a === 0 ? topLim : (a === rows.length ? botLim : (rows[a - 1].y1 + rows[a].y0) * 0.5);
    const by = b === 0 ? topLim : (b === rows.length ? botLim : (rows[b - 1].y1 + rows[b].y0) * 0.5);
    return Math.abs(ay - gY0) - Math.abs(by - gY0);
  });

  const maxX = Math.max(6, toPage.w - gW - 6);
  const xTries = [Math.max(6, Math.min(maxX, gX0))];
  for (let x = 8; x <= maxX + 0.1; x += 12) xTries.push(x);

  for (const s of splits) {
    restoreOrig();
    const above = rows.slice(0, s);
    const below = rows.slice(s);

    let curY = topLim;
    for (const rw of above) {
      const targetY0 = Math.min(rw.y0, curY);
      const dy = targetY0 - rw.y0;
      if (dy !== 0) for (const it of rw.items) it.b.y = origYs.get(it.b.id) + dy;
      curY = targetY0 + rw.h + gap;
    }
    const bandTop = above.length ? curY : topLim;

    let curBot = botLim;
    for (let i = below.length - 1; i >= 0; i--) {
      const rw = below[i];
      const targetY1 = Math.max(rw.y1, curBot);
      const targetY0 = targetY1 - rw.h;
      const dy = targetY0 - rw.y0;
      if (dy !== 0) for (const it of rw.items) it.b.y = origYs.get(it.b.id) + dy;
      curBot = targetY0 - gap;
    }
    const bandBot = below.length ? curBot : botLim;

    if (bandBot - bandTop >= gH - 0.1) {
      const ty = Math.max(bandTop, Math.min(bandBot - gH, gY0));
      for (const tx of xTries) {
        if (tryCandAt(tx, ty)) return true;
      }
      if (tryCandAt(xTries[0], bandTop)) return true;
    }
  }

  // Fallback: compact rows tightly upward and scan for any free spot including side-by-side lanes
  restoreOrig();
  let packY = topLim;
  for (const rw of rows) {
    const targetY0 = Math.min(rw.y0, packY);
    const dy = targetY0 - rw.y0;
    if (dy !== 0) for (const it of rw.items) it.b.y = origYs.get(it.b.id) + dy;
    packY = targetY0 + rw.h + gap;
  }
  const maxY = Math.max(topLim, botLim - gH);
  for (let ty = topLim; ty <= maxY + 0.1; ty += 8) {
    for (const tx of xTries) {
      if (tryCandAt(tx, ty)) return true;
    }
  }

  restoreOrig();
  return false;
}
