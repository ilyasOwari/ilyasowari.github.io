// App commands for DEPO (block pool) and single-undo Auto-Pack onto blank pages.
import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { DepotStore } from '../core/depotStore.js';
import { packDepotItems } from '../core/depotPacker.js';
import { mountDepotPanel } from '../ui/workspace/depotPanel.js';
import { openDepotPackModal } from '../ui/modals/depotPackModal.js';
import { findBlock, newId, blockRect } from '../model/blockOps.js';
import { expandLinked, remapClonedLinks } from '../model/blockLinks.js';
import { commitMulti, newBlankPage } from '../core/pageOps.js';
import { imageStore, collectImageIds, putImage } from '../core/imageStore.js';
import { composeRegion } from '../ui/workspace/compose.js';
import { layoutInserted, insFrame } from '../engines/text/insertedLayout.js';

const notify = (msg) => { if (typeof document !== 'undefined') toast(msg); };

// 1x1 crisp neutral gray (#cbd5e1) PNG used for optional 2-column vertical divider lines
const DIVIDER_PNG_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

function makeBlockLabel(blocks, fallbackIdx) {
  for (const b of blocks) {
    if (b.inserted && b.inserted.type === 'text' && Array.isArray(b.inserted.paras)) {
      const txt = b.inserted.paras.map((p) => p.text || '').join(' ').replace(/\s+/g, ' ').trim();
      if (txt) return txt.slice(0, 34);
    }
    if (Array.isArray(b.parts)) {
      for (const p of b.parts) {
        const runs = p.edit && Array.isArray(p.edit.runs) ? p.edit.runs : [];
        const txt = runs.map((r) => r.text || '').join('').replace(/\s+/g, ' ').trim();
        if (txt) return txt.slice(0, 34);
      }
    }
  }
  if (blocks.length === 1) {
    const b = blocks[0];
    if (b.inserted && b.inserted.type === 'image') return `${t('depotKindImage')} #${fallbackIdx}`;
    if (b.kind === 'table' || (b.parts || []).some((p) => p.addedTable || (p.edit && p.edit.tableSpec))) return `${t('depotKindTable')} #${fallbackIdx}`;
  }
  return `${t('depotKindBlock')} #${fallbackIdx}`;
}

function cloneDepotBlocks(item, targetX, targetY, scaleMult = 1) {
  for (const [id, url] of item.images || []) {
    if (!imageStore().has(id)) imageStore().map.set(id, url);
  }
  const clones = (item.blocks || []).map((orig) => {
    const b = JSON.parse(JSON.stringify(orig));
    b.id = newId('b');
    if (Array.isArray(b.parts)) b.parts.forEach((p) => { p.id = newId('p'); });
    if ((b.from === undefined || b.from === null) && !b.inserted && Array.isArray(b.parts) && b.parts.some((p) => p.src) && item.srcIndex != null) {
      b.from = item.srcIndex;
    }
    b.s = (b.s || 1) * scaleMult;
    b.x = targetX + (orig.x || 0) * scaleMult;
    b.y = targetY + (orig.y || 0) * scaleMult;
    delete b._scanOrigin;
    delete b._safePatchEmbedded;
    return b;
  });
  remapClonedLinks(clones, newId);
  return clones;
}

