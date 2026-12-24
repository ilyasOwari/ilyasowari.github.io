// Smart guided paste ("Yapıştır" -> "Buraya yapıştır"): supports copied internal blocks
// as well as external clipboard images and plain text.
import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { showToolHint } from '../ui/common/toolHint.js';
import { putImage, imageStore } from '../core/imageStore.js';
import { findBlock, newId, blockRect } from '../model/blockOps.js';
import { remapClonedLinks } from '../model/blockLinks.js';
import { commitMulti } from '../core/pageOps.js';
import { layoutInserted, insFrame } from '../engines/text/insertedLayout.js';

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(rd.result);
    rd.onerror = () => reject(new Error('blob read failed'));
    rd.readAsDataURL(blob);
  });
}

function loadImageSize(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve({ w: im.naturalWidth || 120, h: im.naturalHeight || 90 });
    im.onerror = () => reject(new Error('image decode failed'));
    im.src = src;
  });
}

async function readExternalClipboard(ms = 120) {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null;
  const raceTimeout = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
  try {
    if (typeof navigator.clipboard.read === 'function') {
      const items = await raceTimeout(navigator.clipboard.read());
      if (Array.isArray(items)) {
        for (const it of items) {
          const imgType = (it.types || []).find((tp) => /^image\//i.test(tp));
          if (imgType) {
            const blob = await it.getType(imgType);
            if (blob && blob.size > 0) return { kind: 'image', blob };
          }
        }
        for (const it of items) {
          if ((it.types || []).includes('text/plain')) {
            const blob = await it.getType('text/plain');
            const text = await blob.text();
            if (text && text.trim()) return { kind: 'text', text };
          }
        }
      }
    }
  } catch { /* permission denied or unavailable */ }
  try {
    if (typeof navigator.clipboard.readText === 'function') {
      const text = await raceTimeout(navigator.clipboard.readText());
      if (typeof text === 'string' && text.trim()) return { kind: 'text', text };
    }
  } catch { /* permission denied or unavailable */ }
  return null;
}

export const pasteOps = {
  async probeCanPaste() {
    const hasInternal = !!(this.copiedBlocks && this.copiedBlocks.blocks && this.copiedBlocks.blocks.length);
    const ext = await readExternalClipboard(120);
    this._probedExtClip = ext;
    return hasInternal || !!ext;
  },

  async _resolvePastePayload() {
    const hasInternal = !!(this.copiedBlocks && this.copiedBlocks.blocks && this.copiedBlocks.blocks.length);
    let ext = await readExternalClipboard(220);
    if (!ext && this._probedExtClip) ext = this._probedExtClip;

    let payload = null;
    const preferExt = !!ext && (!hasInternal || !!this._blurSinceCopy);
    if (preferExt && ext.kind === 'image') {
      try {
        const dataUrl = await blobToDataUrl(ext.blob);
        const dim = await loadImageSize(dataUrl);
        payload = { kind: 'extImage', dataUrl, ...dim };
      } catch { payload = null; }
    } else if (preferExt && ext.kind === 'text') {
      payload = { kind: 'extText', text: ext.text };
    } else if (hasInternal) {
      payload = { kind: 'blocks', copied: this.copiedBlocks };
    } else if (ext && ext.kind === 'image') {
      try {
        const dataUrl = await blobToDataUrl(ext.blob);
        const dim = await loadImageSize(dataUrl);
        payload = { kind: 'extImage', dataUrl, ...dim };
      } catch { payload = null; }
    } else if (ext && ext.kind === 'text') {
      payload = { kind: 'extText', text: ext.text };
    }
    return payload;
  },

  async _placePastePayload(payload, page, pt, { exactAtCursor = false } = {}) {
    if (!payload || !page || !pt) return false;
    const useFlow = false;
    const pw = page.w || 595, ph = page.h || 842;
    const clampPt = (w, h) => ({
      x: Math.max(8, Math.min(pw - w - 8, pt.x)),
      y: Math.max(8, Math.min(ph - h - 8, pt.y)),
    });
    if (payload.kind === 'extImage') {
      const maxW = pw * 0.4, maxH = ph * 0.3;
      const k = Math.min(maxW / payload.w, maxH / payload.h, 1);
      const bw = payload.w * k, bh = payload.h * k;
      const block = {
        id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw, bh, parts: [],
        inserted: { type: 'image', imgId: putImage(payload.dataUrl) }, free: !useFlow,
      };
      this.placeInsertedBlock(page, block, exactAtCursor ? clampPt(bw, bh) : pt, { useFlow, exact: !useFlow });
      return true;
    }
    if (payload.kind === 'extText') {
      const lines = payload.text.replace(/\r\n?/g, '\n').split('\n').map((text) => ({ text }));
      const maxW = Math.max(120, Math.min(380, pw - 72));
      const ins = { type: 'text', paras: lines, size: 11.5, font: 'Carlito-Regular.ttf', color: [0, 0, 0], maxW, box: null };
      const laid = await layoutInserted(ins);
      const F = insFrame(ins, laid);
      const block = { id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw: F.bw, bh: F.bh, parts: [], inserted: ins, free: !useFlow };
      this.placeInsertedBlock(page, block, exactAtCursor ? clampPt(F.bw, F.bh) : pt, { useFlow, exact: !useFlow });
      return true;
    }
    if (payload.kind === 'blocks') {
      const cb = payload.copied;
      for (const [id, url] of cb.images || []) if (!imageStore().has(id)) imageStore().map.set(id, url);
      const clones = cb.blocks.map((orig) => {
        const b = JSON.parse(JSON.stringify(orig));
        b.id = newId('b');
        if (Array.isArray(b.parts)) b.parts.forEach((p) => { p.id = newId('p'); });
        if ((b.from === undefined || b.from === null) && !b.inserted && Array.isArray(b.parts) && b.parts.some((p) => p.src) && cb.srcIndex != null) {
          b.from = cb.srcIndex;
        }
        return { b, r: blockRect(orig) };
      });
      remapClonedLinks(clones.map((c) => c.b), newId);
      if (clones.length === 1) {
        const r0 = clones[0].r;
        const dst = exactAtCursor ? clampPt(r0.w, r0.h) : pt;
        if (exactAtCursor) clones[0].b.free = true;
        this.placeInsertedBlock(page, clones[0].b, dst, { useFlow, exact: !useFlow });
        if (this.mobileShell && this.mobileShell.dismissPastePill) this.mobileShell.dismissPastePill();
        return true;
      }
      const minX = Math.min(...clones.map((c) => c.r.x)), minY = Math.min(...clones.map((c) => c.r.y));
      const maxX = Math.max(...clones.map((c) => c.r.x + c.r.w)), maxY = Math.max(...clones.map((c) => c.r.y + c.r.h));
      const basePt = exactAtCursor ? clampPt(maxX - minX, maxY - minY) : pt;
      const pastedIds = [];
      commitMulti(this.controller, 'insert', () => {
        this.session.ensurePage(page);
        for (const { b, r } of clones) {
          if (exactAtCursor) b.free = true;
          const k = Math.min(1, (pw - 8) / Math.max(1, r.w), (ph - 8) / Math.max(1, r.h));
          b.s = (b.s || 1) * k;
          b.x = Math.max(4, Math.min(pw - r.w * k - 4, basePt.x + (r.x - minX)));
          b.y = Math.max(4, Math.min(ph - r.h * k - 4, basePt.y + (r.y - minY)));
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
    }
    return false;
  },

  async pasteAtPoint(page, pt) {
    const payload = await this._resolvePastePayload();
    if (!payload) return false;
    return this._placePastePayload(payload, page, pt, { exactAtCursor: true });
  },

  async pasteAtVisibleCenter() {
    const page = this.currentPage && this.currentPage();
    if (!page) return false;
    const payload = await this._resolvePastePayload();
    if (!payload) return false;
    const pw = page.w || 595, ph = page.h || 842;
    let cx = pw / 2, cy = ph / 2;
    const view = this.workspace && this.workspace.view && this.workspace.view(page.id);
    const wsEl = this.workspace && this.workspace.el;
    if (view && view.el && wsEl && view.z > 0) {
      const pr = view.el.getBoundingClientRect();
      const wr = wsEl.getBoundingClientRect();
      const top = Math.max(wr.top, pr.top);
      const bot = Math.min(wr.bottom, pr.bottom);
      const left = Math.max(wr.left, pr.left);
      const right = Math.min(wr.right, pr.right);
      if (right > left && bot > top) {
        cx = ((left + right) * 0.5 - pr.left) / view.z;
        cy = ((top + bot) * 0.5 - pr.top) / view.z;
      }
    }
    let bw = 0, bh = 0;
    if (payload.kind === 'blocks' && payload.copied && payload.copied.blocks && payload.copied.blocks.length) {
      const rs = payload.copied.blocks.map(blockRect);
      bw = Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x));
      bh = Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y));
    }
    const pt = { x: cx - bw * 0.5, y: cy - bh * 0.5 };
    return this._placePastePayload(payload, page, pt, { exactAtCursor: true });
  },

  async handlePasteEvent(e) {
    if (!this.session || document.getElementById('welcome')?.hidden === false || document.getElementById('overlay-root')?.children.length) return;
    const tg = e.target;
    if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
    const hp = (this.hoverPoint && this.hoverPoint.page && this.hoverPoint.pt && Date.now() - this.hoverPoint.at < 20000) ? this.hoverPoint : null;
    const page = hp ? hp.page : (this.workspace.pageAtCenter() || this.currentPage());
    if (!page) return;
    const pt = hp ? hp.pt : this.workspace.visibleCenterOf(page, 120, 40);
    const hasInternal = !!(this.copiedBlocks && this.copiedBlocks.blocks && this.copiedBlocks.blocks.length);
    if (hasInternal && !this._blurSinceCopy) {
      e.preventDefault();
      if (hp) await this.pasteAtPoint(page, pt);
      else this.pasteSelection();
      return;
    }
    const items = [...(e.clipboardData?.items || [])];
    const imgIt = items.find((it) => /^image\//i.test(it.type));
    const imgFile = imgIt ? imgIt.getAsFile() : [...(e.clipboardData?.files || [])].find((x) => /^image\//i.test(x.type));
    if (imgFile) {
      e.preventDefault();
      try {
        const dataUrl = await blobToDataUrl(imgFile);
        const dim = await loadImageSize(dataUrl);
        await this._placePastePayload({ kind: 'extImage', dataUrl, ...dim }, page, pt, { exactAtCursor: !!hp });
      } catch { /* ignore */ }
      return;
    }
    const text = e.clipboardData?.getData('text/plain');
    if (text && text.trim()) {
      e.preventDefault();
      await this._placePastePayload({ kind: 'extText', text }, page, pt, { exactAtCursor: !!hp });
      return;
    }
    if (hasInternal) {
      e.preventDefault();
      if (hp) await this.pasteAtPoint(page, pt);
      else this.pasteSelection();
    }
  },

  async startGuidedPaste() {
    const payload = await this._resolvePastePayload();
    if (!payload) return false;
    this.pendingInsertLabel = t('pastePlaceHere');
    this.pendingInsertFreeLabel = t('pastePlaceFree');
    this.pendingInsert = async (page, pt) => this._placePastePayload(payload, page, pt, { exactAtCursor: false });
    this.setTool('insertSpot');
    showToolHint(t('pasteGuideHint'));
    return true;
  },
};
