import { isMobileDevice } from '../../ui/workspace/rasterCache.js';
// Cooperative UI scheduler, device RAM/CPU budget detector, interaction-aware
// pause gate, and off-main-thread async canvas encoding for Story Mode (Phase 1).

let macroQueue = null;
let macroPort2 = null;
let activeJobDepth = 0;
let turboRafDepth = 0;
let rafPatched = false;
let origWindowRaf = null;
let origWindowCaf = null;
let syntheticRafSeq = 1e8;
const syntheticRafMap = new Map(); // id -> cancelFn

// Zero-delay macrotask yield that is NOT subject to Chrome's >= 1000 ms
// background-tab setTimeout clamping when the user switches tabs or Alt+Tabs.
export function fastYield() {
  if (typeof MessageChannel !== 'undefined' && typeof document !== 'undefined') {
    return new Promise((resolve) => {
      if (!macroQueue) {
        const ch = new MessageChannel();
        macroQueue = [];
        ch.port1.onmessage = () => {
          const batch = macroQueue.splice(0);
          for (const fn of batch) { try { fn(); } catch { /* ignore */ } }
        };
        if (typeof ch.port1.unref === 'function') ch.port1.unref();
        macroPort2 = ch.port2;
      }
      macroQueue.push(resolve);
      macroPort2.postMessage(0);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function scheduleMacroCallback(cb) {
  if (typeof MessageChannel !== 'undefined' && typeof document !== 'undefined') {
    if (!macroQueue) {
      const ch = new MessageChannel();
      macroQueue = [];
      ch.port1.onmessage = () => {
        const batch = macroQueue.splice(0);
        for (const fn of batch) { try { fn(); } catch { /* ignore */ } }
      };
      if (typeof ch.port1.unref === 'function') ch.port1.unref();
      macroPort2 = ch.port2;
    }
    let cancelled = false;
    macroQueue.push(() => {
      if (!cancelled) cb(typeof performance !== 'undefined' ? performance.now() : Date.now());
    });
    macroPort2.postMessage(0);
    return () => { cancelled = true; };
  }
  const t = setTimeout(() => cb(typeof performance !== 'undefined' ? performance.now() : Date.now()), 0);
  return () => clearTimeout(t);
}

// Wraps window.requestAnimationFrame so internal callers (specifically vendor
// pdf.js InternalRenderTask._scheduleNext during pdfPage.render) never freeze
// mid-page when the tab is hidden or occluded behind another app (Alt+Tab),
// and skip 16.7 ms VSync stalls during Fast Mode / Export.
export function installBackgroundSafeRaf() {
  if (rafPatched || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  rafPatched = true;
  origWindowRaf = window.requestAnimationFrame.bind(window);
  origWindowCaf = typeof window.cancelAnimationFrame === 'function'
    ? window.cancelAnimationFrame.bind(window)
    : () => {};

  window.requestAnimationFrame = (cb) => {
    if (typeof cb !== 'function') return 0;
    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (isHidden || (activeJobDepth > 0 && turboRafDepth > 0)) {
      const id = ++syntheticRafSeq;
      const cancel = scheduleMacroCallback((ts) => {
        syntheticRafMap.delete(id);
        cb(ts);
      });
      syntheticRafMap.set(id, cancel);
      return id;
    }
    if (activeJobDepth > 0) {
      const id = ++syntheticRafSeq;
      let fired = false;
      let nativeId = 0;
      let timer = 0;
      const fire = (ts) => {
        if (fired) return;
        fired = true;
        syntheticRafMap.delete(id);
        if (timer) clearTimeout(timer);
        if (nativeId) origWindowCaf(nativeId);
        cb(ts);
      };
      nativeId = origWindowRaf(fire);
      // 45 ms occlusion watchdog: fires if Alt+Tab pauses native rAF while visibilityState stays 'visible'
      timer = setTimeout(() => fire(typeof performance !== 'undefined' ? performance.now() : Date.now()), 45);
      syntheticRafMap.set(id, () => {
        fired = true;
        if (timer) clearTimeout(timer);
        if (nativeId) origWindowCaf(nativeId);
      });
      return id;
    }
    return origWindowRaf(cb);
  };

  window.cancelAnimationFrame = (id) => {
    const cancel = syntheticRafMap.get(id);
    if (cancel) {
      syntheticRafMap.delete(id);
      cancel();
      return;
    }
    return origWindowCaf(id);
  };
}

export function setTurboRafBypass(enabled) {
  installBackgroundSafeRaf();
  if (enabled) turboRafDepth++;
  else turboRafDepth = Math.max(0, turboRafDepth - 1);
}

export function resetTurboRafBypass() {
  turboRafDepth = 0;
}

export function yieldToUi() {
  installBackgroundSafeRaf();
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return fastYield();
  }
  if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') {
    return new Promise((resolve) => {
      let done = false;
      let timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', onVis);
        }
        resolve();
      };
      const onVis = () => { if (document.visibilityState === 'hidden') finish(); };
      if (typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVis);
      }
      timer = setTimeout(finish, 50);
      if (origWindowRaf) origWindowRaf(finish);
      else requestAnimationFrame(finish);
    });
  }
  return fastYield();
}

