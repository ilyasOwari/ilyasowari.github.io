// Clamped move / resize planning. A plan is computed on every pointer move
// (live preview) and the very same plan is committed on release, so what the
// user sees while dragging is exactly what is kept. Blocks never overlap and
// never leave the page; when the requested position/size is impossible the
// plan holds the closest achievable one instead of refusing.
import { blockRect, blockRects, collides, findBlock, isPinned } from './blockOps.js';

const freeAt = (page, bs, set, dx, dy) => bs.every((b) => !collides(page, b, { x: b.x + dx, y: b.y + dy, s: b.s }, set));

function overlapSum(page, b, at, o) {
  let a = 0;
  for (const r of blockRects(b, at)) for (const q of blockRects(o)) {
    const w = Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x), h = Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y);
    if (w > 0 && h > 0) a += w * h;
  }
  return a;
}
function preOverlaps(page, bs, set) {
  const m = new Map();
  for (const b of bs) {
    if (b.free) continue;
    for (const o of page.blocks) {
      if (set.has(o.id) || o.free || o.bgLocked || o === b) continue;
      const a = overlapSum(page, b, b, o);
      if (a > 0.01) m.set(`${b.id}|${o.id}`, { b, o, a });
    }
  }
  return m;
}
function freeAtWith(page, bs, set, dx, dy, pre) {
  const ign = new Set(set);
  for (const { o } of pre.values()) ign.add(o.id);
  for (const b of bs) {
    const at = { x: b.x + dx, y: b.y + dy, s: b.s };
    if (collides(page, b, at, ign)) return false;
  }
  for (const { b, o, a } of pre.values()) if (overlapSum(page, b, { x: b.x + dx, y: b.y + dy, s: b.s }, o) > a + 1) return false;
  return true;
}

// ---------- move ----------
export function planMove(page, ids, dx, dy, opts = null) {
  const set = new Set(ids);
  const bs = page.blocks.filter((b) => set.has(b.id));
  if (!bs.length) return null;
  if (opts && opts.forceFree) {
    const rs = bs.map(blockRect);
    const minX = -Math.min(...rs.map((r) => r.x)), maxX = page.w - Math.max(...rs.map((r) => r.x + r.w));
    const minY = -Math.min(...rs.map((r) => r.y)), maxY = page.h - Math.max(...rs.map((r) => r.y + r.h));
    const tx = Math.max(minX, Math.min(maxX, dx)), ty = Math.max(minY, Math.min(maxY, dy));
    return { dx: tx, dy: ty, clamped: Math.hypot(tx - dx, ty - dy) > 0.5 };
  }
  if (opts && typeof opts.isFree === 'function') {
    page = { ...page, blocks: page.blocks.filter((o) => set.has(o.id) || !opts.isFree(o)) };
  }
  // Source content may already touch a neighbour (segmented parts are tight).
  // Such a pre-existing overlap must not trap the block or fling it across
  // the page: the move is fine as long as it does not dig deeper into it.
  const pre = preOverlaps(page, bs, set);
  const ok = (x, y) => (pre.size ? freeAtWith(page, bs, set, x, y, pre) : freeAt(page, bs, set, x, y));
  const rs = bs.map(blockRect);
  const minX = -Math.min(...rs.map((r) => r.x)), maxX = page.w - Math.max(...rs.map((r) => r.x + r.w));
  const minY = -Math.min(...rs.map((r) => r.y)), maxY = page.h - Math.max(...rs.map((r) => r.y + r.h));
  const tx = Math.max(minX, Math.min(maxX, dx)), ty = Math.max(minY, Math.min(maxY, dy));
  const done = (x, y) => ({ dx: x, dy: y, clamped: Math.hypot(x - dx, y - dy) > 0.5 });
  if (ok(tx, ty)) return done(tx, ty);
  const cands = [];
  // 1. walk along the drag path up to the first obstacle
  const dist = Math.hypot(tx, ty), n = Math.max(2, Math.ceil(dist / 2));
  let last = [0, 0];
  for (let i = 1; i <= n; i++) { const x = (tx * i) / n, y = (ty * i) / n; if (!ok(x, y)) break; last = [x, y]; }
  cands.push(last);
  // 2. from there, slide along each axis towards the target
  const slide = ([x, y], axis) => {
    let lo = 0, hi = 1;
    const at = (m) => (axis === 'x' ? [x + (tx - x) * m, y] : [x, y + (ty - y) * m]);
    if (ok(...at(1))) return at(1);
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(...at(m))) lo = m; else hi = m; }
    return at(lo);
  };
  const sx = slide(last, 'x'), sy = slide(last, 'y');
  cands.push(sx, sy, slide(sx, 'y'), slide(sy, 'x'));
  // 3. nearest free spot around the target (rings; expand further when starting overlapped)
  const maxR = ok(0, 0) ? 96 : Math.ceil(Math.max(page.w, page.h));
  for (let r = 3; r <= maxR; r += r <= 96 ? 3 : 6) {
    let best = null;
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const x = Math.max(minX, Math.min(maxX, tx + Math.cos(a) * r)), y = Math.max(minY, Math.min(maxY, ty + Math.sin(a) * r));
      if (ok(x, y)) { const d = Math.hypot(x - tx, y - ty); if (!best || d < best.d) best = { x, y, d }; }
    }
    if (best) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (ok(best.x + (tx - best.x) * m, best.y + (ty - best.y) * m)) lo = m; else hi = m; }
      cands.push([best.x + (tx - best.x) * lo, best.y + (ty - best.y) * lo]);
      break;
    }
  }
  let bestC = cands[0], bd = Infinity;
  for (const c of cands) { const d = Math.hypot(c[0] - tx, c[1] - ty); if (d < bd - 1e-6) { bd = d; bestC = c; } }
  return done(bestC[0], bestC[1]);
}
export function applyMovePlan(page, ids, plan) {
  if (!plan || Math.hypot(plan.dx, plan.dy) < 0.5) return false;
  const set = new Set(ids);
  page.blocks.filter((b) => set.has(b.id) && !b.bgLocked).forEach((b) => { b.x += plan.dx; b.y += plan.dy; });
  if (plan.shifts && plan.shifts.size) {
    for (const b of page.blocks) {
      const sh = plan.shifts.get(b.id);
      if (b.bgLocked) continue;
      if (typeof sh === 'number') { if (sh) b.y += sh; }
      else if (sh) {
        if (sh.dx) b.x += sh.dx;
        if (sh.dy) b.y += sh.dy;
      }
    }
  }
  return plan.clamped ? 'clamped' : true;
}

