// Small floating toolbar above/below the selection:
// 1 block: Düzenle | Böl | Ortala / Çöz | Depola | Sil
// 2+ blocks: Blokları birleştir | Hizala | Depola | Sil
// a text linked with its bubble counts as one block
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { findBlock, blockRect } from '../../model/blockOps.js';
import { canAlignBlocksOnPage } from '../../model/alignOps.js';
import { isLinkSelection } from '../../model/blockLinks.js';
import { ShapePropsBar } from './shapePropsBar.js';

export const CURSOR_CLEAR_PX = 32;

// Pure positioning helper: keeps the PC floating toolbar clear of the block's
// resize corners AND strictly outside a safe clearance zone around the mouse
// click point so a double-click's 2nd click never lands on the toolbar.
export function computeFloatingBarPos({ box, anchorPx, w, hgt, minTop, maxBot, innerWidth, isSingleShape }) {
  const clampX = (v) => Math.max(8, Math.min(innerWidth - w - 8, v));
  const clampY = (v) => Math.max(minTop, Math.min(maxBot, v));
  const midX = clampX((box.x0 + box.x1 - w) * 0.5);
  const midY = clampY((box.y0 + box.y1 - hgt) * 0.5);
  let left, top, pos;

  if (isSingleShape) {
    const gap = 12;
    if (box.y0 - hgt - gap >= minTop) { left = midX; top = box.y0 - hgt - gap; pos = 'above'; }
    else if (box.y1 + gap <= maxBot) { left = midX; top = box.y1 + gap; pos = 'below'; }
    else if (box.x1 + gap + w <= innerWidth - 8) { left = box.x1 + gap; top = midY; pos = 'right'; }
    else if (box.x0 - w - gap >= 8) { left = box.x0 - w - gap; top = midY; pos = 'left'; }
    else {
      const cy = (box.y0 + box.y1) * 0.5;
      const pickTop = Math.abs(minTop - cy) >= Math.abs(maxBot - cy);
      left = midX; top = pickTop ? minTop : maxBot; pos = pickTop ? 'above' : 'below';
    }
    return { left, top, pos };
  }

  const cursorOverlapArea = (lx, ty) => {
    if (!anchorPx) return 0;
    const ox = Math.max(0, Math.min(lx + w, anchorPx.x + CURSOR_CLEAR_PX) - Math.max(lx, anchorPx.x - CURSOR_CLEAR_PX));
    const oy = Math.max(0, Math.min(ty + hgt, anchorPx.y + CURSOR_CLEAR_PX) - Math.max(ty, anchorPx.y - CURSOR_CLEAR_PX));
    return ox * oy;
  };
  const pad = 18;
  const corners = [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]];
  const cornerOverlapArea = (lx, ty) => {
    let area = 0;
    for (const [cx, cy] of corners) {
      const ox = Math.max(0, Math.min(lx + w, cx + pad) - Math.max(lx, cx - pad));
      const oy = Math.max(0, Math.min(ty + hgt, cy + pad) - Math.max(ty, cy - pad));
      area += ox * oy;
    }
    return area;
  };

  const gap = 10;
  const aboveBlockY = box.y0 - hgt - gap;
  const belowBlockY = box.y1 + gap;
  if (anchorPx) {
    left = midX;
    const aboveFits = aboveBlockY >= minTop && aboveBlockY <= maxBot && cursorOverlapArea(left, aboveBlockY) === 0;
    const belowFits = belowBlockY >= minTop && belowBlockY <= maxBot && cursorOverlapArea(left, belowBlockY) === 0;
    if (aboveFits && belowFits) {
      const distAbove = Math.abs((aboveBlockY + hgt * 0.5) - anchorPx.y);
      const distBelow = Math.abs((belowBlockY + hgt * 0.5) - anchorPx.y);
      if (distAbove >= distBelow) { top = aboveBlockY; pos = 'above'; }
      else { top = belowBlockY; pos = 'below'; }
    } else if (aboveFits) {
      top = aboveBlockY; pos = 'above';
    } else if (belowFits) {
      top = belowBlockY; pos = 'below';
    } else {
      const safeAbove = anchorPx.y - hgt - (CURSOR_CLEAR_PX + 4);
      const safeBelow = anchorPx.y + (CURSOR_CLEAR_PX + 4);
      if (safeAbove >= minTop && safeAbove <= maxBot) { top = safeAbove; pos = 'above'; }
      else if (safeBelow >= minTop && safeBelow <= maxBot) { top = safeBelow; pos = 'below'; }
      else {
        const pickTop = Math.abs(minTop - anchorPx.y) >= Math.abs(maxBot - anchorPx.y);
        top = pickTop ? minTop : maxBot; pos = pickTop ? 'above' : 'below';
      }
    }
  } else {
    left = midX;
    if (belowBlockY <= maxBot) { top = Math.max(minTop, belowBlockY); pos = 'below'; }
    else if (aboveBlockY >= minTop) { top = Math.min(maxBot, aboveBlockY); pos = 'above'; }
    else { top = clampY(box.y1 - hgt - gap); pos = 'below'; }
  }

  if (cornerOverlapArea(left, top) > 0 || cursorOverlapArea(left, top) > 0) {
    const cands = [
      [midX, box.y0 - hgt - pad, 'above'],
      [midX, box.y1 + pad, 'below'],
      [clampX(left), box.y0 - hgt - pad, 'above'],
      [clampX(left), box.y1 + pad, 'below'],
      [box.x0 - w - pad, midY, 'left'],
      [box.x1 + pad, midY, 'right'],
      [box.x0 - w - pad, clampY(box.y0 - hgt), 'above'],
      [box.x1 + pad, clampY(box.y0 - hgt), 'above'],
      [box.x0 - w - pad, clampY(box.y1), 'below'],
      [box.x1 + pad, clampY(box.y1), 'below'],
    ];
    if (anchorPx) {
      const safeAbove = anchorPx.y - hgt - (CURSOR_CLEAR_PX + 4);
      const safeBelow = anchorPx.y + (CURSOR_CLEAR_PX + 4);
      cands.push([midX, safeAbove, 'above'], [midX, safeBelow, 'below']);
      cands.push([clampX(anchorPx.x + CURSOR_CLEAR_PX + 8), clampY(anchorPx.y - hgt * 0.5), 'right']);
      cands.push([clampX(anchorPx.x - w - CURSOR_CLEAR_PX - 8), clampY(anchorPx.y - hgt * 0.5), 'left']);
    }
    let best = null, bestScore = Infinity;
    for (const [cx, cy, cPos] of cands) {
      if (cx < 8 - 0.5 || cx + w > innerWidth - 8 + 0.5 || cy < minTop - 0.5 || cy > maxBot + 0.5) continue;
      const curOv = cursorOverlapArea(cx, cy);
      const corOv = cornerOverlapArea(cx, cy);
      const dist = Math.hypot(cx - left, cy - top);
      const score = curOv * 1e6 + corOv * 100 + dist * 0.01;
      if (score < bestScore) { bestScore = score; best = [cx, cy, cPos]; }
    }
    if (best) [left, top, pos] = best;
  }
  return { left, top, pos };
}

