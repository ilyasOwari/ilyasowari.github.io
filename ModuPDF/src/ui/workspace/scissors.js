// "Böl ve Ayır" scissors: "Seçerek Böl" (target-locked box separation, default) +
// Detaylı modes (Horizontal / Vertical / 4-way cross `┼` / L-Cut) via fixed top bar.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { blockRect, findBlock } from '../../model/blockOps.js';
import { blockInk, snapCut, snapGlyphCutX } from '../../core/cutSnap.js';
import { Loupe } from './loupe.js';
import { syncSplitToolbar } from './splitToolbar.js';

const NEAR = 7; // px
const DRAG_BOX_PX = 5;
const EDGE_MIN_SLICE = 4; // pt

/**
 * Computes the separated slice rect when pushing one of the 4 edge handles
 * ('w' | 'e' | 'n' | 's') inward across block bounds `R`, routed through
 * `boxSeparate: true` so the exact same percentage-based word ownership applies.
 */
export function buildEdgeHandleSplitRect(R, dir, pt, blockId = null) {
  if (!R || !pt) return null;
  if (dir === 'w' || dir === 'e') {
    if (!(R.w > EDGE_MIN_SLICE * 2) || !(R.h > 0.5)) return null;
    if (pt.x <= R.x + EDGE_MIN_SLICE || pt.x >= R.x + R.w - EDGE_MIN_SLICE) return null;
    const cx = Math.max(R.x + EDGE_MIN_SLICE, Math.min(R.x + R.w - EDGE_MIN_SLICE, pt.x));
    return dir === 'w'
      ? { x: R.x, y: R.y, w: cx - R.x, h: R.h, boxSeparate: true, ...(blockId ? { blockId } : {}) }
      : { x: cx, y: R.y, w: R.x + R.w - cx, h: R.h, boxSeparate: true, ...(blockId ? { blockId } : {}) };
  }
  if (dir === 'n' || dir === 's') {
    if (!(R.h > EDGE_MIN_SLICE * 2) || !(R.w > 0.5)) return null;
    if (pt.y <= R.y + EDGE_MIN_SLICE || pt.y >= R.y + R.h - EDGE_MIN_SLICE) return null;
    const cy = Math.max(R.y + EDGE_MIN_SLICE, Math.min(R.y + R.h - EDGE_MIN_SLICE, pt.y));
    return dir === 'n'
      ? { x: R.x, y: R.y, w: R.w, h: cy - R.y, boxSeparate: true, ...(blockId ? { blockId } : {}) }
      : { x: R.x, y: cy, w: R.w, h: R.y + R.h - cy, boxSeparate: true, ...(blockId ? { blockId } : {}) };
  }
  return null;
}