// Alt + Left-Mouse free-glide drop:
// Lets dragged blocks glide freely over other blocks in the UI, snapping over an
// obstacle onto its far side once >= threshold (default 70%) of the obstacle is
// crossed (if far-side space is free), otherwise snapping back to the origin.
export function planAltGlideDrop(page, ids, dx, dy, { threshold = 0.70 } = {}) {
  const set = new Set(ids);
  const bs = page.blocks.filter((b) => set.has(b.id));
  if (!bs.length) return null;

  const rs = bs.map(blockRect);
  const g0 = {
    x: Math.min(...rs.map((r) => r.x)),
    y: Math.min(...rs.map((r) => r.y)),
    w: Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x)),
    h: Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y)),
  };
  const minX = -g0.x, maxX = page.w - (g0.x + g0.w);
  const minY = -g0.y, maxY = page.h - (g0.y + g0.h);
  const tx = Math.max(minX, Math.min(maxX, dx));
  const ty = Math.max(minY, Math.min(maxY, dy));

  const pre = preOverlaps(page, bs, set);
  const freeOk = (mx, my) => (pre.size ? freeAtWith(page, bs, set, mx, my, pre) : freeAt(page, bs, set, mx, my));
  if (freeOk(tx, ty)) {
    return { dx: tx, dy: ty, clamped: Math.hypot(tx - dx, ty - dy) > 0.5, snappedOver: false, valid: true };
  }

  const preIds = new Set([...pre.values()].map(({ o }) => o.id));
  const rectsHit = (a, b, tol = 0.05) => (
    a.x < b.x + b.w - tol && a.x + a.w > b.x + tol
    && a.y < b.y + b.h - tol && a.y + a.h > b.y + tol
  );
  const movedRects = bs.map((b) => blockRect({ ...b, x: b.x + tx, y: b.y + ty }));
  const hits = page.blocks.filter((o) => {
    if (set.has(o.id) || o.free || o.bgLocked || preIds.has(o.id)) return false;
    const ro = blockRect(o);
    return movedRects.some((rm) => rectsHit(rm, ro));
  });
  if (!hits.length) {
    return { dx: 0, dy: 0, clamped: true, snappedOver: false, valid: false, snapBack: true };
  }

  const hitRects = hits.map(blockRect);
  const obs = {
    x0: Math.min(...hitRects.map((r) => r.x)),
    y0: Math.min(...hitRects.map((r) => r.y)),
    x1: Math.max(...hitRects.map((r) => r.x + r.w)),
    y1: Math.max(...hitRects.map((r) => r.y + r.h)),
  };
  const obsW = Math.max(1, obs.x1 - obs.x0);
  const obsH = Math.max(1, obs.y1 - obs.y0);
  const GAP = 4;

  let prog = 0;
  const cands = [];
  if (Math.abs(ty) >= Math.abs(tx)) {
    if (ty < -0.5) {
      prog = (obs.y1 - (g0.y + ty)) / Math.max(1, obsH + g0.h);
      const candDy = (obs.y0 - g0.h - GAP) - g0.y;
      cands.push([tx, candDy], [0, candDy]);
    } else if (ty > 0.5) {
      prog = ((g0.y + g0.h + ty) - obs.y0) / Math.max(1, obsH + g0.h);
      const candDy = (obs.y1 + GAP) - g0.y;
      cands.push([tx, candDy], [0, candDy]);
    }
  } else if (tx < -0.5) {
    prog = (obs.x1 - (g0.x + tx)) / Math.max(1, obsW + g0.w);
    const candDx = (obs.x0 - g0.w - GAP) - g0.x;
    cands.push([candDx, ty], [candDx, 0]);
  } else if (tx > 0.5) {
    prog = ((g0.x + g0.w + tx) - obs.x0) / Math.max(1, obsW + g0.w);
    const candDx = (obs.x1 + GAP) - g0.x;
    cands.push([candDx, ty], [candDx, 0]);
  }

  if (prog >= threshold) {
    for (const [cx, cy] of cands) {
      if (cx < minX - 0.5 || cx > maxX + 0.5 || cy < minY - 0.5 || cy > maxY + 0.5) continue;
      const fx = Math.max(minX, Math.min(maxX, cx));
      const fy = Math.max(minY, Math.min(maxY, cy));
      if (freeOk(fx, fy)) {
        return { dx: fx, dy: fy, clamped: true, snappedOver: true, valid: true };
      }
    }
  }
  return { dx: 0, dy: 0, clamped: true, snappedOver: false, valid: false, snapBack: true };
}

