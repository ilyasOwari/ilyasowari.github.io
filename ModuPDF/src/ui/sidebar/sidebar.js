// Left sidebar: "Sayfa 1, 2, 3" with thumbnails; add a blank page.
import { h, clear } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { renderPageThumbCanvas } from '../../engines/render/pdfjs.js';
import { fastYield } from '../../engines/story/storyScheduler.js';
import { imgSrc } from '../../core/imageStore.js';
import { askConfirmDeletePages } from '../modals/simpleModals.js';
import { toast } from '../common/toast.js';
import { openAddPageSheet, openPageActionsSheet } from '../mobile/mobileSheets.js';
import { goHomeFromSidebar, SB_BACK_ARROW_SVG } from './sidebarHome.js';

// fix196: first-open left "Sayfalar" hint stays visible ~2.8 s (was 550 ms); page tap still hides it immediately
export const PAGES_HINT_VISIBLE_MS = 2800;
export const SEEN_LEFT_DRAWER_KEY = 'pdfflow.seenLeftDrawerHint';
const TW = 100;
const THUMB_PX = 110;
export class Sidebar {
  constructor(el, app) {
    this.el = el; this.app = app; this.items = new Map(); this.timers = new Map();
    this.selected = new Set(); this.anchorId = null; this.collapsed = false; this.hasFocus = false;
    this.mobileMultiMode = false;
    this._thumbQueue = []; this._bgThumbTimer = 0; this._thumbBusy = false; this._thumbIo = null;
  }
  collapseForMobileStart() {
    let seen = false;
    try { seen = typeof localStorage !== 'undefined' && localStorage.getItem(SEEN_LEFT_DRAWER_KEY) === '1'; } catch { seen = true; }
    if (seen) { this.setCollapsed(true); return false; }
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(SEEN_LEFT_DRAWER_KEY, '1'); } catch { /* ignore */ }
    this.setCollapsed(false);
    if (this._hintTimer) clearTimeout(this._hintTimer);
    if (this._pulseTimer) clearTimeout(this._pulseTimer);
    this._hintTimer = setTimeout(() => {
      this._hintTimer = 0;
      if (!this.el || !this.el.isConnected) return;
      this.el.classList.add('sb-onboarding-slide');
      this.setCollapsed(true);
      if (this.expandStrip) {
        this.expandStrip.classList.remove('sb-hint-pulse');
        void this.expandStrip.offsetWidth;
        this.expandStrip.classList.add('sb-hint-pulse');
      }
      this._pulseTimer = setTimeout(() => {
        this._pulseTimer = 0;
        if (this.el) this.el.classList.remove('sb-onboarding-slide');
        if (this.expandStrip) this.expandStrip.classList.remove('sb-hint-pulse');
      }, 1300);
    }, PAGES_HINT_VISIBLE_MS);
    return true;
  }
  setCollapsed(v) {
    // fix196: a manual collapse/expand (page tap, tab click) cancels the pending first-open hint timer
    if (this._hintTimer) { clearTimeout(this._hintTimer); this._hintTimer = 0; }
    this.collapsed = !!v;
    if (this.collapsed && this.mobileMultiMode) this.setMobileMultiMode(false);
    this.applyCollapsedState();
    if (this.app.mobileShell) this.app.mobileShell.sync();
    if (!this.collapsed) {
      const cur = this.app.workspace && this.app.workspace.currentPageId ? this.app.workspace.currentPageId() : null;
      if (cur) {
        this.setActive(cur);
        const scrollCur = () => {
          const it = this.items.get(cur);
          if (it && it.el && it.el.scrollIntoView) it.el.scrollIntoView({ block: 'center' });
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(scrollCur);
        else scrollCur();
      }
    }
    if (this.app.floating) this.app.floating.show();
  }
  setMobileMultiMode(on) {
    this.mobileMultiMode = !!on;
    this.el.classList.toggle('is-mob-multi', this.mobileMultiMode);
    if (this.mobSelBtn) {
      this.mobSelBtn.classList.toggle('on', this.mobileMultiMode);
      this.mobSelBtn.textContent = this.mobileMultiMode ? t('mMultiDone') : t('select');
    }
    if (!this.mobileMultiMode) {
      const cur = this.app.workspace && this.app.workspace.currentPageId ? this.app.workspace.currentPageId() : null;
      this.selected.clear();
      if (cur) this.selected.add(cur);
    }
    this.syncSelection();
  }
  applyCollapsedState() {
    this.el.classList.toggle('collapsed', this.collapsed);
    if (this.headEl) this.headEl.hidden = this.collapsed;
    if (this.backBtn) this.backBtn.hidden = this.collapsed;
    if (this.actionsEl) this.actionsEl.hidden = this.collapsed;
    if (this.list) this.list.hidden = this.collapsed;
    if (this.addBtn) this.addBtn.hidden = this.collapsed;
    if (this.expandStrip) this.expandStrip.hidden = !this.collapsed;
  }
  render() {
    if (this._thumbIo) { this._thumbIo.disconnect(); this._thumbIo = null; }
    if (this._bgThumbTimer) { clearTimeout(this._bgThumbTimer); this._bgThumbTimer = 0; }
    this._thumbQueue = [];
    clear(this.el);
    this.list = h('div', { class: 'sb-list' });
    // fix198: mobile-only full-width pastel "Geri Dön" -> Welcome screen (hidden on desktop via CSS)
    this.backBtn = h('button', {
      type: 'button', class: 'sb-back-home', 'data-testid': 'sb-back-home', title: t('sbGoBack'),
      onclick: (e) => { e.stopPropagation(); goHomeFromSidebar(this.app); },
      html: SB_BACK_ARROW_SVG + '<span class="sb-back-label">' + t('sbGoBack') + '</span>',
    });
    this.mobSelBtn = h('button', {
      type: 'button', class: 'sb-mob-sel', 'data-testid': 'sb-mob-select',
      onclick: () => this.setMobileMultiMode(!this.mobileMultiMode),
    }, t('select'));
    this.selAllBtn = h('button', {
      type: 'button', class: 'sb-sel-all', 'data-testid': 'sb-select-all',
      onclick: () => this.toggleSelectAll(),
    }, t('selectAllPages'));
    this.bulkDelBtn = h('button', {
      type: 'button', class: 'sb-bulk-del', 'data-testid': 'sb-bulk-del', hidden: true,
      onclick: () => this.deleteSelected(),
      html: icon('trash', 'icon icon-xs') + `<span>${t('deletePages')}</span>`,
    });
    this.headEl = h('button', {
      type: 'button', class: 'sb-head', title: t('sbCollapseTip'), 'data-testid': 'sb-collapse',
      onclick: () => this.setCollapsed(true),
      html: `<span>${t('pages')}</span><span class="sb-arrow-pill">${icon('chevLeft', 'icon icon-xs sb-head-arrow')}</span>`,
    });
    this.actionsEl = h('div', { class: 'sb-actions' }, this.mobSelBtn, this.selAllBtn, this.bulkDelBtn);
    this.addBtn = h('button', {
      type: 'button', class: 'btn sb-add', 'data-testid': 'sb-add-page', 'data-tip': t('sbAddPage'),
      onclick: (e) => {
        e.stopPropagation();
        if (this.app.isMobileUi && this.app.isMobileUi()) {
          openAddPageSheet(this.app);
          return;
        }
        const r = this.addBtn.getBoundingClientRect();
        this.app.contextMenu.show(r.left, Math.max(8, r.top - 92), [
          { label: t('addBlank'), icon: 'page', cmd: 'blankPage' },
          { label: t('sbAddFromFile'), subLabel: t('sbAddFromFileSub'), icon: 'open', cmd: 'mergePdf' },
        ], { compact: true });
      },
      html: icon('plus', 'icon icon-sm') + `<span>${t('sbAddPage')}</span>`,
    });
    this.expandStrip = h('div', {
      class: 'sb-expand-strip', hidden: true, title: t('sbExpandTip'), 'data-testid': 'sb-expand',
      role: 'button', tabindex: '0',
      onclick: () => this.setCollapsed(false),
      // fix202: iPhone sometimes drops the synthesized click on this edge handle (several taps
      // needed). Open on touch pointerup; swallow the click that follows so it cannot land on a
      // page thumbnail of the just-opened drawer.
      onpointerdown: (e) => { e.stopPropagation(); },
      onpointerup: (e) => {
        if (e.pointerType === 'mouse' || (e.button !== undefined && e.button !== 0)) return;
        e.stopPropagation();
        if (!this.collapsed) return;
        this.setCollapsed(false);
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); done(); };
        const done = () => { document.removeEventListener('click', swallow, true); clearTimeout(tm); };
        document.addEventListener('click', swallow, true);
        const tm = setTimeout(done, 500);
      },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.setCollapsed(false); } },
      html: icon('chevRight', 'icon icon-sm'),
    });
    this.el.append(this.backBtn, this.headEl, this.actionsEl, this.list, this.addBtn, this.expandStrip);
    if (!this._ctxWired) {
      this._ctxWired = true;
      this.el.addEventListener('pointerdown', () => { this.hasFocus = true; });
      document.addEventListener('pointerdown', (e) => {
        if (!this.el.contains(e.target) && !e.target.closest?.('#overlay-root,.ctx')) this.hasFocus = false;
      }, true);
      let fileDropLine = null, fileDropIdx = null;
      const clearFileDrop = () => { if (fileDropLine) { fileDropLine.remove(); fileDropLine = null; } fileDropIdx = null; };
      this.el.addEventListener('dragover', (e) => {
        if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
        e.preventDefault();
        if (!this.list || this.collapsed) return;
        const items = [...this.list.querySelectorAll('.sb-item')];
        let idx = items.length;
        for (let i = 0; i < items.length; i++) {
          const r = items[i].getBoundingClientRect();
          if (e.clientY < (r.top + r.bottom) / 2) { idx = i; break; }
        }
        fileDropIdx = idx;
        if (!fileDropLine) fileDropLine = h('div', { class: 'sb-drop-line' });
        fileDropLine.dataset.badge = t('sbDropAt').replace('{n}', String(idx + 1));
        if (idx < items.length) this.list.insertBefore(fileDropLine, items[idx]);
        else this.list.append(fileDropLine);
      });
      this.el.addEventListener('dragleave', (e) => {
        if (!this.el.contains(e.relatedTarget)) clearFileDrop();
      });
      this.el.addEventListener('drop', (e) => {
        const idx = fileDropIdx;
        clearFileDrop();
        const fs = [...(e.dataTransfer?.files || [])];
        if (fs.length) {
          e.preventDefault();
          this.app.mergeFiles(fs, idx != null ? { insertIndex: idx } : null);
        }
      });
      this.el.addEventListener('contextmenu', (e) => {
        if (this.collapsed || e.target.closest('.sb-item')) return;
        e.preventDefault();
        const pages = (this.app.session && this.app.session.pages) || [];
        let insertIndex = pages.length;
        if (this.list) {
          const items = [...this.list.querySelectorAll('.sb-item')];
          for (let i = 0; i < items.length; i++) {
            const r = items[i].getBoundingClientRect();
            if (e.clientY < (r.top + r.bottom) / 2) { insertIndex = i; break; }
          }
        }
        const args = { insertIndex };
        this.app.contextMenu.show(e.clientX, e.clientY, [
          { label: t('addBlank'), icon: 'page', cmd: 'blankPage', args },
          { label: t('mergePdf'), icon: 'open', cmd: 'mergePdf', args },
        ]);
      });
    }
    this.applyCollapsedState();
    this.items.clear();
    this.sync();
  }
  toggleSelectAll() {
    const pages = this.app.session.pages;
    if (!pages.length) return;
    if (this.selected.size >= pages.length) {
      this.selected.clear();
      const cur = this.app.workspace.currentPageId();
      if (cur) { this.selected.add(cur); this.anchorId = cur; }
    } else {
      this.selected = new Set(pages.map((p) => p.id));
      this.anchorId = pages[0].id;
    }
    this.syncSelection();
  }
  async deleteSelected() {
    if (this._deletingPages) return;
    this._deletingPages = true;
    try {
      const pages = (this.app.session && this.app.session.pages) || [];
      const ids = [...this.selected].filter((id) => pages.some((pg) => pg.id === id));
      if (!ids.length) return;
      if (ids.length >= pages.length) { toast(t('cannotDeleteAllPages')); return; }
      if (ids.length === 1) {
        const idx = pages.findIndex((pg) => pg.id === ids[0]);
        this.app.cmd('deletePage', { pageId: ids[0] });
        const rem = this.app.session.pages;
        const nextPg = rem[Math.min(idx, rem.length - 1)];
        this.selected.clear();
        if (nextPg) { this.selected.add(nextPg.id); this.anchorId = nextPg.id; }
        this.syncSelection();
        return;
      }
      if (!(await askConfirmDeletePages(ids.length))) return;
      this.app.cmd('deletePages', { pageIds: ids });
      const cur = this.app.workspace.currentPageId();
      this.selected.clear();
      if (cur) { this.selected.add(cur); this.anchorId = cur; }
      this.syncSelection();
    } finally {
      this._deletingPages = false;
    }
  }
  syncSelection() {
    const pages = this.app.session.pages;
    const valid = new Set(pages.map((p) => p.id));
    for (const id of [...this.selected]) if (!valid.has(id)) this.selected.delete(id);
    for (const [pid, it] of this.items) it.el.classList.toggle('selected', this.selected.has(pid));
    if (this.selAllBtn) this.selAllBtn.classList.toggle('on', pages.length > 0 && this.selected.size >= pages.length);
    if (this.bulkDelBtn) {
      const cnt = this.selected.size;
      this.bulkDelBtn.hidden = cnt < 2;
      this.bulkDelBtn.disabled = cnt >= pages.length;
      const sp = this.bulkDelBtn.querySelector('span');
      if (sp) sp.textContent = `${t('deletePages')} (${cnt})`;
    }
  }
  onItemClick(e, p) {
    if (this._justDragged) return;
    this.hasFocus = true;
    if (this.app.session?.selection?.ids?.size) this.app.select(null, []);
    const pages = this.app.session.pages;
    if (e.shiftKey) {
      const anchor = this.anchorId || this.app.workspace.currentPageId() || (pages[0] && pages[0].id);
      const i0 = pages.findIndex((x) => x.id === anchor);
      const i1 = pages.findIndex((x) => x.id === p.id);
      if (i0 >= 0 && i1 >= 0) {
        const a = Math.min(i0, i1), b = Math.max(i0, i1);
        if (!(e.ctrlKey || e.metaKey)) this.selected.clear();
        for (let i = a; i <= b; i++) this.selected.add(pages[i].id);
      }
      this.syncSelection();
      this.items.get(p.id)?.el?.focus?.({ preventScroll: true });
      return;
    }
    if (this.mobileMultiMode && this.app.isMobileUi && this.app.isMobileUi()) {
      if (this.selected.has(p.id)) this.selected.delete(p.id);
      else this.selected.add(p.id);
      this.anchorId = p.id;
      this.syncSelection();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (!this.selected.size) {
        const cur = this.app.workspace.currentPageId();
        if (cur && cur !== p.id) this.selected.add(cur);
      }
      if (this.selected.has(p.id)) this.selected.delete(p.id);
      else this.selected.add(p.id);
      this.anchorId = p.id;
      this.syncSelection();
      this.items.get(p.id)?.el?.focus?.({ preventScroll: true });
      return;
    }
    this.selected.clear();
    this.selected.add(p.id);
    this.anchorId = p.id;
    this.syncSelection();
    this.items.get(p.id)?.el?.focus?.({ preventScroll: true });
    this.app.goToPage(p.id);
    if (this.app.isMobileUi && this.app.isMobileUi()) this.setCollapsed(true);
  }
  wireDrag(el, p) {
    el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.pointerType === 'touch' && this.app.isMobileUi && this.app.isMobileUi()) return;
      if (e.target && e.target.closest && e.target.closest('.sb-mob-more')) return;
      const pages = this.app.session.pages;
      if (pages.length < 2) return;
      const startY = e.clientY;
      let dragging = false, dropLine = null, rawIdx = -1, movingIds = [], movingSet = null, raf = 0, lastY = startY;
      const stopScroll = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
      const tickScroll = () => {
        if (!dragging) return;
        const lr = this.list.getBoundingClientRect();
        let dy = 0;
        if (lastY < lr.top + 28) dy = -6;
        else if (lastY > lr.bottom - 28) dy = 6;
        if (dy) { this.list.scrollTop += dy; placeDrop(lastY); raf = requestAnimationFrame(tickScroll); }
        else raf = 0;
      };
      const placeDrop = (cy) => {
        const items = [...this.list.querySelectorAll('.sb-item')];
        rawIdx = items.length;
        for (let i = 0; i < items.length; i++) {
          const r = items[i].getBoundingClientRect();
          if (cy < (r.top + r.bottom) / 2) { rawIdx = i; break; }
        }
        if (dropLine) {
          const curPages = this.app.session.pages;
          let insPos = 0;
          for (let i = 0; i < rawIdx && i < curPages.length; i++) {
            if (!movingSet || !movingSet.has(curPages[i].id)) insPos++;
          }
          dropLine.dataset.badge = t('sbDropAt').replace('{n}', String(insPos + 1));
          if (rawIdx < items.length) this.list.insertBefore(dropLine, items[rawIdx]);
          else this.list.append(dropLine);
        }
      };
      const cleanup = () => {
        stopScroll();
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        window.removeEventListener('keydown', onKey, true);
        if (dropLine) dropLine.remove();
        if (this.list) this.list.classList.remove('sb-dragging');
        for (const id of movingIds) this.items.get(id)?.el.classList.remove('dragging');
        if (dragging) setTimeout(() => { this._justDragged = false; }, 0);
      };
      const onMove = (ev) => {
        lastY = ev.clientY;
        if (!dragging) {
          if (Math.abs(ev.clientY - startY) < 5) return;
          dragging = true;
          this._justDragged = true;
          const curPages = this.app.session.pages;
          movingIds = (this.selected.has(p.id) && this.selected.size > 1 && this.selected.size < curPages.length)
            ? curPages.filter((pg) => this.selected.has(pg.id)).map((pg) => pg.id)
            : [p.id];
          movingSet = new Set(movingIds);
          this.list.classList.add('sb-dragging');
          for (const id of movingIds) this.items.get(id)?.el.classList.add('dragging');
          dropLine = h('div', { class: 'sb-drop-line' });
        }
        placeDrop(ev.clientY);
        if (!raf) raf = requestAnimationFrame(tickScroll);
      };
      const onUp = () => {
        const didDrag = dragging && rawIdx >= 0;
        const idx = rawIdx, mSet = movingSet;
        cleanup();
        if (!didDrag || !mSet) return;
        const curPages = this.app.session.pages;
        let insPos = 0;
        for (let i = 0; i < idx && i < curPages.length; i++) {
          if (!mSet.has(curPages[i].id)) insPos++;
        }
        const rest = curPages.filter((pg) => !mSet.has(pg.id)).map((pg) => pg.id);
        const moving = curPages.filter((pg) => mSet.has(pg.id)).map((pg) => pg.id);
        const nextOrder = [...rest.slice(0, insPos), ...moving, ...rest.slice(insPos)];
        this.app.cmd('reorderPages', { order: nextOrder, focusId: p.id });
      };
      const onCancel = () => cleanup();
      const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); cleanup(); } };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onCancel, true);
      window.addEventListener('keydown', onKey, true);
    });
  }
  _ensureThumbObserver() {
    if (this._thumbIo || typeof IntersectionObserver === 'undefined' || !this.list) return;
    this._thumbIo = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const pid = e.target.dataset.pageId;
        const it = this.items.get(pid);
        if (!it || it.drawn) continue;
        const p = this.app.session && this.app.session.pageById && this.app.session.pageById(pid);
        if (!p) continue;
        this._enqueueThumb(p, it, true);
        this._thumbIo.unobserve(e.target);
      }
      this._drainThumbQueue();
    }, { root: this.list, rootMargin: '360px 0px' });
  }
  _enqueueThumb(p, it, priority = false) {
    if (!it || it.drawn) return;
    const idx = this._thumbQueue.findIndex((j) => j.it === it);
    if (idx >= 0) {
      if (priority && !this._thumbQueue[idx].priority) {
        const [job] = this._thumbQueue.splice(idx, 1);
        job.priority = true;
        const ins = this._thumbQueue.findIndex((j) => !j.priority);
        if (ins >= 0) this._thumbQueue.splice(ins, 0, job);
        else this._thumbQueue.push(job);
      }
      return;
    }
    it.queued = true;
    const job = { p, it, priority };
    if (priority) {
      const ins = this._thumbQueue.findIndex((j) => !j.priority);
      if (ins >= 0) this._thumbQueue.splice(ins, 0, job);
      else this._thumbQueue.push(job);
    } else {
      this._thumbQueue.push(job);
    }
  }
  _scheduleBackgroundThumbs() {
    if (this._bgThumbTimer) clearTimeout(this._bgThumbTimer);
    this._bgThumbTimer = setTimeout(() => {
      this._bgThumbTimer = 0;
      const pages = (this.app && this.app.session && this.app.session.pages) || [];
      for (const p of pages) {
        const it = this.items.get(p.id);
        if (it && !it.drawn && !it.queued) this._enqueueThumb(p, it, false);
      }
      if (this._thumbQueue.length) this._drainThumbQueue();
    }, 140);
  }
  async _drainThumbQueue() {
    if (this._thumbBusy) return;
    this._thumbBusy = true;
    try {
      while (this._thumbQueue.length) {
        const nextJob = this._thumbQueue[0];
        const gate = this.app && this.app.storyQueue && this.app.storyQueue.interactionGate;
        if (gate && gate.isBusy(280) && !(nextJob && nextJob.priority)) {
          await new Promise((r) => setTimeout(r, 80));
          continue;
        }
        const job = this._thumbQueue.shift();
        if (!job || !job.it || job.it.drawn || !this.items.has(job.p.id)) continue;
        await this.initialThumb(job.p, job.it.c, job.it);
        job.it.drawn = true;
        if (job.priority || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
          await fastYield();
        } else {
          await new Promise((r) => setTimeout(r, 8));
        }
      }
    } finally {
      this._thumbBusy = false;
    }
  }
  sync() {
    this._ensureThumbObserver();
    const pages = this.app.session.pages;
    const keep = new Map();
    pages.forEach((p, i) => {
      let it = this.items.get(p.id);
      if (!it) {
        const c = h('canvas', { class: 'sb-thumb', width: THUMB_PX, height: Math.max(20, Math.round((THUMB_PX * p.h) / Math.max(1, p.w))) });
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        const name = h('div', { class: 'sb-name' });
        const moreBtn = h('button', {
          type: 'button',
          class: 'sb-mob-more',
          'data-testid': 'sb-mob-more',
          'aria-label': t('mAdvancedBtn'),
          onclick: (e) => {
            e.stopPropagation();
            openPageActionsSheet(this.app, p);
          },
          html: icon('more', 'icon icon-xs'),
        });
        const el = h('div', { class: 'sb-item', 'data-page-id': p.id, tabindex: '0', onclick: (e) => this.onItemClick(e, p) }, c, moreBtn, name);
        this.wireDrag(el, p);
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') this.app.goToPage(p.id);
          else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); this.deleteSelected(); }
        });
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!this.selected.has(p.id)) {
            this.selected.clear(); this.selected.add(p.id); this.anchorId = p.id; this.syncSelection();
          }
          const multi = this.selected.size >= 2;
          const idxNow = this.app.session.pages.indexOf(p);
          const insArgs = idxNow >= 0 ? { after: p.id, insertIndex: idxNow + 1 } : { after: p.id };
          this.app.contextMenu.show(e.clientX, e.clientY, [
            { label: t('addBlank'), icon: 'page', cmd: 'blankPage', args: insArgs },
            { label: t('mergePdf'), icon: 'open', cmd: 'mergePdf', args: insArgs },
            { label: t('resetPage'), icon: 'reset', cmd: 'resetPage', args: { pageId: p.id } },
            multi
              ? { label: `${t('deletePages')} (${this.selected.size})`, icon: 'trash', cmd: 'deletePages', args: { pageIds: [...this.selected] }, danger: true, disabled: this.selected.size >= this.app.session.pages.length }
              : { label: t('deletePage'), icon: 'trash', cmd: 'deletePage', args: { pageId: p.id }, danger: true, disabled: this.app.session.pages.length < 2 },
          ]);
        });
        it = { el, c, name, drawn: false, queued: false, snapshotted: false };
      } else {
        const wantH = Math.max(20, Math.round((THUMB_PX * p.h) / Math.max(1, p.w)));
        if (it.c.height !== wantH) it.c.height = wantH;
      }
      it.name.textContent = `${t('page')} ${i + 1}`;
      keep.set(p.id, it);
      this.list.append(it.el);
      if (!it.drawn && !it.queued) {
        if (this._thumbIo) {
          this._thumbIo.observe(it.el);
          if (i < 8) this._enqueueThumb(p, it, true);
        } else {
          this._enqueueThumb(p, it, i < 8);
        }
      }
    });
    for (const [id, it] of this.items) if (!keep.has(id)) {
      if (this._thumbIo) this._thumbIo.unobserve(it.el);
      it.c.width = 0; it.c.height = 0;
      it.el.remove();
    }
    this.items = keep;
    if (this._thumbQueue.length) this._drainThumbQueue();
    if (pages.some((p) => { const it = this.items.get(p.id); return it && !it.drawn; })) {
      this._scheduleBackgroundThumbs();
    }
    this.setActive(this.app.workspace.currentPageId());
    this.syncSelection();
  }
  async initialThumb(p, c, it = null) {
    if (it && it.snapshotted) return;
    const ctx = c.getContext('2d');
    if (p.srcIndex === null) {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      const k = c.width / Math.max(1, p.w || 595);
      for (const b of p.blocks || []) {
        if (b.inserted && b.inserted.type === 'image') {
          const url = imgSrc(b.inserted);
          if (!url) continue;
          await new Promise((res) => {
            const im = new Image();
            im.onload = () => { ctx.drawImage(im, b.x * k, b.y * k, b.bw * (b.s || 1) * k, b.bh * (b.s || 1) * k); res(); };
            im.onerror = res;
            im.src = url;
          });
        } else if (b.inserted && b.inserted.type === 'text') {
          const txt = (b.inserted.paras || []).map((pr) => pr.text || '').join(' ').trim();
          if (!txt) continue;
          const sz = Math.max(4, Math.round((b.inserted.size || 11) * k));
          ctx.fillStyle = '#334155';
          ctx.font = `${sz}px sans-serif`;
          ctx.fillText(txt.slice(0, 48), b.x * k, (b.y + (b.inserted.size || 11)) * k, Math.max(20, b.bw * (b.s || 1) * k));
        }
      }
      return;
    }
    try {
      const pdfjs = this.app.session && this.app.session.pdfjs;
      if (!pdfjs || p.srcIndex < 0 || p.srcIndex + 1 > (pdfjs.numPages || 0)) return;
      const pg = await pdfjs.getPage(p.srcIndex + 1);
      const tmp = document.createElement('canvas');
      try {
        await renderPageThumbCanvas(pg, tmp, c.width || THUMB_PX);
        if (!(it && it.snapshotted)) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(tmp, 0, 0, c.width, c.height);
        }
      } finally {
        tmp.width = 0; tmp.height = 0;
        try { pg.cleanup(); } catch { /* ignore */ }
      }
    } catch (e) { console.warn('thumb', e); }
  }
  // redraw from the page view (debounced)
  refresh(view) {
    const it = this.items.get(view.page.id); if (!it) return;
    clearTimeout(this.timers.get(view.page.id));
    this.timers.set(view.page.id, setTimeout(() => {
      if (view.page.version > 0 || view.page.srcIndex === null) {
        view.snapshot(it.c);
        it.snapshotted = true;
        it.drawn = true;
      }
    }, 250));
  }
  setActive(id) {
    for (const [pid, it] of this.items) it.el.classList.toggle('active', pid === id);
    // fix136: a single clicked page must not stay highlighted once scrolling moves
    // the active page elsewhere; intentional multi-page selections (2+) are kept.
    if (id && this.selected.size === 1 && !this.selected.has(id)) { this.selected.clear(); this.anchorId = id; this.syncSelection(); }
    const it = this.items.get(id);
    if (it) { const r = it.el.getBoundingClientRect(), lr = this.list.getBoundingClientRect(); if (r.top < lr.top || r.bottom > lr.bottom) it.el.scrollIntoView({ block: 'nearest' }); }
  }
}