export class Scissors {
  constructor(view, app) {
    this.view = view; this.app = app;
    this.layer = h('div', { class: 'sc-layer' });
    this.dyn = null;
    this.state = null; // null | {b, R, P, axis?, E?} for L-cut mode
    this.axis = 'h'; // 'h' | 'v'
    this.mode = 'box'; // 'box' | 'line' | 'cross' | 'lcut'
    this.lastPt = null;
    this.boxDrag = null;
    this.loupe = new Loupe(view);
    this.focusId = null;
    view.el.addEventListener('pointermove', (e) => { if (this.on() && !this.boxDrag) this.hover(e); });
    view.el.addEventListener('pointerleave', () => { if (this.on() && !this.state && !this.boxDrag) { this.clear(); if (this.focusId) this.renderFocusFrame(); } if (!this.boxDrag) this.loupe.hide(); });
    this.onKey = (e) => {
      if (!this.on()) return;
      if (e.key === ' ' || e.key === 'Tab') {
        e.preventDefault(); e.stopPropagation();
        if (this.mode === 'box') { this.mode = 'line'; this.axis = 'h'; }
        else if (this.mode === 'line' && this.axis === 'h') { this.axis = 'v'; }
        else if (this.mode === 'line' && this.axis === 'v') { this.mode = 'cross'; }
        else { this.mode = 'box'; this.axis = 'h'; }
        this.state = null;
        if (this.app) { this.app._splitMode = this.mode; this.app._splitAxis = this.axis; }
        this.view.el.classList.toggle('split-box-mode', this.mode === 'box');
        syncSplitToolbar(this.app);
        if (this.lastPt) this.renderHoverAt(this.lastPt);
        else { this.ensure(); this.renderFocusFrame(); }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (this.state || this.boxDrag) this.cancel();
        else { this.cancel(); this.app.setTool('select'); }
      }
    };
    document.addEventListener('keydown', this.onKey, true);
  }
  destroy() {
    document.removeEventListener('keydown', this.onKey, true);
    if (this.boxDrag && this.boxDrag.cleanup) this.boxDrag.cleanup();
    try { this.cancel(); } catch { /* */ }
    try { this.loupe.hide(); } catch { /* */ }
  }
  on() { return this.app.session && this.app.session.tool === 'split' && this.view.page.blocks; }
  rawPt(e) {
    const r = this.view.el.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.view.z, y: (e.clientY - r.top) / this.view.z };
  }
  pt(e) {
    const p = this.rawPt(e);
    const fb = this.focusId && findBlock(this.view.page, this.focusId);
    if (fb && !(fb._cleanBg || fb._ghostBg)) {
      const R = blockRect(fb), m = 16;
      if (p.x >= R.x - m && p.x <= R.x + R.w + m && p.y >= R.y - m && p.y <= R.y + R.h + m) {
        p.x = Math.min(Math.max(p.x, R.x), R.x + R.w); p.y = Math.min(Math.max(p.y, R.y), R.y + R.h); p.focus = fb;
      }
    }
    return p;
  }
  snapped(b, p) {
    if (!b || b._pageCut) return { x: p.x, y: p.y };
    const R = blockRect(b);
    const key = b.id + ':' + this.view.page.version;
    if (this.inkKey !== key) {
      this.inkKey = key;
      try { this.ink = blockInk(this.app.session, this.view.page, b, { textOnly: true }); } catch { this.ink = []; }
    }
    const y = snapCut(this.ink, 'h', p.y, R.x, R.x + R.w, R.y, R.y + R.h);
    const x = snapGlyphCutX(this.ink, p.x, R.y, R.y + R.h, R.x, R.x + R.w, { focusY: p.y });
    return { x, y };
  }
  blockAt(p) {
    if (p.focus) return p.focus;
    const hit = (this.view.page.blocks || []).slice().reverse().find((b) => {
      if (!b || b._cleanBg || b._ghostBg) return false;
      const r = blockRect(b);
      return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
    });
    if (hit) return hit;
    return { id: null, _pageCut: true, R: { x: 0, y: 0, w: this.view.page.w, h: this.view.page.h } };
  }
  rectOf(b) { return b && b._pageCut ? b.R : blockRect(b); }
  cancel() {
    if (this.boxDrag && this.boxDrag.cleanup) this.boxDrag.cleanup();
    this.boxDrag = null;
    this.state = null; this.sig = null; this.clear(); this.loupe.hide();
  }
  clear() { this.layer.textContent = ''; this.layer.remove(); }
  ensure(keep = false) {
    if (this.layer.parentNode !== this.view.el) this.view.el.append(this.layer);
    if (!keep) { this.layer.textContent = ''; this.dyn = h('div', { class: 'sc-dyn' }); this.layer.append(this.dyn); }
    else this.dyn.textContent = '';
  }

  // ---- drawing helpers (page coords -> px) ----
  line(x0, y0, x1, y1, cls = '') {
    const z = this.view.z;
    const hz = Math.abs(y1 - y0) < 0.01;
    const el = h('div', { class: 'sc-line ' + (hz ? 'h ' : 'v ') + cls });
    Object.assign(el.style, hz ? { left: Math.min(x0, x1) * z + 'px', top: y0 * z + 'px', width: Math.abs(x1 - x0) * z + 'px' }
      : { left: x0 * z + 'px', top: Math.min(y0, y1) * z + 'px', height: Math.abs(y1 - y0) * z + 'px' });
    (this.target || this.layer).append(el);
  }
  reticle(x, y) {
    const z = this.view.z;
    const el = h('div', { class: 'sc-reticle' });
    el.style.left = x * z + 'px'; el.style.top = y * z + 'px';
    (this.target || this.layer).append(el);
  }
  label(x, y, text, onClick, testid, cls = '') {
    const z = this.view.z;
    const el = h('button', { class: 'sc-label' + (onClick ? ' act' : '') + (cls ? ' ' + cls : ''), 'data-testid': testid || '' }, text);
    el.style.left = x * z + 'px'; el.style.top = y * z + 'px';
    if (onClick) {
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
      el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    }
    (this.target || this.layer).append(el);
    return el;
  }
  setMode(mode, axis = this.axis) {
    const isMob = !!(this.app && this.app.isMobileUi && this.app.isMobileUi());
    this.mode = isMob ? 'box' : (mode || 'box');
    this.axis = axis || 'h';
    this.state = null;
    this.sig = null;
    if (this.mode === 'box') this.loupe.hide();
    if (this.on()) {
      if (this.lastPt) this.renderHoverAt(this.lastPt);
      else { this.ensure(); this.renderFocusFrame(); }
    }
  }
  renderFocusFrame() {
    if (!this.focusId) return;
    const fb = findBlock(this.view.page, this.focusId);
    if (!fb || fb._cleanBg || fb._ghostBg) return;
    if (this.layer.parentNode !== this.view.el) this.ensure();
    const R = blockRect(fb);
    const z = this.view.z;
    const fr = h('div', {
      class: 'sc-focus-frame',
      style: { left: R.x * z + 'px', top: R.y * z + 'px', width: R.w * z + 'px', height: R.h * z + 'px' },
    });
    this.layer.append(fr);
  }
  placeLabels(R, P, lh, lv) {
    const z = this.view.z;
    const hit = () => { const a = lh.getBoundingClientRect(), b = lv.getBoundingClientRect(); return a.left < b.right + 4 && b.left < a.right + 4 && a.top < b.bottom + 4 && b.top < a.bottom + 4; };
    if (!hit()) return;
    lv.style.top = Math.max(R.y * z, (R.y + R.h) * z - lv.offsetHeight - 2) + 'px';
    if (!hit()) return;
    lh.style.left = Math.max(R.x * z, (R.x + R.w) * z - lh.offsetWidth - 2) + 'px';
    if (!hit()) return;
    lv.style.top = (R.y + 2) * z + 'px';
  }
  dot(x, y) { const z = this.view.z; const d = h('div', { class: 'sc-dot' }); d.style.left = x * z + 'px'; d.style.top = y * z + 'px'; (this.target || this.layer).append(d); }

  // ---- interaction ----
  renderHoverAt(p) {
    const st = this.state;
    if (!st) {
      const b = this.blockAt(p);
      const R = this.rectOf(b);
      const q = this.snapped(b, p);
      this.sig = null;
      this.ensure();
      if (this.mode === 'box') {
        this.loupe.hide();
        this.renderFocusFrame();
        return;
      }
      if (this.mode === 'line') {
        if (this.axis === 'h') {
          this.line(R.x, q.y, R.x + R.w, q.y);
          this.reticle(q.x, q.y);
          this.label(R.x + 2, q.y, t('cutHere'), null, '', 'h');
        } else {
          this.line(q.x, R.y, q.x, R.y + R.h);
          this.reticle(q.x, q.y);
          this.label(q.x, R.y + 2, t('cutHere'), null, '', 'v');
        }
        this.renderFocusFrame();
        this.loupe.show(q, R, this.axis);
        return;
      }
      if (this.mode === 'cross') {
        this.line(R.x, q.y, R.x + R.w, q.y, 'cross');
        this.line(q.x, R.y, q.x, R.y + R.h, 'cross');
        this.reticle(q.x, q.y);
        this.placeLabels(R, q, this.label(R.x + 2, q.y, '┼', null, '', 'h'), this.label(q.x, R.y + 2, t('cutHere'), null, '', 'v'));
        this.renderFocusFrame();
        this.loupe.show(q, R, 'both');
        return;
      }
      this.line(R.x, q.y, R.x + R.w, q.y); this.line(q.x, R.y, q.x, R.y + R.h);
      this.reticle(q.x, q.y);
      this.placeLabels(R, q, this.label(R.x + 2, q.y, t('cutHere'), null, '', 'h'), this.label(q.x, R.y + 2, t('cutHere'), null, '', 'v'));
      this.renderFocusFrame();
      this.loupe.show(q, R, 'both');
      return;
    }
    this.drawState(p);
    this.loupe.show(st.E ? { x: st.axis === 'h' ? st.E.x : p.x, y: st.axis === 'h' ? p.y : st.E.y } : p, st.R, 'both');
  }
  hover(e) {
    if (e.target && e.target.closest && e.target.closest('.sc-bar')) return;
    const p = this.pt(e);
    this.lastPt = p;
    this.renderHoverAt(p);
  }
  drawState(p) {
    const st = this.state, R = st.R, P = st.P, z = this.view.z;
    const sig = JSON.stringify([P, st.E || null, st.axis || null, z]);
    if (this.sig !== sig || this.layer.parentNode !== this.view.el) {
      this.sig = sig;
      this.ensure();
      this.target = null;
      if (!st.E) {
        this.line(R.x, P.y, R.x + R.w, P.y, 'frozen'); this.line(P.x, R.y, P.x, R.y + R.h, 'frozen');
        this.placeLabels(R, P, this.label(R.x + 2, P.y, t('cutHere'), () => this.cutFull('h'), 'sc-cut-h', 'h'), this.label(P.x, R.y + 2, t('cutHere'), () => this.cutFull('v'), 'sc-cut-v', 'v'));
      } else {
        const seg = this.segment();
        this.line(seg.x0, seg.y0, seg.x1, seg.y1, 'frozen');
        this.dot(st.E.x, st.E.y);
      }
      this.renderFocusFrame();
      this.dsig = null;
    }
    this.target = this.dyn;
    try {
      if (!p) return;
      if (!st.E) {
        this.dyn.textContent = '';
        const nearH = Math.abs(p.y - P.y) * z < NEAR && Math.abs(p.x - P.x) * z > NEAR * 2 && p.x > R.x && p.x < R.x + R.w;
        const nearV = Math.abs(p.x - P.x) * z < NEAR && Math.abs(p.y - P.y) * z > NEAR * 2 && p.y > R.y && p.y < R.y + R.h;
        const q = this.snapped(st.b, p);
        if (nearH) { this.dot(q.x, P.y); this.label(q.x, P.y, t('cutUntil'), null, '', 'h').classList.add('until'); st.hoverE = { axis: 'h', x: q.x, y: P.y }; }
        else if (nearV) { this.dot(P.x, q.y); this.label(P.x, q.y, t('cutUntil'), null, '', 'v').classList.add('until'); st.hoverE = { axis: 'v', x: P.x, y: q.y }; }
        else st.hoverE = null;
        return;
      }
      const E = st.E;
      const dsig = st.axis === 'h' ? (p.y > E.y ? 'down' : 'up') : (p.x > E.x ? 'right' : 'left');
      if (this.dsig === dsig) return;
      this.dsig = dsig;
      this.dyn.textContent = '';
      if (st.axis === 'h') {
        const down = p.y > E.y;
        const y1 = down ? R.y + R.h : R.y;
        this.line(E.x, E.y, E.x, y1);
        this.label(E.x, (E.y + y1) / 2, t('cutHere'), () => this.carve(down ? 'down' : 'up'), 'sc-carve', 'v');
      } else {
        const right = p.x > E.x;
        const x1 = right ? R.x + R.w : R.x;
        this.line(E.x, E.y, x1, E.y);
        this.label((E.x + x1) / 2, E.y, t('cutHere'), () => this.carve(right ? 'right' : 'left'), 'sc-carve', 'h');
      }
    } finally { this.target = null; }
  }
  segment() {
    const { R, P, E, axis } = this.state;
    if (axis === 'h') return P.x <= E.x ? { x0: R.x, x1: E.x, y0: E.y, y1: E.y } : { x0: E.x, x1: R.x + R.w, y0: E.y, y1: E.y };
    return P.y <= E.y ? { x0: E.x, x1: E.x, y0: R.y, y1: E.y } : { x0: E.x, x1: E.x, y0: E.y, y1: R.y + R.h };
  }
  handleClickCut(p) {
    if (this.mode === 'cross') {
      const b = this.blockAt(p);
      const R = this.rectOf(b);
      const q = this.snapped(b, p);
      if (q.x <= R.x + 2 || q.x >= R.x + R.w - 2 || q.y <= R.y + 2 || q.y >= R.y + R.h - 2) return;
      this.finish({ mode: 'cross', cutX: q.x, cutY: q.y, blockId: b.id || null, bounds: R });
      return;
    }
    if (this.mode === 'line') {
      const b = this.blockAt(p);
      const R = this.rectOf(b);
      const q = this.snapped(b, p);
      if (this.axis === 'h') {
        if (q.y <= R.y + 2 || q.y >= R.y + R.h - 2) return;
        if (b.id) {
          this.finish({ x: R.x, y: R.y, w: R.w, h: q.y - R.y, boxSeparate: true, blockId: b.id });
        } else {
          this.finish({ x: R.x - 1, y: q.y, w: R.w + 2, h: R.y + R.h - q.y + 1 });
        }
      } else {
        if (q.x <= R.x + 2 || q.x >= R.x + R.w - 2) return;
        if (b.id) {
          this.finish({ x: R.x, y: R.y, w: q.x - R.x, h: R.h, boxSeparate: true, blockId: b.id });
        } else {
          this.finish({ x: q.x, y: R.y - 1, w: R.x + R.w - q.x + 1, h: R.h + 2, clickY: p.y });
        }
      }
      return;
    }
    const st = this.state;
    if (st && !st.E && st.hoverE) { this.state = { ...st, axis: st.hoverE.axis, E: { x: st.hoverE.x, y: st.hoverE.y } }; this.drawState(p); return; }
    if (st && st.E) {
      const E = st.E;
      if (st.axis === 'h' && Math.abs(p.x - E.x) * this.view.z < NEAR) { this.carve(p.y > E.y ? 'down' : 'up'); return; }
      if (st.axis === 'v' && Math.abs(p.y - E.y) * this.view.z < NEAR) { this.carve(p.x > E.x ? 'right' : 'left'); return; }
    }
    const b = this.blockAt(p);
    const q = this.snapped(b, p);
    this.state = { b, R: this.rectOf(b), P: { x: q.x, y: q.y } };
    this.drawState(null);
  }
  startEdgeHandleSplit(e, blk, dir) {
    const R = blockRect(blk);
    const z = this.view.z;
    const horiz = dir === 'n' || dir === 's';
    let curRect = null;
    this.clear();
    this.ensure();
    this.renderFocusFrame();
    this.loupe.hide();

    const clipEl = h('div', { class: 'sc-box-clip', 'data-testid': 'sc-edge-clip', hidden: true });
    const lineEl = h('div', { class: 'sc-line ' + (horiz ? 'h' : 'v'), 'data-testid': 'sc-edge-line', hidden: true });
    this.view.el.append(clipEl, lineEl);

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      clipEl.remove();
      lineEl.remove();
      this.boxDrag = null;
    };
    const onMove = (ev) => {
      const p2 = this.rawPt(ev);
      curRect = buildEdgeHandleSplitRect(R, dir, p2, blk.id);
      if (!curRect) {
        clipEl.hidden = true;
        lineEl.hidden = true;
        return;
      }
      clipEl.hidden = false;
      lineEl.hidden = false;
      Object.assign(clipEl.style, { left: curRect.x * z + 'px', top: curRect.y * z + 'px', width: curRect.w * z + 'px', height: curRect.h * z + 'px' });
      if (horiz) {
        const cutY = dir === 'n' ? curRect.y + curRect.h : curRect.y;
        Object.assign(lineEl.style, { left: R.x * z + 'px', top: cutY * z + 'px', width: R.w * z + 'px' });
      } else {
        const cutX = dir === 'w' ? curRect.x + curRect.w : curRect.x;
        Object.assign(lineEl.style, { left: cutX * z + 'px', top: R.y * z + 'px', height: R.h * z + 'px' });
      }
    };
    const onCancel = () => { cleanup(); if (this.lastPt) this.renderHoverAt(this.lastPt); else if (this.focusId) this.renderFocusFrame(); };
    const onUp = () => {
      const finalRect = curRect;
      cleanup();
      if (finalRect) {
        this.finish(finalRect);
        return;
      }
      if (this.lastPt) this.renderHoverAt(this.lastPt); else if (this.focusId) this.renderFocusFrame();
    };
    this.boxDrag = { cleanup };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
  }
  down(e) {
    if (e.target && e.target.closest && e.target.closest('.sc-bar')) return;
    if (this.state) { this.handleClickCut(this.pt(e)); return; }
    const handleEl = e.target && e.target.closest && e.target.closest('.handle[data-handle]');
    const handleDir = handleEl && handleEl.dataset ? handleEl.dataset.handle : null;
    if (this.mode === 'box' && (handleDir === 'w' || handleDir === 'e' || handleDir === 'n' || handleDir === 's')) {
      const blkEl = handleEl.closest('.block');
      const blkId = (blkEl && blkEl.dataset && blkEl.dataset.blockId) || this.focusId;
      const blk = blkId ? findBlock(this.view.page, blkId) : null;
      if (blk && !blk._cleanBg && !blk._ghostBg) {
        this.focusId = blk.id;
        this.startEdgeHandleSplit(e, blk, handleDir);
        return;
      }
    }
    const startClient = { x: e.clientX, y: e.clientY };
    const startRaw = this.rawPt(e);
    const clickP = this.pt(e);
    const pw = this.view.page.w || 595, ph = this.view.page.h || 842;
    const lockedBlk = this.focusId ? findBlock(this.view.page, this.focusId) : null;
    const lockedR = lockedBlk && !lockedBlk._cleanBg && !lockedBlk._ghostBg ? blockRect(lockedBlk) : null;
    let dragging = false;
    let marqEl = null;
    let clipEl = null;
    let curBox = null;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      if (marqEl) marqEl.remove();
      if (clipEl) clipEl.remove();
      this.boxDrag = null;
    };
    const onMove = (ev) => {
      const dist = Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y);
      if (!dragging && dist < DRAG_BOX_PX) return;
      if (!dragging) {
        dragging = true;
        this.clear();
        if (lockedR) this.renderFocusFrame();
        this.loupe.hide();
        marqEl = h('div', { class: 'sc-box-marquee', 'data-testid': 'sc-box-marquee' }, h('span', { class: 'sc-box-badge' }, t('splitBoxLabel')));
        this.view.el.append(marqEl);
        if (lockedR) {
          clipEl = h('div', { class: 'sc-box-clip', 'data-testid': 'sc-box-clip' });
          this.view.el.append(clipEl);
        }
      }
      const p2 = this.rawPt(ev);
      const x0 = Math.max(0, Math.min(pw, Math.min(startRaw.x, p2.x)));
      const y0 = Math.max(0, Math.min(ph, Math.min(startRaw.y, p2.y)));
      const x1 = Math.max(0, Math.min(pw, Math.max(startRaw.x, p2.x)));
      const y1 = Math.max(0, Math.min(ph, Math.max(startRaw.y, p2.y)));
      curBox = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const z = this.view.z;
      Object.assign(marqEl.style, { left: x0 * z + 'px', top: y0 * z + 'px', width: curBox.w * z + 'px', height: curBox.h * z + 'px' });
      if (clipEl && lockedR) {
        const cx0 = Math.max(curBox.x, lockedR.x), cy0 = Math.max(curBox.y, lockedR.y);
        const cx1 = Math.min(curBox.x + curBox.w, lockedR.x + lockedR.w), cy1 = Math.min(curBox.y + curBox.h, lockedR.y + lockedR.h);
        if (cx1 > cx0 + 1 && cy1 > cy0 + 1) {
          clipEl.hidden = false;
          Object.assign(clipEl.style, { left: cx0 * z + 'px', top: cy0 * z + 'px', width: (cx1 - cx0) * z + 'px', height: (cy1 - cy0) * z + 'px' });
        } else {
          clipEl.hidden = true;
        }
      }
    };
    const onCancel = () => { cleanup(); if (this.lastPt) this.renderHoverAt(this.lastPt); else if (this.focusId) this.renderFocusFrame(); };
    const onUp = () => {
      const wasDrag = dragging, box = curBox;
      cleanup();
      if (wasDrag && box && box.w >= 6 && box.h >= 6) {
        if (lockedBlk && lockedR) {
          const cx0 = Math.max(box.x, lockedR.x), cy0 = Math.max(box.y, lockedR.y);
          const cx1 = Math.min(box.x + box.w, lockedR.x + lockedR.w), cy1 = Math.min(box.y + box.h, lockedR.y + lockedR.h);
          if (cx1 - cx0 >= 6 && cy1 - cy0 >= 6) {
            this.finish({ x: cx0, y: cy0, w: cx1 - cx0, h: cy1 - cy0, boxSeparate: true, blockId: lockedBlk.id });
            return;
          }
        } else {
          let bestBlk = null, bestR = null, bestArea = 0;
          for (const b of this.view.page.blocks || []) {
            if (!b || b._cleanBg || b._ghostBg || !Array.isArray(b.parts) || !b.parts.some((p) => p.src)) continue;
            const r = blockRect(b);
            const ix0 = Math.max(box.x, r.x), iy0 = Math.max(box.y, r.y);
            const ix1 = Math.min(box.x + box.w, r.x + r.w), iy1 = Math.min(box.y + box.h, r.y + r.h);
            const a = (ix1 > ix0 && iy1 > iy0) ? (ix1 - ix0) * (iy1 - iy0) : 0;
            if (a > bestArea) { bestArea = a; bestBlk = b; bestR = r; }
          }
          if (bestBlk && bestR) {
            const cx0 = Math.max(box.x, bestR.x), cy0 = Math.max(box.y, bestR.y);
            const cx1 = Math.min(box.x + box.w, bestR.x + bestR.w), cy1 = Math.min(box.y + box.h, bestR.y + bestR.h);
            if (cx1 - cx0 >= 6 && cy1 - cy0 >= 6) {
              this.finish({ x: cx0, y: cy0, w: cx1 - cx0, h: cy1 - cy0, boxSeparate: true, blockId: bestBlk.id });
              return;
            }
          }
        }
        if (this.lastPt) this.renderHoverAt(this.lastPt); else if (this.focusId) this.renderFocusFrame();
        return;
      }
      if (this.mode === 'box') {
        if (this.lastPt) this.renderHoverAt(this.lastPt); else if (this.focusId) this.renderFocusFrame();
        return;
      }
      this.handleClickCut(clickP);
    };
    this.boxDrag = { cleanup };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
  }
  cutFull(axis) {
    const { R, P } = this.state;
    const rect = axis === 'h' ? { x: R.x - 1, y: P.y, w: R.w + 2, h: R.y + R.h - P.y + 1 } : { x: P.x, y: R.y - 1, w: R.x + R.w - P.x + 1, h: R.h + 2 };
    this.finish(rect);
  }
  carve(dir) {
    const { R } = this.state;
    const s = this.segment();
    let rect;
    if (dir === 'down') rect = { x: s.x0, y: s.y0, w: s.x1 - s.x0, h: R.y + R.h - s.y0 + 1 };
    else if (dir === 'up') rect = { x: s.x0, y: R.y - 1, w: s.x1 - s.x0, h: s.y0 - R.y + 1 };
    else if (dir === 'right') rect = { x: s.x0, y: s.y0, w: R.x + R.w - s.x0 + 1, h: s.y1 - s.y0 };
    else rect = { x: R.x - 1, y: s.y0, w: s.x0 - R.x + 1, h: s.y1 - s.y0 };
    if (rect.x <= R.x + 0.01) { rect.w += rect.x - (R.x - 1); rect.x = R.x - 1; }
    if (rect.x + rect.w >= R.x + R.w - 0.01) rect.w = R.x + R.w + 1 - rect.x;
    if (rect.y <= R.y + 0.01) { rect.h += rect.y - (R.y - 1); rect.y = R.y - 1; }
    if (rect.y + rect.h >= R.y + R.h - 0.01) rect.h = R.y + R.h + 1 - rect.y;
    this.finish(rect);
  }
  finish(rect) {
    const page = this.view.page;
    this.cancel();
    this.app.splitArea(page, rect);
  }
}
