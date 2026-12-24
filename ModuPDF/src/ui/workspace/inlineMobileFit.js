// fix206: mobile double-tap inline edit — show the whole edited text block on screen.
// If the block is wider than (or partly outside) the visible area, zoom the workspace out just
// enough so it fits with side padding; then scroll so the block sits in the upper safe zone,
// leaving room above for the B I U bar and below for the keyboard. Runs once per open.
export function computeInlineFitZoom(curZ, boxW, availW, minZ = 0.25) {
  if (!(boxW > 0) || !(availW > 0) || !(curZ > 0)) return curZ;
  if (boxW <= availW) return curZ;
  return Math.max(minZ, Math.min(curZ, curZ * (availW / boxW)));
}

function visibleArea(app) {
  const el = app.workspace.el;
  const wr = el.getBoundingClientRect();
  const vv = window.visualViewport;
  const vL = vv ? vv.offsetLeft || 0 : 0, vT = vv ? vv.offsetTop || 0 : 0;
  const vR = vv && vv.width ? vL + vv.width : window.innerWidth;
  const vB = vv && vv.height ? vT + vv.height : window.innerHeight;
  return { el, left: Math.max(wr.left, vL), right: Math.min(wr.right, vR), top: wr.top, bottom: Math.min(wr.bottom, vB) };
}

export function placeInlineInSafeZone(app, host) {
  if (!host || !host.isConnected || !app.workspace || !app.workspace.el) return;
  const va = visibleArea(app);
  const r = host.getBoundingClientRect();
  const pad = 12;
  // horizontal: centre the block if it does not fully fit or is cut off
  if (r.left < va.left + pad || r.right > va.right - pad) {
    va.el.scrollLeft += (r.left + r.right) / 2 - (va.left + va.right) / 2;
  }
  // vertical: upper safe zone — below the top bar with room for the B I U bar above the text
  let topSafe = va.top + 12;
  const tb = document.getElementById('mobile-topbar');
  const tr = tb && !tb.hidden ? tb.getBoundingClientRect() : null;
  if (tr && tr.height > 0) topSafe = Math.max(topSafe, tr.bottom + 6);
  const barH = 56;
  const target = topSafe + barH + 12;
  const r2 = host.getBoundingClientRect();
  const areaH = Math.max(80, va.bottom - target);
  // tall blocks: align top; otherwise place top at the safe-zone line (gentle move only if needed)
  const want = r2.height > areaH ? target : Math.min(target + Math.max(0, (areaH - r2.height) * 0.15), target + 40);
  if (Math.abs(r2.top - want) > 6) va.el.scrollTop += r2.top - want;
}

export function fitInlineForMobile(app, host) {
  try {
    if (!app || !host || !app.workspace || !app.workspace.el) return;
    const va = visibleArea(app);
    const r = host.getBoundingClientRect();
    const pad = 14;
    const availW = va.right - va.left - pad * 2;
    const z = app.zoom || 1;
    const cut = r.left < va.left + 2 || r.right > va.right - 2;
    const next = computeInlineFitZoom(z, r.width + (cut && r.width <= availW ? pad * 2 : 0), availW);
    if (next < z - 0.005 && typeof app.workspace.setZoom === 'function') app.workspace.setZoom(next);
    placeInlineInSafeZone(app, host);
    // keyboard slides up after focus: re-place once the visual viewport settles
    if (window.visualViewport) {
      const again = () => placeInlineInSafeZone(app, host);
      setTimeout(again, 350);
      setTimeout(again, 800);
    }
  } catch (e) { console.warn('inline fit', e); }
}

// fix206 (t493u): put the caret near the double-tapped point. `point` is in page pt; convert back to
// client px through the page element, then ask the browser which caret position is under it.
export function placeCaretNearPoint(view, paper, point) {
  try {
    if (!view || !view.el || !paper || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const pr = view.el.getBoundingClientRect();
    const z = view.z || 1;
    const cx = pr.left + point.x * z, cy = pr.top + point.y * z;
    const hr = paper.getBoundingClientRect();
    if (cx < hr.left - 24 || cx > hr.right + 24 || cy < hr.top - 24 || cy > hr.bottom + 24) return false;
    let range = null;
    const doc = paper.ownerDocument || document;
    if (typeof doc.caretRangeFromPoint === 'function') range = doc.caretRangeFromPoint(cx, cy);
    else if (typeof doc.caretPositionFromPoint === 'function') {
      const pos = doc.caretPositionFromPoint(cx, cy);
      if (pos && pos.offsetNode) { range = doc.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true); }
    }
    if (!range || !paper.contains(range.startContainer)) return false;
    const sel = doc.defaultView && doc.defaultView.getSelection ? doc.defaultView.getSelection() : null;
    if (!sel) return false;
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  } catch { return false; }
}
