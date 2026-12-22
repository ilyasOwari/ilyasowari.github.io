// Floating bottom rotation handle + degree readout + Reset button for any selected block.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { findBlock, blockRect } from '../../model/blockOps.js';

export class TiltOverlay {
  constructor(app) {
    this.app = app;
    this.pageId = null;
    this.blockId = null;
    this.el = null;
    this._onKey = (e) => { if (e.key === 'Escape') this.close(); };
    this._onDown = (e) => {
      if (!this.el || this.el.contains(e.target)) return;
      if (e.target && e.target.closest && e.target.closest('.ctx')) return;
      const bEl = e.target && e.target.closest ? e.target.closest('.block') : null;
      if (bEl && bEl.dataset.blockId === this.blockId) return;
      this.close();
    };
  }

  open(page, block) {
    if (!page || !block || block._ghostBg || block._cleanBg) return;
    this.close(false);
    this.pageId = page.id;
    this.blockId = block.id;
    const view = this.app.workspace && this.app.workspace.view(page.id);
    if (!view || !view.el) return;
    if (this.app.hideFloating) this.app.hideFloating();

    const bar = h('div', { class: 'tilt-bar', 'data-testid': 'tilt-bar' });
    const stem = h('div', { class: 'tilt-stem' });
    const knob = h('button', { class: 'tilt-knob', type: 'button', title: t('tiltHint'), html: icon('rotate') });
    const degEl = h('span', { class: 'tilt-deg' }, `${Math.round((block.rot || 0) * 10) / 10}°`);
    const rst = h('button', { class: 'tilt-reset', type: 'button', title: t('tiltReset'), html: `${icon('reset')}<span>${t('tiltReset')}</span>` });
    bar.append(stem, knob, degEl, rst);
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    bar.addEventListener('dblclick', (e) => e.stopPropagation());
    view.el.append(bar);
    this.el = bar;
    this._degEl = degEl;
    this.sync();

    window.addEventListener('keydown', this._onKey, true);
    if (typeof requestAnimationFrame === 'function') {
      this._openRaf = requestAnimationFrame(() => {
        this._openRaf = 0;
        if (this.el) window.addEventListener('pointerdown', this._onDown, true);
      });
    } else {
      window.addEventListener('pointerdown', this._onDown, true);
    }

    rst.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
    });
    rst.addEventListener('click', (e) => {
      e.stopPropagation();
      const pg = this.app.session?.pageById(this.pageId);
      if (pg) this.app.controller.setRotation(pg, this.blockId, 0);
      const rec = this.app.workspace?.view(this.pageId)?.blockEls?.get(this.blockId);
      if (rec && rec.el) rec.el.style.transform = '';
      this.sync();
    });

    knob.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const pg = this.app.session?.pageById(this.pageId);
      const blk = pg && findBlock(pg, this.blockId);
      const v = this.app.workspace?.view(this.pageId);
      const rec = v?.blockEls?.get(this.blockId);
      if (!pg || !blk || !rec) return;
      const r = rec.el.getBoundingClientRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5;
      const startPtr = Math.atan2(e.clientY - cy, e.clientX - cx);
      const startRot = Number(blk.rot) || 0;
      let liveDeg = startRot;
      knob.setPointerCapture(e.pointerId);

      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const curPtr = Math.atan2(ev.clientY - cy, ev.clientX - cx);
        let d = startRot + ((curPtr - startPtr) * 180) / Math.PI;
        while (d > 180) d -= 360;
        while (d <= -180) d += 360;
        if (ev.shiftKey) d = Math.round(d / 15) * 15;
        else {
          const snap90 = Math.round(d / 90) * 90;
          if (Math.abs(d - snap90) <= 4) d = snap90 === -180 ? 180 : snap90;
        }
        liveDeg = Math.round(d * 10) / 10;
        rec.el.style.transformOrigin = '50% 50%';
        rec.el.style.transform = liveDeg ? `rotate(${liveDeg}deg)` : '';
        degEl.textContent = `${liveDeg}°`;
      };
      const up = (ev) => {
        if (ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
        knob.removeEventListener('pointermove', move);
        knob.removeEventListener('pointerup', up);
        knob.removeEventListener('pointercancel', up);
        try { knob.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        this.app.controller.setRotation(pg, this.blockId, liveDeg);
        this.sync();
      };
      knob.addEventListener('pointermove', move);
      knob.addEventListener('pointerup', up);
      knob.addEventListener('pointercancel', up);
    });
  }

  sync() {
    if (!this.el || !this.pageId || !this.blockId) return;
    const pg = this.app.session?.pageById(this.pageId);
    const blk = pg && findBlock(pg, this.blockId);
    const v = this.app.workspace?.view(this.pageId);
    if (!pg || !blk || !v) { this.close(); return; }
    const rect = blockRect(blk), z = v.z;
    const isMob = typeof document !== 'undefined' && document.body && document.body.classList.contains('mobile-ui');
    let nearBot = rect.y + rect.h > (pg.h || 842) - (isMob ? 56 : 42);
    if (!nearBot && isMob && v.el && typeof window !== 'undefined') {
      const vr = v.el.getBoundingClientRect();
      if (vr.top + (rect.y + rect.h) * z + 64 > (window.innerHeight || 800) - 128) nearBot = true;
    }
    this.el.classList.toggle('above', nearBot);
    this.el.style.left = `${(rect.x + rect.w * 0.5) * z}px`;
    this.el.style.top = nearBot ? `${Math.max(4, rect.y * z - (isMob ? 56 : 44))}px` : `${(rect.y + rect.h) * z + 14}px`;
    if (this._degEl) this._degEl.textContent = `${Math.round((blk.rot || 0) * 10) / 10}°`;
  }

  close(restoreFloat = true) {
    const wasOpen = !!this.el;
    if (this.el) { this.el.remove(); this.el = null; }
    this._degEl = null;
    this.pageId = null;
    this.blockId = null;
    if (this._openRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._openRaf);
      this._openRaf = 0;
    }
    window.removeEventListener('keydown', this._onKey, true);
    window.removeEventListener('pointerdown', this._onDown, true);
    if (wasOpen && restoreFloat && this.app.floating) this.app.floating.show();
  }
}