// Pure 4-directional collision-chain push ("Mıknatıs"): never pulls trailing blocks up,
// stops at page edges / pinned blocks, and closes gaps > MAGNET_MIN_GAP down to 12pt without widening smaller gaps.
export const MAGNET_MIN_GAP = 12;

export function planMagnetMove(page, ids, dx, dy, { lockPage = false, isFree = null, magnetAll = false } = {}) {
  const set = new Set(ids);
  if (magnetAll) {
    const isBg = (b) => !!(b && (b.behind || b.watermark || b._outerFrame || b._ghostBg || b._cleanBg || b._autoPadFill || b.bgLocked || b._userFree));
    page = { ...page, blocks: page.blocks.map((o) => (!o || isBg(o) || !o.free ? o : { ...o, free: false })) };
  }
  const bs = page.blocks.filter((b) => set.has(b.id));
  if (!bs.length) return null;
  if (typeof isFree === 'function') {
    page = { ...page, blocks: page.blocks.filter((o) => set.has(o.id) || !isFree(o)) };
  }

  const rs = bs.map(blockRect);
  const minX = -Math.min(...rs.map((r) => r.x));
  const maxX = page.w - Math.max(...rs.map((r) => r.x + r.w));
  const minY = -Math.min(...rs.map((r) => r.y));
  const maxY = page.h - Math.max(...rs.map((r) => r.y + r.h));
  const tx = Math.max(minX, Math.min(maxX, dx));
  const ty = Math.max(minY, Math.min(maxY, dy));

  const rawPre = preOverlaps(page, bs, set);
  const pre = new Map();
  for (const [k, v] of rawPre) {
    const rb = blockRect(v.b), ro = blockRect(v.o);
    const ovX = Math.max(0, Math.min(rb.x + rb.w, ro.x + ro.w) - Math.max(rb.x, ro.x));
    const ovY = Math.max(0, Math.min(rb.y + rb.h, ro.y + ro.h) - Math.max(rb.y, ro.y));
    const minA = Math.max(1, Math.min(rb.w * rb.h, ro.w * ro.h));
    if (v.a >= minA * 0.2 || (ovX > 8 && ovY > 8)) pre.set(k, v);
  }
  const preIds = new Set([...pre.values()].map(({ o }) => o.id));
  const freeOk = (mx, my) => (pre.size ? freeAtWith(page, bs, set, mx, my, pre) : freeAt(page, bs, set, mx, my));
  const isVerticalDrag = Math.abs(ty) >= Math.abs(tx) && Math.abs(ty) > 0.5;
  const jumpedOver = isVerticalDrag && freeOk(tx, ty) && (() => {
    const edge0 = ty > 0 ? Math.max(...rs.map((r) => r.y + r.h)) : Math.min(...rs.map((r) => r.y));
    const edge1 = edge0 + ty;
    const gx0 = Math.min(...rs.map((r) => r.x)), gx1 = Math.max(...rs.map((r) => r.x + r.w));
    const crossed = page.blocks.filter((o) => {
      if (set.has(o.id) || o.free || o.bgLocked) return false;
      const r = blockRect(o);
      if (r.x >= gx1 - 0.5 || r.x + r.w <= gx0 + 0.5) return false;
      return ty > 0 ? (r.y >= edge0 - 2 && r.y + r.h <= edge1 + 0.5) : (r.y + r.h <= edge0 + 2 && r.y >= edge1 - 0.5);
    });
    if (!crossed.length || !crossed.every((o) => isPinned(page, o) || blockRect(o).h >= 120)) return false;
    return !page.blocks.some((o) => !set.has(o.id) && !o.free && !o.bgLocked && (ty > 0 ? blockRect(o).y >= edge1 - 2 : blockRect(o).y + blockRect(o).h <= edge1 + 2));
  })();
  if ((!isVerticalDrag || jumpedOver) && freeOk(tx, ty)) {
    return { dx: tx, dy: ty, clamped: Math.hypot(tx - dx, ty - dy) > 0.5, shifts: new Map(), hitBottom: false };
  }

  const PAD_WALL = 4;
  const GAP = 4;
  const movable = page.blocks.filter((b) => !set.has(b.id) && !b.free && !b.bgLocked && !isPinned(page, b) && !preIds.has(b.id));
  const pinned = page.blocks.filter((b) => !set.has(b.id) && !b.free && !b.bgLocked && isPinned(page, b));
  const pinRects = pinned.map(blockRect);
  const mvOldBot = Math.max(...rs.map((r) => r.y + r.h));
  const lowPins = pinRects.filter((r) => r.y > mvOldBot - 1).map((r) => r.y - GAP);
  const bottomLimit = Math.min(page.h - 12, ...(lowPins.length ? lowPins : [page.h - 12]));
  const baseRects = new Map(page.blocks.map((b) => [b.id, blockRect(b)]));

  const rectsHit = (a, b, tol = 0.05) => (
    a.x < b.x + b.w - tol && a.x + a.w > b.x + tol
    && a.y < b.y + b.h - tol && a.y + a.h > b.y + tol
  );

  // Pre-existing overlaps between two unmoved blocks must not cause unrelated false failures.
  const prePairOverlap = new Set();
  for (let i = 0; i < movable.length; i++) {
    for (let j = i + 1; j < movable.length; j++) {
      const a = movable[i], b = movable[j];
      if (rectsHit(baseRects.get(a.id), baseRects.get(b.id))) {
        prePairOverlap.add(`${a.id}|${b.id}`);
        prePairOverlap.add(`${b.id}|${a.id}`);
      }
    }
  }

  function tryPush(mx, my, allowOverflowBottom = false) {
    const pushDown = my > 0.5, pushUp = my < -0.5, pushRight = mx > 0.5, pushLeft = mx < -0.5;
    const pos = new Map();
    for (const b of bs) {
      const r = baseRects.get(b.id);
      const nr = { x: r.x + mx, y: r.y + my, w: r.w, h: r.h };
      if (nr.x < -0.5 || nr.x + nr.w > page.w + 0.5 || nr.y < -0.5 || nr.y + nr.h > page.h + 0.5) return null;
      if (pushDown && nr.y + nr.h > bottomLimit + 0.5) return null;
      for (const pr of pinRects) if (rectsHit(nr, pr)) return null;
      pos.set(b.id, nr);
    }
    for (const b of movable) pos.set(b.id, { ...baseRects.get(b.id) });

    const preferY = Math.abs(my) >= Math.abs(mx);
    const active = new Set(ids);

    // Progressive row-band cascade (vertical) & rigid row chain (horizontal)
    const shiftGroup = (list, sdx, sdy) => {
      for (const b of list) { const r = pos.get(b.id); r.x += sdx; r.y += sdy; active.add(b.id); }
    };
    if (preferY && (pushDown || pushUp)) {
      const mvOldEdge = pushDown ? Math.max(...bs.map((b) => baseRects.get(b.id).y + baseRects.get(b.id).h)) : Math.min(...bs.map((b) => baseRects.get(b.id).y));
      const mvOldCy = (Math.min(...bs.map((b) => baseRects.get(b.id).y)) + Math.max(...bs.map((b) => baseRects.get(b.id).y + baseRects.get(b.id).h))) * 0.5;
      const mvNewEdge = pushDown ? Math.max(...bs.map((b) => pos.get(b.id).y + pos.get(b.id).h)) : Math.min(...bs.map((b) => pos.get(b.id).y));
      const band = movable.filter((b) => {
        const r = baseRects.get(b.id);
        return pushDown ? (r.y >= mvOldEdge - 6 && (r.y + r.h * 0.5) > mvOldCy) : (r.y + r.h <= mvOldEdge + 6 && (r.y + r.h * 0.5) < mvOldCy);
      });
      if (band.length) {
        const sorted = band.slice().sort((a, b) => baseRects.get(a.id).y - baseRects.get(b.id).y);
        const rows = [];
        for (const blk of sorted) {
          const r = baseRects.get(blk.id);
          const ry0 = r.y, ry1 = r.y + r.h;
          const last = rows[rows.length - 1];
          if (last && ry0 < last.y1 - 1) {
            last.blocks.push(blk);
            last.y0 = Math.min(last.y0, ry0);
            last.y1 = Math.max(last.y1, ry1);
          } else {
            rows.push({ y0: ry0, y1: ry1, blocks: [blk] });
          }
        }
        if (pushDown) {
          let prevOrigEdge = mvOldEdge;
          let prevNewEdge = mvNewEdge;
          for (const row of rows) {
            const origGap = Math.max(0, row.y0 - prevOrigEdge);
            const minGap = origGap <= MAGNET_MIN_GAP ? origGap : MAGNET_MIN_GAP;
            const reqY0 = prevNewEdge + minGap;
            const sdy = Math.max(0, reqY0 - row.y0);
            if (sdy > 0.01) shiftGroup(row.blocks, 0, sdy);
            prevOrigEdge = row.y1;
            prevNewEdge = row.y1 + sdy;
          }
        } else {
          let prevOrigEdge = mvOldEdge;
          let prevNewEdge = mvNewEdge;
          for (let ri = rows.length - 1; ri >= 0; ri--) {
            const row = rows[ri];
            const origGap = Math.max(0, prevOrigEdge - row.y1);
            const minGap = origGap <= MAGNET_MIN_GAP ? origGap : MAGNET_MIN_GAP;
            const reqY1 = prevNewEdge - minGap;
            const sdy = Math.min(0, reqY1 - row.y1);
            if (sdy < -0.01) shiftGroup(row.blocks, 0, sdy);
            prevOrigEdge = row.y0;
            prevNewEdge = row.y0 + sdy;
          }
        }
      }
    } else if (!preferY && (pushRight || pushLeft)) {
      const y0 = Math.min(...bs.map((b) => pos.get(b.id).y)), y1 = Math.max(...bs.map((b) => pos.get(b.id).y + pos.get(b.id).h));
      const sameRow = movable.filter((b) => { const r = baseRects.get(b.id); return r.y < y1 - 1 && r.y + r.h > y0 + 1; });
      const mvOldX = pushRight ? Math.max(...bs.map((b) => baseRects.get(b.id).x + baseRects.get(b.id).w)) : Math.min(...bs.map((b) => baseRects.get(b.id).x));
      const mvNewX = pushRight ? Math.max(...bs.map((b) => pos.get(b.id).x + pos.get(b.id).w)) : Math.min(...bs.map((b) => pos.get(b.id).x));
      const chain = sameRow.filter((b) => (pushRight ? baseRects.get(b.id).x >= mvOldX - 2 : baseRects.get(b.id).x + baseRects.get(b.id).w <= mvOldX + 2));
      if (chain.length) {
        const refX = pushRight ? Math.min(...chain.map((b) => baseRects.get(b.id).x)) : Math.max(...chain.map((b) => baseRects.get(b.id).x + baseRects.get(b.id).w));
        const rigidDx = pushRight ? (mvNewX + GAP) - refX : (mvNewX - GAP) - refX;
        if (pushRight ? rigidDx > 0.01 : rigidDx < -0.01) shiftGroup(chain, rigidDx, 0);
      }
    }

    for (let pass = 0; pass < movable.length + 4; pass++) {
      let changed = false;
      for (const b of movable) {
        const rb = pos.get(b.id);
        let hitAny = false;
        for (const aid of active) {
          if (aid === b.id) continue;
          const ra = pos.get(aid);
          if (!ra) continue;
          const origA = baseRects.get(aid), origB = baseRects.get(b.id);
          let hit = rectsHit(ra, rb);
          if (!hit && pushDown && set.has(aid) && origB.y >= origA.y + origA.h - 2) {
            const sweepA = {
              x: ra.x,
              y: Math.min(origA.y, ra.y),
              w: ra.w,
              h: Math.max(origA.y + origA.h, ra.y + ra.h) - Math.min(origA.y, ra.y),
            };
            hit = rectsHit(sweepA, rb);
          }
          if (!hit) continue;
          let resolved = false;
          const tryY = () => {
            if (pushDown && origB.y >= origA.y - 1) {
              const targetY = ra.y + ra.h + GAP;
              if (targetY > rb.y + 0.01) { rb.y = targetY; resolved = true; }
            } else if (pushUp && origB.y + origB.h <= origA.y + origA.h + 1) {
              const targetY = ra.y - rb.h - GAP;
              if (targetY < rb.y - 0.01) { rb.y = targetY; resolved = true; }
            }
          };
          const tryX = () => {
            if (pushRight && origB.x >= origA.x - 1) {
              const targetX = ra.x + ra.w + GAP;
              if (targetX > rb.x + 0.01) { rb.x = targetX; resolved = true; }
            } else if (pushLeft && origB.x + origB.w <= origA.x + origA.w + 1) {
              const targetX = ra.x - rb.w - GAP;
              if (targetX < rb.x - 0.01) { rb.x = targetX; resolved = true; }
            }
          };
          if (preferY) { tryY(); if (!resolved) tryX(); }
          else { tryX(); if (!resolved) tryY(); }
          if (!resolved) {
            if (preferY && (pushDown || pushUp)) {
              rb.y = pushDown ? Math.max(rb.y, ra.y + ra.h + GAP) : Math.min(rb.y, ra.y - rb.h - GAP);
              resolved = true;
            } else if (pushRight || pushLeft) {
              rb.x = pushRight ? Math.max(rb.x, ra.x + ra.w + GAP) : Math.min(rb.x, ra.x - rb.w - GAP);
              resolved = true;
            } else if (pushDown || pushUp) {
              rb.y = pushDown ? Math.max(rb.y, ra.y + ra.h + GAP) : Math.min(rb.y, ra.y - rb.h - GAP);
              resolved = true;
            }
          }
          if (resolved) { hitAny = true; changed = true; }
        }
        if (hitAny) active.add(b.id);
      }
      if (!changed) break;
    }

    const shifts = new Map();
    let spilled = false;
    for (const b of movable) {
      const o = baseRects.get(b.id), n = pos.get(b.id);
      const sdx = n.x - o.x, sdy = n.y - o.y;
      if (Math.hypot(sdx, sdy) <= 0.5) continue;
      if (n.x < PAD_WALL || n.x + n.w > page.w - PAD_WALL) return null;
      if (n.y < PAD_WALL) return null;
      if (n.y + n.h > bottomLimit + 0.5) {
        if (!allowOverflowBottom) return null;
        spilled = true;
      }
      if (!allowOverflowBottom || n.y + n.h <= bottomLimit + 0.5) {
        for (const pr of pinRects) if (rectsHit(n, pr)) return null;
      }
      for (const other of movable) {
        if (other.id === b.id || prePairOverlap.has(`${b.id}|${other.id}`)) continue;
        if (rectsHit(n, pos.get(other.id))) return null;
      }
      shifts.set(b.id, { dx: sdx, dy: sdy });
    }
    for (const id of ids) {
      const ra = pos.get(id);
      for (const other of movable) {
        if (rectsHit(ra, pos.get(other.id))) return null;
      }
    }
    // Enforce pre-overlap invariant: never dig deeper into blocks already touching before the drag
    for (const { b, o, a } of pre.values()) {
      const nr = pos.get(b.id);
      if (nr && overlapSum(page, b, { x: nr.x, y: nr.y, s: b.s }, o) > a + 1) return null;
    }
    return { shifts, spilled };
  }

  const direct = tryPush(tx, ty, false);
  if (direct) {
    return { dx: tx, dy: ty, clamped: Math.hypot(tx - dx, ty - dy) > 0.5, shifts: direct.shifts, hitBottom: false };
  }

  // Binary search furthest valid push along drag vector + axis slides
  const searchRay = (ax, ay, bx, by) => {
    let lo = 0, hi = 1, best = null;
    for (let i = 0; i < 14; i++) {
      const m = (lo + hi) * 0.5;
      const cx = ax + (bx - ax) * m, cy = ay + (by - ay) * m;
      const res = tryPush(cx, cy, false);
      if (res) { lo = m; best = { dx: cx, dy: cy, shifts: res.shifts }; }
      else hi = m;
    }
    return best;
  };
  const cands = [{ dx: 0, dy: 0, shifts: new Map() }];
  const along = searchRay(0, 0, tx, ty);
  if (along) {
    cands.push(along);
    const sx = searchRay(along.dx, along.dy, tx, along.dy);
    const sy = searchRay(along.dx, along.dy, along.dx, ty);
    if (sx) cands.push(sx);
    if (sy) cands.push(sy);
  }
  if (Math.abs(tx) > 0.5) { const onlyX = searchRay(0, 0, tx, 0); if (onlyX) cands.push(onlyX); }
  if (Math.abs(ty) > 0.5) { const onlyY = searchRay(0, 0, 0, ty); if (onlyY) cands.push(onlyY); }
  let best = cands[0], bd = Infinity;
  for (const c of cands) {
    const d = Math.hypot(c.dx - tx, c.dy - ty);
    if (d < bd - 1e-6) { bd = d; best = c; }
  }

  // Geometry-based pass-over: when pushing an obstacle got clamped/blocked far
  // from the cursor but an open non-overlapping pocket exists right at/near the
  // target past the obstacle, jump cleanly over instead of jamming or spilling.
  if (bd >= 16) {
    const jump = planMove(page, ids, tx, ty);
    if (jump && Math.hypot(jump.dx, jump.dy) >= 0.5) {
      const jd = Math.hypot(jump.dx - tx, jump.dy - ty);
      const grpW = Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x));
      const grpH = Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y));
      const jumpTol = Math.max(40, Math.min(grpW, grpH) * 0.85);
      // Confirm jump actually crossed past the blocked push (not just staying behind it)
      const movedPast = (tx * (jump.dx - best.dx) + ty * (jump.dy - best.dy)) > 12 * Math.max(1, Math.hypot(tx, ty));
      if (movedPast && jd < bd - 12 && jd <= jumpTol) {
        return {
          dx: jump.dx,
          dy: jump.dy,
          clamped: Math.hypot(jump.dx - dx, jump.dy - dy) > 0.5,
          shifts: new Map(),
          hitBottom: false,
        };
      }
    }
  }

  // Downward bottom-overflow check: detect when lower blocks ran out of room on the page.
  let hitBottom = false;
  let overflowPlan = null;
  if (ty > 0.5 && (ty - best.dy) >= 8) {
    const targetDy = Math.min(ty, Math.max(0, bottomLimit - mvOldBot));
    const overDx = Math.abs(tx - best.dx) <= 1 ? tx : best.dx;
    let ox = overDx;
    let overRes = tryPush(ox, targetDy, true);
    if (!overRes) { ox = 0; overRes = tryPush(0, targetDy, true); }
    if ((!overRes || !overRes.spilled) && ty > targetDy + 0.5) {
      let oxFull = overDx;
      let fullRes = tryPush(oxFull, ty, true);
      if (!fullRes) { oxFull = 0; fullRes = tryPush(0, ty, true); }
      if (fullRes && fullRes.spilled) { ox = oxFull; overRes = fullRes; }
    }
    if (overRes && overRes.spilled && overRes.shifts.size) {
      const shiftedOrigYs = [...overRes.shifts.keys()]
        .map((bid) => baseRects.get(bid)?.y)
        .filter((y) => Number.isFinite(y));
      const belowYs = shiftedOrigYs.filter((y) => y >= mvOldBot - 2);
      const spillCutY = belowYs.length ? Math.min(...belowYs) : Math.min(...shiftedOrigYs);
      if (Number.isFinite(spillCutY)) {
        const hitsAboveCut = (mx, my) => {
          for (const b of bs) {
            const nr = blockRect({ ...b, x: b.x + mx, y: b.y + my });
            if (nr.x < -0.5 || nr.x + nr.w > page.w + 0.5 || nr.y < -0.5 || nr.y + nr.h > bottomLimit + 0.5) return true;
            for (const o of page.blocks) {
              if (set.has(o.id) || o.free || o.bgLocked) continue;
              const ro = baseRects.get(o.id);
              if (ro.y >= spillCutY - 2 && !isPinned(page, o)) continue;
              if (rectsHit(nr, ro)) return true;
            }
          }
          return false;
        };
        const safeOx = !hitsAboveCut(ox, targetDy) ? ox : (!hitsAboveCut(0, targetDy) ? 0 : best.dx);
        const safeDy = !hitsAboveCut(safeOx, targetDy) ? targetDy : best.dy;
        hitBottom = true;
        overflowPlan = {
          dx: safeOx,
          dy: safeDy,
          clamped: Math.hypot(safeOx - dx, safeDy - dy) > 0.5,
          shifts: overRes.shifts,
          hitBottom: true,
          spillCutY,
          keepIds: [...ids],
        };
        if (lockPage) return overflowPlan;
      }
    }
  }
  return {
    dx: best.dx, dy: best.dy,
    clamped: Math.hypot(best.dx - dx, best.dy - dy) > 0.5,
    shifts: best.shifts,
    hitBottom,
    ...(overflowPlan ? { overflowPlan } : {}),
  };
}

