// Parked Word methods cut from src/app/editCommands.js (they lived inside the
// editCommands object). Imports they used, as they were in editCommands.js:
/*
import { t } from '../i18n/i18n.js';
import { putImage, imgSrc, imageStore, collectImageIds } from '../core/imageStore.js';
import { toast } from '../ui/common/toast.js';
import { showLoading, hideLoading } from '../ui/common/modal.js';
import { askNextPageSpace } from '../ui/modals/simpleModals.js';
import { pushDown, commitMulti } from '../core/pageOps.js';
import { cascadeDown } from '../core/magnetFlow.js';
import { showToolHint } from '../ui/common/toolHint.js';
import { normalizeInsertedForEdit, clearPreparedInserted, buildVirtualInsertCtx, applySingleInsertedEdit } from '../core/insertedBlocks.js';
import { findBlock, newId, collides, closeGap, compactBand, blockRect } from '../model/blockOps.js';
import { getManifest } from '../engines/text/fontMatch.js';
import { fontChoices } from '../engines/text/richStyle.js';
import { decomposeBlocks, applyObjects } from '../core/areaObjects.js';
import { openAreaEditor } from '../ui/modals/areaEditor.js';
import { openInsertTablePopover, openInsertTableModal, buildInsertedTableBlock, QUICK_GRAY_CUSTOM } from '../ui/modals/insertTableModal.js';
import { boxActive } from '../ui/modals/boxControl.js';
import { setBlockBox } from '../model/textBox.js';
import { convertDocumentToWordFonts, isDocumentWordFonts, isPageWordFonts } from '../engines/text/wordFonts.js';
import { prepareDocumentForWord } from '../engines/text/wordPrepare.js';
import { createProgressPanel } from '../ui/common/progressPanel.js';
import { composeRegion } from '../ui/workspace/compose.js';
import { renderPartPreview } from '../engines/render/preview.js';
import { partNeedsPreview, partDestRect, fallbackSrcIndex } from '../model/blockState.js';
import { coverBands } from '../engines/
*/
// --- methods ---
  wordFontsState() {
    const s = this.session;
    return {
      enabled: !!(s && s.pages && s.pages.length),
      active: isDocumentWordFonts(s),
    };
  },
  async applyWordFonts() {
    const s = this.session;
    if (!s || !s.pages || !s.pages.length) return;
    const panel = createProgressPanel({
      title: t('wordPrepTitle'),
      label: t('wordPrepPage', { i: 1, n: s.pages.length }),
      cancelLabel: t('wordPrepCancel'),
      onCancel: () => {},
    });
    try {
      const { changed, usedFiles, cancelled } = await prepareDocumentForWord(s, this.controller, {
        onProgress: (pct, lbl) => panel.update(pct, lbl),
        isCancelled: () => panel.isCancelled(),
        pageLabel: (i, n) => t('wordPrepPage', { i, n }),
      });
      if (cancelled) {
        toast(t('wordPrepCancelled'));
        return;
      }
      for (const f of usedFiles) this.fontFamilyFor(f);
      for (const v of this.workspace?.views?.values() || []) {
        v.rendered = null;
        if (v.visible) v.render(true);
      }
      if (changed) toast(t('wordFontsDone'));
      this.ribbon.update();
    } finally {
      panel.close();
    }
  },
  async saveDocx() {
    if (!isDocxEnabled()) return;
    if (!(await authorizeSaasAction(this, 'export_docx'))) return;
    const s = this.session;
    if (!s) return;
    const pageHasText = (pg) => (pg.blocks || []).some((b) => {
      if (b.inserted) return b.inserted.type === 'text';
      return (b.parts || []).some((p) => p.src && !p.decor && p.editable !== false
        && p.kind !== 'image' && p.kind !== 'graphic' && p.kind !== 'insimg'
        && p.obj !== 'deco' && p.obj !== 'bg' && p.obj !== 'photo'
        && !(p.addedText && (!p.edit || !(p.edit.runs && p.edit.runs.length))));
    });
    let needWordWarn = false;
    for (const pg of s.pages || []) {
      s.ensurePage(pg);
      if (pageHasText(pg) && !isPageWordFonts(pg)) { needWordWarn = true; break; }
    }
    if (needWordWarn) toast(t('wordFontsWarn'), { ms: 4500 });

    const base = (s.name || 'PDF').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '_');
    const outName = `${base}.docx`;
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    let handle = null;
    if (typeof window !== 'undefined' && window.showSaveFilePicker) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName: outName, types: [{ description: 'Word (.docx)', accept: { [mime]: ['.docx'] } }] });
      } catch (e) { if (e && e.name === 'AbortError') return; handle = null; }
    }
    this.busy = true;
    showLoading(t('saving'));
    try {
      await Promise.allSettled([...(this.pending || [])]);
      const extractPartImage = async (pg, b, p, rect) => {
        if (typeof document === 'undefined') return null;
        try {
          const view = this.workspace && this.workspace.view(pg.id);
          const havePxPerPt = view && view.base && view.base.width && pg.w ? view.base.width / pg.w : 0;
          if (view && havePxPerPt >= 2.0) {
            return composeRegion(view, rect, 2.5).toDataURL('image/jpeg', 0.9); // opaque crop: jpeg
          }
          const si = fallbackSrcIndex(s, pg);
          const srcPg = si !== null && si !== undefined ? { ...pg, srcIndex: si } : null;
          if (srcPg && this.rasters && rect.w > 0 && rect.h > 0) {
            const sc = 2.5;
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(rect.w * sc));
            c.height = Math.max(1, Math.round(rect.h * sc));
            const g = c.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
            const fullCv = await this.rasters.get(srcPg, sc, !!pg.whiteBg);
            const partsToDraw = b.parts.some(Boolean) ? b.parts : [p];
            for (const q of partsToDraw) {
              if (!q || !q.src) continue;
              const d = partDestRect(b, q);
              if (d.x > rect.x + rect.w || d.y > rect.y + rect.h || d.x + d.w < rect.x || d.y + d.h < rect.y) continue;
              if (partNeedsPreview(q, b)) {
                const pv = document.createElement('canvas');
                await renderPartPreview(s, s.analysis(si), pg, q, sc, pv, { transparent: true });
                g.drawImage(pv, (d.x - rect.x) * sc, (d.y - rect.y) * sc, d.w * sc, d.h * sc);
              } else {
                const ox = Math.max(0, rect.x - d.x), oy = Math.max(0, rect.y - d.y);
                const w = Math.min(d.x + d.w, rect.x + rect.w) - Math.max(rect.x, d.x);
                const hh = Math.min(d.y + d.h, rect.y + rect.h) - Math.max(rect.y, d.y);
                const ks = q.src.w / Math.max(0.1, d.w);
                if (w > 0 && hh > 0) g.drawImage(fullCv, (q.src.x + ox * ks) * sc, (q.src.y + oy * ks) * sc, w * ks * sc, hh * ks * sc, (Math.max(rect.x, d.x) - rect.x) * sc, (Math.max(rect.y, d.y) - rect.y) * sc, w * sc, hh * sc);
              }
            }
            for (const er of pg.erase || []) {
              if (er.x > rect.x + rect.w || er.y > rect.y + rect.h || er.x + er.w < rect.x || er.y + er.h < rect.y) continue;
              if (er.fill) { for (const cb of coverBands(er)) { g.fillStyle = `rgb(${cb.c.join(',')})`; g.fillRect((cb.x - rect.x) * sc, (cb.y - rect.y) * sc, cb.w * sc, cb.h * sc); } }
              else { g.fillStyle = '#fff'; g.fillRect((er.x - rect.x) * sc, (er.y - rect.y) * sc, er.w * sc, er.h * sc); }
            }
            return c.toDataURL('image/png');
          }
        } catch (err) { console.warn('docx img', err); }
        return null;
      };
      const bytes = await buildDocx(s, { extractPartImage });
      if (handle) {
        const w = await handle.createWritable();
        await w.write(bytes);
        await w.close();
        toast(t('savedAs') + handle.name);
      } else {
        this.download(new Blob([bytes], { type: mime }), outName);
        toast(t('savedAs') + outName);
      }
    } catch (e) {
      console.error(e);
      toast(t('errSave') + (e.message || e), { error: true });
    } finally {
      this.busy = false;
      hideLoading();
    }
  },
