// Image overlay pills ("Görseli değiştir" / "Rötuş") and right-side Retouch panel for Düzenle.
import { h } from '../../common/dom.js';
import { t } from '../../../i18n/i18n.js';
import { renderPartPreview } from '../../../engines/render/preview.js';

export const DEFAULT_RETOUCH = Object.freeze({ brightness: 0, contrast: 0, saturation: 0, vignette: 0 });

const clampByte = (v) => (v < 0 ? 0 : (v > 255 ? 255 : Math.round(v)));
const clampRange = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/** Normalizes retouch slider values; returns null when all parameters equal zero (identity). */
export function normalizeRetouch(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {
    brightness: clampRange(r.brightness, -100, 100),
    contrast: clampRange(r.contrast, -100, 100),
    saturation: clampRange(r.saturation, -100, 100),
    vignette: clampRange(r.vignette, 0, 100),
  };
  return (out.brightness || out.contrast || out.saturation || out.vignette) ? out : null;
}

/** Returns true when no retouch adjustment is active. */
export function isRetouchIdentity(r) {
  return !normalizeRetouch(r);
}

/** Applies brightness, contrast, saturation and radial vignette to RGBA pixel buffer in-place. */
export function applyRetouchPixels(data, w, h, r) {
  const cfg = normalizeRetouch(r);
  if (!cfg || !data || w <= 0 || h <= 0) return data;
  const bOff = cfg.brightness * 1.65;
  const cFac = Math.pow((cfg.contrast + 100) / 100, 2);
  const sFac = (cfg.saturation + 100) / 100;
  const vig = cfg.vignette / 100;
  const hasBC = cfg.brightness !== 0 || cfg.contrast !== 0;
  const hasS = cfg.saturation !== 0;
  const hasV = vig > 0;
  const invW = 2 / w, invH = 2 / h;
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5) * invH - 1;
    const dy2 = dy * dy;
    let idx = y * w * 4;
    for (let x = 0; x < w; x++, idx += 4) {
      if (data[idx + 3] === 0) continue;
      let rr = data[idx], gg = data[idx + 1], bb = data[idx + 2];
      if (hasBC) {
        rr = (rr - 128) * cFac + 128 + bOff;
        gg = (gg - 128) * cFac + 128 + bOff;
        bb = (bb - 128) * cFac + 128 + bOff;
      }
      if (hasS) {
        const lum = 0.299 * rr + 0.587 * gg + 0.114 * bb;
        rr = lum + (rr - lum) * sFac;
        gg = lum + (gg - lum) * sFac;
        bb = lum + (bb - lum) * sFac;
      }
      if (hasV) {
        const dx = (x + 0.5) * invW - 1;
        const d = Math.sqrt(dx * dx + dy2);
        const tVal = Math.max(0, Math.min(1, (d - 0.28) / 1.08));
        const mul = 1 - vig * 0.78 * tVal * tVal;
        rr *= mul;
        gg *= mul;
        bb *= mul;
      }
      data[idx] = clampByte(rr);
      data[idx + 1] = clampByte(gg);
      data[idx + 2] = clampByte(bb);
    }
  }
  return data;
}

const isRetouchableObj = (o) => !!o && (o.type === 'photo' || o.type === 'img') && !o.ocrPatch;