// ---------- resize ----------
// k: requested factor relative to the current size, hd: handle (n, se, w...).
export function planResize(page, id, k, hd, { push: allowPush = false, free: forceFree = false } = {}) {
  const b = findBlock(page, id);
  if (!b) return null;
  const effFree = !!(b.free || forceFree);
  const s0 = b.s || 1, R = blockRect(b);
  const bottom0 = R.y + R.h;
  const geom = (f) => {
    const w = R.w * f, h = R.h * f;
    let x = hd.includes('w') ? R.x + R.w - w : R.x;
    if (w <= page.w) x = Math.max(0, Math.min(x, page.w - w));
    let y = hd.includes('n') ? R.y + R.h - h : R.y;
    if (h <= page.h) y = Math.max(0, Math.min(y, page.h - h));
    return { x, y, w, h };
  };
  // Neighbours the block ALREADY touches or sits in (tight segmented parts,
  // a label nested in a picture) must not freeze the resize: such a pair only
  // may not get deeper (a nested block may grow freely inside its container).
  const solo = new Set([b.id]);
  const pre = effFree ? new Map() : preOverlaps(page, [b], solo);
  const ign = new Set(solo);
  for (const { o } of pre.values()) ign.add(o.id);
  const inside = (r, q) => r.x >= q.x - 0.5 && r.y >= q.y - 0.5 && r.x + r.w <= q.x + q.w + 0.5 && r.y + r.h <= q.y + q.h + 0.5;
  // A: grow in place without touching anything else
  const okA = (f) => {
    const g = geom(f), at = { x: g.x, y: g.y, s: s0 * f };
    if (effFree) return g.x >= -0.5 && g.y >= -0.5 && g.x + g.w <= page.w + 0.5 && g.y + g.h <= page.h + 0.5;
    if (!pre.size) return !collides(page, b, at);
    if (collides(page, b, at, ign)) return false;
    for (const { o, a } of pre.values()) {
      const q = blockRect(o);
      if (inside(R, q)) { if (!inside(g, q)) return false; continue; }
      if (overlapSum(page, b, at, o) > a + 1) return false;
    }
    return true;
  };
  // B: grow and push the blocks below down (only if the page has room)
  // (first only ordinary blocks; if that is not enough, the footer too)
  const allBelow = page.blocks.filter((o) => o.id !== b.id && !o.free && !o.bgLocked && blockRect(o).y >= bottom0 - 1);
  const pushFor = (g) => Math.max(0, g.y + g.h - bottom0);
  let below = [];
  const okB = (f) => {
    const g = geom(f);
    const push = pushFor(g);
    const save = below.map((o) => o.y), sb = [b.x, b.y, b.s];
    below.forEach((o) => { o.y += push; });
    b.x = g.x; b.y = g.y; b.s = s0 * f;
    let good = !collides(page, b, b);
    if (good) good = below.every((o) => !collides(page, o, o));
    below.forEach((o, i) => { o.y = save[i]; });
    [b.x, b.y, b.s] = sb;
    return good;
  };
  const maxF = (ok, target) => {
    if (ok(target)) return target;
    let lo = 1, hi = target;
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
    return lo;
  };
  const maxK = Math.max(6, Math.min(page.w / Math.max(1, R.w), page.h / Math.max(1, R.h)));
  const target = Math.max(0.15 / s0, Math.min(k, maxK));
  let f, push = 0, mode = 'A';
  if (target <= 1) {
    // Shrinking keeps the dragged corner's opposite edges where they are: the
    // block ends up inside its own old box, so it can never newly hit anything.
    // (It used to be tested like a move and refused whenever the fixed top/left
    // edges already touched a neighbour or the page edge.)
    f = target;
  } else {
    f = maxF(okA, target);
    // pushing the blocks below is a Mıknatıs (magnet) behaviour only; without
    // it a resize never moves a neighbour, it stops at it. A free (floating)
    // object never pushes other blocks, however big it grows.
    for (const set of (effFree || !allowPush ? [] : [allBelow.filter((o) => !isPinned(page, o)), allBelow])) {
      if (f >= target - 1e-4 || !set.length) continue;
      below = set;
      const fb = maxF(okB, target);
      if (fb > f + 0.004) { f = fb; mode = set; push = pushFor(geom(fb)); }
    }
  }
  const g = geom(f);
  return {
    id, f, s: s0 * f, x: g.x, y: g.y, w: g.w, h: g.h, push, pushIds: mode === 'A' ? [] : mode.map((o) => o.id),
    clamped: Math.abs(f - target) > 1e-3, unchanged: Math.abs(f - 1) < 0.003,
  };
}
export function applyResizePlan(page, plan, magnet = false) {
  void magnet;
  if (!plan || plan.unchanged) return false;
  const b = findBlock(page, plan.id);
  if (!b || b.bgLocked) return false;
  const set = new Set(plan.pushIds);
  page.blocks.forEach((o) => { if (set.has(o.id) && !o.bgLocked) o.y += plan.push; });
  b.s = plan.s; b.x = plan.x; b.y = plan.y;
  // Mıknatıs is push-only: shrinking leaves the freed room untouched so the user
  // can pull lower blocks up manually if desired.
  return plan.push > 0.01 ? 'pushed' : plan.clamped ? 'clamped' : true;
}

