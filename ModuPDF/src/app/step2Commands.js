// Step 2 Ribbon & Keyboard Commands: single "Tara" menu, "Sayfa yapısı", and "Ara" (Ctrl+F) search.
import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { commitMulti } from '../core/pageOps.js';
import { resolveTargetPageSize, standardizePageToSize } from '../model/pageSetupOps.js';
import { openPageSetupModal } from '../ui/modals/pageSetupModal.js';
import { searchDocumentText } from '../engines/text/docSearch.js';
import { replaceSingleHit, replaceAllHits } from '../engines/text/docReplace.js';
import { createFindBar } from '../ui/modals/findBar.js';

export const step2Commands = {
  scanMenu(anchor) {
    const r = anchor ? anchor.getBoundingClientRect() : { left: 320, bottom: 80 };
    this.contextMenu.show(Math.min(r.left, window.innerWidth - 240), r.bottom + 4, [
      { label: t('scanCurrentItem'), icon: 'scanText', cmd: 'scanCurrentModal' },
      { label: t('scanAreaItem'), icon: 'marquee', cmd: 'tool:scanArea' },
      '-',
      { label: t('scanAllItem'), icon: 'scanText', cmd: 'scanAllModal', accent: true },
    ]);
  },

  openPageSetup() {
    const s = this.session;
    if (!s || !s.pages || !s.pages.length) return;
    const cur = this.currentPage() || s.pages[0];
    const curNum = Math.max(1, s.pages.indexOf(cur) + 1);
    openPageSetupModal({
      currentPage: cur,
      pages: s.pages,
      currentPageNum: curNum,
      onConfirm: ({ preset, orientation, scope }) => {
        const targets = scope === 'all' ? s.pages : [cur];
        let changed = false;
        commitMulti(this.controller, 'pageSetup', () => {
          let any = false;
          for (const pg of targets) {
            const { w, h } = resolveTargetPageSize(pg.w, pg.h, preset, orientation);
            if (standardizePageToSize(s, pg, w, h)) any = true;
          }
          changed = any;
          return any;
        });
        if (changed) {
          for (const pg of targets) this.purgePage(pg);
          this.workspace.relayout();
          this.sidebar.sync();
          toast(t('psDone'));
        }
      },
    });
  },

  openFindBar() {
    if (!this.session) return;
    if (this.findBarOpen && this._findBar) {
      this.closeFindBar();
      return;
    }
    if (!this._findBar) {
      this._findHits = [];
      this._findIdx = -1;
      this._findBar = createFindBar({
        onQuery: (q) => this._runDocSearch(q),
        onStep: (dir) => this._stepFindHit(dir),
        onReplace: (q, val) => this._replaceCurrentHit(q, val),
        onReplaceAll: (q, val) => this._replaceAllHits(q, val),
        onClose: () => this.closeFindBar(),
      });
      document.body.append(this._findBar.el);
      this._findBar.setStatus(0, 0);
    }
    this.findBarOpen = true;
    this._findBar.focus();
    this.ribbon.update();
  },

  closeFindBar() {
    this.findBarOpen = false;
    this._findHits = [];
    this._findIdx = -1;
    if (this._findBar) { this._findBar.destroy(); this._findBar = null; }
    for (const v of this.workspace.views.values()) v.renderFindHits([], null);
    this.ribbon.update();
  },

  _runDocSearch(query) {
    const hits = searchDocumentText(this.session, query);
    this._findHits = hits;
    if (!hits.length) {
      this._findIdx = -1;
      if (this._findBar) this._findBar.setStatus(-1, 0);
      for (const v of this.workspace.views.values()) v.renderFindHits([], null);
      return;
    }
    const curId = this.workspace.currentPageId();
    const curIdx = this.session.pages.findIndex((p) => p.id === curId);
    const firstOnOrAfter = hits.findIndex((ht) => ht.pageIdx >= Math.max(0, curIdx));
    this._findIdx = firstOnOrAfter >= 0 ? firstOnOrAfter : 0;
    this._focusActiveFindHit();
  },

  _stepFindHit(dir) {
    const n = (this._findHits || []).length;
    if (!n) return;
    this._findIdx = ((this._findIdx + dir) % n + n) % n;
    this._focusActiveFindHit();
  },

  _focusActiveFindHit() {
    const hits = this._findHits || [];
    const active = hits[this._findIdx] || null;
    if (this._findBar) this._findBar.setStatus(this._findIdx, hits.length);
    for (const v of this.workspace.views.values()) this.syncFindHighlightsForView(v);
    if (!active) return;
    const view = this.workspace.view(active.pageId);
    if (!view) return;
    const wsEl = this.workspace.el;
    const top = view.el.offsetTop + active.y * this.zoom;
    const hPx = Math.max(12, active.h * this.zoom);
    const vTop = wsEl.scrollTop, vBot = vTop + wsEl.clientHeight;
    if (top < vTop + 32 || top + hPx > vBot - 32) {
      wsEl.scrollTo({ top: Math.max(0, top - (wsEl.clientHeight - hPx) * 0.45), behavior: 'smooth' });
    }
    this.sidebar.setActive(active.pageId);
  },

  async _replaceCurrentHit(query, newVal) {
    const hit = (this._findHits || [])[this._findIdx];
    if (!hit || !this.session) { toast(t('findNoMatchToast')); return; }
    const n = await replaceSingleHit(this.controller, this.session, hit, query, newVal);
    if (!n) { toast(t('findNoMatchToast')); return; }
    const pg = this.session.pageById(hit.pageId);
    if (pg) this.purgePage(pg);
    this._runDocSearch(query);
    if (this.scheduleSave) this.scheduleSave();
  },

  async _replaceAllHits(query, newVal) {
    if (!this.session) return;
    const res = await replaceAllHits(this.controller, this.session, query, newVal);
    if (!res.count) { toast(t('findNoMatchToast')); return; }
    for (const pg of res.touchedPages) this.purgePage(pg);
    this._runDocSearch(query);
    if (this.scheduleSave) this.scheduleSave();
    toast(t('findReplacedToast', { n: res.count }));
  },

  syncFindHighlightsForView(view) {
    if (!view || typeof view.renderFindHits !== 'function') return;
    if (!this.findBarOpen || !(this._findHits && this._findHits.length)) {
      view.renderFindHits([], null);
      return;
    }
    const pageHits = this._findHits.filter((ht) => ht.pageId === view.page.id);
    const active = this._findHits[this._findIdx] || null;
    view.renderFindHits(pageHits, active);
  },
};
