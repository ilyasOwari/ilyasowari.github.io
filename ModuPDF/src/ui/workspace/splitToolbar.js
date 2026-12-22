// Fixed top toolbar for "Böl ve Ayır" (Split): stays anchored at the top center
// of the viewport so moving the cursor up to pick a mode never loses focus.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';

let barWrap = null;
let btns = {};
let hintEl = null;

function applyModeToViews(app, mode, axis) {
  app._splitMode = mode;
  app._splitAxis = axis;
  if (app.workspace && app.workspace.views) {
    for (const v of app.workspace.views.values()) {
      v.el.classList.toggle('split-box-mode', mode === 'box');
      if (v.scissors) v.scissors.setMode(mode, axis);
    }
  }
}

export function setSplitMode(app, mode, axis = app._splitAxis || 'h') {
  if (app && app.session && app.session.tool !== 'split' && app.setTool) {
    app.setTool('split', { sticky: !!app.toolSticky, splitMode: mode, splitAxis: axis });
    return;
  }
  applyModeToViews(app, mode, axis);
  syncSplitToolbar(app);
}

export function syncSplitToolbar(app) {
  if (!barWrap || !app) return;
  const isFree = !!(app.session && app.session.tool === 'lassoCrop' && app._freeSplitOnly);
  const mode = app._splitMode || 'box';
  const axis = app._splitAxis || 'h';
  if (btns.box) btns.box.classList.toggle('on', !isFree && mode === 'box');
  if (btns.h) btns.h.classList.toggle('on', !isFree && mode === 'line' && axis === 'h');
  if (btns.v) btns.v.classList.toggle('on', !isFree && mode === 'line' && axis === 'v');
  if (btns.cross) btns.cross.classList.toggle('on', !isFree && mode === 'cross');
  if (btns.free) btns.free.classList.toggle('on', isFree);
  if (hintEl) hintEl.textContent = isFree ? t('splitFreeHint') : (mode === 'box' ? t('splitBoxHint') : t('splitDetailedHint'));
}

export function showSplitToolbar(app) {
  hideSplitToolbar();
  const stop = (e) => { e.stopPropagation(); };
  const mkBtn = (label, testid, cls, fn) => {
    const b = h('button', {
      type: 'button',
      class: 'sc-mode-btn' + (cls ? ' ' + cls : ''),
      'data-testid': testid,
      onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); },
      onclick: (e) => { e.stopPropagation(); e.preventDefault(); fn(); },
    }, label);
    return b;
  };
  const isMob = !!(app && app.isMobileUi && app.isMobileUi());
  btns = {
    box: mkBtn(t('splitModeBox'), 'sc-mode-box', 'box', () => setSplitMode(app, 'box', app._splitAxis || 'h')),
    ...(isMob ? {} : {
      h: mkBtn(t('splitAxisH'), 'sc-axis-h', '', () => setSplitMode(app, 'line', 'h')),
      v: mkBtn(t('splitAxisV'), 'sc-axis-v', '', () => setSplitMode(app, 'line', 'v')),
      cross: mkBtn(t('splitModeCross'), 'sc-mode-cross', 'cross', () => setSplitMode(app, 'cross', app._splitAxis || 'h')),
    }),
    free: mkBtn(t('splitModeFree'), 'sc-mode-free', 'free', () => { app._freeSplitOnly = true; const sel = app.session.selection; if (sel && sel.ids.size === 1) app._cropTarget = { pageId: sel.pageId, id: [...sel.ids][0] }; app.setTool('lassoCrop', { sticky: !!app.toolSticky, freeSplit: true }); }),
    exit: mkBtn('✕ ' + t('splitExitBtn'), 'sc-exit-btn', 'exit', () => { if (app.setTool) app.setTool('select'); }),
  };
  const barItems = isMob
    ? [btns.box, btns.free, h('span', { class: 'sc-sep' }), btns.exit]
    : [
        btns.box,
        btns.free,
        h('span', { class: 'sc-sep' }),
        h('span', { class: 'sc-group-lbl' }, t('splitDetailedLabel')),
        btns.h,
        btns.v,
        btns.cross,
        h('span', { class: 'sc-sep' }),
        btns.exit,
      ];
  const bar = h('div', {
    class: 'sc-bar-fixed',
    'data-testid': 'sc-bar',
    onpointerdown: stop,
  }, ...barItems);
  hintEl = h('div', { class: 'sc-sub-hint', 'data-testid': 'sc-sub-hint' });
  barWrap = h('div', { class: 'sc-fixed-wrap', 'data-testid': 'sc-fixed-wrap' }, bar, hintEl);
  document.body.append(barWrap);
  syncSplitToolbar(app);
}

export function hideSplitToolbar() {
  if (barWrap) { barWrap.remove(); barWrap = null; }
  btns = {};
  hintEl = null;
}
