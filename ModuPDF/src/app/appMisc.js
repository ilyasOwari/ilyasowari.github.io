// Small App helpers (status bar, UI-mode / text-only / autosave / OCR toggles, page purge)
// mixed into App.prototype from main.js. Split out to keep main.js under the 750-line limit.
import { setBeforeAfter as setBeforeAfterView } from '../ui/workspace/beforeAfter.js';
import { autosave } from '../core/autosave.js';
import { t } from '../i18n/i18n.js';
import { h } from '../ui/common/dom.js';
import { syncPaintSelToolbar } from '../ui/workspace/paintSelToolbar.js';
import { blockContainsText } from '../ui/mobile/mobileMode.js';
import { isExperimentalOcrEnabled, setExperimentalOcrEnabled } from '../engines/ocr/paddle.js';
import { clearSourceForms } from '../engines/render/preview.js';
import { icon } from '../../assets/icons/icons.js';
import { renderSaasStatusBadge } from '../core/saasClient.js';

const $ = (id) => document.getElementById(id);

export const appMisc = {
  setBeforeAfter(on) { setBeforeAfterView(this, on); if (on) this.floating.hide(); else this.floating.show(); },

  // reset = exactly like a freshly opened page: drop every cached layer of it
  purgePage(p) {
    this.rasters.dropPage(p.id);
    if (p.srcIndex !== null) clearSourceForms(this.session.analysis(p.srcIndex));
    const v = this.workspace.view(p.id);
    if (v) { v.purge(); v.render(true); }
  },

  isMobileUi() { return !!(this.mobileShell && this.mobileShell.active); },
  isTextOnlyActive() { return !!this.textOnlyMode; },
  setTextOnlyMode(on, opts) {
    if (this.mobileShell) this.mobileShell.setTextOnly(on, opts);
    else {
      this.textOnlyMode = !!on;
      if (typeof document !== 'undefined' && document.body) document.body.classList.toggle('text-only-mode', !!this.textOnlyMode);
      if (this.textOnlyMode && this.session && this.session.selection.ids.size) this.filterSelectionForTextOnly();
    }
    if (this.ribbon) this.ribbon.update();
    this.syncTextOnlyBanner();
  },
  syncTextOnlyBanner() {
    if (typeof document === 'undefined') return;
    const ws = $('workspace');
    if (!ws) return;
    let el = ws.querySelector(':scope > .text-only-banner');
    const show = !!(this.session && this.textOnlyMode);
    if (!show) { if (el) el.hidden = true; return; }
    const isMob = !!(this.mobileShell && this.mobileShell.active) || !!(document.body && document.body.classList.contains('mobile-ui'));
    const bannerText = t(isMob ? 'textOnlyBannerMobile' : 'textOnlyBanner');
    if (!el) {
      el = h('div', { class: 'text-only-banner', 'data-testid': 'text-only-banner', role: 'status' },
        h('div', { class: 'tob-pill' },
          h('span', { class: 'tob-msg' }, bannerText),
          h('button', { type: 'button', class: 'tob-close', 'data-testid': 'text-only-close', onclick: () => this.setTextOnlyMode(false) }, t('textOnlyClose')),
        ));
      ws.prepend(el);
    } else {
      const msg = el.querySelector('.tob-msg');
      const btn = el.querySelector('.tob-close');
      if (msg) msg.textContent = bannerText;
      if (btn) btn.textContent = t('textOnlyClose');
      if (ws.firstElementChild !== el) ws.prepend(el);
    }
    el.hidden = false;
  },
  getUiModePref() { return this.mobileShell ? this.mobileShell.pref : 'auto'; },
  setUiModePref(mode) { if (this.mobileShell) this.mobileShell.setUiModePref(mode); },
  filterSelectionForTextOnly() {
    const pg = this.selPage();
    if (!pg) return;
    const keep = this.selBlocks().filter(blockContainsText).map((b) => b.id);
    if (keep.length !== this.session.selection.ids.size) this.select(pg, keep);
  },
  autosaveEnabled() { return autosave.enabled(); },
  setAutosave(v) { const was = autosave.enabled(); autosave.setEnabled(v); if (v && !was && this.session) autosave.saveDoc(this.session, this.viewState()).catch((e) => console.warn('autosave', e)); },
  experimentalOcrEnabled() { return isExperimentalOcrEnabled(); },
  setExperimentalOcr(v) { setExperimentalOcrEnabled(v); if (!v && this.session && (this.session.tool === 'scanArea' || this.session.tool === 'restoreArea')) this.setTool('select'); if (this.ribbon) this.ribbon.update(); if (this.mobileShell) this.mobileShell.sync(); },
  updateStatus() {
    const s = this.session; if (!s) return;
    const sb = $('statusbar');
    const cur = this.workspace.currentPageId();
    const i = s.pages.findIndex((p) => p.id === cur);
    const page = s.pages[i];
    const nb = page && page.blocks ? page.blocks.length : 0;
    const ns = s.selection.pageId === cur ? s.selection.ids.size : 0;
    sb.innerHTML = '';
    const mobBtn = h('button', {
      type: 'button', class: 'sb-mobile-switch', 'data-testid': 'status-mobile-mode',
      title: t('mMobileViewBtn'),
      onclick: () => this.setUiModePref('mobile'),
      html: icon('mobile', 'icon icon-xs') + `<span>${t('mMobileViewBtn')}</span>`,
    });
    sb.append(...[h('span', {}, `${t('statusPage')} ${i + 1} ${t('statusOf')} ${s.pages.length}`), h('span', {}, `${nb} ${t('statusBlocks')}`),
      ns ? h('span', {}, `${ns} ${t('statusSelected')}`) : null, renderSaasStatusBadge(this), h('span', { class: 'grow' }), h('span', {}, s.name + '.pdf'),
      s.dirty ? h('span', { style: { color: 'var(--warn)' }, title: t('unsavedWarn'), html: '●' }) : null, mobBtn].filter(Boolean));
    this.syncTextOnlyBanner();
    syncPaintSelToolbar(this);
  },
};
