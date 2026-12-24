// Single-row Daylight Frosted Glass ribbon centered inside one cohesive pill capsule.
import { h, clear } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { RIBBON } from './ribbonDefs.js';

export class Ribbon {
  constructor(el, app) { this.el = el; this.app = app; this.buttons = new Map(); this.barEl = null; }
  render() {
    clear(this.el); this.buttons.clear();
    this.barEl = h('div', { class: 'rb-bar' });
    this.barEl.append(h('a', {
      class: 'rb-brand',
      href: 'https://ilyasowari.com/',
      target: '_blank',
      rel: 'noopener noreferrer',
      title: `${t('appName')} · ilyasowari.com`,
      'data-testid': 'rb-brand-link',
    }, h('img', { src: 'favicon.svg', alt: t('appName') })));
    for (const g of RIBBON) {
      if (g.kind === 'spacer') continue;
      const items = h('div', { class: 'rb-items' });
      for (const it of g.items) items.append(this.item(it));
      this.barEl.append(h('div', { class: 'rb-group ' + (g.cls || ''), 'data-group': g.id }, h('div', { class: 'rb-label' }, t(g.label)), items));
    }
    this.navL = h('button', { type: 'button', class: 'rb-nav rb-nav-l', 'data-testid': 'rb-scroll-left', hidden: true, onclick: () => this.barEl && this.barEl.scrollBy({ left: -180, behavior: 'smooth' }) }, '‹');
    this.navR = h('button', { type: 'button', class: 'rb-nav rb-nav-r', 'data-testid': 'rb-scroll-right', hidden: true, onclick: () => this.barEl && this.barEl.scrollBy({ left: 180, behavior: 'smooth' }) }, '›');
    this.barEl.addEventListener('scroll', () => this.syncScrollNav(), { passive: true });
    this.el.append(this.barEl, this.navL, this.navR);
    if (typeof document !== 'undefined' && !document.querySelector('.desktop-site-badge')) {
      const appEl = document.getElementById('app');
      if (appEl) {
        appEl.append(h('a', {
          class: 'desktop-site-badge',
          href: 'https://ilyasowari.com/',
          target: '_blank',
          rel: 'noopener noreferrer',
          title: t('siteVisitTip'),
          'data-testid': 'desktop-site-badge',
        }, 'ilyasowari.com'));
      }
    }
    this.update();
    this.fit();
    if (!this.ro) { this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(this.el); }
    if (document.fonts) document.fonts.ready.then(() => this.fit());
  }
  // progressively compact the centered bar while always keeping button labels visible;
  // beyond c7 the bar scrolls horizontally with ‹ / › arrows instead of hiding labels
  fit() {
    const levels = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
    levels.forEach((c) => this.el.classList.remove(c));
    this.el.classList.remove('rb-scroll');
    const hostW = this.el.clientWidth - 12;
    if (!this.barEl || hostW <= 0) { this.syncScrollNav(); return; }
    for (const c of levels) {
      if (this.barEl.scrollWidth <= hostW + 1) break;
      this.el.classList.add(c);
    }
    this.el.classList.toggle('rb-scroll', this.barEl.scrollWidth > hostW + 1);
    this.syncScrollNav();
  }
  syncScrollNav() {
    if (!this.navL || !this.navR || !this.barEl) return;
    if (!this.el.classList.contains('rb-scroll')) {
      this.navL.hidden = true; this.navR.hidden = true;
      return;
    }
    this.navL.hidden = this.barEl.scrollLeft <= 2;
    this.navR.hidden = this.barEl.scrollLeft + this.barEl.clientWidth >= this.barEl.scrollWidth - 2;
  }
  item(it) {
    if (it.kind === 'stack') return h('div', { class: 'rb-pair' }, it.items.map((s) => this.button(s, 'rb-btn')));
    if (it.kind === 'zoom') {
      this.zval = h('button', { class: 'zval', 'data-tip': t('fitWidth'), onclick: () => this.app.cmd('fitWidth') }, '100%');
      return h('div', { class: 'rb-zoom' },
        this.button({ cmd: 'zoomOut', icon: 'minus', tip: 'zoomOut' }, 'rb-icon'), this.zval,
        this.button({ cmd: 'zoomIn', icon: 'plus', tip: 'zoomIn' }, 'rb-icon'));
    }
    return this.button(it, 'rb-btn' + (it.primary ? ' primary' : '') + (it.danger ? ' danger' : ''));
  }
  button(it, cls) {
    const defaultTip = t(it.tip || it.label);
    const b = h('button', { class: cls, 'data-cmd': it.cmd, 'data-tip': defaultTip, 'data-default-tip': defaultTip, 'aria-label': t(it.label || it.tip) });
    b.innerHTML = `<i class="ic">${icon(it.icon)}</i>` + (it.label && cls !== 'rb-icon' ? `<span>${t(it.label)}</span>` : '') + (it.menu ? icon('caret', 'caret') : '');
    if (it.hold) {
      const on = (e) => { e.preventDefault(); this.app.setBeforeAfter(true); };
      const off = () => this.app.setBeforeAfter(false);
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
      b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') on(e); });
      b.addEventListener('keyup', off);
    } else {
      b.addEventListener('click', (e) => this.app.cmd(it.cmd, { anchor: b, event: e }));
      b.addEventListener('contextmenu', (e) => {
        if (this.app.openRibbonContextMenu && this.app.openRibbonContextMenu(it.cmd, e.clientX, e.clientY)) {
          e.preventDefault();
          e.stopPropagation();
        }
      });
    }
    this.buttons.set(it.cmd, b);
    return b;
  }
  update() {
    for (const [cmd, b] of this.buttons) {
      const st = this.app.cmdState(cmd);
      b.disabled = !st.enabled;
      b.classList.toggle('active', !!st.active);
      b.classList.toggle('sticky', !!st.sticky);
      b.dataset.tip = st.tip || b.dataset.defaultTip || '';
    }
    if (this.zval) this.zval.textContent = Math.round(this.app.zoom * 100) + '%';
  }
}
