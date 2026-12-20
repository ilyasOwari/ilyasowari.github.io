// Interactive page-number overlay on each PageView:
// - Double-click opens the "Sayfa numaralandırma" settings dialog
// - Vertical drag smoothly adjusts `cfg.margin` (how far down/up from the page edge) across all pages
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { pageNumberFor, pageNumberSpot, resolvePageNumMargin } from '../../model/pageNumbers.js';
import { commitMulti } from '../../core/pageOps.js';

export function syncPageNumberBadge(view) {
  const s = view.app.session;
  const cfg = s && s.pageNums;
  const txt = pageNumberFor(s, view.index ?? s.pages.indexOf(view.page));
  if (!txt) {
    if (view.numEl) view.numEl.remove();
    return;
  }
  if (!view.numEl) {
    const el = h('div', {
      class: 'page-num',
      'data-testid': 'page-num',
      title: t('pnBadgeTip'),
    });
    wirePageNumInteractions(view, el);
    view.numEl = el;
  }
  if (view.numEl.parentNode !== view.el) view.el.append(view.numEl);
  const fam = view.app.fontFamilyFor('Carlito-Regular.ttf');
  const m = document.createElement('canvas').getContext('2d');
  const sz = cfg.size || 11;
  m.font = `${sz}px "${fam}"`;
  const w = m.measureText(txt).width;
  const p = pageNumberSpot(cfg, view.page, w);
  const z = view.z;
  view.numEl.textContent = txt;
  Object.assign(view.numEl.style, {
    left: p.x * z + 'px',
    top: (p.y - sz * 0.95) * z + 'px',
    fontSize: sz * z + 'px',
    lineHeight: sz * 1.2 * z + 'px',
    fontFamily: `"${fam}"`,
  });
}

function wirePageNumInteractions(view, el) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const s = view.app.session;
    if (!s || !s.pageNums || !s.pageNums.on) return;
    const startY = e.clientY;
    const origMargin = resolvePageNumMargin(s.pageNums, view.page);
    const isTop = s.pageNums.pos && s.pageNums.pos[0] === 't';
    let moved = false;
    let curMargin = origMargin;
    el.setPointerCapture(e.pointerId);

    const onMove = (ev) => {
      const dyPx = ev.clientY - startY;
      if (!moved && Math.abs(dyPx) < 3) return;
      moved = true;
      el.classList.add('dragging');
      const dyPt = dyPx / Math.max(0.25, view.z);
      // Bottom page number: dragging down (+dyPt) decreases margin from bottom edge (moves lower!)
      const raw = isTop ? (origMargin + dyPt) : (origMargin - dyPt);
      curMargin = Math.round(Math.max(4, Math.min(110, raw)));
      s.pageNums = { ...s.pageNums, margin: curMargin };
      if (view.app.workspace && view.app.workspace.views) {
        for (const pv of view.app.workspace.views.values()) pv.drawPageNumber();
      }
    };

    const finish = (ev, cancelled = false) => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.classList.remove('dragging');
      try { el.releasePointerCapture(e.pointerId); } catch { /* */ }
      if (!moved) return;
      s.pageNums = { ...s.pageNums, margin: origMargin };
      if (!cancelled && curMargin !== origMargin && view.app.controller) {
        commitMulti(view.app.controller, 'pageNums', () => {
          s.pageNums = { ...s.pageNums, margin: curMargin };
          return true;
        });
        if (view.app.workspace) view.app.workspace.relayout();
      } else if (view.app.workspace) {
        view.app.workspace.relayout();
      }
    };
    const onUp = (ev) => finish(ev, false);
    const onCancel = (ev) => finish(ev, true);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
  });

  el.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (view.app && view.app.cmd) view.app.cmd('pageNums');
  });
}