export const depotCommands = {
  initDepot() {
    if (!this.depot) {
      this.depot = new DepotStore();
      this.depot.subscribe(() => { if (this.mobileShell) this.mobileShell.sync(); });
    }
    if (!this.depotPanel && typeof document !== 'undefined') {
      this.depotPanel = mountDepotPanel(this, this.depot);
    }
  },

  resetDepot() {
    if (this.depot) this.depot.clear();
  },

  commitDepot(label, fn) {
    if (!this.depot) return null;
    const before = this.depot.snapshot();
    const res = fn();
    const after = this.depot.snapshot();
    const changed = before.length !== after.length || before.some((x, i) => x !== after[i]);
    if (changed && this.session && this.session.history) {
      const store = this.depot;
      this.session.history.push({
        type: 'depot',
        label,
        before,
        after,
        restore: (snap) => store.restore(snap),
      });
      if (this.bus) this.bus.emit('history');
    }
    return res;
  },

  removeDepotItem(id) {
    return this.commitDepot('depot:remove', () => this.depot && this.depot.removeItem(id));
  },

  clearDepot() {
    return this.commitDepot('depot:clear', () => this.depot && this.depot.clear());
  },

  addSelectionToDepot(page, ids) {
    if (!this.session || !page || !ids || !ids.length) return null;
    this.initDepot();
    const expandedIds = expandLinked(page, ids);
    const bs = expandedIds.map((id) => findBlock(page, id)).filter((b) => b && !b._cleanBg && !b._ghostBg);
    if (!bs.length) return null;

    const rects = bs.map(blockRect);
    const minX = Math.min(...rects.map((r) => r.x));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    const union = { x: minX, y: minY, w: Math.max(8, maxX - minX), h: Math.max(8, maxY - minY) };

    const normalized = bs.map((b) => {
      const c = JSON.parse(JSON.stringify(b));
      c.x = (b.x || 0) - minX;
      c.y = (b.y || 0) - minY;
      if ((c.from === undefined || c.from === null) && !c.inserted && Array.isArray(c.parts) && c.parts.some((p) => p.src) && page.srcIndex != null) {
        c.from = page.srcIndex;
      }
      return c;
    });

    // A multi-block selection is ONE depot item, but its blocks keep their own structure
    // (no merging); they are placed / packed onto the new page together, as separate blocks.
    const storedBlocks = normalized;

    const imgIds = collectImageIds(storedBlocks);
    const images = [...imgIds].map((id) => [id, imageStore().get(id)]).filter(([, u]) => !!u);

    let thumbUrl = null;
    const view = this.workspace && this.workspace.view ? this.workspace.view(page.id) : null;
    if (view && typeof document !== 'undefined') {
      try {
        const px = Math.max(0.6, Math.min(1.6, 260 / Math.max(union.w, union.h)));
        const cv = composeRegion(view, union, px);
        if (cv && cv.width > 0 && cv.height > 0) {
          thumbUrl = cv.toDataURL('image/png');
          cv.width = 0; cv.height = 0;
        }
      } catch { thumbUrl = null; }
    }

    const singlePoly = bs.length === 1 && bs[0]._scanOrigin && Array.isArray(bs[0]._scanOrigin.poly) ? bs[0]._scanOrigin.poly : null;
    const item = this.commitDepot('depot:add', () => this.depot.addItem({
      label: makeBlockLabel(bs, this.depot.count() + 1),
      thumbUrl,
      w: union.w,
      h: union.h,
      srcIndex: page.srcIndex ?? null,
      sourcePageId: page.id,
      sourceBlockIds: bs.map((b) => b.id),
      sourceRect: { x: union.x, y: union.y, w: union.w, h: union.h },
      sourcePoly: singlePoly,
      blocks: storedBlocks,
      images,
    }));
    if (this.depotPanel) {
      this.depotPanel.show();
      this.depotPanel.flashBadge();
    }
    notify(t('depotAdded'));
    return item;
  },

  placeDepotItemOnCurrentPage(item) {
    const page = this.currentPage();
    if (!page || !item) return false;
    const pw = page.w || 595, ph = page.h || 842;
    const pt = {
      x: Math.max(16, (pw - Math.min(item.w, pw - 32)) * 0.5),
      y: Math.max(36, Math.min(ph - item.h - 24, 60)),
    };
    return this.placeDepotItemOnPage(item, page, pt);
  },

  placeDepotItemOnPage(item, page, pt) {
    if (!this.session || !this.controller || !item || !page) return false;
    const pw = page.w || 595, ph = page.h || 842;
    const k = Math.min(1, (pw - 24) / Math.max(1, item.w), (ph - 24) / Math.max(1, item.h));
    const w = item.w * k, h = item.h * k;
    const tx = Math.max(8, Math.min(pw - w - 8, pt ? pt.x : (pw - w) * 0.5));
    const ty = Math.max(8, Math.min(ph - h - 8, pt ? pt.y : 48));
    const placedIds = [];
    commitMulti(this.controller, 'depotPlace', () => {
      this.session.ensurePage(page);
      const clones = cloneDepotBlocks(item, tx, ty, k);
      for (const b of clones) {
        page.blocks.push(b);
        placedIds.push(b.id);
      }
      return placedIds.length > 0;
    });
    if (placedIds.length) this.select(page, placedIds);
    return placedIds.length > 0;
  },

  openDepotPackDialog() {
    if (!this.depot || !this.session) return;
    const items = this.depot.selectedItems();
    if (!items.length) { notify(t('depotEmptyWarn')); return; }
    const refPage = this.currentPage() || this.session.pages[0] || { w: 595, h: 842 };
    openDepotPackModal({
      items,
      pageW: refPage.w || 595,
      pageH: refPage.h || 842,
      onConfirm: (opts) => this.autoPackDepot(opts),
    });
  },

  async autoPackDepot(opts = {}) {
    if (!this.depot || !this.session || !this.controller) return null;
    const items = opts.items || this.depot.selectedItems();
    if (!items.length) return null;
    const refPage = this.currentPage() || this.session.pages[0] || { w: 595, h: 842 };
    const plan = packDepotItems(items, { ...opts, pageW: refPage.w || 595, pageH: refPage.h || 842 });
    if (!plan.pages.length) return null;
    const pageW = plan.pageW || refPage.w || 595;
    const pageH = plan.pageH || refPage.h || 842;
    const mLeft = Number.isFinite(plan.marginLeft) ? plan.marginLeft : 36;
    const mRight = Number.isFinite(plan.marginRight) ? plan.marginRight : 36;

    // Pre-layout optional centered title & auto question-number badges asynchronously BEFORE synchronous commitMulti
    const curPage = this.currentPage();
    const titleLayouts = new Map();
    const numLayouts = new Map();
    const usableW = Math.max(120, pageW - mLeft - mRight);
    for (const pgPlan of plan.pages) {
      if (pgPlan.title) {
        const key = `${pgPlan.title.text}|${pgPlan.title.size}`;
        if (!titleLayouts.has(key)) {
          const paras = pgPlan.title.text.split(/\r?\n/).map((line) => ({ text: line, align: 'center' }));
          const ins = {
            type: 'text',
            paras,
            size: pgPlan.title.size,
            font: 'Carlito-Bold.ttf',
            color: [15, 23, 42],
            maxW: usableW,
            align: 'center',
            box: null,
          };
          const laid = await layoutInserted(ins);
          const F = insFrame(ins, laid);
          titleLayouts.set(key, { ins, bw: Math.max(usableW, F.bw), bh: F.bh });
        }
      }
      for (const pl of pgPlan.placements) {
        if (!pl.numBadge) continue;
        const nkey = `${pl.numBadge.text}|${pl.numBadge.size}`;
        if (numLayouts.has(nkey)) continue;
        const ins = {
          type: 'text',
          paras: [{ text: pl.numBadge.text, align: 'left' }],
          size: pl.numBadge.size,
          font: 'Carlito-Bold.ttf',
          color: [15, 23, 42],
          maxW: 36,
          align: 'left',
          box: null,
        };
        const laid = await layoutInserted(ins);
        const F = insFrame(ins, laid);
        numLayouts.set(nkey, { ins, bw: Math.max(16, F.bw), bh: F.bh });
      }
    }

    const dividerImgId = plan.pages.some((p) => p.dividerLine) ? putImage(DIVIDER_PNG_URL) : null;
    const createdPages = [];

    commitMulti(this.controller, 'depotPack', () => {
      for (const pgPlan of plan.pages) {
        const np = newBlankPage(this.session, { w: pageW, h: pageH });
        if (pgPlan.title) {
          const key = `${pgPlan.title.text}|${pgPlan.title.size}`;
          const tpl = titleLayouts.get(key);
          if (tpl) {
            const bw = Math.min(usableW, tpl.bw);
            np.blocks.push({
              id: newId('b'),
              kind: 'inserted',
              x: mLeft + Math.max(0, (usableW - bw) * 0.5),
              y: pgPlan.title.y,
              s: 1,
              bw,
              bh: tpl.bh,
              parts: [],
              inserted: JSON.parse(JSON.stringify(tpl.ins)),
              free: true,
            });
          }
        }
        if (pgPlan.dividerLine && dividerImgId) {
          const dl = pgPlan.dividerLine;
          np.blocks.push({
            id: newId('b'),
            kind: 'inserted',
            x: dl.x - 0.45,
            y: dl.y0,
            s: 1,
            bw: 0.9,
            bh: Math.max(10, dl.y1 - dl.y0),
            parts: [],
            inserted: { type: 'image', imgId: dividerImgId },
            free: true,
          });
        }
        for (const pl of pgPlan.placements) {
          if (pl.numBadge) {
            const ntpl = numLayouts.get(`${pl.numBadge.text}|${pl.numBadge.size}`);
            if (ntpl) {
              np.blocks.push({
                id: newId('b'),
                kind: 'inserted',
                x: pl.numBadge.x,
                y: pl.numBadge.y,
                s: 1,
                bw: ntpl.bw,
                bh: ntpl.bh,
                parts: [],
                inserted: JSON.parse(JSON.stringify(ntpl.ins)),
                free: true,
              });
            }
          }
          const clones = cloneDepotBlocks(pl.item, pl.x, pl.y, pl.scale);
          for (const b of clones) np.blocks.push(b);
        }
        createdPages.push(np);
      }
      if (!createdPages.length) return false;
      if (opts.replaceExisting) {
        this.session.pages = [...createdPages];
      } else if (opts.insertPos === 'top') {
        this.session.pages.unshift(...createdPages);
      } else if (opts.insertPos === 'afterCurrent') {
        const curIdx = curPage ? this.session.pages.indexOf(curPage) : -1;
        if (curIdx >= 0) this.session.pages.splice(curIdx + 1, 0, ...createdPages);
        else this.session.pages.push(...createdPages);
      } else {
        this.session.pages.push(...createdPages);
      }
      return true;
    });

    if (createdPages.length) {
      if (this.workspace && this.workspace.scrollToPage && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => this.workspace.scrollToPage(createdPages[0].id));
      }
      notify(t('depotPackDone').replace('{n}', String(items.length)).replace('{p}', String(createdPages.length)));
    }
    return { pages: createdPages, plan };
  },
};