// Holds a shared Web Lock during active conversion/export so Chromium does not
// freeze or discard the tab while it finishes user-initiated background work,
// and activates background-safe rAF wrapping for internal pdf.js render chunks.
export async function withActiveJobLock(name, fn, { turbo = false } = {}) {
  installBackgroundSafeRaf();
  activeJobDepth++;
  if (turbo) turboRafDepth++;
  try {
    const locks = typeof navigator !== 'undefined' && navigator && navigator.locks;
    if (!locks || typeof locks.request !== 'function') return await fn();
    let ran = false;
    try {
      return await locks.request(name || 'pdfflow-active-job', { mode: 'shared' }, async () => {
        ran = true;
        return await fn();
      });
    } catch (err) {
      if (ran) throw err;
      return await fn();
    }
  } finally {
    if (turbo) turboRafDepth = Math.max(0, turboRafDepth - 1);
    activeJobDepth = Math.max(0, activeJobDepth - 1);
  }
}

export function detectDeviceBudget(env = null) {
  const nav = (env && env.navigator) || (typeof navigator !== 'undefined' ? navigator : {});
  const devMem = Number(nav.deviceMemory);
  const cores = Number(nav.hardwareConcurrency);
  const mobile = isMobileDevice(env);
  const memGb = Number.isFinite(devMem) && devMem > 0 ? devMem : (mobile ? 3 : 8);
  const cpu = Number.isFinite(cores) && cores > 0 ? cores : 4;

  if (memGb >= 8 && cpu >= 6) {
    return {
      tier: 'high',
      memGb,
      cores: cpu,
      maxAutoPages: 36,
      trickleDelayMs: 200,
      interactionPauseMs: 140,
      heapCapRatio: 0.72,
      heapCapBytes: 1.4e9,
    };
  }
  if (memGb >= 4) {
    return {
      tier: 'mid',
      memGb,
      cores: cpu,
      maxAutoPages: 20,
      trickleDelayMs: 420,
      interactionPauseMs: 180,
      heapCapRatio: 0.65,
      heapCapBytes: 850e6,
    };
  }
  return {
    tier: 'low',
    memGb,
    cores: cpu,
    maxAutoPages: 8,
    trickleDelayMs: 900,
    interactionPauseMs: 260,
    heapCapRatio: 0.55,
    heapCapBytes: 450e6,
  };
}

export function isHeapWithinBudget(budget, memOverride = null) {
  const b = budget || detectDeviceBudget();
  const mem = memOverride || (typeof performance !== 'undefined' && performance && performance.memory ? performance.memory : null);
  if (!mem || !Number.isFinite(mem.usedJSHeapSize)) return true;
  const ratioCap = Number.isFinite(mem.jsHeapSizeLimit) && mem.jsHeapSizeLimit > 0
    ? mem.jsHeapSizeLimit * (b.heapCapRatio || 0.7)
    : Infinity;
  const cap = Math.min(b.heapCapBytes || Infinity, ratioCap);
  return mem.usedJSHeapSize < cap;
}

export class InteractionGate {
  constructor(nowFn = () => Date.now()) {
    this._now = nowFn;
    this.lastActivityAt = 0;
  }

  noteActivity() {
    this.lastActivityAt = this._now();
  }

  isBusy(pauseMs = 600) {
    return this.lastActivityAt > 0 && (this._now() - this.lastActivityAt) < pauseMs;
  }

  async waitUntilIdle(pauseMs = 600, isAborted = null) {
    while (this.isBusy(pauseMs)) {
      if (isAborted && isAborted()) return false;
      const rem = Math.max(40, Math.min(180, pauseMs - (this._now() - this.lastActivityAt) + 15));
      await new Promise((r) => setTimeout(r, rem));
    }
    return !(isAborted && isAborted());
  }
}

export function canvasToDataUrlAsync(canvas, mime = 'image/png', quality = undefined) {
  if (!canvas) return Promise.resolve('');
  if (typeof canvas.toBlob === 'function' && typeof FileReader !== 'undefined') {
    return new Promise((resolve) => {
      try {
        canvas.toBlob((blob) => {
          if (!blob) {
            try { resolve(canvas.toDataURL(mime, quality)); } catch { resolve(''); }
            return;
          }
          const rd = new FileReader();
          rd.onload = () => resolve(typeof rd.result === 'string' ? rd.result : '');
          rd.onerror = () => {
            try { resolve(canvas.toDataURL(mime, quality)); } catch { resolve(''); }
          };
          rd.readAsDataURL(blob);
        }, mime, quality);
      } catch {
        try { resolve(canvas.toDataURL(mime, quality)); } catch { resolve(''); }
      }
    });
  }
  try { return Promise.resolve(canvas.toDataURL(mime, quality)); } catch { return Promise.resolve(''); }
}
