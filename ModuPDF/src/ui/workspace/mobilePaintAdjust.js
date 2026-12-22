// Mobile-only pre-cutout adjustment overlay for Paint mode (Görsel Modu):
//  1) Dikdörtgen: 8 finger-friendly corner/edge handles + drag-inside to nudge + [✓ Kes | İptal].
//  2) Serbest: 6-12 evenly spaced draggable dots connected by a smooth closed Catmull-Rom spline
//     so pulling any dot inward/outward smoothly bends the selection curve before cutting.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { syncPaintSelToolbar } from './paintSelToolbar.js';

const HD = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN_RECT = 8;

let activeAdjust = null;

export function closeMobilePaintAdjust() {
  if (activeAdjust) {
    activeAdjust.destroy();
    activeAdjust = null;
  }
}

/**
 * Resamples a closed polygon into `count` (6..12) evenly spaced control points along arc length,
 * scaled to screen zoom `z` so touch dots stay >= ~44 px apart and never crowd on small drawings.
 */
export function resampleClosedControlPoints(rawPts, z = 1, { minPts = 6, maxPts = 12, minScreenSpacing = 44 } = {}) {
  const src = (rawPts || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (src.length < 3) return src.map((p) => ({ x: p.x, y: p.y }));
  const segs = [];
  let total = 0;
  for (let i = 0; i < src.length; i++) {
    const a = src[i], b = src[(i + 1) % src.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push({ a, b, start: total, len });
    total += len;
  }
  if (total < 1e-3) return src.slice(0, minPts).map((p) => ({ x: p.x, y: p.y }));
  const perimPx = total * Math.max(0.25, Number(z) || 1);
  const count = Math.max(minPts, Math.min(maxPts, Math.round(perimPx / minScreenSpacing)));
  const step = total / count;
  const out = [];
  let si = 0;
  for (let k = 0; k < count; k++) {
    const d = k * step;
    while (si < segs.length - 1 && segs[si].start + segs[si].len < d) si++;
    const s = segs[si];
    const f = s.len > 1e-6 ? Math.max(0, Math.min(1, (d - s.start) / s.len)) : 0;
    out.push({ x: s.a.x + (s.b.x - s.a.x) * f, y: s.a.y + (s.b.y - s.a.y) * f });
  }
  return out;
}

/**
 * Evaluates a smooth C1 closed Catmull-Rom spline passing directly through every control point.
 */
export function evalClosedCatmullRom(ctrlPts, stepsPerSeg = 10, bounds = null) {
  const n = ctrlPts ? ctrlPts.length : 0;
  if (n < 3) return (ctrlPts || []).map((p) => ({ x: p.x, y: p.y }));
  const clamp = (x, y) => (bounds
    ? { x: Math.max(0, Math.min(bounds.w, x)), y: Math.max(0, Math.min(bounds.h, y)) }
    : { x, y });
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = ctrlPts[(i - 1 + n) % n];
    const p1 = ctrlPts[i];
    const p2 = ctrlPts[(i + 1) % n];
    const p3 = ctrlPts[(i + 2) % n];
    for (let s = 0; s < stepsPerSeg; s++) {
      const u = s / stepsPerSeg;
      const u2 = u * u, u3 = u2 * u;
      const x = 0.5 * (
        2 * p1.x
        + (-p0.x + p2.x) * u
        + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2
        + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3
      );
      const y = 0.5 * (
        2 * p1.y
        + (-p0.y + p2.y) * u
        + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2
        + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3
      );
      out.push(clamp(x, y));
    }
  }
  return out;
}

function boundsOfPts(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

function buildActionBar(onCut, onCancel) {
  const okBtn = h('button', {
    type: 'button', class: 'btn primary mpa-ok', 'data-testid': 'mpa-cut',
    onpointerdown: (e) => e.stopPropagation(),
    onclick: (e) => { e.stopPropagation(); onCut(); },
    html: icon('check', 'icon icon-sm') + `<span>${t('ctxCut')}</span>`,
  });
  const noBtn = h('button', {
    type: 'button', class: 'btn mpa-cancel', 'data-testid': 'mpa-cancel',
    onpointerdown: (e) => e.stopPropagation(),
    onclick: (e) => { e.stopPropagation(); onCancel(); },
  }, t('cancel'));
  return h('div', {
    class: 'mpa-bar', 'data-testid': 'mpa-bar',
    onpointerdown: (e) => e.stopPropagation(),
  }, noBtn, okBtn);
}

function resetMobilePan(app) {
  if (app && app.isMobileUi && app.isMobileUi()) {
    app._paintSelMode = 'pan';
    syncPaintSelToolbar(app);
  }
}

export function openMobilePaintRectAdjust(view, app, page, initRect) {
  closeMobilePaintAdjust();
  if (!view || !view.el || !page || !initRect) return null;
  const pw = page.w || 595, ph = page.h || 842;
  const r = {
    x: Math.max(0, Math.min(pw - MIN_RECT, initRect.x)),
    y: Math.max(0, Math.min(ph - MIN_RECT, initRect.y)),
    w: Math.max(MIN_RECT, Math.min(pw - initRect.x, initRect.w)),
    h: Math.max(MIN_RECT, Math.min(ph - initRect.y, initRect.h)),
  };

  const shade = h('div', { class: 'mpa-shade' });
  const frame = h('div', { class: 'mpa-rect', 'data-testid': 'mpa-rect' });

  const render = () => {
    const z = view.z || 1;
    Object.assign(frame.style, {
      left: r.x * z + 'px', top: r.y * z + 'px',
      width: r.w * z + 'px', height: r.h * z + 'px',
    });
    const x0 = r.x * z, y0 = r.y * z, x1 = (r.x + r.w) * z, y1 = (r.y + r.h) * z;
    shade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x0}px ${y0}px, ${x0}px ${y1}px, ${x1}px ${y1}px, ${x1}px ${y0}px, ${x0}px ${y0}px)`;
  };

  const startDrag = (e, mode) => {
    e.stopPropagation();
    e.preventDefault();
    const z = view.z || 1;
    const x0 = e.clientX, y0 = e.clientY;
    const r0 = { ...r };
    const tgt = e.currentTarget;
    try { tgt.setPointerCapture(e.pointerId); } catch { /* */ }
    const mv = (ev) => {
      const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
      if (mode === 'move') {
        r.x = Math.max(0, Math.min(pw - r0.w, r0.x + dx));
        r.y = Math.max(0, Math.min(ph - r0.h, r0.y + dy));
      } else {
        let { x, y, w, h: hh } = r0;
        if (mode.includes('w')) { const nx = Math.max(0, Math.min(x + w - MIN_RECT, x + dx)); w += x - nx; x = nx; }
        if (mode.includes('e')) w = Math.max(MIN_RECT, Math.min(pw - x, w + dx));
        if (mode.includes('n')) { const ny = Math.max(0, Math.min(y + hh - MIN_RECT, y + dy)); hh += y - ny; y = ny; }
        if (mode.includes('s')) hh = Math.max(MIN_RECT, Math.min(ph - y, hh + dy));
        r.x = x; r.y = y; r.w = w; r.h = hh;
      }
      render();
    };
    const up = () => {
      tgt.removeEventListener('pointermove', mv);
      tgt.removeEventListener('pointerup', up);
      tgt.removeEventListener('pointercancel', up);
      try { tgt.releasePointerCapture(e.pointerId); } catch { /* */ }
    };
    tgt.addEventListener('pointermove', mv);
    tgt.addEventListener('pointerup', up);
    tgt.addEventListener('pointercancel', up);
  };

  frame.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.mpa-h')) return;
    startDrag(e, 'move');
  });
  for (const hd of HD) {
    const k = h('div', { class: 'mpa-h crop-h ' + hd, 'data-testid': 'mpa-h-' + hd });
    k.addEventListener('pointerdown', (e) => startDrag(e, hd));
    frame.append(k);
  }

  const cancel = () => { closeMobilePaintAdjust(); resetMobilePan(app); };
  const apply = async () => {
    const finalRect = { ...r };
    closeMobilePaintAdjust();
    if (app && app.textOnlyMode && app.setTextOnlyMode) app.setTextOnlyMode(false);
    if (finalRect.w >= 4 && finalRect.h >= 4 && app.extractScanRegion) {
      await app.extractScanRegion(page, finalRect, { eraseUnder: false, keepCutout: true, anchor: null });
    }
    resetMobilePan(app);
  };

  const bar = buildActionBar(apply, cancel);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply(); }
  };

  view.el.append(shade, frame);
  document.body.append(bar);
  document.addEventListener('keydown', onKey, true);
  render();

  const api = {
    destroy() {
      document.removeEventListener('keydown', onKey, true);
      shade.remove();
      frame.remove();
      bar.remove();
      if (activeAdjust === api) activeAdjust = null;
    },
  };
  activeAdjust = api;
  return api;
}

export function openMobilePaintLassoAdjust(view, app, page, rawPts) {
  closeMobilePaintAdjust();
  if (!view || !view.el || !page || !rawPts || rawPts.length < 3) return null;
  const pw = page.w || 595, ph = page.h || 842;
  const z0 = view.z || 1;
  const ctrl = resampleClosedControlPoints(rawPts, z0);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mpa-svg');
  svg.setAttribute('data-testid', 'mpa-lasso-svg');
  const veilPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  veilPath.setAttribute('fill', 'rgba(15,23,42,0.42)');
  veilPath.setAttribute('fill-rule', 'evenodd');
  const hitPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  hitPath.setAttribute('class', 'mpa-hit');
  hitPath.setAttribute('fill', 'rgba(37,99,235,0.08)');
  hitPath.setAttribute('stroke', '#2563eb');
  hitPath.setAttribute('stroke-width', '2.2');
  hitPath.setAttribute('stroke-dasharray', '6 4');
  hitPath.setAttribute('stroke-linejoin', 'round');
  svg.append(veilPath, hitPath);

  const dotsLayer = h('div', { class: 'mpa-dots', 'data-testid': 'mpa-dots' });
  const dotEls = [];

  const render = () => {
    const z = view.z || 1;
    const W = pw * z, H = ph * z;
    svg.setAttribute('width', String(Math.ceil(W)));
    svg.setAttribute('height', String(Math.ceil(H)));
    const dense = evalClosedCatmullRom(ctrl, 10, { w: pw, h: ph });
    const innerD = dense.map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * z).toFixed(1)} ${(p.y * z).toFixed(1)}`).join(' ') + ' Z';
    const outerD = `M 0 0 H ${W.toFixed(1)} V ${H.toFixed(1)} H 0 Z`;
    veilPath.setAttribute('d', `${outerD} ${innerD}`);
    hitPath.setAttribute('d', innerD);
    ctrl.forEach((p, idx) => {
      const d = dotEls[idx];
      if (d) { d.style.left = p.x * z + 'px'; d.style.top = p.y * z + 'px'; }
    });
  };

  // Drag inside the spline polygon to nudge the entire selection smoothly
  hitPath.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    const z = view.z || 1;
    const x0 = e.clientX, y0 = e.clientY;
    const snap = ctrl.map((p) => ({ x: p.x, y: p.y }));
    const b0 = boundsOfPts(snap);
    try { hitPath.setPointerCapture(e.pointerId); } catch { /* */ }
    const mv = (ev) => {
      const rawDx = (ev.clientX - x0) / z, rawDy = (ev.clientY - y0) / z;
      const dx = Math.max(-b0.x, Math.min(pw - (b0.x + b0.w), rawDx));
      const dy = Math.max(-b0.y, Math.min(ph - (b0.y + b0.h), rawDy));
      for (let i = 0; i < ctrl.length; i++) {
        ctrl[i].x = snap[i].x + dx;
        ctrl[i].y = snap[i].y + dy;
      }
      render();
    };
    const up = () => {
      hitPath.removeEventListener('pointermove', mv);
      hitPath.removeEventListener('pointerup', up);
      hitPath.removeEventListener('pointercancel', up);
      try { hitPath.releasePointerCapture(e.pointerId); } catch { /* */ }
    };
    hitPath.addEventListener('pointermove', mv);
    hitPath.addEventListener('pointerup', up);
    hitPath.addEventListener('pointercancel', up);
  });

  // Draggable spline control dots
  ctrl.forEach((pt, idx) => {
    const dot = h('button', {
      type: 'button',
      class: 'mpa-dot',
      'data-testid': 'mpa-dot-' + idx,
      'aria-label': String(idx + 1),
    });
    dot.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      dot.classList.add('dragging');
      try { dot.setPointerCapture(e.pointerId); } catch { /* */ }
      const mv = (ev) => {
        const vr = view.el.getBoundingClientRect();
        const z = view.z || 1;
        ctrl[idx].x = Math.max(0, Math.min(pw, (ev.clientX - vr.left) / z));
        ctrl[idx].y = Math.max(0, Math.min(ph, (ev.clientY - vr.top) / z));
        render();
      };
      const up = () => {
        dot.classList.remove('dragging');
        dot.removeEventListener('pointermove', mv);
        dot.removeEventListener('pointerup', up);
        dot.removeEventListener('pointercancel', up);
        try { dot.releasePointerCapture(e.pointerId); } catch { /* */ }
      };
      dot.addEventListener('pointermove', mv);
      dot.addEventListener('pointerup', up);
      dot.addEventListener('pointercancel', up);
    });
    dotEls.push(dot);
    dotsLayer.append(dot);
  });

  const cancel = () => { closeMobilePaintAdjust(); resetMobilePan(app); };
  const apply = async () => {
    const poly = evalClosedCatmullRom(ctrl, 10, { w: pw, h: ph });
    const rect = boundsOfPts(poly);
    closeMobilePaintAdjust();
    if (app && app.textOnlyMode && app.setTextOnlyMode) app.setTextOnlyMode(false);
    if (rect.w >= 4 && rect.h >= 4 && app.extractScanRegion) {
      await app.extractScanRegion(page, rect, { eraseUnder: false, keepCutout: true, poly });
    }
    resetMobilePan(app);
  };

  const bar = buildActionBar(apply, cancel);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply(); }
  };

  view.el.append(svg, dotsLayer);
  document.body.append(bar);
  document.addEventListener('keydown', onKey, true);
  render();

  const api = {
    destroy() {
      document.removeEventListener('keydown', onKey, true);
      svg.remove();
      dotsLayer.remove();
      bar.remove();
      if (activeAdjust === api) activeAdjust = null;
    },
  };
  activeAdjust = api;
  return api;
}
