// Main-thread bridge for the Phase 2 (Level 1.5) pure-pixel Story Web Worker.
// Transfers pixel buffers zero-copy to CPU core #2; returns null in Node.js or
// unsupported environments so storyConvert.js seamlessly falls back.

import { rootUrl, isBundledBuild } from '../../core/rootUrl.js';

const pool = []; // [{ worker, inFlight }]
let maxPoolSize = 1;
let workerFailed = false;
let reqSeq = 0;
const pending = new Map(); // id -> { resolve, slot }

export function canUseStoryPixelWorker() {
  return !workerFailed && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

export function setStoryPixelPoolSize(size) {
  maxPoolSize = Math.max(1, Math.min(5, Math.floor(Number(size) || 1)));
  // Terminate idle extra workers immediately so RAM returns to normal when fast mode ends
  for (let i = pool.length - 1; i >= maxPoolSize; i--) {
    if (pool[i].inFlight === 0) {
      try { pool[i].worker.terminate(); } catch { /* ignore */ }
      pool.splice(i, 1);
    }
  }
}

export function getStoryPixelPoolSize() {
  return maxPoolSize;
}

export function stripPlanLayerForWorker(planLayer) {
  if (!planLayer) return { objs: [], groups: [] };
  const objs = (planLayer.objs || []).map((o) => ({
    kind: o.kind,
    b: o.b,
    op: o.op ?? 0,
    fill: !!o.fill,
    stroke: !!o.stroke,
    dash: !!o.dash,
    rgb: o.rgb || null,
    lw: o.lw || 1,
    evenOdd: !!o.evenOdd,
    subs: o.subs || null,
    ink: o.ink || null,
  }));
  return {
    objs,
    groups: planLayer.groups || [],
    apart: planLayer.apart || [],
    ...(planLayer.merge !== undefined ? { merge: planLayer.merge } : {}),
  };
}

export function reconstructWorkerSeg(rawSeg) {
  if (!rawSeg || !rawSeg.labelsBuf) return rawSeg || null;
  const labels = new Int32Array(rawSeg.labelsBuf);
  const ownOp = rawSeg.ownOpBuf ? new Int32Array(rawSeg.ownOpBuf) : new Int32Array(labels.length).fill(-1);
  return { gw: rawSeg.gw, gh: rawSeg.gh, labels, ownOp };
}

function spawnSlot() {
  try {
    const workerUrl = isBundledBuild()
      ? new URL('./storyPixelWorker.min.js', rootUrl())
      : new URL('./storyPixelWorker.js', import.meta.url);
    const w = new Worker(workerUrl, { type: 'module' });
    const slot = { worker: w, inFlight: 0 };
    w.onmessage = (ev) => {
      const msg = ev.data || {};
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      if (!msg.ok) { entry.resolve(null); return; }
      if (msg.seg) msg.seg = reconstructWorkerSeg(msg.seg);
      entry.resolve(msg);
      if (pool.length > maxPoolSize && slot.inFlight === 0) {
        const idx = pool.indexOf(slot);
        if (idx >= maxPoolSize) {
          try { slot.worker.terminate(); } catch { /* ignore */ }
          pool.splice(idx, 1);
        }
      }
    };
    w.onerror = () => {
      const idx = pool.indexOf(slot);
      if (idx >= 0) pool.splice(idx, 1);
      try { w.terminate(); } catch { /* ignore */ }
      for (const [id, entry] of pending) {
        if (entry.slot === slot) {
          pending.delete(id);
          entry.resolve(null);
        }
      }
      if (!pool.length) workerFailed = true;
    };
    pool.push(slot);
    return slot;
  } catch {
    if (!pool.length) workerFailed = true;
    return null;
  }
}

function pickWorkerSlot() {
  if (!canUseStoryPixelWorker()) return null;
  let best = null;
  for (const s of pool) {
    if (!best || s.inFlight < best.inFlight) best = s;
  }
  if ((!best || best.inFlight > 0) && pool.length < maxPoolSize) {
    const spawned = spawnSlot();
    if (spawned) return spawned;
  }
  return best;
}

export async function runPixelLayerInWorker(payload) {
  const slot = pickWorkerSlot();
  if (!slot || !payload || !payload.rgba) return null;
  const id = ++reqSeq;
  // Detach a clean tightly-sized ArrayBuffer to transfer zero-copy to the Worker
  const raw = payload.rgba;
  const rgbaBuffer = (raw.byteOffset === 0 && raw.byteLength === raw.buffer.byteLength)
    ? raw.buffer
    : raw.slice().buffer;
  const msg = {
    id,
    task: payload.task,
    rgbaBuffer,
    w: payload.w,
    h: payload.h,
    pageW: payload.pageW,
    pageH: payload.pageH,
    pageArea: payload.pageArea || 0,
    paperRgb: payload.paperRgb || null,
    protPx: payload.protPx || [],
    eraseRects: payload.eraseRects || [],
    planLayer: stripPlanLayerForWorker(payload.planLayer),
    quality: payload.quality ?? 0.85,
  };
  slot.inFlight++;
  return new Promise((resolve) => {
    pending.set(id, { resolve, slot });
    try {
      slot.worker.postMessage(msg, [rgbaBuffer]);
    } catch {
      pending.delete(id);
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      resolve(null);
    }
  });
}

export function terminateStoryPixelWorker() {
  while (pool.length) {
    const slot = pool.pop();
    try { slot.worker.terminate(); } catch { /* ignore */ }
  }
  for (const [, entry] of pending) entry.resolve(null);
  pending.clear();
}
