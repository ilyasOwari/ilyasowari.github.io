// Block editing and inserting commands of the App (mixed into App.prototype).
import { t } from '../i18n/i18n.js';
import { isGoogleFontFile, parseGoogleFontFile, ensureGoogleFontFace } from '../engines/text/googleFontLoader.js';
import { putImage, imgSrc, imageStore, collectImageIds } from '../core/imageStore.js';
import { toast } from '../ui/common/toast.js';
import { pushDown, commitMulti } from '../core/pageOps.js';
import { cascadeDown } from '../core/magnetFlow.js';
import { showToolHint } from '../ui/common/toolHint.js';
import { normalizeInsertedForEdit, clearPreparedInserted, buildVirtualInsertCtx, applySingleInsertedEdit, linkedInnerArea } from '../core/insertedBlocks.js';
import { findBlock, newId, collides, blockRect } from '../model/blockOps.js';
import { getManifest } from '../engines/text/fontMatch.js';
import { fontChoices } from '../engines/text/richStyle.js';
import { decomposeBlocks, applyObjects } from '../core/areaObjects.js';
import { openAreaEditor } from '../ui/modals/areaEditor.js';
import { openInsertTablePopover, openInsertTableModal, buildInsertedTableBlock, QUICK_GRAY_CUSTOM } from '../ui/modals/insertTableModal.js';
import { openInsertShapePopover } from '../ui/modals/insertShapePopover.js';
import { createDefaultShape } from '../engines/shapes/shapeGeom.js';
import { boxActive } from '../ui/modals/boxControl.js';
import { setBlockBox } from '../model/textBox.js';
import { extractScanRegion } from '../engines/image/scanRegionOps.js';
import { remapClonedLinks } from '../model/blockLinks.js';

export const MOBILE_INSERT_TEXT_PT = 20;