// live Mıknatıs preview while a corner is dragged (push-only; no upward pull on shrink)
export function previewResize(page, plan, magnet) {
  void page; void plan; void magnet;
  return new Map();
}

export function planMultiResize(page, ids, k, hd, { free: forceFree = false } = {}) {
  const set = new Set(ids);
  const bs = (page.blocks || []).filter((b) => set.has(b.id) && !b.bgLocked);
  if (bs.length < 2) return null;
  const rects = bs.map((b) => ({ b, r: blockRect(b), s0: b.s || 1 }));
  const ux0 = Math.min(...rects.map((x) => x.r.x));
  const uy0 = Math.min(...rects.map((x) => x.r.y));
  const ux1 = Math.max(...rects.map((x) => x.r.x + x.r.w));
  const uy1 = Math.max(...rects.map((x) => x.r.y + x.r.h));
  const U = { x: ux0, y: uy0, w: ux1 - ux0, h: uy1 - uy0 };
  const ax = hd.includes('w') ? U.x + U.w : U.x;
  const ay = hd.includes('n') ? U.y + U.h : U.y;
  const minS = Math.min(...rects.map((x) => x.s0));
  const maxK = Math.max(5, Math.min(page.w / Math.max(1, U.w), page.h / Math.max(1, U.h)));
  const target = Math.max(0.2 / Math.max(0.1, minS), Math.min(k, maxK));
  const ok = (f) => rects.every(({ b, s0 }) => {
    const nx = ax + (b.x - ax) * f, ny = ay + (b.y - ay) * f, ns = s0 * f;
    if (forceFree || b.free) return nx >= -0.5 && ny >= -0.5 && nx + b.bw * ns <= page.w + 0.5 && ny + b.bh * ns <= page.h + 0.5;
    return !collides(page, b, { x: nx, y: ny, s: ns }, set);
  });
  let f = 1;
  if (target <= 1) {
    if (ok(target)) f = target;
    else {
      let lo = target, hi = 1;
      for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
      f = ok(hi) ? hi : 1;
    }
  } else {
    if (ok(target)) f = target;
    else {
      let lo = 1, hi = target;
      for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
      f = lo;
    }
  }
  const items = rects.map(({ b, s0 }) => ({
    id: b.id, x: ax + (b.x - ax) * f, y: ay + (b.y - ay) * f, s: s0 * f,
  }));
  return {
    ids: [...set], f, ax, ay, U,
    x: ax + (U.x - ax) * f, y: ay + (U.y - ay) * f, w: U.w * f, h: U.h * f,
    items, clamped: Math.abs(f - target) > 1e-3, unchanged: Math.abs(f - 1) < 0.003,
  };
}

export function applyMultiResizePlan(page, plan) {
  if (!plan || plan.unchanged) return false;
  for (const it of plan.items) {
    const b = findBlock(page, it.id);
    if (b && !b.bgLocked) { b.x = it.x; b.y = it.y; b.s = it.s; }
  }
  return plan.clamped ? 'clamped' : true;
}
