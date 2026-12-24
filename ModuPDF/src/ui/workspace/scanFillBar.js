// Fixed color bar anchored under (or above, if near page bottom) a vacated
// Paint-mode cutout hole. Shows White + top 3 surrounding dominant colors +
// custom color picker + Confirm button; stays open through live color tries
// and Ctrl+Z until the user explicitly confirms (or the hole is undone / mode changes).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { clusterDominantColors, composeRegion } from './compose.js';

let activeBar = null;

export function closeScanFillBar() {
  if (activeBar) {
    activeBar.destroy();
    activeBar = null;
  }
}

export function syncScanFillBar(page = null) {
  if (!activeBar) return;
  if (page && activeBar.page.id !== page.id) return;
  activeBar.sync();
}

const toHex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export function parseHexRgb(hx) {
  if (typeof hx !== 'string' || !/^#[0-9a-f]{6}$/i.test(hx.trim())) return null;
  const s = hx.trim();
  return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
}
const rgbDist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

function sampleRingDominantColors(view, rect, maxColors = 3) {
  if (!view || !view.page || !rect || typeof document === 'undefined') return [];
  const pw = Math.max(1, view.page.w || 595), ph = Math.max(1, view.page.h || 842);
  const pad = Math.min(22, Math.max(8, Math.min(rect.w, rect.h) * 0.25));
  const rawSrc = (view.orig && view.orig.width > 4 && view.orig.height > 4) ? view.orig
    : ((view.base && view.base.width > 4 && view.base.height > 4) ? view.base : null);
  let tempComposed = null;
  const src = rawSrc || (() => {
    try {
      tempComposed = composeRegion(view, { x: 0, y: 0, w: pw, h: ph }, 1, view.base, { excludeCutouts: true });
      return tempComposed;
    } catch { return null; }
  })();
  if (!src) return [];
  const scX = src.width / pw, scY = src.height / ph;
  const ox0 = Math.max(0, Math.floor((rect.x - pad) * scX));
  const oy0 = Math.max(0, Math.floor((rect.y - pad) * scY));
  const ox1 = Math.min(src.width, Math.ceil((rect.x + rect.w + pad) * scX));
  const oy1 = Math.min(src.height, Math.ceil((rect.y + rect.h + pad) * scY));
  const W = ox1 - ox0, H = oy1 - oy0;
  if (W < 2 || H < 2) return [];
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, ox0, oy0, W, H, 0, 0, W, H);
  // Clear inner hole pixels so only the surrounding ring contributes
  const ix0 = Math.max(0, Math.floor(rect.x * scX) - ox0);
  const iy0 = Math.max(0, Math.floor(rect.y * scY) - oy0);
  const ix1 = Math.min(W, Math.ceil((rect.x + rect.w) * scX) - ox0);
  const iy1 = Math.min(H, Math.ceil((rect.y + rect.h) * scY) - oy0);
  if (ix1 > ix0 && iy1 > iy0) ctx.clearRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
  const data = ctx.getImageData(0, 0, W, H).data;
  c.width = 0; c.height = 0;
  if (tempComposed) { tempComposed.width = 0; tempComposed.height = 0; }
  const raw = clusterDominantColors(data, W, H, maxColors + 3);
  const white = [255, 255, 255];
  const out = [];
  for (const rgb of raw) {
    if (rgbDist(rgb, white) < 18) continue;
    if (out.some((k) => rgbDist(k, rgb) < 24)) continue;
    out.push(rgb);
    if (out.length >= maxColors) break;
  }
  return out;
}

function currentHoleFill(page, holeId) {
  const e = (page && page.erase || []).find((x) => x && x._scanHoleId === holeId);
  if (!e) return null;
  if (e.fill && e.fill.type === 'solid' && Array.isArray(e.fill.c)) return e.fill.c;
  if (e.mode === 'transparent') return 'transparent';
  return [255, 255, 255];
}

