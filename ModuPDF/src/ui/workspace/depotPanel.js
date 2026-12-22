// Collapsible right-edge DEPO drawer for storing, previewing, dragging, and auto-packing blocks.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { ensureRightFloatDock } from './rightFloatDock.js';

export const DEPOT_DRAG_MIME = 'application/x-pdfflow-depot';

export function mountDepotPanel(app, store) {
  let expanded = false;
  let previewId = null;
  let dragItemId = null;

  const badgeEl = h('span', { class: 'dp-badge' }, '0');
  const icoEl = h('span', { class: 'dp-pill-ico', html: icon('depot', 'icon icon-sm') });
  const toggleBtn = h('button', {
    type: 'button',
    class: 'dp-pill-toggle',
    'data-testid': 'depot-toggle',
    onclick: () => setExpanded(!expanded),
  }, h('span', { class: 'dp-pill-left' }, icoEl, h('span', { class: 'dp-pill-txt' }, t('depotTitle'))), badgeEl);

  const selAllBtn = h('button', {
    type: 'button',
    class: 'dp-head-act',
    'data-testid': 'depot-sel-all',
    onclick: () => {
      const allSel = store.count() > 0 && store.selectedCount() === store.count();
      store.selectAll(!allSel);
    },
  }, t('depotSelectAll'));

  const clearBtn = h('button', {
    type: 'button',
    class: 'dp-head-act danger',
    'data-testid': 'depot-clear',
    onclick: () => { previewId = null; if (app && app.clearDepot) app.clearDepot(); else store.clear(); },
  }, t('depotClear'));

  const closeBtn = h('button', {
    type: 'button',
    class: 'dp-head-close',
    title: t('close'),
    onclick: () => setExpanded(false),
  }, '×');

  const headTitle = h('span', { class: 'dp-head-title' }, t('depotTitle'));
  const headCount = h('span', { class: 'dp-head-count' }, '(0)');
  const listEl = h('div', { class: 'dp-list', 'data-testid': 'depot-list' });
  const emptyEl = h('div', { class: 'dp-empty' }, t('depotEmptyHint'));

  const previewImg = h('img', { class: 'dp-prev-img', alt: '' });
  const previewCap = h('div', { class: 'dp-prev-cap' });
  const previewPlaceBtn = h('button', {
    type: 'button',
    class: 'btn primary dp-prev-place',
    onclick: () => {
      const it = previewId && store.get(previewId);
      if (it && app.placeDepotItemOnCurrentPage) app.placeDepotItemOnCurrentPage(it);
    },
  }, t('depotPlaceNow'));
  const previewBox = h('div', { class: 'dp-preview-pop', hidden: true, 'data-testid': 'depot-preview' },
    h('div', { class: 'dp-prev-head' },
      previewCap,
      h('button', { type: 'button', class: 'dp-head-close', onclick: () => { previewId = null; renderPreview(); } }, '×'),
    ),
    h('div', { class: 'dp-prev-stage' }, previewImg),
    h('div', { class: 'dp-prev-foot' },
      h('span', { class: 'dp-prev-hint' }, t('depotDropHint')),
      previewPlaceBtn,
    ),
  );

  let dimStored = false;
  let hoveredGroup = null;
  const syncDimHover = () => {
    if (!app || !app.workspace || !app.workspace.views) return;
    for (const v of app.workspace.views.values()) {
      if (!v || !v.blockEls) continue;
      for (const rec of v.blockEls.values()) {
        if (!rec || !rec.el) continue;
        const g = rec.el.dataset.depotGroup || '';
        rec.el.classList.toggle('depot-dim-hover', !!(hoveredGroup && g === hoveredGroup));
      }
    }
  };
  const syncDimmed = () => {
    if (!app || !app.workspace || !app.workspace.views) return;
    const itemsByPage = new Map();
    if (dimStored) {
      for (const it of store.allItems()) {
        if (!it || !it.sourcePageId) continue;
        let arr = itemsByPage.get(it.sourcePageId);
        if (!arr) { arr = []; itemsByPage.set(it.sourcePageId, arr); }
        arr.push(it);
      }
    }
    for (const v of app.workspace.views.values()) {
      if (!v || !v.el) continue;
      v.el.querySelectorAll(':scope > .depot-dim-overlay').forEach((n) => n.remove());
      const pageItems = itemsByPage.get(v.page && v.page.id) || [];
      const dimGroupOf = new Map();
      const badgeIds = new Set();
      const overlayItems = [];
      for (const it of pageItems) {
        const matched = [];
        if (v.blockEls && Array.isArray(it.sourceBlockIds)) {
          for (const bid of it.sourceBlockIds) {
            if (v.blockEls.has(bid)) { dimGroupOf.set(bid, it.id); matched.push(bid); }
          }
        }
        if (matched.length) {
          let bestId = matched[0], bestArea = -1;
          for (const bid of matched) {
            const rec = v.blockEls.get(bid);
            const a = rec && rec.el ? (parseFloat(rec.el.style.width) || 0) * (parseFloat(rec.el.style.height) || 0) : 0;
            if (a > bestArea) { bestArea = a; bestId = bid; }
          }
          badgeIds.add(bestId);
        } else if (it.sourceRect) {
          overlayItems.push(it);
        }
      }
      if (v.blockEls) {
        for (const [bid, rec] of v.blockEls) {
          if (!rec || !rec.el) continue;
          const gid = dimGroupOf.get(bid) || '';
          rec.el.classList.toggle('depot-dimmed', !!gid);
          rec.el.classList.toggle('depot-dimmed-badge', badgeIds.has(bid));
          if (gid) rec.el.dataset.depotGroup = gid;
          else delete rec.el.dataset.depotGroup;
        }
      }
      const z = v.z || 1;
      for (const it of overlayItems) {
        const r = it.sourceRect;
        const ov = h('div', {
          class: 'depot-dim-overlay',
          style: {
            left: `${r.x * z}px`, top: `${r.y * z}px`,
            width: `${r.w * z}px`, height: `${r.h * z}px`,
          },
        });
        if (Array.isArray(it.sourcePoly) && it.sourcePoly.length >= 3 && r.w > 0 && r.h > 0) {
          const ptsCss = it.sourcePoly.map((p) => `${(((p.x - r.x) / r.w) * 100).toFixed(2)}% ${(((p.y - r.y) / r.h) * 100).toFixed(2)}%`).join(', ');
          ov.style.clipPath = `polygon(${ptsCss})`;
        }
        v.el.append(ov);
      }
    }
    syncDimHover();
  };

  const dimChk = h('input', {
    type: 'checkbox',
    class: 'dp-dim-chk',
    'data-testid': 'depot-dim-toggle',
    onchange: () => { dimStored = !!dimChk.checked; syncDimmed(); },
  });
  const dimLbl = h('span', {}, t('depotDimStored'));
  const dimRow = h('label', { class: 'dp-dim-row' }, dimChk, dimLbl);

  const packBtn = h('button', {
    type: 'button',
    class: 'btn primary dp-pack-btn',
    'data-testid': 'depot-auto-pack',
    onclick: () => app.openDepotPackDialog && app.openDepotPackDialog(),
  }, t('depotAutoPackBtn'));

  const drawerEl = h('div', { class: 'dp-drawer', hidden: true, 'data-testid': 'depot-drawer' },
    h('div', { class: 'dp-head' },
      h('div', { class: 'dp-head-left' }, headTitle, headCount),
      h('div', { class: 'dp-head-right' }, selAllBtn, clearBtn, closeBtn),
    ),
    emptyEl,
    listEl,
    h('div', { class: 'dp-foot' }, dimRow, packBtn),
  );

  const el = h('aside', { class: 'depot-panel', 'data-testid': 'depot-panel', hidden: true },
    toggleBtn,
    previewBox,
    drawerEl,
  );

  const renderPreview = () => {
    const it = expanded && previewId ? store.get(previewId) : null;
    if (!it || !it.thumbUrl) {
      previewBox.hidden = true;
      return;
    }
    previewCap.textContent = it.label;
    previewImg.src = it.thumbUrl;
    previewBox.hidden = false;
  };

  const setExpanded = (v) => {
    expanded = !!v;
    drawerEl.hidden = !expanded;
    el.classList.toggle('is-open', expanded);
    el.classList.toggle('is-empty', store.count() === 0 && !expanded);
    if (!expanded) previewBox.hidden = true;
    else renderPreview();
  };

  const render = () => {
    const items = store.allItems();
    const total = items.length;
    const selN = store.selectedCount();
    if (total === 0 && expanded) {
      expanded = false;
      drawerEl.hidden = true;
      el.classList.remove('is-open');
    }
    el.classList.toggle('is-empty', total === 0 && !expanded);
    badgeEl.textContent = String(total);
    badgeEl.classList.toggle('has-items', total > 0);
    headCount.textContent = `(${total})`;
    emptyEl.hidden = total > 0;
    listEl.hidden = total === 0;
    clearBtn.disabled = total === 0;
    selAllBtn.disabled = total === 0;
    selAllBtn.textContent = (total > 0 && selN === total) ? t('depotSelectNone') : t('depotSelectAll');
    packBtn.disabled = selN === 0;
    packBtn.textContent = selN > 0 && selN < total
      ? t('depotAutoPackSelected').replace('{n}', String(selN))
      : t('depotAutoPackBtn');
    dimRow.hidden = total === 0;
    syncDimmed();

    const clearDropMarks = () => {
      listEl.querySelectorAll('.dp-card.drop-before, .dp-card.drop-after').forEach((c) => c.classList.remove('drop-before', 'drop-after'));
    };

    listEl.textContent = '';
    items.forEach((it, idx) => {
      const chk = h('input', {
        type: 'checkbox',
        class: 'dp-card-chk',
        checked: !!it.selected,
        onclick: (e) => e.stopPropagation(),
        onchange: () => store.toggleSelect(it.id, chk.checked),
      });
      const numEl = h('span', { class: 'dp-card-num' }, String(idx + 1));
      const thumb = it.thumbUrl
        ? h('img', { class: 'dp-card-thumb', src: it.thumbUrl, alt: '', draggable: false })
        : h('div', { class: 'dp-card-thumb dp-card-thumb-empty' }, '◻');
      const del = h('button', {
        type: 'button',
        class: 'dp-card-del',
        title: t('del'),
        onclick: (e) => {
          e.stopPropagation();
          if (previewId === it.id) previewId = null;
          if (app && app.removeDepotItem) app.removeDepotItem(it.id); else store.removeItem(it.id);
        },
      }, '×');
      const card = h('div', {
        class: 'dp-card' + (previewId === it.id ? ' active' : '') + (!it.selected ? ' muted' : ''),
        draggable: 'true',
        'data-depot-id': it.id,
        title: t('depotCardTip'),
        onclick: () => {
          previewId = (previewId === it.id) ? null : it.id;
          render();
        },
        ondblclick: (e) => {
          e.stopPropagation();
          if (app.placeDepotItemOnCurrentPage) app.placeDepotItemOnCurrentPage(it);
        },
      },
      chk,
      numEl,
      thumb,
      h('div', { class: 'dp-card-meta' },
        h('div', { class: 'dp-card-label' }, it.label),
        h('div', { class: 'dp-card-size' }, `${Math.round(it.w)} × ${Math.round(it.h)}`),
      ),
      del);

      card.addEventListener('dragstart', (e) => {
        dragItemId = it.id;
        card.classList.add('is-dragging');
        if (!e.dataTransfer) return;
        try { e.dataTransfer.clearData(); } catch { /* */ }
        e.dataTransfer.setData(DEPOT_DRAG_MIME, it.id);
        e.dataTransfer.effectAllowed = 'copyMove';
      });
      card.addEventListener('dragend', () => {
        dragItemId = null;
        card.classList.remove('is-dragging');
        clearDropMarks();
      });
      card.addEventListener('dragover', (e) => {
        if (!dragItemId || dragItemId === it.id) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const r = card.getBoundingClientRect();
        const before = e.clientY < r.top + r.height * 0.5;
        clearDropMarks();
        card.classList.add(before ? 'drop-before' : 'drop-after');
      });
      card.addEventListener('dragleave', () => {
        card.classList.remove('drop-before', 'drop-after');
      });
      card.addEventListener('drop', (e) => {
        if (!dragItemId || dragItemId === it.id) return;
        e.preventDefault();
        e.stopPropagation();
        const r = card.getBoundingClientRect();
        const before = e.clientY < r.top + r.height * 0.5;
        const all = store.allItems();
        const fromIdx = all.findIndex((x) => x.id === dragItemId);
        const rawTo = all.findIndex((x) => x.id === it.id);
        dragItemId = null;
        clearDropMarks();
        if (fromIdx < 0 || rawTo < 0) return;
        let toIdx = before ? rawTo : rawTo + 1;
        if (fromIdx < toIdx) toIdx -= 1;
        store.moveItem(fromIdx, Math.max(0, Math.min(all.length - 1, toIdx)));
      });
      listEl.append(card);
    });
    renderPreview();
  };

  // Workspace drag-and-drop receiver for DEPO cards -> drops directly at exact page coordinates
  const wsEl = app.workspace && app.workspace.el;
  const onDragOver = (e) => {
    if (!e.dataTransfer || ![...(e.dataTransfer.types || [])].includes(DEPOT_DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e) => {
    if (!e.dataTransfer || ![...(e.dataTransfer.types || [])].includes(DEPOT_DRAG_MIME)) return;
    const id = e.dataTransfer.getData(DEPOT_DRAG_MIME);
    const it = id && store.get(id);
    if (!it || !app.workspace || !app.workspace.views) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    let hitView = null;
    for (const v of app.workspace.views.values()) {
      const r = v.el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        hitView = v;
        break;
      }
    }
    const targetView = hitView || app.workspace.view(app.workspace.currentPageId());
    if (!targetView) return;
    const pr = targetView.el.getBoundingClientRect();
    const pt = {
      x: Math.max(8, (e.clientX - pr.left) / targetView.z - it.w * 0.5),
      y: Math.max(8, (e.clientY - pr.top) / targetView.z - it.h * 0.5),
    };
    if (app.placeDepotItemOnPage) app.placeDepotItemOnPage(it, targetView.page, pt);
  };
  const onWsPointerOver = (e) => {
    if (!dimStored) return;
    const bEl = e.target && e.target.closest ? e.target.closest('.block[data-depot-group]') : null;
    const next = bEl ? (bEl.dataset.depotGroup || null) : null;
    if (next !== hoveredGroup) { hoveredGroup = next; syncDimHover(); }
  };
  const onWsPointerLeave = () => {
    if (hoveredGroup) { hoveredGroup = null; syncDimHover(); }
  };
  if (wsEl) {
    wsEl.addEventListener('dragover', onDragOver);
    wsEl.addEventListener('drop', onDrop, true);
    wsEl.addEventListener('pointerover', onWsPointerOver);
    wsEl.addEventListener('pointerleave', onWsPointerLeave);
  }

  const unsub = store.subscribe(render);
  const offRendered = app && app.bus && app.bus.on ? app.bus.on('page:rendered', syncDimmed) : null;
  ensureRightFloatDock().append(el);
  render();

  return {
    el,
    show() { el.hidden = false; render(); },
    hide() { el.hidden = true; setExpanded(false); },
    open() { setExpanded(true); },
    close() { setExpanded(false); },
    toggle() { setExpanded(!expanded); },
    isOpen() { return expanded; },
    flashBadge() {
      badgeEl.classList.remove('pulse');
      void badgeEl.offsetWidth;
      badgeEl.classList.add('pulse');
    },
    relabel() {
      toggleBtn.querySelector('.dp-pill-txt').textContent = t('depotTitle');
      headTitle.textContent = t('depotTitle');
      clearBtn.textContent = t('depotClear');
      emptyEl.textContent = t('depotEmptyHint');
      previewPlaceBtn.textContent = t('depotPlaceNow');
      dimLbl.textContent = t('depotDimStored');
      render();
    },
    destroy() {
      unsub();
      if (typeof offRendered === 'function') offRendered();
      dimStored = false;
      syncDimmed();
      if (wsEl) {
        wsEl.removeEventListener('dragover', onDragOver);
        wsEl.removeEventListener('drop', onDrop, true);
        wsEl.removeEventListener('pointerover', onWsPointerOver);
        wsEl.removeEventListener('pointerleave', onWsPointerLeave);
      }
      el.remove();
    },
  };
}
