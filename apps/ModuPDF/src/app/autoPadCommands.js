// Right-click commands for auto-added edge fills (`_autoPadFill`): per page / per added document.
// Kept out of main.js to respect the 750-line file limit.
import { toast } from '../ui/common/toast.js';
import { t } from '../i18n/i18n.js';
import { commitMulti } from '../core/pageOps.js';
import { removePageAutoPadBlocks, removeBatchAutoPadBlocks } from '../engines/pdf/autoPadFill.js';

export function removePageAutoPads(app, C, args, page) {
  const p = (args.pageId && app.session.pageById(args.pageId)) || page || app.currentPage();
  if (!p) return;
  let removed = 0;
  C.commit(p, 'removeAutoPads', (pg) => { removed = removePageAutoPadBlocks(pg); return removed > 0; });
  if (removed > 0) {
    if (app.session.selection.pageId === p.id) app.select(p, []);
    toast(t('autoPadsRemoved'));
  }
}

export function removeBatchAutoPads(app, C, args) {
  const batchId = args.batchId;
  if (!batchId) return;
  let removed = 0;
  commitMulti(C, 'removeAutoPads', () => { removed = removeBatchAutoPadBlocks(app.session, batchId); return removed > 0; });
  if (removed > 0) {
    app.select(null, []);
    toast(t('autoPadsRemoved'));
  }
}

// Ribbon "Beyaz sayfa": toggles the page's white background; auto edge fills hide with it,
// so any selected `_autoPadFill` block is deselected.
export function toggleWhiteAll(app, C) {
  const p = app.currentPage();
  const nextW = !p.whiteBg;
  C.setWhiteBg(p, nextW);
  if (nextW && app.session.selection.pageId === p.id && app.session.selection.ids.size) {
    const keep = [...app.session.selection.ids].filter((bid) => {
      const blk = (p.blocks || []).find((x) => x && x.id === bid);
      return !(blk && blk._autoPadFill);
    });
    if (keep.length !== app.session.selection.ids.size) app.select(p, keep);
  }
  app.rasters.dropPage(p.id);
  toast(t('bgDone'));
}
