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
  const sheet = h('div', { class: 'm-sheet', 'data-testid': 'm-sheet' },
    h('div', { class: 'm-sheet-grab' }),
    h('div', { class: 'm-sheet-head' },
      h('span', { class: 'm-sheet-title' }, titleText),
      h('button', { type: 'button', class: 'm-sheet-close', 'aria-label': t('close'), onclick: () => closeMobileSheet(), html: icon('close', 'icon icon-sm') }),
    ),
    h('div', { class: 'm-sheet-body' }, ...contentNodes),
  );
  bd.append(sheet);
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeMobileSheet(); } };
  bd.addEventListener('pointerdown', (e) => { if (e.target === bd) closeMobileSheet(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(bd);
  activeSheet = () => {
    document.removeEventListener('keydown', onKey, true);
    bd.remove();
  };
}

function normDeg(d) {
  let v = ((Number(d) || 0) % 360 + 360) % 360;
  if (v > 180) v -= 360;
  return Math.round(v * 10) / 10;
}

export function openAdvancedSheet(app) {
  const page = app.selPage();
  const sel = app.selBlocks();
  if (!page || !sel.length) return;
  const b0 = sel[0];
  const st = (c) => app.cmdState(c).enabled;
  const hasClip = !!(app.copiedBlocks && app.copiedBlocks.blocks && app.copiedBlocks.blocks.length);

  const run = (fn) => { closeMobileSheet(); fn(); };
  const pill = (ic, label, onClick, { disabled = false, cls = '' } = {}) => h('button', {
    type: 'button', class: 'm-sheet-pill ' + cls, disabled,
    onclick: () => run(onClick),
    html: icon(ic, 'icon icon-sm') + `<span>${label}</span>`,
  });

  // 1. Kes · Kopyala · Yapıştır
  const clipRow = h('div', { class: 'm-sheet-pills' },
    pill('cut', t('ctxCut'), () => app.cmd('cut'), { disabled: !st('cut') }),
    pill('copy', t('ctxCopy'), () => app.cmd('copy'), { disabled: !st('copy') }),
    pill('paste', t('ctxPasteAction'), () => app.pasteAtVisibleCenter(), { disabled: !hasClip }),
  );

  // 2. Döndür (-90°, +90°, 0° if rotated, Serbest)
  const curRot = Number(b0.rot) || 0;
  const rotStep = (delta) => app.controller.setRotation(page, b0.id, normDeg(curRot + delta));
  const rotRow = h('div', { class: 'm-sheet-sec' },
    h('div', { class: 'm-sheet-label', html: icon('rotate', 'icon icon-xs') + `<span>${t('ctxTilt')}</span>` }),
    h('div', { class: 'm-sheet-pills' },
      pill('rotate', t('mRotateLeft'), () => rotStep(-90)),
      pill('rotate', t('mRotateRight'), () => rotStep(90)),
      ...(Math.abs(curRot) > 0.1 ? [pill('reset', t('mRotateZero'), () => app.controller.setRotation(page, b0.id, 0))] : []),
      pill('edit', t('mRotateFree'), () => app.cmd('tiltMode')),
    ),
  );

  // 3. Katman (Öne · En öne · Arkaya · En arkaya)
  const layerRow = h('div', { class: 'm-sheet-sec' },
    h('div', { class: 'm-sheet-label', html: icon('layers', 'icon icon-xs') + `<span>${t('ctxLayer')}</span>` }),
    h('div', { class: 'm-sheet-pills m-sheet-pills-4' },
      pill('up', t('mLayerFwd'), () => app.cmd('layerForward')),
      pill('up', t('mLayerFront'), () => app.cmd('layerFront')),
      pill('down', t('mLayerBwd'), () => app.cmd('layerBackward')),
      pill('down', t('mLayerBack'), () => app.cmd('layerBack')),
    ),
  );

  const sections = [clipRow, rotRow, layerRow];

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
