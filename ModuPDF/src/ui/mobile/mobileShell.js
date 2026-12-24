// Mobile / Vertical (<= 2:3) Ergonomic Shell:
// Minimal Top Bar (Geri · İleri · Çoklu · Belge adı... · Metin · Aç · Kaydet)
// + Floating Status Pills (Active Tool / Multi-Select / Paste)
// + Two-Tier Bottom Dock (Contextual Selection or Category Tools + 6 Color Tabs).
import { h, clear } from '../common/dom.js';
import { initMobileKbDock } from './mobileKbDock.js';
import { t } from '../../i18n/i18n.js';
import { toast } from '../common/toast.js';
import { icon } from '../../../assets/icons/icons.js';
import {
  getUiModePref, setUiModePref, resolveMobileUi,
  isTouchDevice, isWideMobileViewport,
  getTextOnlyPref, setTextOnlyPref,
} from './mobileMode.js';
import {
  MOBILE_TABS, MOBILE_PC_TAB, MOBILE_SINGLE_ACTIONS, MOBILE_MULTI_ACTIONS,
} from './mobileDefs.js';
import { openAdvancedSheet, openSaveSheet, closeMobileSheet } from './mobileSheets.js';
import { MobileDepotTray } from './mobileDepotTray.js';
import { isLinkSelection } from '../../model/blockLinks.js';
import { initPwa } from '../../app/pwaInit.js';

const LONG_PRESS_MS = 460;

export class MobileShell {
  constructor(app) {
    this.app = app;
    this.pref = getUiModePref();
    this.active = false;
    this.activeTab = 'blocks';
    this.depotOpen = false;
    this.depotTray = new MobileDepotTray(app);
    this.forceCategoryTab = false;
    this.pasteDismissedSeq = -1;
    this._lastSelSig = '';
    this._beforeAfterToggled = false;
    this.topEl = null;
    this.dockEl = null;
    this.pillsEl = null;
    this.toolsEl = null;
    this.tabsEl = null;
    this.edgeDepotEl = null;
    this.topBtns = new Map();
    this.toolBtns = new Map();
    this.tabBtns = new Map();
    this._mounted = false;
    this._onResize = () => this.syncViewport();
    if (typeof window !== 'undefined') window.addEventListener('resize', this._onResize);
    initPwa();
    this.syncViewport({ initial: true });
    // Restore text-only preference (defaults false; active only while in Mobile UI)
    this.setTextOnly(getTextOnlyPref(), { silent: true });
  }

  mount() {
    if (this._mounted || typeof document === 'undefined') return;
    this._mounted = true;
    const appEl = document.getElementById('app');
    if (!appEl) return;
    this.topEl = h('header', { id: 'mobile-topbar', class: 'm-topbar', 'data-testid': 'mobile-topbar', hidden: true });
    this.pillsEl = h('div', { id: 'mobile-pills', class: 'm-pills', 'data-testid': 'mobile-pills', hidden: true });
    this.toolsEl = h('div', { class: 'm-tools', 'data-testid': 'mobile-tools' });
    this.tabsEl = h('div', { class: 'm-tabs', 'data-testid': 'mobile-tabs' });
    this.dockEl = h('nav', { id: 'mobile-dock', class: 'm-dock', 'data-testid': 'mobile-dock', hidden: true }, this.toolsEl, this.tabsEl);
    this.edgeDepotEl = h('button', {
      type: 'button', id: 'mobile-edge-depot', class: 'm-edge-depot',
      'data-testid': 'm-edge-depot', hidden: true,
      onclick: (e) => { e.stopPropagation(); this.toggleDepot(); },
    });
    const ribbonEl = document.getElementById('ribbon');
    if (ribbonEl && ribbonEl.parentNode === appEl) appEl.insertBefore(this.topEl, ribbonEl);
    else appEl.prepend(this.topEl);
    appEl.append(this.edgeDepotEl, this.pillsEl, this.dockEl);
    this.renderStatic();
    try { initMobileKbDock(); } catch { /* ignore */ } // fix209: hide dock while keyboard / inline edit
  }

