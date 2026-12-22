// Interactive Freehand Lasso ("Serbest Kırp") & Shape ("Şekle Göre Kırp") overlay
// with live SVG opacity/border/outer-glow preview, drag/resize handles, [Kırp] and [Kes ve Ayır].
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { blockRect, findBlock } from '../../model/blockOps.js';
import { ensureCropBarVisible } from './cropTool.js';
import {
  CROP_SHAPES, smoothLassoPoints, polygonArea, lassoToSvgPath,
  cropShapeToSvgPath, maskBounds, applyMaskCropToBlock,
  isOpenCutStroke, resolveFreeSplitStroke,
} from '../../engines/image/maskCrop.js';

const HD = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const SHAPE_KEYS = {
  circle: 'scCircle', roundRect: 'scRoundRect', hexagon: 'scHexagon',
  star: 'scStar', cloud: 'scCloud', heart: 'scHeart', badge: 'scBadge', speech: 'scSpeech',
};

export class FreeShapeCropTool {
  constructor(view, app) {
    this.view = view;
    this.app = app;
    this.st = null;
  }
  active() { return !!this.st; }

  _defaultStyle(preset = null) {
    const p = preset || this.app.shapeCropPreset || {};
    const sh = p.shape === 'ellipse' ? 'circle' : (p.shape || 'circle');
    return {
      shape: CROP_SHAPES.includes(sh) ? sh : 'circle',
      opacity: p.opacity ?? 1,
      borderWidth: p.borderWidth ?? 0,
      borderColor: p.borderColor || '#ffffff',
      glowSize: p.glowSize ?? 0,
      glowColor: p.glowColor || '#3b82f6',
    };
  }

  _canCropBlock(b) {
    return !!(b && !b._cleanBg && !b._ghostBg);
  }

  _mountBase(id, mode, preset = null) {
    this.cancel();
    const b = findBlock(this.view.page, id);
    if (!this._canCropBlock(b)) return false;
    const R = blockRect(b);
    const style = this._defaultStyle(preset);
    this.st = { id, mode, R, r: { ...R }, pts: [], style, drawing: false };

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'fsc-svg');
    this.svg = svg;
    this.view.el.append(svg);

