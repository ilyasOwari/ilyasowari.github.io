// Feature-detected polyfill for SVG url(#...) CanvasRenderingContext2D.filter
// used by pdf.js to compose /SMask /Luminosity and alpha transfer masks.
// Browsers that apply SVG luminanceToAlpha natively (Chrome, Firefox, Edge)
// return immediately with zero prototype patches.

let installed = false;
const filterCache = new WeakMap();

export function parseTableValuesLut(attrStr) {
  if (!attrStr) return null;
  const vals = String(attrStr).trim().split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v));
  if (vals.length < 2) return null;
  const n = vals.length - 1;
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    const k = Math.min(n - 1, Math.floor(c * n));
    const t = c * n - k;
    const v = vals[k] + t * (vals[k + 1] - vals[k]);
    lut[i] = Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  return lut;
}

export function applyLuminosityMaskPixels(rgba, isLuminosity, tableLut = null) {
  for (let i = 0; i < rgba.length; i += 4) {
    let v;
    if (isLuminosity) {
      v = Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]);
      if (rgba[i + 3] < 255) v = Math.round(v * (rgba[i + 3] / 255));
    } else {
      v = rgba[i + 3];
    }
    if (tableLut) v = tableLut[v];
    rgba[i + 3] = v;
  }
  return rgba;
}

function probeNativeSvgCanvasFilter() {
  const ns = 'http://www.w3.org/2000/svg';
  const root = document.body || document.documentElement;
  if (!root) return true;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none';
  const defs = document.createElementNS(ns, 'defs');
  const flt = document.createElementNS(ns, 'filter');
  flt.setAttribute('id', '__pf_lum_probe');
  const cm = document.createElementNS(ns, 'feColorMatrix');
  cm.setAttribute('type', 'luminanceToAlpha');
  flt.appendChild(cm);
  defs.appendChild(flt);
  svg.appendChild(defs);
  root.appendChild(svg);
  try {
    const s = document.createElement('canvas');
    s.width = 2; s.height = 2;
    const sCtx = s.getContext('2d');
    if (!sCtx) return true;
    sCtx.fillStyle = '#000000';
    sCtx.fillRect(0, 0, 2, 2);
    const d = document.createElement('canvas');
    d.width = 2; d.height = 2;
    const dCtx = d.getContext('2d');
    if (!dCtx) return true;
    dCtx.filter = 'url(#__pf_lum_probe)';
    dCtx.drawImage(s, 0, 0);
    return dCtx.getImageData(0, 0, 1, 1).data[3] === 0;
  } catch {
    return false;
  } finally {
    svg.remove();
  }
}

function getParsedFilterSpec(filterEl) {
  let spec = filterCache.get(filterEl);
  if (spec) return spec;
  const isLum = !!filterEl.querySelector('feColorMatrix[type="luminanceToAlpha"]');
  const funcA = filterEl.querySelector('feFuncA[type="table"]');
  const lut = funcA ? parseTableValuesLut(funcA.getAttribute('tableValues')) : null;
  spec = { isLum, lut };
  filterCache.set(filterEl, spec);
  return spec;
}

export function installSmaskFilterPolyfill() {
  if (installed) return;
  if (typeof document === 'undefined' || typeof CanvasRenderingContext2D === 'undefined') return;
  installed = true;
  if (probeNativeSvgCanvasFilter()) return;

  const P = CanvasRenderingContext2D.prototype;
  const origSave = P.save;
  const origRestore = P.restore;
  const origDrawImage = P.drawImage;
  const nativeFilterDesc = Object.getOwnPropertyDescriptor(P, 'filter');
  const ctxFilter = new WeakMap();
  const ctxStack = new WeakMap();
  let scratch = null;

  Object.defineProperty(P, 'filter', {
    configurable: true,
    enumerable: true,
    get() {
      const val = ctxFilter.get(this);
      if (val !== undefined) return val;
      return nativeFilterDesc && nativeFilterDesc.get ? nativeFilterDesc.get.call(this) : 'none';
    },
    set(v) {
      const s = String(v == null ? 'none' : v);
      ctxFilter.set(this, s);
      if (nativeFilterDesc && nativeFilterDesc.set) {
        try { nativeFilterDesc.set.call(this, s); } catch { /* ignore unsupported */ }
      }
    },
  });

  P.save = function () {
    let st = ctxStack.get(this);
    if (!st) { st = []; ctxStack.set(this, st); }
    st.push(ctxFilter.get(this) || 'none');
    return origSave.call(this);
  };

  P.restore = function () {
    const st = ctxStack.get(this);
    if (st && st.length) ctxFilter.set(this, st.pop());
    return origRestore.call(this);
  };

  P.drawImage = function (img, ...args) {
    if (this.globalCompositeOperation !== 'destination-in') {
      return origDrawImage.call(this, img, ...args);
    }
    const fStr = ctxFilter.get(this) || '';
    const match = fStr ? fStr.match(/url\([^#)]*#([^)'"]+)\)/) : null;
    const filterEl = match ? document.getElementById(match[1]) : null;
    if (!filterEl) return origDrawImage.call(this, img, ...args);
    const spec = getParsedFilterSpec(filterEl);
    if (!spec.isLum && !spec.lut) return origDrawImage.call(this, img, ...args);

    const iw = img.width || img.naturalWidth || 0;
    const ih = img.height || img.naturalHeight || 0;
    let sx = 0, sy = 0, sw = iw, sh = ih, dx = 0, dy = 0, dw = iw, dh = ih;
    if (args.length === 2) [dx, dy] = args;
    else if (args.length === 4) [dx, dy, dw, dh] = args;
    else if (args.length >= 8) [sx, sy, sw, sh, dx, dy, dw, dh] = args;
    const cw = Math.max(1, Math.ceil(sw));
    const ch = Math.max(1, Math.ceil(sh));
    if (!iw || !ih || cw <= 0 || ch <= 0) return origDrawImage.call(this, img, ...args);

    if (!scratch) scratch = document.createElement('canvas');
    if (scratch.width !== cw) scratch.width = cw;
    if (scratch.height !== ch) scratch.height = ch;
    const sCtx = scratch.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return origDrawImage.call(this, img, ...args);
    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.globalAlpha = 1;
    sCtx.clearRect(0, 0, cw, ch);
    origDrawImage.call(sCtx, img, sx, sy, sw, sh, 0, 0, sw, sh);
    const imgData = sCtx.getImageData(0, 0, cw, ch);
    applyLuminosityMaskPixels(imgData.data, spec.isLum, spec.lut);
    sCtx.putImageData(imgData, 0, 0);

    const prevF = ctxFilter.get(this);
    ctxFilter.set(this, 'none');
    if (nativeFilterDesc && nativeFilterDesc.set) {
      try { nativeFilterDesc.set.call(this, 'none'); } catch { /* ignore */ }
    }
    try {
      return origDrawImage.call(this, scratch, 0, 0, cw, ch, dx, dy, dw, dh);
    } finally {
      ctxFilter.set(this, prevF || 'none');
      if (nativeFilterDesc && nativeFilterDesc.set) {
        try { nativeFilterDesc.set.call(this, prevF || 'none'); } catch { /* ignore */ }
      }
    }
  };
}
