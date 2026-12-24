// Compact top pill shown on Paint-mode (safePatch / flat scan) pages when Select tool is active:
// lets the user toggle between classic Rectangle selection and Photoshop-style Freehand Lasso.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { isFlatScanPage } from '../../engines/image/scanRegionOps.js';
import { closeMobilePaintAdjust } from './mobilePaintAdjust.js';

let barWrap = null;
let barIsMob = false;
let btns = {};
let hintEl = null;

export function hidePaintSelToolbar() {
  closeMobilePaintAdjust();
  if (barWrap) { barWrap.remove(); barWrap = null; }
  barIsMob = false;
  btns = {};
  hintEl = null;
}

export function syncPaintSelToolbar(app) {
  if (!app || !app.session) { hidePaintSelToolbar(); return; }
  const tool = app.session.tool;
  const page = typeof app.currentPage === 'function' ? app.currentPage() : null;
  const show = tool === 'select' && !!page && isFlatScanPage(app.session, page);
  const isMob = !!(app.isMobileUi && app.isMobileUi());
  if (isMob && !app._paintSelMode) app._paintSelMode = 'pan';
  const mode = isMob
    ? (app._paintSelMode === 'rect' || app._paintSelMode === 'lasso' ? app._paintSelMode : 'pan')
    : (app._paintSelMode === 'lasso' ? 'lasso' : 'rect');

  if (app.workspace && app.workspace.views) {
    for (const v of app.workspace.views.values()) {
      if (!v || !v.el) continue;
      const onPaint = show && isFlatScanPage(app.session, v.page);
      v.el.classList.toggle('paint-lasso-mode', onPaint && mode === 'lasso');
      v.el.classList.toggle('paint-draw-touch', onPaint && isMob && (mode === 'rect' || mode === 'lasso'));
    }
  }
  if (!show) { hidePaintSelToolbar(); return; }

  if (!barWrap || !barWrap.isConnected || barIsMob !== isMob) {
    hidePaintSelToolbar();
    barIsMob = isMob;
    const stop = (e) => { e.stopPropagation(); };
    const mkBtn = (label, testid, cls, nextMode) => h('button', {
      type: 'button',
      class: 'sc-mode-btn' + (cls ? ' ' + cls : ''),
      'data-testid': testid,
      onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); },
      onclick: (e) => {
        e.stopPropagation(); e.preventDefault();
        closeMobilePaintAdjust();
        if ((nextMode === 'rect' || nextMode === 'lasso') && app.textOnlyMode && app.setTextOnlyMode) {
          app.setTextOnlyMode(false);
        }
        app._paintSelMode = nextMode;
        syncPaintSelToolbar(app);
      },
    }, label);

    btns = {
      ...(isMob ? { pan: mkBtn(t('paintSelPan'), 'ps-mode-pan', 'box', 'pan') } : {}),
      rect: mkBtn(t('paintSelRect'), 'ps-mode-rect', isMob ? '' : 'box', 'rect'),
      lasso: mkBtn(t('paintSelLasso'), 'ps-mode-lasso', '', 'lasso'),
    };
    const exitBtn = h('button', {
      type: 'button',
      class: 'sc-mode-btn ps-exit-btn',
      'data-testid': 'ps-exit-image-mode',
      title: t('paintExitTip'),
      'aria-label': t('paintExitTip'),
      onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); },
      onclick: (e) => {
        e.stopPropagation(); e.preventDefault();
        closeMobilePaintAdjust();
        app.cmd('toggleImageMode');
      },
    }, t('imageModeBtn') + ' ✕');
    const items = isMob
      ? [btns.pan, h('span', { class: 'sc-sep' }), btns.rect, h('span', { class: 'sc-sep' }), btns.lasso, h('span', { class: 'sc-sep' }), exitBtn]
      : [btns.rect, h('span', { class: 'sc-sep' }), btns.lasso, h('span', { class: 'sc-sep' }), exitBtn];
    const bar = h('div', { class: 'sc-bar-fixed', 'data-testid': 'ps-bar', onpointerdown: stop }, ...items);
    hintEl = h('div', { class: 'sc-sub-hint', 'data-testid': 'ps-sub-hint' });
    barWrap = h('div', { class: 'sc-fixed-wrap', 'data-testid': 'ps-fixed-wrap' }, bar, hintEl);
    document.body.append(barWrap);
  }
  if (btns.pan) btns.pan.classList.toggle('on', mode === 'pan');
  if (btns.rect) btns.rect.classList.toggle('on', mode === 'rect');
  if (btns.lasso) btns.lasso.classList.toggle('on', mode === 'lasso');
  if (hintEl) {
    hintEl.textContent = mode === 'lasso' ? t('paintLassoHint') : '';
    hintEl.style.display = mode === 'lasso' ? '' : 'none';
  }
}