    this.key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.cancel(); this.app.setTool('select'); }
      else if (e.key === 'Enter' && this.bar) { e.preventDefault(); e.stopPropagation(); this.apply(this.app._freeSplitOnly ? 'split' : 'crop'); }
    };
    document.addEventListener('keydown', this.key, true);
    return true;
  }

  startShape(id, preset = null) {
    if (!this._mountBase(id, 'shape', preset)) return false;
    const { R, style } = this.st;
    const m = Math.min(R.w, R.h) * 0.04;
    if (style.shape === 'circle') {
      const d = Math.max(12, Math.min(R.w, R.h) - 2 * m);
      this.st.r = { x: R.x + (R.w - d) * 0.5, y: R.y + (R.h - d) * 0.5, w: d, h: d };
    } else {
      this.st.r = { x: R.x + m, y: R.y + m, w: Math.max(12, R.w - 2 * m), h: Math.max(12, R.h - 2 * m) };
    }
    this.frame = h('div', { class: 'fsc-frame', 'data-testid': 'fsc-frame' });
    this.frame.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.crop-h')) return;
      this._dragMove(e);
    });
    HD.forEach((hd) => {
      const k = h('div', { class: 'crop-h ' + hd, 'data-testid': 'fsc-h-' + hd });
      k.addEventListener('pointerdown', (e) => this._dragHandle(e, hd));
      this.frame.append(k);
    });
    this.view.el.append(this.frame);
    this._mountBar(true);
    this._draw();
    ensureCropBarVisible(this.app, this.bar, this.frame || null);
    return true;
  }

  downLasso(e, id) {
    if (!this._mountBase(id, 'lasso', this.app.shapeCropPreset)) return;
    e.stopPropagation();
    e.preventDefault();
    const { R } = this.st;
    const toPt = (ev) => {
      const vr = this.view.el.getBoundingClientRect();
      return {
        x: Math.max(R.x, Math.min(R.x + R.w, (ev.clientX - vr.left) / this.view.z)),
        y: Math.max(R.y, Math.min(R.y + R.h, (ev.clientY - vr.top) / this.view.z)),
      };
    };
    this.st.drawing = true;
    this.st.pts = [toPt(e)];
    this._draw();
    const tgt = this.view.el;
    try { tgt.setPointerCapture(e.pointerId); } catch { /* */ }
    const mv = (ev) => {
      if (!this.st || !this.st.drawing) return;
      const p = toPt(ev), prev = this.st.pts[this.st.pts.length - 1];
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 2) {
        this.st.pts.push(p);
        this._draw();
      }
    };
    const up = () => {
      tgt.removeEventListener('pointermove', mv);
      tgt.removeEventListener('pointerup', up);
      tgt.removeEventListener('pointercancel', up);
      try { tgt.releasePointerCapture(e.pointerId); } catch { /* */ }
      if (!this.st) return;
      this.st.drawing = false;
      if (this.app._freeSplitOnly) {
        const res = resolveFreeSplitStroke(this.st.pts, this.st.R);
        if (!res) { this.cancel(); return; }
        this.st.pts = res.poly;
        this.st.openCutAxis = res.kind === 'openCut' ? res.axis : null;
        this.st.cutPts = res.kind === 'openCut' ? res.cut : null;
        // Direct split on stroke release (consistent with Seçerek Böl / Yatay / Dikey; Ctrl+Z undoes)
        this.apply('split');
        return;
      } else {
        const sm = smoothLassoPoints(this.st.pts);
        if (sm.length < 3 || polygonArea(sm) < 24) {
          this.cancel();
          return;
        }
        this.st.pts = sm;
        this.st.openCutAxis = null;
        this.st.cutPts = null;
      }
      this._mountBar(false);
      this._draw();
      ensureCropBarVisible(this.app, this.bar, null);
    };
    tgt.addEventListener('pointermove', mv);
    tgt.addEventListener('pointerup', up);
    tgt.addEventListener('pointercancel', up);
  }

  _dragMove(e) {
    e.stopPropagation(); e.preventDefault();
    const z = this.view.z, R = this.st.R, r0 = { ...this.st.r };
    const x0 = e.clientX, y0 = e.clientY;
    const tgt = this.frame;
    try { tgt.setPointerCapture(e.pointerId); } catch { /* */ }
    const mv = (ev) => {
      if (!this.st) return;
      const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
      this.st.r.x = Math.max(R.x, Math.min(R.x + R.w - r0.w, r0.x + dx));
      this.st.r.y = Math.max(R.y, Math.min(R.y + R.h - r0.h, r0.y + dy));
      this._draw();
    };
    const up = () => {
      tgt.removeEventListener('pointermove', mv);
      tgt.removeEventListener('pointerup', up);
    };
    tgt.addEventListener('pointermove', mv);
    tgt.addEventListener('pointerup', up);
  }

  _dragHandle(e, hd) {
    e.stopPropagation(); e.preventDefault();
    const z = this.view.z, R = this.st.R, r0 = { ...this.st.r }, min = 10;
    const x0 = e.clientX, y0 = e.clientY;
    const tgt = e.target;
    try { tgt.setPointerCapture(e.pointerId); } catch { /* */ }
    const mv = (ev) => {
      if (!this.st) return;
      const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
      let { x, y, w, h: hh } = r0;
      if (hd.includes('w')) { const nx = Math.min(Math.max(R.x, x + dx), x + w - min); w += x - nx; x = nx; }
      if (hd.includes('e')) w = Math.min(Math.max(min, w + dx), R.x + R.w - x);
      if (hd.includes('n')) { const ny = Math.min(Math.max(R.y, y + dy), y + hh - min); hh += y - ny; y = ny; }
      if (hd.includes('s')) hh = Math.min(Math.max(min, hh + dy), R.y + R.h - y);
      // Circle stays 1:1 on corner drags or Shift; side drags (n/s/e/w) stretch smoothly into oval/ellipse
      if (this.st.style.shape === 'circle' && (hd.length === 2 || ev.shiftKey)) {
        const d = Math.max(min, Math.min(w, hh));
        if (hd.includes('w')) x = r0.x + r0.w - d;
        if (hd.includes('n')) y = r0.y + r0.h - d;
        w = d; hh = d;
      }
      this.st.r = { x, y, w, h: hh };
      this._draw();
    };
    const up = () => {
      tgt.removeEventListener('pointermove', mv);
      tgt.removeEventListener('pointerup', up);
    };
    tgt.addEventListener('pointermove', mv);
    tgt.addEventListener('pointerup', up);
  }

  _mountBar(withShapes) {
    const { style } = this.st;
    const rows = [];
    const splitOnly = !!this.app._freeSplitOnly;
    if (withShapes && !splitOnly) {
      const shRow = h('div', { class: 'fsc-shape-row' });
      for (const sh of CROP_SHAPES) {
        const btn = h('button', {
          type: 'button',
          class: 'fsc-sh-btn' + (style.shape === sh ? ' on' : ''),
          title: t(SHAPE_KEYS[sh]),
          html: `<svg viewBox="0 0 24 24" width="16" height="16"><path d="${cropShapeToSvgPath(sh, { x: 2, y: 2, w: 20, h: 20 })}" fill="currentColor" opacity="0.22" stroke="currentColor" stroke-width="1.6"/></svg>`,
          onclick: (e) => {
            e.stopPropagation();
            style.shape = sh;
            this.app.shapeCropPreset = { ...style };
            if (sh === 'circle') {
              const { R, r } = this.st;
              const d = Math.max(12, Math.min(r.w, r.h, R.w, R.h));
              this.st.r = {
                x: Math.max(R.x, Math.min(R.x + R.w - d, r.x + (r.w - d) * 0.5)),
                y: Math.max(R.y, Math.min(R.y + R.h - d, r.y + (r.h - d) * 0.5)),
                w: d, h: d,
              };
            }
            shRow.querySelectorAll('.fsc-sh-btn').forEach((b, i) => b.classList.toggle('on', CROP_SHAPES[i] === sh));
            this._draw();
          },
        });
        shRow.append(btn);
      }
      rows.push(shRow);
    }

    const opVal = h('span', { class: 'fsc-val' }, `${Math.round(style.opacity * 100)}%`);
    const opInp = h('input', {
      type: 'range', min: 20, max: 100, step: 5, value: Math.round(style.opacity * 100),
      oninput: () => { style.opacity = Number(opInp.value) / 100; opVal.textContent = `${opInp.value}%`; this._syncBlockPreviewOpacity(); },
    });
    const bcInp = h('input', { type: 'color', class: 'fsc-color', value: style.borderColor, oninput: () => { style.borderColor = bcInp.value; if (!style.borderWidth) { style.borderWidth = 2.5; bwSel.value = '2.5'; } this._draw(); } });
    const bwSel = h('select', { class: 'fsc-sel', onchange: () => { style.borderWidth = Number(bwSel.value) || 0; this._draw(); } },
      h('option', { value: '0', selected: style.borderWidth === 0 }, t('scNone')),
      h('option', { value: '1.5', selected: style.borderWidth === 1.5 }, t('scThin')),
      h('option', { value: '3', selected: style.borderWidth === 3 }, t('scMed')),
      h('option', { value: '5', selected: style.borderWidth === 5 }, t('scThick')));
    const gcInp = h('input', { type: 'color', class: 'fsc-color', value: style.glowColor, oninput: () => { style.glowColor = gcInp.value; if (!style.glowSize) { style.glowSize = 6; gwSel.value = '6'; } this._draw(); } });
    const gwSel = h('select', { class: 'fsc-sel', onchange: () => { style.glowSize = Number(gwSel.value) || 0; this._draw(); } },
      h('option', { value: '0', selected: style.glowSize === 0 }, t('scNone')),
      h('option', { value: '4', selected: style.glowSize === 4 }, t('scSoft')),
      h('option', { value: '7', selected: style.glowSize === 7 }, t('scMed')),
      h('option', { value: '11', selected: style.glowSize === 11 }, t('scStrong')));

    const stRow = h('div', { class: 'fsc-style-row' },
      h('label', { class: 'fsc-ctl' }, h('span', {}, t('scOpacity')), opInp, opVal),
      h('label', { class: 'fsc-ctl' }, h('span', {}, t('scBorder')), bcInp, bwSel),
      h('label', { class: 'fsc-ctl' }, h('span', {}, t('scGlow')), gcInp, gwSel));
    if (!splitOnly) rows.push(stRow);

    const bCrop = h('button', { class: 'btn primary', 'data-testid': 'fsc-apply', onclick: (e) => { e.stopPropagation(); this.apply('crop'); }, html: icon('check', 'icon icon-sm') + `<span>${t('cropApply')}</span>` });
    const bSplit = h('button', { class: 'btn', 'data-testid': 'fsc-split', onclick: (e) => { e.stopPropagation(); this.apply('split'); }, html: icon('split', 'icon icon-sm') + `<span>${t('cropSplitBtn')}</span>` });
    const bCancel = h('button', { class: 'btn', 'data-testid': 'fsc-cancel', onclick: (e) => { e.stopPropagation(); this.cancel(); if (!this.app.toolSticky) this.app.setTool('select'); } }, t('cancel'));
    if (splitOnly) {
      bSplit.className = 'btn primary';
      bSplit.innerHTML = icon('check', 'icon icon-sm') + '<span>' + t('splitApplyBtn') + '</span>';
    }
    const actRow = h('div', { class: 'fsc-act-row' }, ...(splitOnly ? [bSplit, bCancel] : [bCrop, bSplit, bCancel]));
    rows.push(actRow);

    this.bar = h('div', { class: 'fsc-bar', onpointerdown: (e) => e.stopPropagation() }, ...rows);
    this.view.el.append(this.bar);
    this._syncBlockPreviewOpacity();
  }

  _syncBlockPreviewOpacity() {
    if (!this.st) return;
    const rec = this.view.blockEls && this.view.blockEls.get(this.st.id);
    if (rec && rec.el) rec.el.style.opacity = String(this.st.style.opacity);
  }

  _maskSpec() {
    return this.st.mode === 'lasso'
      ? { kind: 'lasso', pts: this.st.pts, ...(this.st.openCutAxis ? { openCutAxis: this.st.openCutAxis } : {}) }
      : { kind: 'shape', shape: this.st.style.shape, r: this.st.r };
  }

  _draw() {
    if (!this.st || !this.svg) return;
    const z = this.view.z, { R, r, pts, mode, style, drawing, openCutAxis, cutPts } = this.st;
    const pw = (this.view.page.w || 595) * z, ph = (this.view.page.h || 842) * z;
    this.svg.setAttribute('viewBox', `0 0 ${pw} ${ph}`);
    Object.assign(this.svg.style, { left: '0px', top: '0px', width: pw + 'px', height: ph + 'px' });

    const toPx = (pt) => ({ x: pt.x * z, y: pt.y * z });
    if (drawing) {
      const dOpen = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * z).toFixed(1)} ${(p.y * z).toFixed(1)}`).join(' ');
      const first = pts[0], last = pts[pts.length - 1];
      const openCutLive = !!this.app._freeSplitOnly && isOpenCutStroke(pts, R);
      const closeLine = (!openCutLive && pts.length >= 2)
        ? `<line x1="${(last.x * z).toFixed(1)}" y1="${(last.y * z).toFixed(1)}" x2="${(first.x * z).toFixed(1)}" y2="${(first.y * z).toFixed(1)}" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.72"/>`
        : '';
      const startDot = first
        ? `<circle cx="${(first.x * z).toFixed(1)}" cy="${(first.y * z).toFixed(1)}" r="3.5" fill="#ffffff" stroke="#2563eb" stroke-width="1.8"/>`
        : '';
      this.svg.innerHTML =
        (openCutLive ? '' : `<path d="${dOpen} Z" fill="rgba(37,99,235,0.16)" stroke="none"/>`) +
        `<path d="${dOpen}" fill="none" stroke="#2563eb" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>` +
        closeLine + startDot;
      return;
    }

    const maskD = mode === 'lasso'
      ? lassoToSvgPath(pts.map(toPx))
      : cropShapeToSvgPath(style.shape, { x: r.x * z, y: r.y * z, w: r.w * z, h: r.h * z });
    const outerD = `M ${(R.x * z).toFixed(1)} ${(R.y * z).toFixed(1)} H ${((R.x + R.w) * z).toFixed(1)} V ${((R.y + R.h) * z).toFixed(1)} H ${(R.x * z).toFixed(1)} Z`;
    const glowFilter = style.glowSize > 0 ? `filter:drop-shadow(0 0 ${(style.glowSize * z).toFixed(1)}px ${style.glowColor});` : '';
    const strokeCol = style.borderWidth > 0 ? style.borderColor : '#2563eb';
    const strokeW = style.borderWidth > 0 ? Math.max(1.5, style.borderWidth * z) : 1.75;
    const dash = style.borderWidth > 0 ? '' : 'stroke-dasharray="5 3"';

    if (openCutAxis && Array.isArray(cutPts) && cutPts.length >= 2) {
      const cutD = cutPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * z).toFixed(1)} ${(p.y * z).toFixed(1)}`).join(' ');
      this.svg.innerHTML =
        `<path d="${maskD}" fill="rgba(37,99,235,0.14)" stroke="none"/>` +
        `<path d="${outerD} ${maskD}" fill="rgba(15,23,42,0.22)" fill-rule="evenodd"/>` +
        `<path d="${cutD}" fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>` +
        `<path d="${cutD}" fill="none" stroke="#2563eb" stroke-width="2.2" stroke-dasharray="6 4" stroke-linecap="round" stroke-linejoin="round"/>`;
    } else {
      this.svg.innerHTML =
        `<path d="${outerD} ${maskD}" fill="rgba(15,23,42,0.46)" fill-rule="evenodd"/>` +
        `<path d="${maskD}" fill="none" stroke="${strokeCol}" stroke-width="${strokeW}" ${dash} stroke-linejoin="round" style="${glowFilter}"/>`;
    }

    if (this.frame) {
      Object.assign(this.frame.style, { left: r.x * z + 'px', top: r.y * z + 'px', width: r.w * z + 'px', height: r.h * z + 'px' });
    }
    if (this.bar) {
      const mb = maskBounds(this._maskSpec());
      const bw = this.bar.offsetWidth || 290;
      this.bar.style.left = Math.max(4, Math.min(Math.max(4, pw - bw - 4), mb.x * z)) + 'px';
      this.bar.style.top = ((mb.y + mb.h) * z + 10) + 'px';
    }
  }

  async apply(actionMode = 'crop') {
    if (!this.st) return;
    const { id } = this.st;
    let style = this.st.style;
    const spec = this._maskSpec();
    const page = this.view.page;
    const splitOnly = !!this.app._freeSplitOnly;
    if (splitOnly) { actionMode = 'split'; style = { ...style, opacity: 1, borderWidth: 0, glowSize: 0 }; }
    else this.app.shapeCropPreset = { ...style };
    // fix136: keep the workspace scroll position across Kes ve Ayir / Bol
    const ws = this.app.workspace && this.app.workspace.el;
    const top0 = ws ? ws.scrollTop : 0, left0 = ws ? ws.scrollLeft : 0;
    this.cancel();
    await applyMaskCropToBlock(this.app, this.view, page, id, spec, style, actionMode);
    if (ws) {
      const restore = () => { if (Math.abs(ws.scrollTop - top0) > 0.5) ws.scrollTop = top0; if (Math.abs(ws.scrollLeft - left0) > 0.5) ws.scrollLeft = left0; };
      restore();
      requestAnimationFrame(() => { restore(); requestAnimationFrame(restore); });
      setTimeout(restore, 80); setTimeout(restore, 260);
    }
  }

  cancel() {
    if (!this.st) return;
    const rec = this.view.blockEls && this.view.blockEls.get(this.st.id);
    if (rec && rec.el) rec.el.style.opacity = '';
    this.st = null;
    [this.svg, this.frame, this.bar].forEach((x) => x && x.remove());
    this.svg = this.frame = this.bar = null;
    if (this.key) document.removeEventListener('keydown', this.key, true);
  }
}
