// Custom right-click menu; closes on outside click, Esc or scroll.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { canAlignBlocksOnPage } from '../../model/alignOps.js';
import { bgLockMenuTarget } from '../../app/bgLockCommands.js';
import { filterMergeableTextBlocks } from '../../app/mergeTextCellCommand.js';
import { isFreeFlowOn, isBlockFree } from '../../core/freeFlow.js';
import { openContextMenuSheet, closeMobileSheet } from '../mobile/mobileSheets.js';

export class ContextMenu {
  constructor(app) {
    this.app = app; this.el = null;
    document.addEventListener('pointerdown', (e) => { if (this.el && !this.el.contains(e.target)) this.hide(); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.hide(); });
    window.addEventListener('blur', () => this.hide());
  }
  show(x, y, items, opts = {}) {
    this.hide();
    const isMob = typeof document !== 'undefined' && document.body && document.body.classList.contains('mobile-ui');
    if (isMob && !(opts && opts.forceDesktop)) {
      this._mobileSheetOpen = true;
      openContextMenuSheet(this.app, items, opts);
      return;
    }
    const build = (list) => h('div', { class: 'ctx-list' }, list.map((it) => {
      if (it === '-') return h('div', { class: 'sep' });
      if (it && it.type === 'bar' && Array.isArray(it.items)) {
        return h('div', { class: 'ctx-bar', role: 'group' }, it.items.map((b) => {
          const btn = h('button', {
            type: 'button',
            class: 'ctx-pill' + (b.disabled ? ' disabled' : ''),
            role: 'menuitem',
            'data-cmd': b.cmd || '',
            disabled: !!b.disabled,
            onclick: (e) => { e.stopPropagation(); if (b.disabled) return; this.hide(); this.app.cmd(b.cmd, { ...(b.args || {}), viaMenu: true }); },
          });
          btn.innerHTML = (b.icon ? icon(b.icon, 'icon icon-sm') : '') + `<span>${b.label}</span>`;
          return btn;
        }));
      }
      const row = h('div', { class: 'item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : '') + (it.accent ? ' accent' : ''), role: 'menuitem', 'data-cmd': it.cmd || '' });
      const labelHtml = it.subLabel
        ? `<span class="ctx-2line"><span>${it.label}</span><small>${it.subLabel}</small></span>`
        : `<span>${it.label}</span>`;
      row.innerHTML = (it.icon ? icon(it.icon, 'icon icon-sm') : '<span style="width:16px"></span>') + labelHtml;
      if (it.sub) {
        row.insertAdjacentHTML('beforeend', icon('right', 'icon icon-sm sub-caret'));
        const sub = h('div', { class: 'submenu ctx' }, build(it.sub));
        row.append(sub);
        row.addEventListener('mouseenter', () => {
          sub.style.top = '-5px'; sub.style.bottom = 'auto';
          sub.style.left = 'calc(100% + 2px)'; sub.style.right = 'auto';
          const rr = row.getBoundingClientRect();
          const sr = sub.getBoundingClientRect();
          if (sr.bottom > innerHeight - 8) {
            sub.style.top = Math.max(-rr.top + 8, -5 - (sr.bottom - (innerHeight - 8))) + 'px';
          }
          if (sr.right > innerWidth - 8) {
            sub.style.left = 'auto';
            sub.style.right = 'calc(100% + 2px)';
          }
        });
      } else row.addEventListener('click', (e) => { e.stopPropagation(); if (it.disabled) return; this.hide(); this.app.cmd(it.cmd, { ...(it.args || {}), viaMenu: true }); });
      return row;
    }));
    this.el = h('div', { class: 'ctx' + (opts && opts.compact ? ' ctx-compact' : ''), role: 'menu' }, build(items));
    document.body.append(this.el);
    const r = this.el.getBoundingClientRect();
    this.el.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
    this.el.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
  }
  hide() {
    if (this._mobileSheetOpen) { this._mobileSheetOpen = false; closeMobileSheet(); }
    if (this.el) { this.el.remove(); this.el = null; }
  }
}
export function blockMenuItems(app, page, hasBlock, { canPaste = false, pt = null } = {}) {
  const sel = app.session.selection;
  const n = sel.pageId === page.id ? sel.ids.size : 0;
  const st = (c) => app.cmdState(c).enabled;
  if (!hasBlock || !n) {
    // fix130: right-click over a locked (click-through) background offers "Kilidi aç"
    const lt = pt ? bgLockMenuTarget(app, page, pt) : null;
    return [
      { label: t('ctxSelectAll'), icon: 'marquee', cmd: 'selectAll', args: { pageId: page.id } },
      ...(lt && lt.locked ? [{ label: t('ctxBgUnpin'), icon: 'lockPage', cmd: 'bgUnpin', args: { pageId: page.id, ids: lt.ids } }] : []),
      { label: t('ctxPaste'), icon: 'text', cmd: 'insertText' },
      { label: t('insertImage'), icon: 'image', cmd: 'insertImage' },
      { label: t('insertTableEllipsis'), icon: 'table', cmd: 'insertTableModal' },
      '-',
      { label: t('ctxPasteAction'), icon: 'paste', cmd: 'pasteGuided', disabled: !canPaste },
    ];
  }
  const selBlocks = app.selBlocks();
  const isInsertedObj = selBlocks.length === 1 && (!!selBlocks[0].inserted || !!(selBlocks[0].parts && selBlocks[0].parts.some((p) => p.addedTable)));
  const canCrop = selBlocks.length === 1 && !selBlocks[0]._cleanBg && !selBlocks[0]._ghostBg;
  const pages = (app.session && app.session.pages) || [];
  const pageIdx = pages.indexOf(page);
  const freeFlow = isFreeFlowOn(app.session);
  const allFree = selBlocks.length > 0 && selBlocks.every((b) => isBlockFree(app.session, b));
  const freeToggle = allFree
    ? { label: t(freeFlow ? 'ctxIncludeInLayout' : (isInsertedObj ? 'ctxIncludeLayout' : 'ctxUnfree')), icon: 'toLayout', cmd: 'unfree', disabled: !st('unfree') }
    : { label: t('ctxMakeFree'), icon: 'freeObj', cmd: 'makeFree', disabled: !st('makeFree') };
  const textMergeSel = filterMergeableTextBlocks(selBlocks);
  const mergeTextCellItem = textMergeSel.length >= 2
    ? { label: t('ctxMergeTextCell').replace('{n}', String(textMergeSel.length)), icon: 'mergeCell', cmd: 'mergeTextCell', args: { pageId: page.id, ids: textMergeSel.map((b) => b.id) }, accent: true }
    : null;
  const canSplit = selBlocks.length === 1 && !selBlocks[0]._cleanBg && !selBlocks[0]._ghostBg;
  const layerItem = {
    label: t('ctxLayer'), icon: 'layers', disabled: !selBlocks.some((b) => isBlockFree(app.session, b)),
    sub: [
      { label: t('layerForward'), icon: 'up', cmd: 'layerForward' },
      { label: t('layerBackward'), icon: 'down', cmd: 'layerBackward' },
      { label: t('layerFront'), icon: 'up', cmd: 'layerFront' },
      { label: t('layerBack'), icon: 'down', cmd: 'layerBack' },
    ],
  };
  const autoPadBlk = selBlocks.find((b) => b && b._autoPadFill);
  const autoPadItems = autoPadBlk ? [
    '-',
    { label: t('ctxRemovePageAutoPads'), icon: 'trash', cmd: 'removePageAutoPads', args: { pageId: page.id }, danger: true },
    ...(autoPadBlk._importBatchId ? [{ label: t('ctxRemoveBatchAutoPads'), icon: 'trash', cmd: 'removeBatchAutoPads', args: { batchId: autoPadBlk._importBatchId }, danger: true }] : []),
  ] : [];
  return [
    { type: 'bar', items: [
      { label: t('ctxCut'), icon: 'cut', cmd: 'cut', disabled: !st('cut') },
      { label: t('ctxCopy'), icon: 'copy', cmd: 'copy', disabled: !st('copy') },
      { label: t('ctxPasteAction'), icon: 'paste', cmd: 'pasteHere', disabled: !canPaste },
    ] },
    ...autoPadItems,
    '-',
    ...(freeFlow ? [] : [freeToggle]),
    { label: t('ctxPrevPage'), icon: 'up', cmd: 'toPrevPage', disabled: pageIdx <= 0 },
    { label: t('ctxNextPage'), icon: 'down', cmd: 'toNextPage', 'data-testid': 'ctx-nextpage', disabled: !st('toNextPage') },
    '-',
    { label: t('ctxTilt'), icon: 'rotate', cmd: 'tiltMode', disabled: selBlocks.length !== 1 },
    ...(mergeTextCellItem ? [mergeTextCellItem] : []),
    { label: t('split'), icon: 'split', cmd: 'tool:split', disabled: !canSplit },
    { label: t('crop'), icon: 'crop', cmd: 'ctxCrop', disabled: !canCrop },
    '-',
    layerItem,
    ...(st('bgMenu') ? [{ label: t('ctxBg'), icon: 'bgRemove', sub: [
      { label: t('whiteBg'), cmd: 'bg', args: { mode: 'white' } },
      { label: t('naturalBg'), cmd: 'bg', args: { mode: 'natural' } },
      { label: t('ctxBringBack'), cmd: 'bg', args: { mode: null } },
    ] }] : []),
    { label: t(selBlocks.length && selBlocks.every((b) => b.bgLocked) ? 'ctxBgUnpin' : 'ctxBgPin'), icon: 'lockPage', cmd: selBlocks.length && selBlocks.every((b) => b.bgLocked) ? 'bgUnpin' : 'bgPin', args: { pageId: page.id, ids: selBlocks.map((b) => b.id) } },
  ];
}

export function alignMenuItems(pageOrCount, maybeIds = []) {
  if (typeof pageOrCount === 'number' || !pageOrCount) {
    const n = typeof pageOrCount === 'number' ? pageOrCount : 0;
    return [
      { label: t('alignEqualizeGrid'), icon: 'table', cmd: 'align:equalizeGrid', disabled: n < 2 },
      { label: t('alignRowTop'), icon: 'alignCenter', cmd: 'align:rowAlign', disabled: n < 2 },
      { label: t('alignColLeft'), icon: 'alignCenter', cmd: 'align:colAlign', disabled: n < 2 },
      '-',
      { label: t('alignPageCenter'), icon: 'alignCenter', cmd: 'align:centerPage', disabled: n < 1 },
    ];
  }
  const page = pageOrCount;
  const ids = maybeIds;
  return [
    { label: t('alignEqualizeGrid'), icon: 'table', cmd: 'align:equalizeGrid', disabled: !canAlignBlocksOnPage(page, ids, 'equalizeGrid') },
    { label: t('alignRowTop'), icon: 'alignCenter', cmd: 'align:rowAlign', disabled: !canAlignBlocksOnPage(page, ids, 'rowAlign') },
    { label: t('alignColLeft'), icon: 'alignCenter', cmd: 'align:colAlign', disabled: !canAlignBlocksOnPage(page, ids, 'colAlign') },
    '-',
    { label: t('alignPageCenter'), icon: 'alignCenter', cmd: 'align:centerPage', disabled: !canAlignBlocksOnPage(page, ids, 'centerPage') },
  ];
}
