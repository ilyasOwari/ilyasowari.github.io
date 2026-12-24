// Continuous vertical scroll of all pages, lazy rendering, zoom.
import { h, clear } from '../common/dom.js';
import { PageView } from './pdfPageView.js';
import { attachInteractions } from './interactions.js';
import { attachPinchZoom } from './pinchZoom.js';
import { blockRect } from '../../model/blockOps.js';
import { isFlatScanPage, selectBlocksOrCutout } from '../../engines/image/scanRegionOps.js';

export class Workspace {
  constructor(el, app) {
    this.el = el; this.app = app; this.views = new Map();
    this.io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const v = this.views.get(en.target.dataset.pageId);
        if (v) v.setVisible(en.isIntersecting);
      }
    }, { root: el, rootMargin: (typeof document !== 'undefined' && ((document.body && document.body.classList.contains('mobile-ui')) || /iPhone|iPad|iPod|Android|Mobile/i.test(String(navigator.userAgent || '')))) ? '140px 0px' : '350px 0px' });
    el.addEventListener('scroll', () => { this.app.bus.emit('scroll'); }, { passive: true });
    // fix199: a finger pan counts as scrolling too, so background analysis waits
    el.addEventListener('touchmove', () => { if (this.app.storyQueue) this.app.storyQueue.noteActivity(); }, { passive: true });
    el.addEventListener('pointermove', (e) => {
      // fix199: touch pans never need hover points; skip layout reads while scrolling
      if (e.pointerType === 'touch') return;
      const pgEl = e.target && e.target.closest ? e.target.closest('.page') : null;
      const v = pgEl ? this.views.get(pgEl.dataset.pageId) : null;
      if (v && v.z > 0) {
        const r = pgEl.getBoundingClientRect();
        this.app.hoverPoint = { page: v.page, pt: { x: (e.clientX - r.left) / v.z, y: (e.clientY - r.top) / v.z }, at: Date.now() };
      } else {
        this.app.hoverPoint = null;
      }
    }, { passive: true });
    el.addEventListener('pointerleave', () => { this.app.hoverPoint = null; });
    // browser zoom / moving to another screen changes the pixel ratio: the
    // pages were rasterised for the old one and would stay stretched (blurry)
    const effDpr = () => Math.min((window.devicePixelRatio || 1) * (window.visualViewport ? Math.max(1, window.visualViewport.scale || 1) : 1), 3);
    let dprT = 0, lastDpr = effDpr();
    const onDpr = () => {
      clearTimeout(dprT);
      dprT = setTimeout(() => {
        const d = effDpr();
        if (Math.abs(d - lastDpr) < 0.02) return;
        lastDpr = d;
        for (const v of this.views.values()) if (v.visible) v.render();
      }, 150);
    };
    const watchDpr = () => {
      if (!window.matchMedia) return;
      window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => { onDpr(); watchDpr(); }, { once: true });
    };
    window.addEventListener('resize', onDpr);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onDpr);
    watchDpr();
    this.wireEmptySpaceMarquee();
    this._unpinch = attachPinchZoom(this, app);
  }
  wireEmptySpaceMarquee() {
    const el = this.el;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.app.busy || !this.app.session) return;
      if (this.app.isMobileUi && this.app.isMobileUi() && this.app.sidebar && !this.app.sidebar.collapsed) this.app.sidebar.setCollapsed(true);
      if (e.target.closest('.page, .ftb, .ctx, .it-pop, .modal-back, .m-topbar, .m-dock, .m-pills, .m-sheet-backdrop, .text-only-banner, button, input, select, textarea, a, label')) return;
      this.app.hideContextMenu();
      const tool = this.app.session.tool;
      if (e.pointerType === 'touch') {
        if (!this.app.mobileMultiSelect && this.app.session.selection.ids.size) this.app.select(null, []);
        return;
      }
      if (tool !== 'select' && tool !== 'marquee') {
        if (tool === 'crop' || tool === 'insertSpot') this.app.setTool('select');
        if (this.app.session.selection.ids.size) this.app.select(null, []);
        return;
      }
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const sx0 = e.clientX, sy0 = e.clientY;
      const ws0 = el.getBoundingClientRect();
      const wx0 = (sx0 - ws0.left) + el.scrollLeft, wy0 = (sy0 - ws0.top) + el.scrollTop;
      const box = h('div', { class: 'marquee ws-marquee' });
      let shown = false, moved = false;
      const boxAt = (ev) => {
        const ws = el.getBoundingClientRect();
        const wx1 = (ev.clientX - ws.left) + el.scrollLeft, wy1 = (ev.clientY - ws.top) + el.scrollTop;
        return {
          left: Math.min(wx0, wx1), top: Math.min(wy0, wy1),
          w: Math.abs(wx1 - wx0), h: Math.abs(wy1 - wy0),
          cx0: Math.min(ws.left + wx0 - el.scrollLeft, ev.clientX),
          cy0: Math.min(ws.top + wy0 - el.scrollTop, ev.clientY),
          cx1: Math.max(ws.left + wx0 - el.scrollLeft, ev.clientX),
          cy1: Math.max(ws.top + wy0 - el.scrollTop, ev.clientY),
        };
      };
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const r = boxAt(ev);
        if (!moved && Math.hypot(r.w, r.h) < 4) return;
        moved = true;
        if (!shown) { el.append(box); shown = true; }
        Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.w + 'px', height: r.h + 'px' });
      };
      const done = (ev, cancelled = false) => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        window.removeEventListener('keydown', key, true);
        try { el.releasePointerCapture(e.pointerId); } catch { /* */ }
        box.remove();
        if (cancelled || !moved) { this.app.select(null, []); return; }
        const r = boxAt(ev);
        let bestPage = null, bestIds = [], bestScore = 0;
        let bestFlatPage = null, bestFlatRect = null, bestFlatScore = 0;
        for (const v of this.views.values()) {
          const pr = v.el.getBoundingClientRect();
          const ox0 = Math.max(r.cx0, pr.left), oy0 = Math.max(r.cy0, pr.top);
          const ox1 = Math.min(r.cx1, pr.right), oy1 = Math.min(r.cy1, pr.bottom);
          if (ox1 <= ox0 || oy1 <= oy0) continue;
          this.app.session.ensurePage(v.page);
          const rx0 = (ox0 - pr.left) / v.z, ry0 = (oy0 - pr.top) / v.z;
          const rx1 = (ox1 - pr.left) / v.z, ry1 = (oy1 - pr.top) / v.z;
          const rw = rx1 - rx0, rh = ry1 - ry0;
          const pick = selectBlocksOrCutout(this.app.session, v.page, { x: rx0, y: ry0, w: rw, h: rh });
          const area = (ox1 - ox0) * (oy1 - oy0);
          if (pick.mode === 'select' && pick.ids.length && area > bestScore) { bestScore = area; bestPage = v.page; bestIds = pick.ids; }
          if (pick.mode === 'extract' && rw >= 8 && rh >= 8 && area > bestFlatScore && isFlatScanPage(this.app.session, v.page)) {
            bestFlatScore = area; bestFlatPage = v.page; bestFlatRect = { x: rx0, y: ry0, w: rw, h: rh };
          }
        }
        if (bestPage && bestIds.length) {
          if (this.app.floating) {
            const pr = this.views.get(bestPage.id).el.getBoundingClientRect();
            this.app.floating.setAnchor(bestPage.id, { x: (ev.clientX - pr.left) / this.views.get(bestPage.id).z, y: (ev.clientY - pr.top) / this.views.get(bestPage.id).z });
          }
          this.app.select(bestPage, bestIds);
        } else if (bestFlatPage && bestFlatRect && this.app.extractScanRegion) {
          const bv = this.views.get(bestFlatPage.id);
          const pr = bv ? bv.el.getBoundingClientRect() : null;
          const anchor = pr ? { x: (e.clientX - pr.left) / bv.z, y: (e.clientY - pr.top) / bv.z } : null;
          this.app.extractScanRegion(bestFlatPage, bestFlatRect, { eraseUnder: false, anchor });
        } else {
          this.app.select(null, []);
        }
      };
      const up = (ev) => { if (ev.pointerId === undefined || ev.pointerId === e.pointerId) done(ev, false); };
      const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); done(e, true); } };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      window.addEventListener('keydown', key, true);
    });
  }
  build() {
    for (const v of this.views.values()) { this.io.unobserve(v.el); v.destroy(); }
    this.io.disconnect();
    clear(this.el);
    this.views.clear();
    this.pagesEl = h('div', { class: 'pages' });
    this.el.append(this.pagesEl);
    this.sync();
  }
  sync() {
    const pages = this.app.session.pages;
    const keep = new Map();
    pages.forEach((p, i) => {
      let v = this.views.get(p.id);
      const isNew = !v;
      if (isNew) { v = new PageView(this.app, p); attachInteractions(v, this.app); }
      v.page = p;
      v.layout(i);
      keep.set(p.id, v);
      this.pagesEl.append(v.el); // re-append keeps order
      if (isNew) this.io.observe(v.el);
    });
    for (const [id, v] of this.views) if (!keep.has(id)) { this.io.unobserve(v.el); v.destroy(); }
    this.views = keep;
  }
  view(pageId) { return this.views.get(pageId); }
  relayout() {
    let i = 0;
    for (const v of this.views.values()) { v.layout(i++); v.rendered = null; }
    for (const v of this.views.values()) if (v.visible) v.render();
  }
  // 60fps GPU-accelerated interactive zoom (Ctrl+Wheel / +/- buttons):
  // scales pagesEl instantly with CSS transform without triggering pdf.js mid-gesture,
  // then commits crisp layout + single raster pass ~150ms after zooming settles.
  zoomPreview(targetZ, anchor) {
    const z = Math.max(0.25, Math.min(4, targetZ));
    const el = this.el;
    const ax = anchor ? anchor.x : el.clientWidth / 2;
    const ay = anchor ? anchor.y : el.clientHeight / 2;
    if (!this._gpuZoom) {
      const startZ = this.app.zoom || 1;
      const wr = el.getBoundingClientRect();
      const pr = this.pagesEl ? this.pagesEl.getBoundingClientRect() : wr;
      const ox = (wr.left + ax) - pr.left;
      const oy = (wr.top + ay) - pr.top;
      if (this.pagesEl) {
        this.pagesEl.style.transformOrigin = `${ox}px ${oy}px`;
        this.pagesEl.style.willChange = 'transform';
      }
      this._gpuZoom = { startZ, targetZ: z, anchor: { x: ax, y: ay }, timer: 0 };
    } else {
      this._gpuZoom.targetZ = z;
      this._gpuZoom.anchor = { x: ax, y: ay };
      clearTimeout(this._gpuZoom.timer);
    }
    const ratio = z / Math.max(0.05, this._gpuZoom.startZ);
    if (this.pagesEl) this.pagesEl.style.transform = `scale(${ratio.toFixed(4)})`;
    // Update displayed zoom percentage immediately without waiting for commit
    if (this.app.ribbon && this.app.ribbon.zval) this.app.ribbon.zval.textContent = Math.round(z * 100) + '%';
    this._gpuZoom.timer = setTimeout(() => this.commitGpuZoom(), 150);
  }
  commitGpuZoom() {
    const g = this._gpuZoom;
    if (!g) return;
    clearTimeout(g.timer);
    this._gpuZoom = null;
    if (this.pagesEl) {
      this.pagesEl.style.transform = '';
      this.pagesEl.style.transformOrigin = '';
      this.pagesEl.style.willChange = '';
    }
    this.setZoom(g.targetZ, g.anchor);
  }
  setZoom(z, anchor) {
    if (this._gpuZoom) {
      clearTimeout(this._gpuZoom.timer);
      this._gpuZoom = null;
      if (this.pagesEl) {
        this.pagesEl.style.transform = '';
        this.pagesEl.style.transformOrigin = '';
        this.pagesEl.style.willChange = '';
      }
    }
    z = Math.max(0.25, Math.min(4, z));
    const el = this.el;
    const oldZ = this.app.zoom || 1;
    const ax = anchor ? anchor.x : el.clientWidth / 2, ay = anchor ? anchor.y : el.clientHeight / 2;
    const toX = anchor && Number.isFinite(anchor.toX) ? anchor.toX : ax;
    const toY = anchor && Number.isFinite(anchor.toY) ? anchor.toY : ay;
    const wr0 = el.clientWidth > 0 && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    let anchorView = null, ptX = 0, ptY = 0;
    if (wr0 && this.views.size) {
      const qx = wr0.left + ax, qy = wr0.top + ay;
      let bestDist = Infinity;
      for (const v of this.views.values()) {
        const pr = v.el.getBoundingClientRect();
        if (!(pr.width > 0 && pr.height > 0)) continue;
        if (qy >= pr.top && qy <= pr.bottom) { anchorView = v; bestDist = 0; break; }
        const d = qy < pr.top ? pr.top - qy : qy - pr.bottom;
        if (d < bestDist) { bestDist = d; anchorView = v; }
      }
      if (anchorView) {
        const pr0 = anchorView.el.getBoundingClientRect();
        ptX = (qx - pr0.left) / Math.max(0.05, oldZ);
        ptY = (qy - pr0.top) / Math.max(0.05, oldZ);
      }
    }
    const fx = (el.scrollLeft + ax) / Math.max(1, el.scrollWidth), fy = (el.scrollTop + ay) / Math.max(1, el.scrollHeight);
    this.app.zoom = z;
    let i = 0;
    for (const v of this.views.values()) {
      v.layout(i++);
      if (v.rendered && v.blockEls && v.blockEls.size) v.rescaleVisuals(oldZ);
      if (v._canSkipZoomRepaint && v._canSkipZoomRepaint()) {
        v.rendered.z = z;
      } else if (v.rendered) {
        const nextScale = v.scale;
        // Same quantized raster scale tier: rescaled DOM/SVG is already razor-sharp,
        // skip full pdf.js raster rebuild completely!
        if (Math.abs((v.rendered.scale || 0) - nextScale) < 0.01) {
          v.rendered.z = z;
        } else {
          // Keep existing rendered elements glued to the new zoom while crisp raster renders in background
          v.rendered.z = z;
        }
      }
    }
    if (anchorView && wr0) {
      const pr1 = anchorView.el.getBoundingClientRect();
      el.scrollLeft += (pr1.left + ptX * z) - (wr0.left + toX);
      el.scrollTop += (pr1.top + ptY * z) - (wr0.top + toY);
    } else {
      el.scrollLeft = fx * el.scrollWidth - toX;
      el.scrollTop = fy * el.scrollHeight - toY;
    }
    const wr = el.clientHeight > 0 ? el.getBoundingClientRect() : null;
    for (const v of this.views.values()) {
      if (!v.visible && wr) {
        const pr = v.el.getBoundingClientRect();
        if (pr.height > 0 && pr.bottom > wr.top - 350 && pr.top < wr.bottom + 350) v.visible = true;
      }
      if (!v.visible) continue;
      if (v._canSkipZoomRepaint && v._canSkipZoomRepaint()) continue;
      if (!v.rendered || v.rendered.version !== v.page.version || Math.abs((v.rendered.scale || 0) - v.scale) >= 0.01) v.render();
    }
    this.app.bus.emit('zoom');
  }
  fitWidth(cap = 3) {
    const pages = this.app.session.pages;
    const maxW = Math.max(...pages.map((p) => p.w));
    const avail = this.el.clientWidth - 80 - 16;
    this.setZoom(Math.max(0.25, Math.min(cap, avail / maxW)));
  }
  // top-left of the visible part of a page (page coordinates)
  visibleTopOf(page) {
    const v = this.views.get(page.id); if (!v) return null;
    const r = v.el.getBoundingClientRect(), w = this.el.getBoundingClientRect();
    const y = Math.max(0, (w.top - r.top) / this.app.zoom) + 30;
    return { x: 40, y: Math.min(y, page.h - 60) };
  }
  visibleCenterOf(page, bw = 0, bh = 0) {
    const v = this.views.get(page.id); if (!v) return { x: Math.max(8, (page.w - bw) / 2), y: Math.max(8, (page.h - bh) / 2) };
    const r = v.el.getBoundingClientRect(), w = this.el.getBoundingClientRect(), z = this.app.zoom;
    const cx = (w.left + w.width / 2 - r.left) / z - bw / 2;
    const cy = (w.top + w.height / 2 - r.top) / z - bh / 2;
    return { x: Math.max(8, Math.min(page.w - bw - 8, cx)), y: Math.max(8, Math.min(page.h - bh - 8, cy)) };
  }
  // page under the middle of the visible workspace (null when it falls in a gap)
  pageAtCenter() {
    const w = this.el.getBoundingClientRect(), cx = w.left + w.width / 2, cy = w.top + w.height / 2;
    for (const v of this.views.values()) {
      const b = v.el.getBoundingClientRect();
      if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) return v.page;
    }
    return null;
  }
  currentPageId() {
    const r = this.el.getBoundingClientRect();
    let best = null, ba = -1;
    for (const v of this.views.values()) {
      const b = v.el.getBoundingClientRect();
      const a = Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top));
      if (a > ba) { ba = a; best = v.page.id; }
    }
    return best;
  }
  scrollToPage(id, smooth = false) {
    const v = this.views.get(id); if (!v) return;
    this.el.scrollTo({ top: v.el.offsetTop - 24, behavior: smooth ? 'smooth' : 'auto' });
  }
  reveal(page) {
    const v = this.views.get(page.id); if (!v) return;
    const r = this.el.getBoundingClientRect(), b = v.el.getBoundingClientRect();
    if (b.bottom < r.top || b.top > r.bottom) this.scrollToPage(page.id);
  }
  scrollToBlock(page, block) {
    const v = this.views.get(page.id); if (!v || !block) return;
    const z = this.app.zoom;
    const top = v.el.offsetTop + block.y * z;
    const bh = (block.bh || 40) * (block.s || 1) * z;
    const viewTop = this.el.scrollTop, viewBot = viewTop + this.el.clientHeight;
    if (top < viewTop + 24 || top + bh > viewBot - 24) {
      this.el.scrollTo({ top: Math.max(0, top - (this.el.clientHeight - bh) / 2), behavior: 'smooth' });
    }
  }
}
