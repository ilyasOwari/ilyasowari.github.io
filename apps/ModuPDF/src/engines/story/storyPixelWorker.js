// Phase 2 (Level 1.5) pure-pixel Web Worker for Story Mode.
// Runs exterior paper flood-fill, opaque-shape recovery, connected-component
// shape splitting (storySplit), and OffscreenCanvas PNG/JPEG island encoding
// completely off the UI Main Thread with zero pdf-lib / DOM duplication.
import { makeExteriorPaperTransparent, islandCropPlace } from './storyPixels.js';
import { splitPieces, keepShapesOpaque } from './storySplit.js';

async function blobToDataUrl(blob) {
  if (typeof FileReaderSync !== 'undefined') {
    return new FileReaderSync().readAsDataURL(blob);
  }
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
}

async function encodeOffscreen(offscreen, mime, quality) {
  if (typeof offscreen.convertToBlob === 'function') {
    const blob = await offscreen.convertToBlob(quality !== undefined ? { type: mime, quality } : { type: mime });
    const url = await blobToDataUrl(blob);
    offscreen.width = 0;
    offscreen.height = 0;
    return url;
  }
  const url = offscreen.toDataURL(mime, quality);
  offscreen.width = 0;
  offscreen.height = 0;
  return url;
}

const defaultCreateCanvas = (cw, ch) => new OffscreenCanvas(cw, ch);

async function cropIslandInWorker(rgba, w, h, pageW, pageH, seg, island, jpegQuality, createCanvas = defaultCreateCanvas) {
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const px0 = Math.max(0, Math.floor(island.x * sx)), py0 = Math.max(0, Math.floor(island.y * sy));
  const px1 = Math.min(w, Math.ceil((island.x + island.w) * sx)), py1 = Math.min(h, Math.ceil((island.y + island.h) * sy));
  const cw = Math.max(1, px1 - px0), ch = Math.max(1, py1 - py0);
  const off = createCanvas(cw, ch);
  const ctx = off.getContext('2d');
  const out = ctx.createImageData ? ctx.createImageData(cw, ch) : { data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch };
  const dst = out.data;
  let hasTransparency = false, opaqueCount = 0;
  for (let dy = 0; dy < ch; dy++) {
    const py = py0 + dy;
    const gy = Math.min(seg.gh - 1, Math.floor(py / sy));
    for (let dx = 0; dx < cw; dx++) {
      const px = px0 + dx;
      const gx = Math.min(seg.gw - 1, Math.floor(px / sx));
      const lbl = seg.labels[gy * seg.gw + gx];
      if (lbl > 0 && lbl !== island.id) { hasTransparency = true; continue; }
      const sOff = (py * w + px) * 4, dOff = (dy * cw + dx) * 4;
      const a = rgba[sOff + 3];
      if (a < 250) hasTransparency = true; else opaqueCount++;
      dst[dOff] = rgba[sOff]; dst[dOff + 1] = rgba[sOff + 1]; dst[dOff + 2] = rgba[sOff + 2]; dst[dOff + 3] = a;
    }
  }
  ctx.putImageData(out, 0, 0);
  const opaqueRatio = opaqueCount / Math.max(1, cw * ch);
  const useJpeg = !hasTransparency && opaqueRatio >= 0.98 && island.w >= 48 && island.h >= 48;
  return encodeOffscreen(off, useJpeg ? 'image/jpeg' : 'image/png', useJpeg ? jpegQuality : undefined);
}

function packSegForTransfer(seg) {
  const labelsBuf = seg.labels.buffer;
  const ownOpBuf = seg.ownOp.buffer;
  return {
    seg: { gw: seg.gw, gh: seg.gh, labelsBuf, ownOpBuf },
    transfers: labelsBuf === ownOpBuf ? [labelsBuf] : [labelsBuf, ownOpBuf],
  };
}

// Exported so Node.js tests execute the exact same Worker code path and verify
// full parity with main-thread splitPieces + stackPieces (including ownOp).
export async function processPixelWorkerTask(msg, { createCanvas = defaultCreateCanvas } = {}) {
  const { id, task, rgbaBuffer, w, h, pageW, pageH, pageArea, paperRgb, protPx, eraseRects, planLayer, quality } = msg || {};
  const rgba = new Uint8ClampedArray(rgbaBuffer);
  if (task === 'processBase') {
    const sx = w / pageW, sy = h / pageH;
    for (const er of eraseRects || []) {
      const x0 = Math.max(0, Math.floor((er.x0 + 1) * sx)), x1 = Math.min(w, Math.ceil((er.x1 - 1) * sx));
      const y0 = Math.max(0, Math.floor((er.y0 + 1) * sy)), y1 = Math.min(h, Math.ceil((er.y1 - 1) * sy));
      for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
        const p = (py * w + px) * 4; rgba[p] = 255; rgba[p + 1] = 255; rgba[p + 2] = 255; rgba[p + 3] = 255;
      }
    }
    if (paperRgb) {
      const alpha0 = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) alpha0[p] = rgba[p * 4 + 3];
      makeExteriorPaperTransparent(rgba, w, h, paperRgb, protPx || []);
      keepShapesOpaque(rgba, w, h, pageW, pageH, (planLayer && planLayer.objs) || [], alpha0, paperRgb);
    }
    const seg = splitPieces(rgba, w, h, pageW, pageH, planLayer);
    const isFullBackdrop = !paperRgb || seg.islands.some((isl) => isl.area >= pageArea * 0.68);
    if (isFullBackdrop) {
      const off = createCanvas(w, h);
      const ctx = off.getContext('2d');
      const img = typeof ImageData !== 'undefined' ? new ImageData(rgba, w, h) : { data: rgba, width: w, height: h };
      ctx.putImageData(img, 0, 0);
      ctx.save(); ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = paperRgb ? `rgb(${paperRgb.map((v) => Math.round(v)).join(',')})` : '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      const backdropDataUrl = await encodeOffscreen(off, 'image/jpeg', paperRgb ? 0.92 : 0.90);
      return { response: { id, ok: true, isFullBackdrop: true, backdropDataUrl }, transfers: [] };
    }
    const islands = [];
    for (const isl of seg.islands) {
      const dataUrl = await cropIslandInWorker(rgba, w, h, pageW, pageH, seg, isl, quality, createCanvas);
      islands.push({ ...isl, dataUrl, place: islandCropPlace(isl, w, h, pageW, pageH) });
    }
    const packed = packSegForTransfer(seg);
    return { response: { id, ok: true, isFullBackdrop: false, seg: packed.seg, islands }, transfers: packed.transfers };
  }

  // task === 'processFrames'
  const seg = splitPieces(rgba, w, h, pageW, pageH, planLayer);
  const islands = [];
  for (const isl of seg.islands) {
    const dataUrl = await cropIslandInWorker(rgba, w, h, pageW, pageH, seg, isl, quality, createCanvas);
    islands.push({ ...isl, dataUrl, place: islandCropPlace(isl, w, h, pageW, pageH) });
  }
  const packed = packSegForTransfer(seg);
  return { response: { id, ok: true, seg: packed.seg, islands }, transfers: packed.transfers };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async (ev) => {
    const msg = ev.data || {};
    try {
      const { response, transfers } = await processPixelWorkerTask(msg);
      self.postMessage(response, transfers);
    } catch (err) {
      self.postMessage({ id: msg.id, ok: false, error: err && err.message ? err.message : String(err) });
    }
  };
}