export class FloatingToolbar {
  constructor(app) {
    this.app = app;
    this.anchor = null;
    const btn = (cmd, ic, labelHtml, tipLabel, cls = '') => h('button', {
      class: cls, 'data-cmd': cmd, 'data-tip': tipLabel, 'aria-label': tipLabel,
      onclick: (e) => { e.stopPropagation(); app.cmd(cmd, { anchor: e.currentTarget }); },
      onpointerdown: (e) => e.stopPropagation(),
      html: icon(ic, 'icon icon-sm') + labelHtml,
    });
    this.singleEl = h('div', { class: 'ftb-row ftb-single' },
      btn('edit', 'edit', `<span>${t('edit')}</span>`, t('edit'), 'ftb-card ftb-primary'),
      h('div', { class: 'ftb-sep' }),
      btn('tool:split', 'split', `<span>${t('split')}</span>`, t('split'), 'ftb-card ftb-mid'),
      h('div', { class: 'ftb-sep' }),
      h('div', { class: 'ftb-stack' },
        btn('alignCenter', 'centerPage', `<span>${t('alignCenter')}</span>`, t('alignCenter'), 'ftb-mini'),
        btn('ungroup', 'ungroup', `<span>${t('ungroup')}</span>`, t('ungroup'), 'ftb-mini')),
      h('div', { class: 'ftb-sep' }),
      btn('addToDepot', 'depot', `<span>${t('depotShort')}</span>`, t('depotAdd'), 'ftb-card ftb-mid ftb-depot'),
      h('div', { class: 'ftb-sep' }),
      btn('delete', 'trash', `<span>${t('del')}</span>`, t('del'), 'ftb-card danger'),
    );
    this.multiEl = h('div', { class: 'ftb-row ftb-multi', hidden: true },
      btn('merge', 'merge', `<span class="ftb-2line">${t('mergeBlocksLine1')}<br>${t('mergeBlocksLine2')}</span>`, t('mergeBlocks'), 'ftb-card ftb-primary'),
      h('div', { class: 'ftb-sep' }),
      btn('alignMenu', 'alignBars', `<span>${t('alignShort')}</span>`, t('alignShort'), 'ftb-card ftb-mid'),
      h('div', { class: 'ftb-sep' }),
      btn('addToDepot', 'depot', `<span>${t('depotShort')}</span>`, t('depotAdd'), 'ftb-card ftb-mid ftb-depot'),
      h('div', { class: 'ftb-sep' }),
      btn('delete', 'trash', `<span>${t('del')}</span>`, t('del'), 'ftb-card danger'),
    );
    this.shapeBar = new ShapePropsBar(app);
    this.el = h('div', { class: 'ftb', hidden: true, 'data-testid': 'ftb' }, this.singleEl, this.multiEl, this.shapeBar.el);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('dblclick', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => {
      const ws = app.workspace && app.workspace.el;
      if (!ws) return;
      e.preventDefault();
      if (e.ctrlKey) {
        const r = ws.getBoundingClientRect();
        app.workspace.setZoom(app.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), { x: e.clientX - r.left, y: e.clientY - r.top });
        return;
      }
      const mult = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? ws.clientHeight : 1);
      ws.scrollTop += e.deltaY * mult;
      ws.scrollLeft += e.deltaX * mult;
    }, { passive: false });
    this.onResize = () => { if (!this.el.hidden) this.show(); };
    window.addEventListener('resize', this.onResize);
  }
  destroy() {
    window.removeEventListener('resize', this.onResize);
    this.el.remove();
  }
  setAnchor(pageId, pt) {
    this.anchor = (pageId && pt) ? { pageId, x: pt.x, y: pt.y } : null;
  }
  isOutOfView(ratio = 0.10) {
    const s = this.app.session, sel = s && s.selection;
    const wsEl = this.app.workspace && this.app.workspace.el;
    if (!s || !wsEl) return false;
    const sr = wsEl.getBoundingClientRect();
    const padY = sr.height * ratio, padX = sr.width * ratio;
    if (sel && sel.pageId && sel.ids.size) {
      const view = this.app.workspace.view(sel.pageId);
      const page = s.pageById(sel.pageId);
      if (!view || !page || !page.blocks) return false;
      const bs = [...sel.ids].map((id) => findBlock(page, id)).filter(Boolean);
      if (!bs.length) return false;
      const rs = bs.map(blockRect);
      const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
      const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
      const z = view.z, prc = view.el.getBoundingClientRect();
      const bx0 = prc.left + x0 * z, by0 = prc.top + y0 * z, bx1 = prc.left + x1 * z, by1 = prc.top + y1 * z;
      return by1 < sr.top - padY || by0 > sr.bottom + padY || bx1 < sr.left - padX || bx0 > sr.right + padX;
    }
    const cp = this.app.ctxPoint;
    if (cp && cp.page && cp.pt) {
      const view = this.app.workspace.view(cp.page.id);
      if (!view) return false;
      const prc = view.el.getBoundingClientRect(), z = view.z;
      const px = prc.left + cp.pt.x * z, py = prc.top + cp.pt.y * z;
      return py < sr.top - padY || py > sr.bottom + padY || px < sr.left - padX || px > sr.right + padX;
    }
    return false;
  }
  show() {
    if (this.suppressForCtx || (this.app.contextMenu && this.app.contextMenu.el)) return this.hide();
    const s = this.app.session, sel = s && s.selection;
    if (!sel || !sel.pageId || !sel.ids.size || s.tool !== 'select') return this.hide();
    const view = this.app.workspace.view(sel.pageId);
    const page = s.pageById(sel.pageId);
    if (!view || !page || !page.blocks) return this.hide();
    const bs = [...sel.ids].map((id) => findBlock(page, id)).filter(Boolean);
    if (!bs.length) return this.hide();
    const rs = bs.map(blockRect);
    const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
    const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
    const z = view.z;
    if (this.el.parentNode !== document.body) document.body.append(this.el);
    this.el.hidden = false;
    const isSingleShape = bs.length === 1 && !!(bs[0].inserted && bs[0].inserted.type === 'shape');
    if (this.app.isMobileUi && this.app.isMobileUi() && !isSingleShape) return this.hide();
    const link = isLinkSelection(page, bs);
    const multi = !isSingleShape && bs.length >= 2 && !link;
    this.singleEl.hidden = isSingleShape || multi;
    this.multiEl.hidden = isSingleShape || !multi;
    this.shapeBar.sync(page, isSingleShape ? bs[0] : null);
    const editEnabled = this.app.cmdState('edit').enabled;
    if (!multi) {
      const sEdit = this.singleEl.querySelector('[data-cmd=edit]');
      if (sEdit) sEdit.disabled = !editEnabled;
      const sCenter = this.singleEl.querySelector('[data-cmd=alignCenter]');
      if (sCenter) sCenter.disabled = !canAlignBlocksOnPage(page, bs.map((b) => b.id), 'centerPage');
      const sUngroup = this.singleEl.querySelector('[data-cmd=ungroup]');
      if (sUngroup) sUngroup.disabled = !this.app.cmdState('ungroup').enabled;
      const sSplit = this.singleEl.querySelector('[data-cmd="tool:split"]');
      if (sSplit) sSplit.disabled = link || !!(bs[0]._cleanBg || bs[0]._ghostBg);
    } else {
      const mAlign = this.multiEl.querySelector('[data-cmd=alignMenu]');
      if (mAlign) mAlign.disabled = !this.app.cmdState('alignMenu').enabled;
    }
    const w = this.el.offsetWidth, hgt = this.el.offsetHeight;
    const sr = this.app.workspace.el.getBoundingClientRect();
    const prc = view.el.getBoundingClientRect();
    const box = { x0: prc.left + x0 * z, y0: prc.top + y0 * z, x1: prc.left + x1 * z, y1: prc.top + y1 * z };
    if (box.y1 < sr.top - sr.height * 0.10 || box.y0 > sr.bottom + sr.height * 0.10 || box.x1 < sr.left - sr.width * 0.10 || box.x0 > sr.right + sr.width * 0.10) {
      this.el.hidden = true;
      return;
    }
    const useAnchor = !isSingleShape && !!(this.anchor && this.anchor.pageId === sel.pageId
      && this.anchor.x >= x0 - 24 && this.anchor.x <= x1 + 24
      && this.anchor.y >= y0 - 24 && this.anchor.y <= y1 + 24);
    const minTop = Math.max(8, sr.top + 4);
    const maxBot = Math.min(innerHeight - hgt - 8, sr.bottom - hgt - 4);
    const anchorPx = useAnchor ? { x: prc.left + this.anchor.x * z, y: prc.top + this.anchor.y * z } : null;
    const { left, top, pos } = computeFloatingBarPos({ box, anchorPx, w, hgt, minTop, maxBot, innerWidth, isSingleShape });
    this.el.style.left = Math.round(left) + 'px';
    this.el.style.top = Math.round(top) + 'px';
    this.el.dataset.pos = pos;
  }
  hide() {
    this.el.hidden = true;
    if (!(this.app.session && this.app.session.selection && this.app.session.selection.ids.size)) this.anchor = null;
  }
}
