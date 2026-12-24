// Mobile bottom sheets: "Gelişmiş" (single-selection actions) and "Kaydet" (export options).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { isBgLocked } from '../../model/bgLock.js';

let activeSheet = null;

export function closeMobileSheet() {
  if (activeSheet) {
    const fn = activeSheet;
    activeSheet = null;
    fn();
  }
}

function mountSheet(titleText, contentNodes) {
  closeMobileSheet();
  const bd = h('div', { class: 'm-sheet-backdrop', 'data-testid': 'm-sheet-backdrop' });
  const grab = h('div', { class: 'm-sheet-grab' });
  const head = h('div', { class: 'm-sheet-head' },
    h('span', { class: 'm-sheet-title' }, titleText),
    h('button', { type: 'button', class: 'm-sheet-close', 'aria-label': t('close'), onclick: () => closeMobileSheet(), html: icon('close', 'icon icon-sm') }),
  );
  const sheet = h('div', { class: 'm-sheet', 'data-testid': 'm-sheet' },
    grab,
    head,
    h('div', { class: 'm-sheet-body' }, ...contentNodes),
  );
  bd.append(sheet);
  grab.style.touchAction = 'none';
  head.style.touchAction = 'none';

  let dragPid = null, startY = 0, startAt = 0, lastDy = 0, closingTimer = 0;
  const detachDrag = () => {
    window.removeEventListener('pointermove', onDragMove, true);
    window.removeEventListener('pointerup', onDragEnd, true);
    window.removeEventListener('pointercancel', onDragEnd, true);
    dragPid = null;
  };
  const onDragMove = (ev) => {
    if (dragPid === null || (ev.pointerId !== undefined && ev.pointerId !== dragPid)) return;
    const dy = Math.max(0, ev.clientY - startY);
    lastDy = dy;
    sheet.style.transition = 'none';
    sheet.style.transform = `translateY(${dy}px)`;
    const fade = Math.max(0.25, 1 - dy / 320);
    bd.style.opacity = String(fade);
  };
  const onDragEnd = (ev) => {
    if (dragPid === null || (ev && ev.pointerId !== undefined && ev.pointerId !== dragPid)) return;
    const dy = lastDy;
    const elapsed = Math.max(1, Date.now() - startAt);
    const vel = dy / elapsed;
    detachDrag();
    if (dy >= 65 || (dy >= 28 && vel >= 0.45)) {
      sheet.style.transition = 'transform .16s ease-out';
      sheet.style.transform = 'translateY(100%)';
      bd.style.transition = 'opacity .16s ease-out';
      bd.style.opacity = '0';
      closingTimer = setTimeout(() => closeMobileSheet(), 160);
    } else {
      sheet.style.transition = 'transform .18s cubic-bezier(.16,1,.3,1)';
      sheet.style.transform = '';
      bd.style.transition = 'opacity .18s ease';
      bd.style.opacity = '';
    }
  };
  const onDragStart = (ev) => {
    if (ev.target && ev.target.closest && ev.target.closest('.m-sheet-close')) return;
    if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;
    dragPid = ev.pointerId !== undefined ? ev.pointerId : 0;
    startY = ev.clientY;
    startAt = Date.now();
    lastDy = 0;
    window.addEventListener('pointermove', onDragMove, true);
    window.addEventListener('pointerup', onDragEnd, true);
    window.addEventListener('pointercancel', onDragEnd, true);
  };
  grab.addEventListener('pointerdown', onDragStart);
  head.addEventListener('pointerdown', onDragStart);

  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeMobileSheet(); } };
  bd.addEventListener('pointerdown', (e) => { if (e.target === bd) closeMobileSheet(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(bd);
  activeSheet = () => {
    if (closingTimer) { clearTimeout(closingTimer); closingTimer = 0; }
    detachDrag();
    document.removeEventListener('keydown', onKey, true);
    bd.remove();
  };
}

export function openAdvancedSheet(app) {
  const page = app.selPage();
  const sel = app.selBlocks();
  if (!page || !sel.length) return;
  const st = (c) => app.cmdState(c).enabled;

  const run = (fn) => { closeMobileSheet(); fn(); };
  const pill = (ic, label, onClick, { disabled = false, cls = '' } = {}) => h('button', {
    type: 'button', class: 'm-sheet-pill ' + cls, disabled,
    onclick: () => run(onClick),
    html: icon(ic, 'icon icon-sm') + `<span>${label}</span>`,
  });

  // 1. Compact 2×2 quick actions: Kes · Kopyala / Ortala · Döndür
  const clipRow = h('div', { class: 'm-sheet-pills' },
    pill('cut', t('ctxCut'), () => app.cmd('cut'), { disabled: !st('cut') }),
    pill('copy', t('ctxCopy'), () => app.cmd('copy'), { disabled: !st('copy') }),
  );
  const quickRow = h('div', { class: 'm-sheet-pills' },
    pill('alignCenter', t('alignCenter'), () => app.cmd('alignCenter'), { disabled: !st('alignCenter') }),
    pill('rotate', t('ctxTilt'), () => app.cmd('tiltMode'), { disabled: sel.length !== 1 }),
  );

  // 2. Katman (Öne · En öne · Arkaya · En arkaya)
  const layerRow = h('div', { class: 'm-sheet-sec' },
    h('div', { class: 'm-sheet-label', html: icon('layers', 'icon icon-xs') + `<span>${t('ctxLayer')}</span>` }),
    h('div', { class: 'm-sheet-pills m-sheet-pills-4' },
      pill('up', t('mLayerFwd'), () => app.cmd('layerForward')),
      pill('up', t('mLayerFront'), () => app.cmd('layerFront')),
      pill('down', t('mLayerBwd'), () => app.cmd('layerBackward')),
      pill('down', t('mLayerBack'), () => app.cmd('layerBack')),
    ),
  );

  const sections = [clipRow, quickRow, layerRow];

  // 4. Arka planı kaldır (only when usable on this block)
  if (st('bgMenu')) {
    sections.push(h('div', { class: 'm-sheet-sec' },
      h('div', { class: 'm-sheet-label', html: icon('bgRemove', 'icon icon-xs') + `<span>${t('ctxBg')}</span>` }),
      h('div', { class: 'm-sheet-pills' },
        pill('bgWhite', t('whiteBg'), () => app.cmd('bg', { mode: 'white' })),
        pill('bgRemove', t('naturalBg'), () => app.cmd('bg', { mode: 'natural' })),
        pill('reset', t('ctxBringBack'), () => app.cmd('bg', { mode: null })),
      ),
    ));
  }

  // 5. Arka planı sabitle / Kilidi aç
  const allPinned = sel.every((b) => isBgLocked(b));
  sections.push(h('button', {
    type: 'button', class: 'm-sheet-row',
    onclick: () => run(() => app.cmd(allPinned ? 'bgUnpin' : 'bgPin', { pageId: page.id, ids: sel.map((b) => b.id) })),
    html: icon('lockPage', 'icon icon-sm') + `<span>${allPinned ? t('ctxBgUnpin') : t('ctxBgPin')}</span>`,
  }));

  mountSheet(t('mAdvancedBtn'), sections);
}

export function openSaveSheet(app) {
  const run = (cmd, args = {}) => { closeMobileSheet(); app.cmd(cmd, args); };
  const row = (ic, label, cmd, args = {}, primary = false) => h('button', {
    type: 'button', class: 'm-sheet-row' + (primary ? ' primary' : ''),
    onclick: () => run(cmd, args),
    html: icon(ic, 'icon icon-sm') + `<span>${label}</span>`,
  });
  mountSheet(t('saveAs'), [
    row('pdf', t('saveAsPdf'), 'savePdfAs', {}, true),
    row('compress', t('saveAsCompressedPdf'), 'saveCompressedPdf'),
    row('image', t('saveAsPng'), 'saveImg', { type: 'png' }),
    row('image', t('saveAsJpg'), 'saveImg', { type: 'jpg' }),
  ]);
}

export function openAddPageSheet(app, insertArgs = {}) {
  const run = (cmd) => { closeMobileSheet(); app.cmd(cmd, insertArgs); };
  mountSheet(t('sbAddPage'), [
    h('button', {
      type: 'button', class: 'm-sheet-row primary', 'data-testid': 'm-add-blank',
      onclick: () => run('blankPage'),
      html: icon('page', 'icon icon-sm') + `<span>${t('addBlank')}</span>`,
    }),
    h('button', {
      type: 'button', class: 'm-sheet-row', 'data-testid': 'm-add-pdf',
      onclick: () => run('mergePdf'),
      html: icon('open', 'icon icon-sm') + `<span>${t('mergePdf')}</span>`,
    }),
  ]);
}

export function openPageActionsSheet(app, page) {
  const pages = (app.session && app.session.pages) || [];
  const idx = pages.indexOf(page);
  if (idx < 0) return;
  const total = pages.length;
  const insArgs = { after: page.id, insertIndex: idx + 1 };
  const moveBy = (delta) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= total) return;
    const order = pages.map((pg) => pg.id);
    const [moved] = order.splice(idx, 1);
    order.splice(nextIdx, 0, moved);
    closeMobileSheet();
    app.cmd('reorderPages', { order, focusId: page.id });
  };
  const run = (cmd, args) => { closeMobileSheet(); app.cmd(cmd, args); };
  const moveRow = h('div', { class: 'm-sheet-pills' },
    h('button', {
      type: 'button', class: 'm-sheet-pill', disabled: idx <= 0, 'data-testid': 'm-pg-up',
      onclick: () => moveBy(-1),
      html: icon('up', 'icon icon-sm') + `<span>${t('tblMoveUp')}</span>`,
    }),
    h('button', {
      type: 'button', class: 'm-sheet-pill', disabled: idx >= total - 1, 'data-testid': 'm-pg-down',
      onclick: () => moveBy(1),
      html: icon('down', 'icon icon-sm') + `<span>${t('tblMoveDown')}</span>`,
    }),
  );
  mountSheet(`${t('page')} ${idx + 1}`, [
    moveRow,
    h('button', {
      type: 'button', class: 'm-sheet-row', 'data-testid': 'm-pg-blank',
      onclick: () => run('blankPage', insArgs),
      html: icon('page', 'icon icon-sm') + `<span>${t('addBlank')}</span>`,
    }),
    h('button', {
      type: 'button', class: 'm-sheet-row', 'data-testid': 'm-pg-pdf',
      onclick: () => run('mergePdf', insArgs),
      html: icon('open', 'icon icon-sm') + `<span>${t('mergePdf')}</span>`,
    }),
    h('button', {
      type: 'button', class: 'm-sheet-row', 'data-testid': 'm-pg-reset',
      onclick: () => run('resetPage', { pageId: page.id }),
      html: icon('reset', 'icon icon-sm') + `<span>${t('resetPage')}</span>`,
    }),
    h('button', {
      type: 'button', class: 'm-sheet-row danger', disabled: total < 2, 'data-testid': 'm-pg-del',
      onclick: () => run('deletePage', { pageId: page.id }),
      html: icon('trash', 'icon icon-sm') + `<span>${t('deletePage')}</span>`,
    }),
  ]);
}

