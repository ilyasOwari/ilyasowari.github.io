// Mobile Horizontal Depot Tray (replaces the Bottom Dock's upper row when Depo tab is active):
// - Horizontally scrollable numbered cards (1, 2, 3...) without dimensions or clutter.
// - Tapping a card opens an upward preview popover with "Sayfaya yerleştir" and "Sil".
// - Fixed right-side button: "Boş sayfalara yerleştir" (no "otomatik").
import { h, clear } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';

export class MobileDepotTray {
  constructor(app) {
    this.app = app;
    this.popEl = null;
    this.openItemId = null;
    this._onDocDown = (e) => {
      if (!this.popEl) return;
      if (this.popEl.contains(e.target)) return;
      if (e.target.closest && e.target.closest('.m-depot-card')) return;
      this.closePreview();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', this._onDocDown, true);
    }
  }

  closePreview() {
    if (this.popEl) { this.popEl.remove(); this.popEl = null; }
    this.openItemId = null;
  }

  openPreview(item, idx, anchorEl) {
    if (!item || typeof document === 'undefined') return;
    if (this.openItemId === item.id && this.popEl) {
      this.closePreview();
      return;
    }
    this.closePreview();
    this.openItemId = item.id;

    const thumb = item.thumbUrl
      ? h('img', { class: 'm-depot-pop-img', src: item.thumbUrl, alt: `#${idx + 1}`, draggable: 'false' })
      : h('div', { class: 'm-depot-pop-txt' }, item.label || `#${idx + 1}`);

    const placeBtn = h('button', {
      type: 'button',
      class: 'm-depot-pop-btn primary',
      'data-testid': 'm-depot-place',
      onclick: () => {
        const pg = this.app.currentPage && this.app.currentPage();
        if (pg && this.app.workspace && this.app.workspace.visibleCenterOf) {
          const pt = this.app.workspace.visibleCenterOf(pg, item.w || 120, item.h || 60);
          this.app.placeDepotItemOnPage(item, pg, pt);
        } else if (this.app.placeDepotItemOnCurrentPage) {
          this.app.placeDepotItemOnCurrentPage(item);
        }
        this.closePreview();
      },
      html: icon('plus', 'icon icon-xs') + `<span>${t('mDepotPlaceBtn')}</span>`,
    });

    const delBtn = h('button', {
      type: 'button',
      class: 'm-depot-pop-btn danger',
      'data-testid': 'm-depot-del',
      onclick: () => {
        this.closePreview();
        if (this.app.removeDepotItem) this.app.removeDepotItem(item.id);
      },
      html: icon('trash', 'icon icon-xs') + `<span>${t('del')}</span>`,
    });

    const pop = h('div', { class: 'm-depot-pop', 'data-testid': 'm-depot-pop' },
      h('div', { class: 'm-depot-pop-head' },
        h('span', { class: 'm-depot-pop-num' }, `#${idx + 1}`),
        h('button', {
          type: 'button', class: 'm-depot-pop-x', 'aria-label': t('close'),
          onclick: () => this.closePreview(),
          html: icon('close', 'icon icon-xs'),
        }),
      ),
      h('div', { class: 'm-depot-pop-body' }, thumb),
      h('div', { class: 'm-depot-pop-acts' }, placeBtn, delBtn),
    );
    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.append(pop);
    this.popEl = pop;

    const r = anchorEl ? anchorEl.getBoundingClientRect() : { left: 16, top: window.innerHeight - 120, width: 48 };
    const pw = pop.offsetWidth || 236;
    const ph = pop.offsetHeight || 220;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + (r.width - pw) * 0.5)) + 'px';
    pop.style.top = Math.max(54, r.top - ph - 10) + 'px';
  }

  renderInto(container) {
    if (!container) return;
    clear(container);
    const items = (this.app.depot && this.app.depot.items) ? this.app.depot.items : [];
    if (this.openItemId && !items.some((it) => it.id === this.openItemId)) this.closePreview();

    const rail = h('div', { class: 'm-depot-rail', 'data-testid': 'm-depot-rail' });
    if (!items.length) {
      rail.append(h('div', { class: 'm-depot-empty' }, t('mDepotEmptyShort')));
    } else {
      items.forEach((it, idx) => {
        const card = h('button', {
          type: 'button',
          class: 'm-depot-card' + (this.openItemId === it.id ? ' active' : ''),
          'data-testid': `m-depot-card-${idx + 1}`,
          'aria-label': `${t('mDepotBtn')} ${idx + 1}`,
          onclick: (e) => {
            e.stopPropagation();
            this.openPreview(it, idx, card);
            rail.querySelectorAll('.m-depot-card').forEach((c) => c.classList.remove('active'));
            if (this.openItemId === it.id) card.classList.add('active');
          },
        });
        if (it.thumbUrl) {
          card.append(h('img', { class: 'm-depot-thumb', src: it.thumbUrl, alt: '', draggable: 'false' }));
        }
        card.append(h('span', { class: 'm-depot-num' }, String(idx + 1)));
        rail.append(card);
      });
    }

    const packBtn = h('button', {
      type: 'button',
      class: 'm-depot-pack',
      'data-testid': 'm-depot-pack',
      disabled: items.length === 0,
      onclick: (e) => {
        e.stopPropagation();
        this.closePreview();
        if (this.app.openDepotPackDialog) this.app.openDepotPackDialog();
      },
      html: icon('page', 'icon icon-xs') + `<span>${t('mDepotPackBtn')}</span>`,
    });

    container.append(rail, packBtn);
  }
}
