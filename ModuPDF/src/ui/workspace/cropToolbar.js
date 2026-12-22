// Fixed top toolbar for "Kırp" (Crop): starts in Classic Crop and lets the user
// switch smoothly between Klasik Kırp, Serbest Kırp, and Şekle Göre Kırp on the same block.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';

let barWrap = null;
let btns = {};
let hintEl = null;

export const isCropTool = (tool) => tool === 'crop' || tool === 'lassoCrop' || tool === 'shapeCrop';

export function captureCropTarget(app) {
  if (!app || !app.workspace) return null;
  for (const v of app.workspace.views.values()) {
    if (v.crop && v.crop.st && v.crop.st.id) return { pageId: v.page.id, id: v.crop.st.id };
    if (v.freeCrop && v.freeCrop.st && v.freeCrop.st.id) return { pageId: v.page.id, id: v.freeCrop.st.id };
  }
  const sel = app.session && app.session.selection;
  if (sel && sel.pageId && sel.ids && sel.ids.size === 1) {
    return { pageId: sel.pageId, id: [...sel.ids][0] };
  }
  return app._cropTarget || null;
}

export function syncCropToolbar(app) {
  if (!barWrap || !app || !app.session) return;
  const tool = app.session.tool;
  if (btns.crop) btns.crop.classList.toggle('on', tool === 'crop');
  if (btns.lasso) btns.lasso.classList.toggle('on', tool === 'lassoCrop');
  if (btns.shape) btns.shape.classList.toggle('on', tool === 'shapeCrop');
  if (hintEl) {
    if (tool === 'lassoCrop') hintEl.textContent = t('lassoCropHint');
    else if (tool === 'shapeCrop') hintEl.textContent = t('shapeCropHint');
    else hintEl.textContent = t('cropHint');
  }
}

export function showCropToolbar(app) {
  if (barWrap && barWrap.isConnected) {
    syncCropToolbar(app);
    return;
  }
  hideCropToolbar();
  const stop = (e) => { e.stopPropagation(); };
  const mkBtn = (label, testid, cls, fn) => h('button', {
    type: 'button',
    class: 'sc-mode-btn' + (cls ? ' ' + cls : ''),
    'data-testid': testid,
    onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); },
    onclick: (e) => { e.stopPropagation(); e.preventDefault(); fn(); },
  }, label);

  const switchMode = (nextTool) => {
    if (!app || !app.setTool) return;
    if (app.session && app.session.tool === nextTool) return;
    const tgt = captureCropTarget(app);
    if (tgt) app._cropTarget = tgt;
    app.setTool(nextTool, { sticky: !!app.toolSticky });
  };

  btns = {
    crop: mkBtn(t('cropClassic'), 'cp-mode-crop', 'box', () => switchMode('crop')),
    lasso: mkBtn(t('cropFreehand'), 'cp-mode-lasso', '', () => switchMode('lassoCrop')),
    shape: mkBtn(t('cropByShape'), 'cp-mode-shape', '', () => switchMode('shapeCrop')),
    exit: mkBtn('✕ ' + t('splitExitBtn'), 'cp-exit-btn', 'exit', () => { if (app.setTool) app.setTool('select'); }),
  };

  const bar = h('div', {
    class: 'sc-bar-fixed',
    'data-testid': 'cp-bar',
    onpointerdown: stop,
  },
  btns.crop,
  h('span', { class: 'sc-sep' }),
  btns.lasso,
  btns.shape,
  h('span', { class: 'sc-sep' }),
  btns.exit);

  hintEl = h('div', { class: 'sc-sub-hint', 'data-testid': 'cp-sub-hint' });
  barWrap = h('div', { class: 'sc-fixed-wrap', 'data-testid': 'cp-fixed-wrap' }, bar, hintEl);
  document.body.append(barWrap);
  syncCropToolbar(app);
}

export function hideCropToolbar() {
  if (barWrap) { barWrap.remove(); barWrap = null; }
  btns = {};
  hintEl = null;
}