export const editCommands = {
  async extractScanRegion(page, rect, opts = {}) {
    return extractScanRegion(this, page, rect, opts);
  },

  // ---------- editing ----------
  async editBlock(page, id, point) {
    return this.editArea(page, [id], { point });
  },

  // ---------- Word-like area editor ----------
  async editArea(page, ids, opts = {}) {
    if (this._openingAreaEditor) return;
    this._openingAreaEditor = true;
    let ctx, fonts = null, man = null;
    try {
      try { await normalizeInsertedForEdit(this.session, page, ids, this.controller.s.avail); } catch (e) { console.warn(e); }
      try { ctx = decomposeBlocks(this.session, page, ids); } catch (e) { clearPreparedInserted(page, ids); console.error(e); toast(t('errGeneric'), { error: true }); return; }
      clearPreparedInserted(page, ids);
      if (ctx.error) { toast(t(ctx.error === 'mixed' ? 'aeMixed' : 'notEditable')); return; }
      try {
        man = await getManifest();
        fonts = ctx.an
          ? await fontChoices(ctx.an, this.controller.s.avail)
          : { orig: [], lib: [...new Set((man || []).map((m) => m.family))].map((f) => ({ id: 'lib:' + f, name: f.replace(/([a-z])([A-Z])/g, '$1 $2'), family: f })) };
      } catch (e) { console.warn(e); }
    } finally { this._openingAreaEditor = false; }
    const orig = ids.map((id) => findBlock(page, id)).filter(Boolean);
    const box = orig.length === 1 ? (orig[0].box || (orig[0].inserted && orig[0].inserted.box) || null) : null;
    if (orig.length === 1 && orig[0].inserted && orig[0].inserted.type === 'text' && orig[0].inserted.box) ctx.exactSlotBox = true;
    const colOffsets = orig.length === 1 && Array.isArray(orig[0]._colOffsets) ? orig[0]._colOffsets.slice() : null;
    const anyFree = orig.some((b) => b.free);
    const lettering = opts.lettering ?? (ctx.objects.some((o) => o.type === 'deco' || o.type === 'photo') && ctx.objects.every((o) => !(o.addedText || (o.keepG && o.keepG.length))));
    this.hideFloating();
    this.areaEditor = openAreaEditor({
      app: this, ctx, fonts, man, lettering: !!lettering, point: opts.point || null, box, colOffsets,
      onApply: async (objs, extra = {}) => {
        if (extra.dirty === false) { this.floating.show(); return true; }
        let res = null;
        const hasCbMarks = !!(ctx.an && objs.some((o) => !o.deleted && o.edit && Array.isArray(o.edit.marks) && o.edit.marks.some((m) => m.isCb)));
        const singleInsOrig = !hasCbMarks && orig.length === 1 && orig[0].inserted && orig[0].inserted.type === 'text'
          && objs.filter((o) => !o.deleted).length === 1 && objs.filter((o) => !o.deleted)[0].type === 'text';
        const singleClone = singleInsOrig ? JSON.parse(JSON.stringify(orig[0])) : null;
        const mate = singleClone && orig[0]._link ? (page.blocks || []).find((b) => b !== orig[0] && b._link === orig[0]._link) : null;
        const preparedInsRes = singleClone ? await applySingleInsertedEdit(singleClone, objs, extra.box, linkedInnerArea(orig[0], mate), page.w || 0) : null;
        const fn = (p) => {
          const origLink = orig.length === 1 && orig[0]._link ? orig[0]._link : null;
          const pruneOrphanLink = (lid) => {
            if (!lid || !Array.isArray(p.blocks)) return;
            const linked = p.blocks.filter((b) => b && b._link === lid);
            if (linked.length < 2) for (const b of linked) delete b._link;
          };
          if (singleInsOrig && preparedInsRes) {
            const blk = findBlock(p, orig[0].id);
            if (!blk) return false;
            if (preparedInsRes === 'delete') {
              p.blocks = p.blocks.filter((x) => x.id !== orig[0].id);
              pruneOrphanLink(origLink);
              res = { id: null, how: 'deleted' };
              return true;
            }
            Object.assign(blk, { inserted: singleClone.inserted, bw: singleClone.bw, bh: singleClone.bh, s: 1, x: singleClone.x, y: singleClone.y });
            res = { id: blk.id, how: 'placed' };
            return true;
          }
          res = applyObjects(p, ctx, objs);
          const nb = res && res.id ? findBlock(p, res.id) : null;
          if (nb && orig.length === 1 && orig[0].erase) delete nb.erase;
          if (nb && extra.box !== undefined) setBlockBox(nb, boxActive(extra.box) ? { ...extra.box } : null);
          if (nb && Array.isArray(extra.colOffsets)) nb._colOffsets = extra.colOffsets.slice();
          pruneOrphanLink(origLink);
          return true;
        };
        this.controller.commit(page, 'layout', fn);
        if (res && res.how === 'pushed') toast(t('aePushed'));
        else if (res && res.how === 'shrunk') toast(t('aeShrunk'));
        if (res && res.id) this.select(page, [res.id]); else this.select(page, []);
        this.floating.show();
        return true;
      },
    });
  },

  // ---------- insert ----------
  async _openInsertTextEditor(page, pt, { useFlow = true, preset = null, boxAt = null } = {}) {
    this.session.ensurePage(page);
    const targetPt = pt || (this.workspace && this.workspace.visibleCenterOf ? this.workspace.visibleCenterOf(page, 180, 32) : { x: 40, y: 80 });
    const isMob = !!(this.isMobileUi && this.isMobileUi());
    const effPreset = (isMob && !(preset && preset.size)) ? { ...(preset || {}), size: MOBILE_INSERT_TEXT_PT } : preset;
    const ctx = buildVirtualInsertCtx(this.session, page, targetPt, effPreset);
    let man = null, fonts = null;
    try {
      man = await getManifest();
      fonts = ctx.an
        ? await fontChoices(ctx.an, this.controller.s.avail)
        : { orig: [], lib: [...new Set((man || []).map((m) => m.family))].map((f) => ({ id: 'lib:' + f, name: f.replace(/([a-z])([A-Z])/g, '$1 $2'), family: f })) };
    } catch (e) { console.warn(e); }
    this.hideFloating();
    this.areaEditor = openAreaEditor({
      app: this, ctx, fonts, man, point: targetPt, box: null, colOffsets: null,
      onApply: async (objs, extra = {}) => {
        const hasContent = objs.some((o) => !o.deleted && (
          o.type !== 'text'
          || (o.edit && o.edit.clusters && o.edit.clusters.some((c) => (c.paras || []).some((p) => (p.text || '').trim())))
        ));
        if (!hasContent && !boxActive(extra.box)) { this.floating.show(); return true; }
        const nb = applyObjects(page, ctx, objs);
        if (!nb || !nb.parts) { this.floating.show(); return true; }
        if (extra.box !== undefined && boxActive(extra.box)) setBlockBox(nb, { ...extra.box });
        if (Array.isArray(extra.colOffsets)) nb._colOffsets = extra.colOffsets.slice();
        const placeAt = boxAt
          ? { x: boxAt.x + Math.max(0, (boxAt.w - nb.bw) / 2), y: boxAt.y + Math.max(0, (boxAt.h - nb.bh) / 2) }
          : (pt || (this.workspace && this.workspace.visibleCenterOf ? this.workspace.visibleCenterOf(page, nb.bw, nb.bh) : targetPt));
        this.placeInsertedBlock(page, nb, placeAt, { useFlow, exact: true });
        this.floating.show();
        return true;
      },
    });
  },
  async insertText(existing = null, preset = null) {
    if (existing) {
      const pg = this.selPage() || this.currentPage();
      if (pg && findBlock(pg, existing.id)) return this.editArea(pg, [existing.id]);
    }
    if (preset && preset.at) {
      const pg = preset.page || this.currentPage();
      if (!pg) return;
      await this._openInsertTextEditor(pg, { x: preset.at.x, y: preset.at.y }, { useFlow: false, preset, boxAt: preset.at });
      return;
    }
    this.resolveInsertTarget((page, pt, { useFlow }) => this._openInsertTextEditor(page, pt, { useFlow, preset }));
  },
  controllerCollides(p, b) { return collides(p, b, { x: b.x, y: b.y, s: b.s }); },
  insertImageFile(f, opts = {}) {
    const rd = new FileReader();
    rd.onload = () => {
      const im = new Image();
      im.onload = () => {
        const refPage = this.workspace.pageAtCenter() || this.currentPage();
        if (!refPage) return;
        const maxW = refPage.w * 0.4, maxH = refPage.h * 0.3;
        const k = Math.min(maxW / im.naturalWidth, maxH / im.naturalHeight, 1);
        const block = { id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw: im.naturalWidth * k, bh: im.naturalHeight * k, parts: [], inserted: { type: 'image', imgId: putImage(rd.result) }, free: true };
        this.resolveInsertTarget((page, pt, { useFlow, exact }) => {
          this.placeInsertedBlock(page, block, pt, { useFlow, exact });
        }, opts);
      };
      im.onerror = () => toast(t('errGeneric'), { error: true });
      im.src = rd.result;
    };
    rd.readAsDataURL(f);
  },
  insertTableMenu(anchor) {
    if (this.isMobileUi && this.isMobileUi()) {
      this.insertTableModal();
      return;
    }
    openInsertTablePopover(anchor, {
      onQuickPick: (cols, rows) => this.insertTable({ cols, rows, pattern: 'sade', color: 'ozel', custom: QUICK_GRAY_CUSTOM }),
      onOpenModal: () => this.insertTableModal(),
    });
  },
  insertShapeMenu(anchor) {
    openInsertShapePopover(anchor, {
      onPick: (shapeType) => this.insertShape(shapeType),
    });
  },
  insertShape(shapeType = 'rect') {
    const page = this.currentPage();
    if (!page) return;
    this.session.ensurePage(page);
    const isMob = !!(this.isMobileUi && this.isMobileUi());
    const spec = createDefaultShape(shapeType, { mobile: isMob });
    const block = {
      id: newId('b'),
      kind: 'inserted',
      x: 0,
      y: 0,
      s: 1,
      bw: spec.bw,
      bh: spec.bh,
      parts: [],
      inserted: spec.inserted,
      free: true,
    };
    this.resolveInsertTarget((targetPage, pt) => {
      this.placeInsertedBlock(targetPage, block, pt, { useFlow: false, exact: true });
    }, { instant: true });
  },
    insertTableModal() {
    openInsertTableModal({
      onConfirm: (spec) => this.insertTable(spec),
    });
  },
  insertTable({ cols = 5, rows = 2, pattern = 'ust', color = 'mavi', custom = null } = {}) {
    this.resolveInsertTarget((page, pt, { useFlow, exact }) => {
      const block = buildInsertedTableBlock(this.session, page, { cols, rows, pattern, color, custom });
      if (!block) return;
      this.placeInsertedBlock(page, block, pt, { useFlow, exact });
    });
  },
  resolveInsertTarget(cb, { instant = false } = {}) {
    const cp = this.ctxPoint && this.ctxPoint.forInsert && Date.now() - (this.ctxPoint.at || 0) < 120000 ? this.ctxPoint : null;
    if (cp) {
      this.ctxPoint = null;
      cb(cp.page, cp.pt, { useFlow: false, exact: true });
      return;
    }
    if (instant || (this.isMobileUi && this.isMobileUi())) {
      const pg = this.workspace.pageAtCenter() || this.currentPage();
      if (pg) cb(pg, null, { useFlow: false, exact: true });
      return;
    }
    const selPage = this.selPage();
    const sel = this.selBlocks();
    if (selPage && sel.length) {
      const rects = sel.map((b) => blockRect(b));
      const minX = Math.min(...rects.map((r) => r.x));
      const maxBottom = Math.max(...rects.map((r) => r.y + r.h));
      cb(selPage, { x: minX, y: maxBottom + 10 }, { useFlow: false, exact: false });
      return;
    }
    this.pendingInsert = (page, pt) => {
      const useFlow = false;
      cb(page, pt, { useFlow, exact: !useFlow });
    };
    this.setTool('insertSpot');
    showToolHint(t('insertGuideHint'));
  },
  completePendingInsert(page, pt) {
    const fn = this.pendingInsert;
    this.pendingInsert = null;
    this.setTool('select');
    if (fn && page) fn(page, pt);
  },
  placeInsertedBlock(page, block, pt, { useFlow = false, exact = false } = {}) {
    this.ctxPoint = null;
    this.session.ensurePage(page);
    if (!useFlow) {
      block.free = true;
      const pref = pt || this.workspace.visibleCenterOf(page, block.bw, block.bh);
      const id = this.controller.insertNear(page, block, pref, !!(pt ? exact || true : true));
      if (!id) { toast(t('insertHere')); return; }
      const b = findBlock(page, id);
      if (b && b.s < 0.999) toast(t('insertShrunk'));
      this.freshBlocks = new Set([id]);
      this.select(page, [id]);
      this.workspace.reveal(page);
      requestAnimationFrame(() => { const v = this.workspace.view(page.id); if (v) v.refreshSelection(); });
      return;
    }
    delete block.free;
    const bw = block.bw * (block.s || 1), bh = block.bh * (block.s || 1);
    const pw = page.w || 595, ph = page.h || 842;
    const basePt = pt || this.workspace.visibleCenterOf(page, bw, bh);
    const x = Math.max(18, Math.min(pw - bw - 18, basePt.x));
    let placeY = Math.max(16, basePt.y);
    const aboveOverlap = page.blocks.filter((o) => {
      if (o.free) return false;
      const r = blockRect(o);
      return r.y < placeY - 0.5 && r.y + r.h > placeY - 4 && r.x < x + bw && r.x + r.w > x;
    });
    if (aboveOverlap.length) {
      placeY = Math.max(placeY, ...aboveOverlap.map((o) => blockRect(o).y + blockRect(o).h + 10));
    }
    block.x = x; block.y = placeY;
    const id = commitMulti(this.controller, 'insert', () => {
      this.session.ensurePage(page);
      const hit = page.blocks.some((o) => {
        if (o.free) return false;
        const r = blockRect(o);
        return r.y >= placeY - 0.5 && r.y < placeY + bh + 10 && r.x < x + bw && r.x + r.w > x;
      });
      if (hit) pushDown(this.session, page, placeY - 0.5, bh + 10, new Set([block.id]));
      for (let k = 0; k < 8 && collides(page, block, { x: block.x, y: block.y, s: block.s || 1 }); k++) {
        const blocker = page.blocks.find((o) => !o.free && blockRect(o).y < block.y + bh && blockRect(o).y + blockRect(o).h > block.y && blockRect(o).x < x + bw && blockRect(o).x + blockRect(o).w > x);
        if (!blocker) break;
        block.y = blockRect(blocker).y + blockRect(blocker).h + 8;
      }
      page.blocks.push(block);
      if (hit || block.y + bh > ph - 20) cascadeDown(this.session, page);
      return block.id;
    });
    if (!id) { toast(t('insertHere')); return; }
    this.freshBlocks = new Set([id]);
    const targetPg = this.session.pages.find((pg) => (pg.blocks || []).some((b) => b.id === id)) || page;
    this.select(targetPg, [id]);
    this.workspace.reveal(targetPg);
    this.workspace.scrollToBlock(targetPg, findBlock(targetPg, id));
    requestAnimationFrame(() => { const v = this.workspace.view(targetPg.id); if (v) v.refreshSelection(); });
  },
  async cropInsertedImage(page, b) {
    const s = b.s || 1;
    const R = { x: b.x, y: b.y, w: b.bw * s, h: b.bh * s };
    const imgObj = {
      id: 'ins0', type: 'img',
      img: { dataUrl: imgSrc(b.inserted), anchor: 0, wrap: false, width: 1 },
      x: R.x, y: R.y, w: R.w, h: R.h, keep: [], keepG: [],
    };
    this.hideFloating();
    let man = null, fonts = null;
    try {
      man = await getManifest();
      fonts = { orig: [], lib: [...new Set((man || []).map((m) => m.family))].map((f) => ({ id: 'lib:' + f, name: f.replace(/([a-z])([A-Z])/g, '$1 $2'), family: f })) };
    } catch { /* ignore */ }
    this.areaEditor = openAreaEditor({
      app: this, ctx: { R, objects: [imgObj], page, an: null, ids: [b.id] }, fonts, man, cropOnOpen: true,
      onApply: async (objs) => {
        const out = objs.find((o) => !o.deleted && o.type === 'img');
        if (!out) {
          this.controller.commit(page, 'delete', (p) => { p.blocks = p.blocks.filter((x) => x.id !== b.id); return true; });
          this.select(page, []);
          return true;
        }
        this.controller.commit(page, 'crop', (p) => {
          const blk = findBlock(p, b.id); if (!blk || !blk.inserted) return false;
          blk.x = out.x; blk.y = out.y; blk.s = 1; blk.bw = out.w; blk.bh = out.h;
          blk.inserted = { ...blk.inserted, imgId: putImage(out.img.dataUrl) }; delete blk.inserted.dataUrl;
          return true;
        });
        this.select(page, [b.id]);
        this.floating.show();
        return true;
      },
    });
  },
  // new content goes to the center of what the user sees (the visible part of
  // the workspace, mapped to the page under it); only an insert chosen from
  // the right-click menu goes to the clicked point
  insertBlock(block) {
    const cp = this.ctxPoint && this.ctxPoint.forInsert && Date.now() - (this.ctxPoint.at || 0) < 120000 ? this.ctxPoint : null;
    const page = cp ? cp.page : (this.workspace.pageAtCenter() || this.currentPage());
    this.session.ensurePage(page);
    let pref = null, exact = false;
    if (cp && cp.page === page) { pref = cp.pt; exact = true; }
    if (!pref) {
      pref = this.workspace.visibleCenterOf(page, block.bw, block.bh);
      exact = true;
    }
    this.ctxPoint = null;
    const id = this.controller.insertNear(page, block, pref, exact);
    if (!id) { toast(t('insertHere')); return; }
    const b = findBlock(page, id);
    if (b && b.s < 0.999) toast(t('insertShrunk'));
    // the glow stays until the user moves the new block once (screen only)
    this.freshBlocks = new Set([id]);
    this.select(page, [id]);
    this.workspace.reveal(page);
    this.workspace.scrollToBlock(page, findBlock(page, id));
    requestAnimationFrame(() => { const v = this.workspace.view(page.id); if (v) v.refreshSelection(); });
  },
  async moveToPage(page, ids, dir) {
    if (!page || !ids.length) return;
    const res = this.controller.moveAdjacent(page, ids, dir, 'auto');
    if (!res || !res.ok) {
      if (res && res.reason === 'noSpacePrev') toast(t('noSpacePrev'));
      return;
    }
    this.select(page, []);
    if (res.blanked) toast(t(dir < 0 ? 'movedBlankPrev' : 'movedBlankNext'));
    else if (res.compacted) toast(t(dir < 0 ? 'movedCompactedPrev' : 'movedCompactedNext'));
    else toast(t(dir < 0 ? 'movedPrev' : 'movedNext'));
  },
  moveToNextPage() {
    const page = this.selPage(); const ids = [...this.session.selection.ids];
    return this.moveToPage(page, ids, 1);
  },
  copySelection() {
    const page = this.selPage();
    const sel = this.selBlocks();
    if (!page || !sel.length) return false;
    const ids = collectImageIds([{ blocks: sel }]);
    const clonedSel = JSON.parse(JSON.stringify(sel));
    for (const b of clonedSel) delete b._scanOrigin;
    // pictures travel with the copy (a newly opened document has its own store)
    this.copiedBlocks = { pageId: page.id, srcIndex: page.srcIndex, copiedAt: Date.now(), blocks: clonedSel, images: imageStore().entries(ids) };
    this._blurSinceCopy = false;
    return true;
  },
  cutSelection() {
    if (!this.copySelection()) return false;
    const page = this.selPage();
    const ids = [...this.session.selection.ids];
    if (page && ids.length) {
      this.controller.remove(page, ids);
      this.select(page, []);
    }
    return true;
  },
  pasteSelection() {
    if (!this.copiedBlocks || !this.copiedBlocks.blocks.length) return false;
    const page = this.currentPage();
    this.session.ensurePage(page);
    const pastedIds = [];
    for (const [id, url] of this.copiedBlocks.images || []) if (!imageStore().has(id)) imageStore().map.set(id, url);
    commitMulti(this.controller, 'insert', () => {
      this.session.ensurePage(page);
      const pw = page.w || 595, ph = page.h || 842;
      const clones = this.copiedBlocks.blocks.map((orig) => {
        const b = JSON.parse(JSON.stringify(orig));
        b.id = newId('b');
        if (Array.isArray(b.parts)) b.parts.forEach((p) => { p.id = newId('p'); });
        if ((b.from === undefined || b.from === null) && !b.inserted && Array.isArray(b.parts) && b.parts.some((p) => p.src) && this.copiedBlocks.srcIndex !== null && this.copiedBlocks.srcIndex !== undefined) {
          b.from = this.copiedBlocks.srcIndex;
        }
        const r = blockRect(orig);
        b.x = Math.max(4, Math.min(pw - r.w - 4, (orig.x || 40) + 12));
        b.y = Math.max(4, Math.min(ph - r.h - 4, (orig.y || 40) + 12));
        return b;
      });
      remapClonedLinks(clones, newId);
      for (const b of clones) {
        page.blocks.push(b);
        pastedIds.push(b.id);
      }
      return pastedIds.length > 0;
    });
    if (!pastedIds.length) { toast(t('insertHere')); return false; }
    this.select(page, pastedIds);
    this.workspace.reveal(page);
    this.workspace.scrollToBlock(page, findBlock(page, pastedIds[0]));
    if (this.mobileShell && this.mobileShell.dismissPastePill) this.mobileShell.dismissPastePill();
    return true;
  },
  fontFamilyFor(file) {
    if (isGoogleFontFile(file)) {
      const p = parseGoogleFontFile(file);
      const fam = `PFL ${p ? p.id : 'Carlito'}`;
      if (!this.fontFaces.has(file)) {
        this.fontFaces.set(file, true);
        ensureGoogleFontFace(p.id, p.weight, p.italic).then((ok) => {
          if (!ok) return;
          for (const v of this.workspace.views.values()) { for (const r of v.blockEls.values()) r.key = null; v.rendered = null; v.render(); }
        }).catch(() => {});
      }
      return fam;
    }
    const fam = 'PF_' + file.replace(/\W/g, '_');
    if (!this.fontFaces.has(file)) {
      const ff = new FontFace(fam, `url(assets/fonts/${file})`);
      this.fontFaces.set(file, ff);
      ff.load().then((f) => { document.fonts.add(f); for (const v of this.workspace.views.values()) { for (const r of v.blockEls.values()) r.key = null; v.rendered = null; v.render(); } }).catch(() => {});
    }
    return fam;
  },
};