export function openScanFillBar(app, page, holeId, rect) {
  closeScanFillBar();
  if (!app || !page || !holeId || !rect || typeof document === 'undefined') return null;
  const view = app.workspace && app.workspace.view ? app.workspace.view(page.id) : null;
  if (!view || !view.el) return null;

  const surr = sampleRingDominantColors(view, rect, 3);
  const swatchesData = [[255, 255, 255], ...surr];

  const bar = h('div', {
    class: 'scan-fill-bar',
    'data-testid': 'scan-fill-bar',
    onpointerdown: (e) => e.stopPropagation(),
    onclick: (e) => e.stopPropagation(),
  });
  const swatchBtns = [];

  const applyTransparent = () => {
    if (currentHoleFill(page, holeId) === 'transparent') return;
    app.controller.setScanHoleFill(page, holeId, 'transparent');
  };
  const applyColor = (rgb) => {
    if (!Array.isArray(rgb) || rgb.length < 3 || rgb.some((v) => !Number.isFinite(v))) return;
    const clamped = rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))));
    const cur = currentHoleFill(page, holeId);
    if (Array.isArray(cur) && rgbDist(cur, clamped) === 0) return;
    const isWhite = rgbDist(clamped, [255, 255, 255]) <= 4;
    app.controller.setScanHoleFill(page, holeId, isWhite ? 'white' : { type: 'solid', c: clamped });
  };

  const transBtn = h('button', {
    type: 'button',
    class: 'sfb-swatch is-transparent',
    'data-testid': 'sfb-transparent',
    title: t('scanFillTransparent'),
    'aria-label': t('scanFillTransparent'),
    onclick: (e) => { e.stopPropagation(); applyTransparent(); },
  });
  bar.append(transBtn);

  for (let i = 0; i < swatchesData.length; i++) {
    const rgb = swatchesData[i];
    const hex = toHex(rgb);
    const btn = h('button', {
      type: 'button',
      class: 'sfb-swatch' + (i === 0 ? ' is-white' : ''),
      title: i === 0 ? t('whiteBg') : hex.toUpperCase(),
      style: { backgroundColor: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})` },
      onclick: (e) => { e.stopPropagation(); applyColor(rgb); },
    });
    swatchBtns.push({ btn, rgb });
    bar.append(btn);
  }

  const onCustomPick = (e) => {
    const rgb = parseHexRgb(e && e.target && e.target.value);
    if (rgb) applyColor(rgb);
  };
  const customInp = h('input', {
    type: 'color',
    class: 'sfb-native',
    value: toHex(Array.isArray(currentHoleFill(page, holeId)) ? currentHoleFill(page, holeId) : [255, 255, 255]),
    oninput: onCustomPick,
    onchange: onCustomPick,
  });
  const customBtn = h('label', { class: 'sfb-custom', title: t('coverPickCustom') }, '+', customInp);
  const okBtn = h('button', {
    type: 'button',
    class: 'sfb-ok',
    'data-testid': 'sfb-confirm',
    onclick: (e) => { e.stopPropagation(); closeScanFillBar(); },
  }, '✓ ' + t('scanFillConfirm'));

  bar.append(customBtn, okBtn);
  view.el.append(bar);

  const position = () => {
    const curView = app.workspace && app.workspace.view ? app.workspace.view(page.id) : null;
    if (!curView || !curView.el || !bar.isConnected) return;
    if (bar.parentNode !== curView.el) curView.el.append(bar);
    const z = curView.z || 1;
    const pw = (page.w || 595) * z, ph = (page.h || 842) * z;
    const bw = bar.offsetWidth || 196, bh = bar.offsetHeight || 36;
    const belowY = (rect.y + rect.h) * z + 6;
    const aboveY = rect.y * z - bh - 6;
    // Flip above the vacated region if placing below would go near/past page bottom
    const top = (belowY + bh + 4 <= ph || aboveY < 4) ? Math.min(ph - bh - 4, belowY) : aboveY;
    const left = Math.max(4, Math.min(pw - bw - 4, rect.x * z + (rect.w * z - bw) * 0.5));
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(Math.max(4, top))}px`;
  };

  const sync = () => {
    const cur = currentHoleFill(page, holeId);
    if (!cur) { closeScanFillBar(); return; }
    transBtn.classList.toggle('active', cur === 'transparent');
    for (const s of swatchBtns) {
      s.btn.classList.toggle('active', Array.isArray(cur) && rgbDist(s.rgb, cur) <= 6);
    }
    if (Array.isArray(cur) && (typeof document === 'undefined' || document.activeElement !== customInp)) {
      customInp.value = toHex(cur);
    }
    position();
  };

  const watchedIds = app.session && app.session.selection && app.session.selection.pageId === page.id && app.session.selection.ids.size
    ? new Set(app.session.selection.ids) : null;
  const onSelChange = () => {
    const sel = app.session && app.session.selection;
    if (!sel || sel.pageId !== page.id || sel.ids.size === 0) { closeScanFillBar(); return; }
    if (watchedIds && ![...watchedIds].some((id) => sel.ids.has(id))) closeScanFillBar();
  };
  const offSel = app.bus && app.bus.on ? app.bus.on('selection', onSelChange) : null;
  const onKey = (e) => {
    if (e.key === 'Enter' && !document.querySelector('.modal-back')) {
      e.preventDefault();
      closeScanFillBar();
    }
  };
  window.addEventListener('keydown', onKey, true);

  const api = {
    page,
    holeId,
    rect,
    el: bar,
    sync,
    position,
    destroy() {
      window.removeEventListener('keydown', onKey, true);
      if (typeof offSel === 'function') offSel();
      bar.remove();
      if (activeBar === api) activeBar = null;
    },
  };
  activeBar = api;
  sync();
  requestAnimationFrame(position);
  return api;
}