  setUiModePref(mode) {
    this.pref = setUiModePref(mode);
    this.syncViewport();
  }

  setTextOnly(on, { silent = false } = {}) {
    const v = setTextOnlyPref(on);
    this.app.textOnlyMode = v;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('text-only-mode', !!v);
    }
    if (v && this.app.session && this.app.session.selection.ids.size) {
      this.app.filterSelectionForTextOnly && this.app.filterSelectionForTextOnly();
    }
    if (!silent) toast(t(v ? 'mTextOnlyOn' : 'mTextOnlyOff'));
    if (this.app.ribbon) this.app.ribbon.update();
    if (this.app.syncTextOnlyBanner) this.app.syncTextOnlyBanner();
    this.sync();
  }

  _resetBeforeAfter() {
    if (this._baOutsideOff && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._baOutsideOff, true);
      this._baOutsideOff = null;
    }
    const wasOn = !!(this._beforeAfterToggled || (this.app && this.app._beforeAfterOn));
    this._beforeAfterToggled = false;
    if (wasOn && this.app && this.app.setBeforeAfter) this.app.setBeforeAfter(false);
    const baBtn = this.toolBtns.get('beforeAfter');
    if (baBtn) baBtn.classList.remove('active');
  }

  toggleDepot() {
    this._resetBeforeAfter();
    this.depotOpen = !this.depotOpen;
    if (!this.depotOpen) this.depotTray.closePreview();
    this.sync();
  }

  setMultiMode(mode) {
    const next = mode === 'tap' ? 'tap' : 'box';
    this.app.mobileMultiMode = next;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('m-multi-box', !!(this.app.mobileMultiSelect && next === 'box'));
    }
    this.syncMultiBar();
  }

  syncMultiBar() {
    if (typeof document === 'undefined') return;
    const show = !!(this.active && this.app.session && this.app.mobileMultiSelect);
    if (!show) {
      if (this._multiBarWrap) { this._multiBarWrap.remove(); this._multiBarWrap = null; }
      return;
    }
    const mode = this.app.mobileMultiMode === 'tap' ? 'tap' : 'box';
    if (!this._multiBarWrap || !this._multiBarWrap.isConnected) {
      const mkBtn = (label, testid, nextMode) => h('button', {
        type: 'button',
        class: 'sc-mode-btn',
        'data-testid': testid,
        onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); },
        onclick: (e) => { e.stopPropagation(); e.preventDefault(); this.setMultiMode(nextMode); },
      }, label);
      this._multiBoxBtn = mkBtn(t('mMultiBox'), 'm-multi-box', 'box');
      this._multiTapBtn = mkBtn(t('mMultiTap'), 'm-multi-tap', 'tap');
      this._multiCloseBtn = h('button', {
        type: 'button',
        class: 'sc-mode-btn m-multi-close',
        'data-testid': 'm-multi-close',
        'aria-label': t('close'),
        title: t('close'),
        onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); },
        onclick: (e) => { e.stopPropagation(); e.preventDefault(); this.setMultiSelect(false); },
      }, '✕');
      const bar = h('div', { class: 'sc-bar-fixed m-multi-bar', 'data-testid': 'm-multi-bar', onpointerdown: (e) => e.stopPropagation() },
        this._multiBoxBtn, h('span', { class: 'sc-sep' }), this._multiTapBtn, h('span', { class: 'sc-sep' }), this._multiCloseBtn,
      );
      this._multiBarWrap = h('div', { class: 'sc-fixed-wrap m-multi-wrap', 'data-testid': 'm-multi-wrap' }, bar);
      document.body.append(this._multiBarWrap);
    }
    this._multiBoxBtn.classList.toggle('on', mode === 'box');
    this._multiTapBtn.classList.toggle('on', mode === 'tap');
  }

  setMultiSelect(on) {
    const v = !!on;
    this.app.mobileMultiSelect = v;
    if (v && !this.app.mobileMultiMode) this.app.mobileMultiMode = 'box';
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('m-multi-active', v);
      document.body.classList.toggle('m-multi-box', v && this.app.mobileMultiMode !== 'tap');
    }
    this.syncMultiBar();
    this.sync();
  }

  syncViewport({ initial = false } = {}) {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const hgt = typeof window !== 'undefined' ? window.innerHeight : 800;
    const next = resolveMobileUi(this.pref, w, hgt, isTouchDevice());
    this.isWide = isWideMobileViewport(w);
    const changed = next !== this.active;
    this.active = next;
    if (typeof document !== 'undefined') {
      document.body && document.body.classList.toggle('mobile-ui', next);
      document.body && document.body.classList.toggle('text-only-mode', !!this.app.textOnlyMode);
      document.documentElement && document.documentElement.classList.toggle('mobile-ui', next);
    }
    if (changed && !initial) {
      this._resetBeforeAfter();
      closeMobileSheet();
      if (!next && this.app.mobileMultiSelect) this.setMultiSelect(false);
      if (this.app.session) {
        if (next && this.app.sidebar && !this.app.sidebar.collapsed) this.app.sidebar.setCollapsed(true);
        if (this.app.floating) this.app.floating.show();
        if (!next && this.app.ribbon) this.app.ribbon.fit();
        requestAnimationFrame(() => {
          if (this.app.workspace && this.app.session) this.app.workspace.fitWidth(next ? 1.5 : 1.5);
        });
      }
    }
    if (this.app.syncTextOnlyBanner) this.app.syncTextOnlyBanner();
    this.sync();
  }

  relabel() {
    if (!this._mounted) return;
    this.renderStatic();
    this.sync();
  }

  renderStatic() {
    if (!this.topEl || !this.tabsEl) return;
    clear(this.topEl);
    this.topBtns.clear();

    const mkTopBtn = (key, ic, labelKey, onClick, cls = '') => {
      const b = h('button', {
        type: 'button',
        class: 'm-top-btn ' + cls,
        'data-testid': 'm-top-' + key,
        'aria-label': t(labelKey || key),
        title: t(labelKey || key),
        onclick: (e) => { e.stopPropagation(); onClick(b, e); },
      });
      b.innerHTML = icon(ic, 'icon icon-sm') + (labelKey ? `<span>${t(labelKey)}</span>` : '');
      this.topBtns.set(key, b);
      return b;
    };

    const undoBtn = mkTopBtn('undo', 'undo', null, () => this.app.cmd('undo'), 'm-top-ic m-top-box');
    undoBtn.title = t('undo'); undoBtn.setAttribute('aria-label', t('undo'));
    const redoBtn = mkTopBtn('redo', 'redo', null, () => this.app.cmd('redo'), 'm-top-ic m-top-box');
    redoBtn.title = t('redo'); redoBtn.setAttribute('aria-label', t('redo'));
    const multiBtn = mkTopBtn('multi', 'multiSelect', 'mMultiBtn', () => this.setMultiSelect(!this.app.mobileMultiSelect), 'm-top-toggle m-top-box');
    multiBtn.title = t('mMultiTip');
    const findBtn = mkTopBtn('find', 'search', 'findBtn', () => this.app.cmd('findText'), 'm-top-box');
    this.modePill = null;
    this.titleBtn = null;

    const textBtn = mkTopBtn('textOnly', 'textOnly', 'mTextOnlyBtn', () => this.setTextOnly(!this.app.textOnlyMode), 'm-top-toggle m-top-box');
    textBtn.title = t('mTextOnlyTip');
    const openBtn = mkTopBtn('open', 'open', 'open', () => this.app.cmd('open'), 'm-top-box');
    const saveBtn = mkTopBtn('save', 'save', 'mSaveBtn', () => openSaveSheet(this.app), 'm-top-save');

    this.topEl.append(undoBtn, redoBtn, multiBtn, textBtn, findBtn, openBtn, saveBtn);

    // Fixed left-edge vertical Depo tab (right below collapsed Pages '>' strip)
    this.depotBadgeEl = null;
    if (this.edgeDepotEl) {
      clear(this.edgeDepotEl);
      this.edgeDepotEl.title = t('mDepotBtn');
      this.edgeDepotEl.setAttribute('aria-label', t('mDepotBtn'));
      this.edgeDepotEl.innerHTML = `<span class="m-edge-depot-lbl">${t('mDepotBtn')}</span>`;
      this.depotBadgeEl = h('span', { class: 'm-edge-depot-badge', 'data-testid': 'm-depot-badge', hidden: true }, '0');
      this.edgeDepotEl.append(this.depotBadgeEl);
    }

    // Lower category tabs (4 on phone, +5th PC Modu tab on tablet/wide >= 540px)
    clear(this.tabsEl);
    this.tabBtns.clear();
    const allTabs = [...MOBILE_TABS, MOBILE_PC_TAB];
    for (const tab of allTabs) {
      const b = h('button', {
        type: 'button',
        class: 'm-tab' + (tab.id === MOBILE_PC_TAB.id ? ' m-tab-pc' : ''),
        'data-tab': tab.id,
        'data-testid': 'm-tab-' + tab.id,
        style: `--m-tab-color: ${tab.color}`,
        onclick: () => this.onTabClick(tab),
      });
      b.innerHTML = `<span class="m-tab-ic">${icon(tab.icon, 'icon icon-sm')}</span><span class="m-tab-lbl">${t(tab.label)}</span>`;
      this.tabBtns.set(tab.id, b);
      this.tabsEl.append(b);
    }
  }

  onTabClick(tab) {
    this._resetBeforeAfter();
    if (tab.action === 'toggleDepot') {
      this.depotOpen = !this.depotOpen;
      if (!this.depotOpen) this.depotTray.closePreview();
      this.sync();
      return;
    }
    if (tab.action === 'uiMode:pc') {
      this.depotOpen = false;
      this.depotTray.closePreview();
      this.setUiModePref('pc');
      return;
    }
    this.depotOpen = false;
    this.depotTray.closePreview();
    const tabId = tab.id;
    const hasSel = !!(this.app.session && this.app.session.selection && this.app.session.selection.ids.size);
    if (hasSel && this.forceCategoryTab && this.activeTab === tabId) {
      this.forceCategoryTab = false;
    } else {
      this.activeTab = tabId;
      if (hasSel) this.forceCategoryTab = true;
    }
    this.sync();
  }

  showDocInfo() {
    const s = this.app.session;
    if (!s) return;
    const curId = this.app.workspace && this.app.workspace.currentPageId();
    const cur = Math.max(1, (s.pages || []).findIndex((p) => p.id === curId) + 1);
    const total = (s.pages || []).length || 1;
    toast(t('mDocInfoToast').replace('{name}', `${s.name}.pdf`).replace('{cur}', String(cur)).replace('{total}', String(total)));
  }

  makeToolButton(it) {
    const b = h('button', {
      type: 'button',
      class: 'm-tool' + (it.primary ? ' primary' : '') + (it.danger ? ' danger' : ''),
      'data-cmd': it.cmd,
      'data-testid': 'm-tool-' + it.cmd.replace(/[^a-zA-Z0-9_-]/g, '_'),
    });
    b.innerHTML = `<i class="m-tool-ic">${icon(it.icon, 'icon icon-sm')}</i><span>${t(it.label)}</span>`;

    if (it.hold) {
      let downAt = 0;
      let activePid = null;
      const detachWin = () => {
        if (typeof window === 'undefined') return;
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
        window.removeEventListener('blur', onBlur);
      };
      const onBlur = () => release({ type: 'blur' });
      const release = (ev) => {
        if (!downAt) return;
        if (ev && ev.pointerId !== undefined && activePid !== null && ev.pointerId !== activePid) return;
        detachWin();
        if (activePid !== null) {
          try { b.releasePointerCapture(activePid); } catch { /* ignore */ }
        }
        const elapsed = Date.now() - downAt;
        downAt = 0;
        activePid = null;
        if (ev && (ev.type === 'pointercancel' || ev.type === 'blur')) {
          this._resetBeforeAfter();
          return;
        }
        if (elapsed < 260) {
          const next = !this._beforeAfterToggled;
          if (next) {
            this._beforeAfterToggled = true;
            this.app.setBeforeAfter(true);
            b.classList.add('active');
            if (typeof window !== 'undefined') {
              if (this._baOutsideOff) window.removeEventListener('pointerdown', this._baOutsideOff, true);
              this._baOutsideOff = (pe) => {
                if (b.contains(pe.target)) return;
                this._resetBeforeAfter();
              };
              window.addEventListener('pointerdown', this._baOutsideOff, true);
            }
          } else {
            this._resetBeforeAfter();
          }
        } else {
          this._resetBeforeAfter();
        }
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        downAt = Date.now();
        activePid = e.pointerId !== undefined ? e.pointerId : null;
        if (activePid !== null) {
          try { b.setPointerCapture(activePid); } catch { /* ignore */ }
        }
        if (typeof window !== 'undefined') {
          window.addEventListener('pointerup', release, true);
          window.addEventListener('pointercancel', release, true);
          window.addEventListener('blur', onBlur);
        }
        if (!this._beforeAfterToggled) this.app.setBeforeAfter(true);
      });
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      this.toolBtns.set(it.cmd, b);
      return b;
    }

    let holdTimer = 0;
    let longFired = false;
    if (it.stickyTool) {
      b.addEventListener('pointerdown', () => {
        longFired = false;
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
          longFired = true;
          this.app.cmd('stickyTool', { tool: it.stickyTool });
          if (this.app.toolSticky) toast(t('mToolStickyOn'));
        }, LONG_PRESS_MS);
      });
      const clearHold = () => { clearTimeout(holdTimer); holdTimer = 0; };
      b.addEventListener('pointerup', clearHold);
      b.addEventListener('pointerleave', clearHold);
      b.addEventListener('pointercancel', clearHold);
    }

    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (longFired) { longFired = false; return; }
      if (it.cmd === 'mobileAdvanced') { openAdvancedSheet(this.app); return; }
      if (it.cmd === 'toggleDepot') {
        if (this.app.depotPanel) this.app.depotPanel.toggle();
        this.sync();
        return;
      }
      if (it.cmd === 'uiMode:pc') {
        this.setUiModePref('pc');
        return;
      }
      if (it.cmd === 'mobilePaste') {
        if (this.app.pasteAtVisibleCenter) this.app.pasteAtVisibleCenter();
        this.sync();
        return;
      }
      this.app.cmd(it.cmd, { anchor: b, event: e });
      if (this.app.mobileMultiSelect && (it.cmd === 'merge' || it.cmd === 'addToDepot' || it.cmd === 'delete')) {
        this.setMultiSelect(false);
      }
    });
    this.toolBtns.set(it.cmd, b);
    return b;
  }

  renderToolsRow(mode, { canUngroup = false } = {}) {
    if (!this.toolsEl) return;
    if (mode === 'depot') {
      this._toolsSig = 'depot';
      this.toolBtns.clear();
      this.toolsEl.classList.remove('is-contextual');
      this.toolsEl.classList.add('is-depot-tray');
      this.depotTray.renderInto(this.toolsEl);
      return;
    }
    this.toolsEl.classList.remove('is-depot-tray');
    this.depotTray.closePreview();
    const ocrOn = !!(this.app.experimentalOcrEnabled && this.app.experimentalOcrEnabled());
    const hasClip = !!(this.app.copiedBlocks && this.app.copiedBlocks.blocks && this.app.copiedBlocks.blocks.length);
    const canRestoreArea = ocrOn && !!(this.app.cmdState && this.app.cmdState('tool:restoreArea').enabled);
    const wide = !!this.isWide;
    const rawItems = mode === 'single'
      ? (canUngroup
        ? [MOBILE_SINGLE_ACTIONS[0], { cmd: 'ungroup', icon: 'ungroup', label: 'ungroup' }, ...MOBILE_SINGLE_ACTIONS.slice(1)]
        : MOBILE_SINGLE_ACTIONS)
      : mode === 'multi'
        ? MOBILE_MULTI_ACTIONS
        : (MOBILE_TABS.find((tb) => tb.id === this.activeTab) || MOBILE_TABS[0]).items;
    const items = rawItems.filter((it) => (!it.requireOcr || ocrOn) && (!it.requireClip || hasClip) && (!it.requireRestoreArea || canRestoreArea) && !(wide && it.cmd === 'uiMode:pc'));

    const sig = `${mode}:${mode === 'tab' ? this.activeTab : ''}:${ocrOn ? 1 : 0}:${hasClip ? 1 : 0}:${canRestoreArea ? 1 : 0}:${wide ? 1 : 0}:${canUngroup ? 1 : 0}`;
    if (this._toolsSig !== sig) {
      this._toolsSig = sig;
      clear(this.toolsEl);
      this.toolBtns.clear();
      this.toolsEl.classList.toggle('is-contextual', mode !== 'tab');
      for (const it of items) this.toolsEl.append(this.makeToolButton(it));
      this.toolsEl.scrollLeft = 0;
    }

    for (const [cmd, btn] of this.toolBtns) {
      if (cmd === 'mobileAdvanced') {
        btn.disabled = !(this.app.session && this.app.session.selection.ids.size);
        continue;
      }
      if (cmd === 'toggleDepot') {
        btn.disabled = !this.app.depotPanel;
        btn.classList.toggle('active', !!(this.app.depotPanel && this.app.depotPanel.isOpen && this.app.depotPanel.isOpen()));
        continue;
      }
      if (cmd === 'uiMode:pc') { btn.disabled = false; continue; }
      if (cmd === 'mobilePaste') {
        btn.disabled = !(this.app.copiedBlocks && this.app.copiedBlocks.blocks && this.app.copiedBlocks.blocks.length);
        continue;
      }
      if (cmd === 'beforeAfter') { btn.classList.toggle('active', this._beforeAfterToggled); continue; }
      const st = this.app.cmdState(cmd);
      btn.disabled = !st.enabled;
      btn.classList.toggle('active', !!st.active);
      btn.classList.toggle('sticky', !!st.sticky);
    }
  }

  dismissPastePill() {
    this.pasteDismissedSeq = this.app._copySeq || 0;
  }

  // fix196c: active continuous-capable tool expands rightwards inside the scrollable upper tray
  // as one white capsule: [tool button | Tek | Sürekli | İptal]; sibling tools stay visible to the right.
  syncInlineToolCapsule() {
    const tray = this.toolsEl;
    if (!tray || typeof document === 'undefined') return;
    const s = this.app.session;
    const tool = s ? s.tool : null;
    const stickyTools = ['split', 'crop', 'lassoCrop', 'shapeCrop', 'cover', 'erase', 'scanArea', 'restoreArea'];
    const want = !!(this.active && tool && stickyTools.includes(tool) && !tray.classList.contains('is-depot-tray'));
    const baseTool = (tool === 'lassoCrop' || tool === 'shapeCrop') ? 'crop' : tool;
    let btn = want ? (this.toolBtns.get('tool:' + baseTool) || null) : null;
    if (btn && btn.parentElement !== tray && !(btn.parentElement && btn.parentElement.classList.contains('m-tool-capsule') && btn.parentElement.parentElement === tray)) btn = null;
    for (const cap of [...tray.querySelectorAll(':scope > .m-tool-capsule')]) {
      const inner = cap.querySelector(':scope > .m-tool');
      if (btn && inner === btn) continue;
      if (!btn && want && cap.classList.contains('is-detached') && cap.dataset.tool === tool) continue;
      if (inner && !cap.classList.contains('is-detached')) cap.replaceWith(inner);
      else cap.remove();
    }
    if (!want) return;
    let cap = btn ? btn.closest('.m-tool-capsule') : tray.querySelector(':scope > .m-tool-capsule.is-detached');
    if (!cap) {
      cap = h('div', { class: 'm-tool-capsule' + (btn ? '' : ' is-detached'), 'data-tool': tool, 'data-testid': 'm-tool-capsule' });
      if (btn) {
        btn.replaceWith(cap);
        cap.append(btn);
      } else {
        const labelMap = { split: 'split', crop: 'crop', lassoCrop: 'crop', shapeCrop: 'crop', cover: 'cover', erase: 'erase', scanArea: 'scanMenuLabel', restoreArea: 'restoreAreaShort' };
        cap.append(h('span', { class: 'm-tool m-tool-capsule-lbl active' }, t(labelMap[tool] || tool)));
        tray.prepend(cap);
      }
      const stop = (e) => e.stopPropagation();
      cap.append(
        h('span', { class: 'm-tool-capsule-div', 'aria-hidden': 'true' }),
        h('div', { class: 'm-tool-seg', role: 'group' },
          h('button', { type: 'button', class: 'm-tool-seg-btn', 'data-testid': 'm-tool-once', onpointerdown: stop,
            onclick: (e) => { e.stopPropagation(); if (this.app.toolSticky) { this.app.toolSticky = false; this.sync(); } } }, t('mToolSingle')),
          h('button', { type: 'button', class: 'm-tool-seg-btn', 'data-testid': 'm-tool-sticky', onpointerdown: stop,
            onclick: (e) => { e.stopPropagation(); if (!this.app.toolSticky) { this.app.toolSticky = true; toast(t('mToolStickyOn')); this.sync(); } } }, t('mToolSticky'))),
        h('button', { type: 'button', class: 'm-tool-capsule-cancel', 'data-testid': 'm-tool-cancel', onpointerdown: stop,
          onclick: (e) => { e.stopPropagation(); this.app.setTool('select'); } }, t('mToolCancel')),
      );
      try { cap.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch { /* ignore */ }
    }
    const on = !!this.app.toolSticky;
    const [bOnce, bSticky] = cap.querySelectorAll('.m-tool-seg-btn');
    if (bOnce) { bOnce.classList.toggle('active', !on); bOnce.setAttribute('aria-pressed', on ? 'false' : 'true'); }
    if (bSticky) { bSticky.classList.toggle('active', on); bSticky.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  }

  renderPills() {
    if (!this.pillsEl) return;
    clear(this.pillsEl);
    const s = this.app.session;
    if (!s || !this.active) { this.pillsEl.hidden = true; return; }
    let count = 0;

    // 1. Active drawing tool status pill (with 1-tap Sürekli lock + İptal)
    // fix196c: no floating tool pill on mobile; the active tool expands inline in the upper tray
    // (see syncInlineToolCapsule) with the [Tek | Sürekli] toggle and İptal.
    this.pillsEl.hidden = true;

    // Multi-select controls (Alan Seç | Tek Tek Seç | ✕) live on the single top m-multi-bar.

    this.pillsEl.hidden = count === 0;
  }

  sync() {
    if (!this._mounted) return;
    const s = this.app.session;
    const welcomeVisible = typeof document !== 'undefined' && document.getElementById('welcome') && !document.getElementById('welcome').hidden;
    const show = !!(this.active && s && !welcomeVisible);
    if (this.topEl) this.topEl.hidden = !show;
    if (this.dockEl) this.dockEl.hidden = !show;
    const sbOpen = !!(this.app.sidebar && !this.app.sidebar.collapsed);
    if (this.edgeDepotEl) this.edgeDepotEl.hidden = !(show && !sbOpen);
    if (!show) {
      if (this.pillsEl) this.pillsEl.hidden = true;
      this.depotOpen = false;
      this.depotTray.closePreview();
      closeMobileSheet();
      this.syncMultiBar();
      return;
    }
    this.syncMultiBar();

    // Reset category override & depot tray whenever selection changes
    const selIds = s.selection ? [...s.selection.ids] : [];
    const selSig = (s.selection?.pageId || '') + ':' + selIds.join(',');
    if (selSig !== this._lastSelSig) {
      this._lastSelSig = selSig;
      this.forceCategoryTab = false;
      if (selIds.length) { this.depotOpen = false; this.depotTray.closePreview(); }
    }

    // Update top bar buttons & Compare toggle
    const undoBtn = this.topBtns.get('undo');
    if (undoBtn) undoBtn.disabled = !this.app.cmdState('undo').enabled;
    const redoBtn = this.topBtns.get('redo');
    if (redoBtn) redoBtn.disabled = !this.app.cmdState('redo').enabled;
    const multiBtn = this.topBtns.get('multi');
    if (multiBtn) multiBtn.classList.toggle('active', !!this.app.mobileMultiSelect);
    const textBtn = this.topBtns.get('textOnly');
    if (textBtn) textBtn.classList.toggle('active', !!this.app.textOnlyMode);

    // Determine upper row mode — a linked pair (e.g. speech bubble + text via `_link`)
    // counts as ONE editable unit just like desktop FloatingToolbar, never multi-merge.
    const selPage = s.selection?.pageId ? s.pageById(s.selection.pageId) : null;
    const selBlocks = selPage
      ? selIds.map((id) => (selPage.blocks || []).find((b) => b.id === id)).filter(Boolean)
      : [];
    const isLink = isLinkSelection(selPage, selBlocks);
    const rowMode = this.depotOpen
      ? 'depot'
      : (!this.forceCategoryTab && (selIds.length === 1 || isLink))
        ? 'single'
        : (!this.forceCategoryTab && selIds.length >= 2)
          ? 'multi'
          : 'tab';
    const canUngroup = rowMode === 'single' && !!this.app.cmdState('ungroup').enabled;
    this.renderToolsRow(rowMode, { canUngroup });

    // Sync 4-tab (phone) vs 5-tab (tablet/wide with PC Modu) layout & left-edge Depo badge
    const pcTabBtn = this.tabBtns.get(MOBILE_PC_TAB.id);
    if (pcTabBtn) pcTabBtn.hidden = !this.isWide;
    if (this.tabsEl) this.tabsEl.classList.toggle('has-pc-tab', !!this.isWide);

    const depotCount = this.app.depot && this.app.depot.count ? this.app.depot.count() : 0;
    if (this.edgeDepotEl) this.edgeDepotEl.classList.toggle('active', !!this.depotOpen);
    if (this.depotBadgeEl) {
      this.depotBadgeEl.hidden = depotCount <= 0;
      this.depotBadgeEl.textContent = depotCount > 99 ? '99+' : String(depotCount);
    }

    // Highlight active category tab
    for (const [id, btn] of this.tabBtns) {
      if (id === MOBILE_PC_TAB.id) btn.classList.remove('active');
      else btn.classList.toggle('active', rowMode === 'tab' && id === this.activeTab);
    }
    this.renderPills();
    this.syncInlineToolCapsule();
  }
}