/** Aligns .ae-img-actions strictly to visible painted pixels so Retouch pill stays inside image bounds. */
export function syncImageActionBounds(o) {
  if (!o || !o.el) return;
  const wrap = o.el.querySelector('.ae-img-actions');
  if (!wrap) return;
  const wPx = parseFloat(o.el.style.width) || o.el.clientWidth || 120;
  const hPx = parseFloat(o.el.style.height) || o.el.clientHeight || 120;
  const pillScale = Math.max(1, Math.min(1.85, Math.min(wPx, hPx) / 145));
  wrap.style.setProperty('--pill-scale', pillScale.toFixed(3));
  if (!o.canvas) return;
  const sig = `${o._renderSig || ''}|${o.src?.x ?? 0},${o.src?.y ?? 0},${o.src?.w ?? 0},${o.src?.h ?? 0}`;
  let b = o._inkActionBox;
  if (!b || o._inkActionSig !== sig) {
    b = null;
    try {
      const cv = o.canvas, cw = cv.width, ch = cv.height;
      const ctx = cw > 4 && ch > 4 ? cv.getContext('2d', { willReadFrequently: true }) : null;
      if (ctx) {
        const isCrop = o.full && o.src && o.full.w > 0 && o.full.h > 0 && !o.clip;
        const vx0 = isCrop ? Math.max(0, Math.floor(((o.src.x - o.full.x) / o.full.w) * cw)) : 0;
        const vy0 = isCrop ? Math.max(0, Math.floor(((o.src.y - o.full.y) / o.full.h) * ch)) : 0;
        const vx1 = isCrop ? Math.min(cw - 1, Math.ceil(((o.src.x + o.src.w - o.full.x) / o.full.w) * cw)) : cw - 1;
        const vy1 = isCrop ? Math.min(ch - 1, Math.ceil(((o.src.y + o.src.h - o.full.y) / o.full.h) * ch)) : ch - 1;
        const vw = Math.max(1, vx1 - vx0 + 1), vh = Math.max(1, vy1 - vy0 + 1);
        const data = ctx.getImageData(vx0, vy0, vw, vh).data;
        const step = Math.max(1, Math.floor(Math.max(vw, vh) / 96));
        let x0 = vw, y0 = vh, x1 = -1, y1 = -1;
        for (let y = 0; y < vh; y += step) {
          for (let x = 0; x < vw; x += step) {
            if (data[(y * vw + x) * 4 + 3] > 20) {
              if (x < x0) x0 = x; if (x > x1) x1 = x;
              if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
          }
        }
        if (x1 > x0 && y1 > y0 && (x1 - x0) / vw >= 0.35 && (y1 - y0) / vh >= 0.35) {
          b = {
            left: ((Math.max(0, x0 - step) / vw) * 100).toFixed(2) + '%',
            top: ((Math.max(0, y0 - step) / vh) * 100).toFixed(2) + '%',
            width: ((Math.min(vw, x1 + 2 * step) - Math.max(0, x0 - step)) / vw * 100).toFixed(2) + '%',
            height: ((Math.min(vh, y1 + 2 * step) - Math.max(0, y0 - step)) / vh * 100).toFixed(2) + '%',
          };
        }
      }
    } catch { /* mock DOM without 2d canvas */ }
    o._inkActionBox = b;
    o._inkActionSig = sig;
  }
  if (b) Object.assign(wrap.style, b);
  else Object.assign(wrap.style, { left: '0%', top: '0%', width: '100%', height: '100%' });
}

/** Adds top-left "Görseli değiştir" and bottom-right "Rötuş" pills onto stage image objects. */
export function attachImageActionPills(o, st) {
  if (!isRetouchableObj(o) || !o.el || typeof document === 'undefined') return;
  if (o.el.querySelector('.ae-img-actions')) { syncImageActionBounds(o); return; }
  const swallow = (e) => { e.stopPropagation(); };
  const stopDown = (e) => { e.stopPropagation(); e.preventDefault(); };
  const btnRep = h('button', {
    type: 'button',
    class: 'ae-img-pill ae-pill-replace',
    'data-testid': 'ae-pill-replace',
    onpointerdown: stopDown,
    ondblclick: swallow,
    onclick: (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (o.placeholder || !isRetouchableObj(o)) return;
      st.select && st.select(o);
      st.pickImageFor && st.pickImageFor(o);
    },
  }, t('imgReplacePill'));
  const btnRetouch = h('button', {
    type: 'button',
    class: 'ae-img-pill ae-pill-retouch',
    'data-testid': 'ae-pill-retouch',
    onpointerdown: stopDown,
    ondblclick: swallow,
    onclick: (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (o.placeholder || !isRetouchableObj(o)) return;
      st.select && st.select(o);
      st.toggleRetouchPanel && st.toggleRetouchPanel(o);
    },
  }, t('imgRetouchPill'));
  const wrap = h('div', { class: 'ae-img-actions' }, btnRep, btnRetouch);
  o.el.append(wrap);
  syncImageActionBounds(o);
}

/** Updates or clears the live retouch canvas overlay inside an image stage object. */
export function syncObjRetouchPreview(o) {
  if (!o || !o.view) return;
  const cfg = normalizeRetouch(o._retouch);
  if (!cfg || o.placeholder || o.deleted || !isRetouchableObj(o)) {
    if (o._retouchCanvas) { o._retouchCanvas.remove(); o._retouchCanvas = null; }
    return;
  }
  const srcEl = o.type === 'photo'
    ? o.canvas
    : ((o._crop && o._rawImg && o._rawImg.im && o._rawImg.im.complete) ? o._rawImg.im : o.view.querySelector('img'));
  if (!srcEl) return;
  const natW = srcEl.naturalWidth || srcEl.width || 0;
  const natH = srcEl.naturalHeight || srcEl.height || 0;
  if (!natW || !natH) return;
  const scaleMax = 640 / Math.max(1, o.w, o.h);
  const scale = Math.min(Math.max(1.5, typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1.5), scaleMax);
  const cw = Math.max(8, Math.round(o.w * scale));
  const ch = Math.max(8, Math.round(o.h * scale));
  let cv = o._retouchCanvas;
  if (!cv) {
    cv = h('canvas', { class: 'ae-retouch-canvas' });
    o._retouchCanvas = cv;
    o.view.append(cv);
  }
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, cw, ch);
  if (o.type === 'img' && o._crop && o._rawImg && srcEl === o._rawImg.im) {
    const sx = cw / Math.max(1, o.w), sy = ch / Math.max(1, o.h);
    ctx.drawImage(srcEl, o._crop.ox * sx, o._crop.oy * sy, o._crop.iw * sx, o._crop.ih * sy);
  } else {
    ctx.drawImage(srcEl, 0, 0, cw, ch);
  }
  const id = ctx.getImageData(0, 0, cw, ch);
  applyRetouchPixels(id.data, cw, ch, cfg);
  ctx.putImageData(id, 0, 0);
}