export function openContextMenuSheet(app, items, opts = {}) {
  const nodes = [];
  for (const it of items || []) {
    if (!it) continue;
    if (it === '-') {
      nodes.push(h('div', { class: 'm-sheet-sep' }));
      continue;
    }
    if (it.type === 'bar' && Array.isArray(it.items)) {
      const cols = Math.min(4, Math.max(2, it.items.length));
      nodes.push(h('div', { class: 'm-sheet-pills' + (cols >= 4 ? ' m-sheet-pills-4' : '') }, it.items.map((b) => h('button', {
        type: 'button',
        class: 'm-sheet-pill' + (b.disabled ? ' disabled' : ''),
        'data-cmd': b.cmd || '',
        disabled: !!b.disabled,
        onclick: (e) => {
          e.stopPropagation();
          if (b.disabled) return;
          closeMobileSheet();
          app.cmd(b.cmd, { ...(b.args || {}), viaMenu: true });
        },
        html: (b.icon ? icon(b.icon, 'icon icon-sm') : '') + `<span>${b.label}</span>`,
      }))));
      continue;
    }
    const labelHtml = it.subLabel
      ? `<span class="m-sheet-2line"><span>${it.label}</span><small>${it.subLabel}</small></span>`
      : `<span>${it.label}</span>`;
    const caretHtml = it.sub ? icon('right', 'icon icon-xs m-sheet-caret') : '';
    const row = h('button', {
      type: 'button',
      class: 'm-sheet-row' + (it.danger ? ' danger' : '') + (it.accent ? ' primary' : ''),
      'data-cmd': it.cmd || '',
      disabled: !!it.disabled,
      onclick: (e) => {
        e.stopPropagation();
        if (it.disabled) return;
        if (it.sub) {
          openContextMenuSheet(app, it.sub, { title: it.label });
        } else {
          closeMobileSheet();
          app.cmd(it.cmd, { ...(it.args || {}), viaMenu: true });
        }
      },
      html: (it.icon ? icon(it.icon, 'icon icon-sm') : '') + labelHtml + caretHtml,
    });
    nodes.push(row);
  }
  mountSheet((opts && opts.title) || t('mMenuTitle'), nodes);
}