/** Wires the collapsible right-side Retouch slider panel next to the Düzenle stage. */
export function setupAeRetouch(st, { stageRow }) {
  let target = null;
  const sliders = {};
  const specs = [
    { key: 'brightness', label: t('retouchBrightness'), min: -100, max: 100, unit: '' },
    { key: 'contrast', label: t('retouchContrast'), min: -100, max: 100, unit: '' },
    { key: 'saturation', label: t('retouchSaturation'), min: -100, max: 100, unit: '' },
    { key: 'vignette', label: t('retouchVignette'), min: 0, max: 100, unit: '%' },
  ];
  const fmtVal = (key, v, unit) => (key !== 'vignette' && v > 0 ? `+${v}${unit}` : `${v}${unit}`);
  const loadValues = (o) => {
    const cfg = normalizeRetouch(o && o._retouch) || DEFAULT_RETOUCH;
    for (const sp of specs) {
      const val = cfg[sp.key] || 0;
      sliders[sp.key].inp.value = String(val);
      sliders[sp.key].val.textContent = fmtVal(sp.key, val, sp.unit);
    }
  };
  const readValues = () => normalizeRetouch({
    brightness: Number(sliders.brightness.inp.value),
    contrast: Number(sliders.contrast.inp.value),
    saturation: Number(sliders.saturation.inp.value),
    vignette: Number(sliders.vignette.inp.value),
  });
  const setOpenObj = (o) => {
    if (target && target.el) target.el.classList.remove('retouch-open');
    target = (isRetouchableObj(o) && !o.deleted && !o.placeholder) ? o : null;
    if (target && target.el) target.el.classList.add('retouch-open');
    panel.hidden = !target;
    if (target) loadValues(target);
  };
  const closeBtn = h('button', {
    type: 'button',
    class: 'ae-retouch-close',
    'aria-label': t('close'),
    onclick: () => setOpenObj(null),
  }, '×');
  const rowsEl = h('div', { class: 'ae-retouch-rows' });
  for (const sp of specs) {
    const valEl = h('span', { class: 'ae-retouch-val' }, fmtVal(sp.key, 0, sp.unit));
    const inp = h('input', {
      type: 'range',
      min: String(sp.min),
      max: String(sp.max),
      step: '1',
      value: '0',
      'data-testid': 'ae-retouch-' + sp.key,
    });
    inp.addEventListener('input', () => {
      const cur = Number(inp.value) || 0;
      valEl.textContent = fmtVal(sp.key, cur, sp.unit);
      if (!target) return;
      target._retouch = readValues();
      syncObjRetouchPreview(target);
    });
    inp.addEventListener('change', () => {
      if (!target) return;
      target._retouch = readValues();
      syncObjRetouchPreview(target);
      st.commitSnap && st.commitSnap();
    });
    sliders[sp.key] = { inp, val: valEl };
    rowsEl.append(h('label', { class: 'ae-retouch-row' },
      h('div', { class: 'ae-retouch-lab' }, h('span', null, sp.label), valEl),
      inp));
  }
  const resetBtn = h('button', {
    type: 'button',
    class: 'btn ae-retouch-reset',
    'data-testid': 'ae-retouch-reset',
    onclick: () => {
      if (!target) return;
      target._retouch = null;
      loadValues(target);
      syncObjRetouchPreview(target);
      st.commitSnap && st.commitSnap();
    },
  }, t('retouchReset'));
  const panel = h('aside', { class: 'ae-retouch-panel', hidden: true, 'data-testid': 'ae-retouch-panel' },
    h('div', { class: 'ae-retouch-head' }, h('span', null, t('retouchTitle')), closeBtn),
    rowsEl,
    resetBtn);
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  stageRow.append(panel);

  Object.assign(st, {
    toggleRetouchPanel(o) {
      if (!isRetouchableObj(o) || o.deleted || o.placeholder) { setOpenObj(null); return; }
      setOpenObj(target === o && !panel.hidden ? null : o);
    },
    syncRetouchSelection(sel) {
      if (panel.hidden) return;
      if (!isRetouchableObj(sel) || sel.deleted || sel.placeholder) { setOpenObj(null); return; }
      setOpenObj(sel);
    },
    closeRetouchPanel() { setOpenObj(null); },
  });
}

function loadImgElement(dataUrl) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = dataUrl;
  });
}

/** Bakes active retouch parameters into image pixels on Uygula; skips identity objects strictly. */
export async function bakeRetouchedObjects(st) {
  const { objs } = st;
  const session = st.session || (st.app && st.app.session);
  for (const o of objs) {
    if (o.deleted || o.placeholder || !isRetouchableObj(o)) continue;
    const cfg = normalizeRetouch(o._retouch);
    if (!cfg) continue;
    if (o.type === 'img' && o.img && o.img.dataUrl) {
      const im = await loadImgElement(o.img.dataUrl);
      const cw = im.naturalWidth || Math.max(1, Math.round(o.w * 3));
      const ch = im.naturalHeight || Math.max(1, Math.round(o.h * 3));
      const cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(im, 0, 0, cw, ch);
      const id = g.getImageData(0, 0, cw, ch);
      applyRetouchPixels(id.data, cw, ch, cfg);
      g.putImageData(id, 0, 0);
      o.img = { ...o.img, dataUrl: cv.toDataURL('image/png'), rawDataUrl: undefined, crop: undefined };
      o._rawImg = null;
      o._crop = null;
    } else if (o.type === 'photo' && st.partOf && session && st.an && st.page) {
      const part = st.partOf(o);
      const s = Math.min(4, Math.sqrt(12e6 / Math.max(1, o.w * o.h)));
      const cv = document.createElement('canvas');
      await renderPartPreview(session, st.an, st.page, part, s, cv, { transparent: true });
      if (!cv.width || !cv.height) continue;
      const g = cv.getContext('2d', { willReadFrequently: true });
      const id = g.getImageData(0, 0, cv.width, cv.height);
      applyRetouchPixels(id.data, cv.width, cv.height, cfg);
      g.putImageData(id, 0, 0);
      o.type = 'img';
      o.img = { dataUrl: cv.toDataURL('image/png'), anchor: 0, wrap: false, width: 1 };
      o.keep = [];
      o.keepG = [];
      o.full = null;
    }
  }
}
