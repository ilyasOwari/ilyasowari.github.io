// Background priority queue for converting Corridor 2 story/design PDF pages into
// editable live text + separated visual islands without blocking the UI.
import { convertStoryPage } from '../engines/story/storyConvert.js';
import { classifyPageTier, CORRIDOR_THRESHOLDS } from '../engines/story/pageModes.js';
import { snapshotPage } from '../core/history.js';
import { clearSourceForms, setMaxConcurrentRenders, setMaxBackgroundRenders, setFastSaveMode } from '../engines/render/preview.js';
import { setPdfjsWorkerPoolSize, setPdfjsBackgroundPoolSize } from '../engines/render/pdfjs.js';
import { collectSessionImageIds, imageStore } from '../core/imageStore.js';
import { detectDeviceBudget, isHeapWithinBudget, InteractionGate, yieldToUi, fastYield, withActiveJobLock, setTurboRafBypass, resetTurboRafBypass } from '../engines/story/storyScheduler.js';
import { setStoryPixelPoolSize } from '../engines/story/storyPixelBridge.js';

async function defaultConvertPage(session, page, opts = null) {
  const shouldCommit = opts && typeof opts.shouldCommit === 'function' ? opts.shouldCommit : null;
  if (shouldCommit && !shouldCommit()) return { converted: false, aborted: true };
  const an = session.analysis(page.srcIndex);
  const tierInfo = classifyPageTier(an, { workDoc: session.workDoc });
  if (tierInfo.tier === 'safePatch') {
    if (shouldCommit && !shouldCommit()) return { converted: false, aborted: true };
    page.blocks = [];
    page.deleted = [];
    page.erase = [];
    page._storyConverted = false;
    page._pageMode = 'safePatch';
    page.version = (page.version || 0) + 1;
    page.initial = snapshotPage(page);
    return { converted: false, safePatch: true };
  }
  if (tierInfo.tier !== 'flatBg' && page._targetTier !== 'flatBg') {
    page._targetTier = tierInfo.tier;
    // nothing to convert (a modular page): the caller must leave the drawn
    // page alone, otherwise every visit purged and redrew it from scratch
    return { converted: false, noop: true };
  }
  page._targetTier = 'flatBg';
  const r = await convertStoryPage(session, page, {
    scale: CORRIDOR_THRESHOLDS.islandScale,
    quality: CORRIDOR_THRESHOLDS.islandJpegQuality,
    onYield: opts && opts.onYield,
    shouldCommit,
  });
  if (r && r.aborted) return r;
  // convertStoryPage already verified shouldCommit() right before mutating page.version;
  // re-checking shouldCommit() here always sees version === startVer + 1 and wrongly aborts!
  if (!page._storyConverted && shouldCommit && !shouldCommit()) return { converted: false, aborted: true };
  page.storyPending = false;
  page._pageMode = 'story';
  page.initial = snapshotPage(page);
  return r;
}

export const STORY_STANDARD_PAGES = 10;
export const STORY_ECO_DELAY_MS = 1200;

export class StoryQueue {
  constructor(app, { convertPage = defaultConvertPage, onStateChange = null, yieldMs = 16, autoTrickle = null, budget = null, memCheck = null } = {}) {
    this.app = app;
    this.convertPage = convertPage;
    this.onStateChange = onStateChange;
    this.yieldMs = yieldMs;
    this.budget = budget || detectDeviceBudget();
    this._memCheck = memCheck;
    this.autoTrickle = autoTrickle !== null ? !!autoTrickle : (yieldMs > 0 && typeof document !== 'undefined');
    this.interactionGate = new InteractionGate();
    this._trickleTimer = null;
    this._trickleCount = 0;
    this.queue = [];
    this.running = false;
    this.cancelled = false;
    this.uiPaused = false;
    this._uiPauseWaiters = [];
    this.fastMode = false;
    this._autoResetFast = false;
    this.activePageId = null;
    this.activePageIds = new Set();
    this.activePromise = null;
    this.currentJobPromise = null;
    this.onDemandPromises = new Map();
    this.sessionToken = 0;
  }

  fastConcurrency() {
    const raw = Number(this.budget && this.budget.cores);
    const cores = Number.isFinite(raw) && raw > 0 ? raw : 4;
    if (cores >= 8) return 5;
    if (cores <= 2) return 3;
    return 4;
  }

  setFastMode(enabled) {
    const next = !!enabled;
    if (this.fastMode === next) return;
    this.fastMode = next;
    if (next) setTurboRafBypass(true);
    else resetTurboRafBypass();
    setFastSaveMode(next);
    const bgCap = next ? this.fastConcurrency() : (this.running || this.onDemandPromises.size ? 1 : 0);
    setStoryPixelPoolSize(Math.max(1, bgCap));
    setPdfjsWorkerPoolSize(1);
    setPdfjsBackgroundPoolSize(bgCap);
    setMaxConcurrentRenders(2);
    setMaxBackgroundRenders(Math.max(1, bgCap));
    this._notify();
    if (next && this.running && this._spawnExtraWorkers) this._spawnExtraWorkers();
  }

  setUiPaused(paused) {
    const next = !!paused;
    if (this.uiPaused === next) return;
    this.uiPaused = next;
    if (!next && this._uiPauseWaiters.length) {
      const ws = this._uiPauseWaiters.splice(0);
      for (const fn of ws) fn();
    }
  }

  _isUiBlocked() {
    if (this.uiPaused) return true;
    return typeof document !== 'undefined' && typeof document.querySelector === 'function' && !!document.querySelector('.modal-back');
  }

  async _waitWhileUiPaused(token) {
    while (!this.cancelled && token === this.sessionToken && this._isUiBlocked()) {
      if (this.uiPaused) {
        await new Promise((res) => { this._uiPauseWaiters.push(res); });
      } else {
        await new Promise((res) => setTimeout(res, 150));
      }
    }
  }

  noteActivity() {
    this.interactionGate.noteActivity();
  }

  _clearTrickle() {
    if (this._trickleTimer) { clearTimeout(this._trickleTimer); this._trickleTimer = null; }
  }

  _canTrickle() {
    if (!this.autoTrickle || this.cancelled || this.running || this.queue.length || this._isUiBlocked()) return false;
    if (this._trickleCount >= (this.budget.maxAutoPages || 8)) return false;
    return isHeapWithinBudget(this.budget, typeof this._memCheck === 'function' ? this._memCheck() : null);
  }

  _pickNextTrickleId() {
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    if (!pages.length) return null;
    const openId = this._openPageId();
    const curIdx = openId ? Math.max(0, pages.findIndex((p) => p && p.id === openId)) : 0;
    const eligible = (p) => !!(p && p.srcIndex !== null && p.srcIndex !== undefined
      && !p._storyConverted && !p._storyNoop && p._pageMode !== 'safePatch' && p._targetTier !== 'modular'
      && (p.version || 0) === 0 && (p.storyPending || p._targetTier === 'flatBg')
      && p.id !== this.activePageId && !this.activePageIds.has(p.id) && !this.onDemandPromises.has(p.id));
    for (let i = curIdx + 1; i < pages.length; i++) if (eligible(pages[i])) return pages[i].id;
    for (let i = curIdx - 1; i >= 0; i--) if (eligible(pages[i])) return pages[i].id;
    return null;
  }

  _isEcoBackground() {
    if (this.fastMode) return false;
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    let done = 0;
    for (const p of pages) if (p && p._storyConverted) done++;
    return done >= STORY_STANDARD_PAGES;
  }

  _scheduleSlowTrickle() {
    this._clearTrickle();
    if (!this._canTrickle()) return;
    const nextId = this._pickNextTrickleId();
    if (!nextId) return;
    const token = this.sessionToken;
    const baseDelay = Math.max(80, this.budget.trickleDelayMs || 200);
    const delay = this._isEcoBackground() ? Math.max(baseDelay, STORY_ECO_DELAY_MS) : baseDelay;
    this._trickleTimer = setTimeout(() => {
      this._trickleTimer = null;
      if (token !== this.sessionToken || !this._canTrickle()) return;
      const id = this._pickNextTrickleId();
      if (!id) return;
      this._trickleCount++;
      this.enqueuePages([id]);
    }, delay);
  }

  _makeYieldHook(pageId, token) {
    return async () => {
      if (this._isUiBlocked()) await this._waitWhileUiPaused(token);
      if (this.fastMode) return;
      // Pause only during an active pointer drag/resize on the workspace so block
      // manipulation never stutters; normal clicks & scrolling never pause conversion.
      if (pageId !== this._openPageId() && typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        while (!this.cancelled && token === this.sessionToken && !this.fastMode && document.querySelector('.block.dragging, .block.resizing')) {
          await new Promise((r) => setTimeout(r, 40));
        }
      }
      await yieldToUi();
    };
  }

  _notify() {
    if (this.onStateChange) this.onStateChange(this.getState());
  }

  getState() {
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    const srcPages = pages.filter((p) => p && p.srcIndex !== null && p.srcIndex !== undefined);
    const hasTierTags = srcPages.some((p) => p._targetTier || p._storyNoop || p._pageMode === 'safePatch');
    const convPages = hasTierTags
      ? srcPages.filter((p) => !p._storyNoop && p._targetTier !== 'modular' && p._pageMode !== 'safePatch')
      : srcPages;
    const storyPages = srcPages.filter((p) => !p._storyNoop && p._pageMode !== 'safePatch' && (p._targetTier === 'flatBg' || p._storyConverted || p.storyPending));
    const unclassifiedCount = srcPages.filter((p) => !p._targetTier && !p._storyConverted && !p._storyNoop && !p._pageMode).length;
    const convertedCount = convPages.filter((p) => p._storyConverted).length;
    const storyDone = storyPages.filter((p) => p._storyConverted).length;
    const storyTotal = storyPages.length;
    const storyRemaining = Math.max(0, storyTotal - storyDone);
    const activeIdx = this.activePageId ? pages.findIndex((p) => p.id === this.activePageId) : -1;
    return {
      running: this.running,
      autoActive: !!(this.running || this._trickleTimer),
      fastMode: this.fastMode,
      cancelled: this.cancelled,
      activePageId: this.activePageId,
      activePageNum: activeIdx >= 0 ? activeIdx + 1 : 0,
      convertedCount,
      totalConvertible: convPages.length,
      storyTotal,
      storyDone,
      storyRemaining,
      unclassifiedCount,
      srcTotal: srcPages.length,
      totalPages: pages.length,
      pendingCount: this.queue.length,
    };
  }

  dequeuePage(pageId) {
    if (!pageId) return false;
    const idx = this.queue.indexOf(pageId);
    if (idx < 0) return false;
    this.queue.splice(idx, 1);
    this._notify();
    return true;
  }

  enqueuePages(pageIds, { front = false } = {}) {
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    const byId = new Map(pages.map((p) => [p.id, p]));
    const clean = [];
    for (const id of pageIds || []) {
      const p = byId.get(id);
      if (!p || p.srcIndex === null || p._storyConverted || p._pageMode === 'safePatch' || (p.version || 0) > 0 || id === this.activePageId || this.activePageIds.has(id)) continue;
      if (!clean.includes(id)) clean.push(id);
    }
    if (!clean.length) { this._notify(); return; }
    this.cancelled = false;
    if (front) {
      const rest = this.queue.filter((id) => !clean.includes(id));
      this.queue = [...clean, ...rest];
    } else {
      for (const id of clean) if (!this.queue.includes(id)) this.queue.push(id);
    }
    // the page on screen always goes first
    const open = this._openPageId(), at = open ? this.queue.indexOf(open) : -1;
    if (at > 0) { this.queue.splice(at, 1); this.queue.unshift(open); }
    this._notify();
    if (!this.running) this._drain();
    else if (this._spawnExtraWorkers) this._spawnExtraWorkers();
  }

  enqueueAll() {
    this._enqueueAllRequested = true;
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    this.enqueuePages(pages.filter((p) => p && p.srcIndex !== null && !p._storyConverted && !p._storyNoop && p._targetTier !== 'modular' && p._pageMode !== 'safePatch').map((p) => p.id));
  }

  enqueueAllFast() {
    this._clearTrickle();
    this._autoResetFast = true;
    this._enqueueAllRequested = true;
    this.setFastMode(true);
    this.enqueueAll();
    if (this.running && this._spawnExtraWorkers) this._spawnExtraWorkers();
    const s = this.app && this.app.session;
    const hasUnclassified = s && Array.isArray(s.pages) && s.pages.some((p) => p && p.srcIndex !== null && !p._targetTier && !p._storyConverted && !p._storyNoop && !p._pageMode);
    if (!this.running && !this.queue.length && !hasUnclassified) {
      this._autoResetFast = false;
      this._enqueueAllRequested = false;
      this.setFastMode(false);
    }
  }

  _openPageId() {
    const ws = this.app && this.app.workspace;
    try { return ws && ws.currentPageId ? ws.currentPageId() : null; } catch { return null; }
  }

  prioritizePage(pageId) {
    if (!pageId || this.activePageId === pageId || this.activePageIds.has(pageId)) return false;
    const idx = this.queue.indexOf(pageId);
    if (idx < 0) {
      const pages = (this.app && this.app.session && this.app.session.pages) || [];
      const pg = pages.find((p) => p.id === pageId);
      if (!pg || pg.srcIndex === null || pg._storyConverted || pg._storyNoop || pg._pageMode === 'safePatch' || pg._targetTier === 'modular' || (pg.version || 0) > 0) return false;
      if (!pg.storyPending && pg._targetTier !== 'flatBg' && !(this.app && this.app.session && this.app.session.isStoryDoc)) return false;
      this.queue.unshift(pageId);
      this._notify();
      return true;
    }
    if (idx === 0) return false;
    this.queue.splice(idx, 1);
    this.queue.unshift(pageId);
    this._notify();
    return true;
  }

  _nextLookaheadId(pageId) {
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    const i = pages.findIndex((p) => p && p.id === pageId);
    const nxt = i >= 0 ? pages[i + 1] : null;
    if (!nxt || nxt.srcIndex === null || nxt._storyConverted || nxt._storyNoop || nxt._pageMode === 'safePatch' || nxt._targetTier === 'modular' || (nxt.version || 0) > 0) return null;
    return (nxt.storyPending || nxt._targetTier === 'flatBg') ? nxt.id : null;
  }

  onNavigate(pageId) {
    this._trickleCount = 0;
    const nextId = this._nextLookaheadId(pageId);
    if (this.running) {
      const ok = this.prioritizePage(pageId);
      if (nextId && nextId !== this.activePageId && !this.queue.includes(nextId)) {
        const at = this.queue.indexOf(pageId);
        this.queue.splice(at >= 0 ? at + 1 : 0, 0, nextId);
        this._notify();
      }
      return ok;
    }
    const p = this.convertOnDemand(pageId);
    if (nextId) {
      Promise.resolve(p).then(() => {
        if (!this.cancelled && this.sessionToken >= 0) this.enqueuePages([nextId]);
      }).catch(() => {});
    } else {
      Promise.resolve(p).then(() => this._scheduleSlowTrickle()).catch(() => {});
    }
    return p;
  }

  cancel() {
    this._clearTrickle();
    this.cancelled = true;
    this.queue = [];
    if (this._uiPauseWaiters.length) {
      const ws = this._uiPauseWaiters.splice(0);
      for (const fn of ws) fn();
    }
    if (this._autoResetFast) {
      this._autoResetFast = false;
      this.fastMode = false;
    }
    this._enqueueAllRequested = false;
    setFastSaveMode(false);
    resetTurboRafBypass();
    setStoryPixelPoolSize(1);
    setPdfjsWorkerPoolSize(1);
    setPdfjsBackgroundPoolSize(0);
    setMaxConcurrentRenders(2);
    setMaxBackgroundRenders(1);
    this._notify();
  }

  // Called before PDF export/compression so saving never stalls for minutes waiting
  // on 40+ unstarted background Story pages; awaits only any page currently mid-flight.
  async pauseForExport() {
    this._clearTrickle();
    this.queue = [];
    const inflight = [
      ...(this.activePromise ? [this.activePromise] : (this.currentJobPromise ? [this.currentJobPromise] : [])),
      ...this.onDemandPromises.values(),
    ];
    if (inflight.length) await Promise.allSettled(inflight);
    this._notify();
  }

  reset() {
    this._clearTrickle();
    this.sessionToken++;
    this.cancelled = true;
    this.uiPaused = false;
    if (this._uiPauseWaiters.length) {
      const ws = this._uiPauseWaiters.splice(0);
      for (const fn of ws) fn();
    }
    this.queue = [];
    this.running = false;
    this.activePageId = null;
    this.activePageIds.clear();
    this.currentJobPromise = null;
    this._trickleCount = 0;
    this.fastMode = false;
    this._autoResetFast = false;
    this._enqueueAllRequested = false;
    this.onDemandPromises.clear();
    setFastSaveMode(false);
    resetTurboRafBypass();
    setStoryPixelPoolSize(1);
    setPdfjsWorkerPoolSize(1);
    setPdfjsBackgroundPoolSize(0);
    setMaxConcurrentRenders(2);
    setMaxBackgroundRenders(1);
    this._notify();
  }

  _isViewOnScreen(page, view) {
    if (!view || view.visible !== false) return true;
    if (page && page.id === this._openPageId()) return true;
    const wsEl = this.app && this.app.workspace && this.app.workspace.el;
    if (wsEl && view.el && typeof view.el.getBoundingClientRect === 'function' && typeof wsEl.getBoundingClientRect === 'function') {
      const wr = wsEl.getBoundingClientRect();
      const pr = view.el.getBoundingClientRect();
      if (wr.height > 0 && pr.height > 0 && pr.bottom > wr.top - 350 && pr.top < wr.bottom + 350) return true;
    }
    return false;
  }

  _finishConvertedPage(page, view) {
    if (this.app.session && this.app.session.selection && this.app.session.selection.pageId === page.id && this.app.session.clearSelection) {
      this.app.session.clearSelection();
    }
    if (this.app.rasters && this.app.rasters.dropPage) this.app.rasters.dropPage(page.id);
    if (this.app.session && page.srcIndex !== null && page.srcIndex !== undefined) {
      if (this.app.session.evictAnalysis) this.app.session.evictAnalysis(page.srcIndex);
      else if (this.app.session.analyses && this.app.session.analyses.has(page.srcIndex)) {
        try { clearSourceForms(this.app.session.analyses.get(page.srcIndex)); } catch { /* ignore */ }
      }
    }
    const isVis = this._isViewOnScreen(page, view);
    // Purge BEFORE emitting page:changed so listeners never build blocks only to have purge() wipe them.
    if (view && view.purge) view.purge();
    // Sync view.visible if IntersectionObserver hasn't fired yet on initial open (fixes unclickable Page 1).
    if (view && isVis && view.visible === false) view.visible = true;
    if (view && view.render && isVis) view.render(true);
    if (this.app.bus && this.app.bus.emit) this.app.bus.emit('page:changed', page);
    if (isVis && this.app.scheduleSave) this.app.scheduleSave();
  }

  async convertOnDemand(pageId) {
    if (!pageId) return false;
    const pages = (this.app && this.app.session && this.app.session.pages) || [];
    const page = pages.find((p) => p.id === pageId);
    if (!page || page.srcIndex === null || page.srcIndex === undefined || page._storyConverted || page._pageMode === 'safePatch' || page.version > 0 || page._storyNoop) return false;
    if ((this.activePageId === pageId || this.activePageIds.has(pageId)) && this.activePromise) return this.activePromise;
    if (this.onDemandPromises.has(pageId)) return this.onDemandPromises.get(pageId);

    const idx = this.queue.indexOf(pageId);
    if (idx >= 0) this.queue.splice(idx, 1);

    const token = this.sessionToken;
    const v = this.app.workspace && this.app.workspace.view && this.app.workspace.view(page.id);
    if (v && v.setPreparing) v.setPreparing(true);

    const job = withActiveJobLock('pdfflow-story-convert', async () => {
      if (!this.running) setPdfjsBackgroundPoolSize(Math.max(1, this.fastMode ? this.fastConcurrency() : 1));
      await fastYield();
      if (token !== this.sessionToken || page._storyConverted || page._pageMode === 'safePatch' || page.version > 0) return false;
      const startVer = page.version || 0;
      const startEpoch = page._modeEpoch || 0;
      const shouldCommit = () => token === this.sessionToken && page._pageMode !== 'safePatch' && (page.version || 0) === startVer && (page._modeEpoch || 0) === startEpoch;
      try {
        const r = await this.convertPage(this.app.session, page, { onYield: this._makeYieldHook(pageId, token), shouldCommit });
        if (token !== this.sessionToken) return false;
        page.storyPending = false;
        if (r && r.aborted && !page._storyConverted) return false;
        if (r && r.noop) { page._storyNoop = true; return false; }
        if (!shouldCommit() && !page._storyConverted) return false;
        this._finishConvertedPage(page, v);
        return true;
      } catch (err) {
        page.storyPending = false;
        page._storyNoop = true;
        console.error('storyQueue on-demand page failed', err);
        return false;
      } finally {
        if (v && v.setPreparing) v.setPreparing(false);
        this.onDemandPromises.delete(pageId);
        if (!this.running && !this.onDemandPromises.size && !this.fastMode) setPdfjsBackgroundPoolSize(0);
        this._notify();
      }
    });
    this.onDemandPromises.set(pageId, job);
    this._notify();
    return job;
  }

  async _drain() {
    if (this.running) return;
    this.running = true;
    const token = this.sessionToken;
    const targetConcurrency = () => (this.fastMode ? this.fastConcurrency() : 1);
    const initCap = targetConcurrency();
    setStoryPixelPoolSize(initCap);
    setPdfjsWorkerPoolSize(1);
    setPdfjsBackgroundPoolSize(initCap);
    setMaxConcurrentRenders(2);
    setMaxBackgroundRenders(initCap);
    this._notify();
    const workers = new Set();
    let resolveDrainDone = null;
    this.activePromise = new Promise((r) => { resolveDrainDone = r; });

    const runWorker = async () => {
      while (!this.cancelled && token === this.sessionToken) {
        if (this._isUiBlocked()) await this._waitWhileUiPaused(token);
        if (this.cancelled || token !== this.sessionToken) break;
        const pageId = this.queue.shift();
        if (!pageId) break;
        const pages = (this.app && this.app.session && this.app.session.pages) || [];
        const page = pages.find((p) => p.id === pageId);
        if (!page || page.srcIndex === null || page.srcIndex === undefined || page._storyConverted || page._pageMode === 'safePatch' || page.version > 0 || this.activePageIds.has(pageId)) continue;
        this.activePageIds.add(pageId);
        this.activePageId = pageId;
        this._notify();
        const v = this.app.workspace && this.app.workspace.view && this.app.workspace.view(page.id);
        if (v && v.setPreparing) v.setPreparing(true);
        const startVer = page.version || 0;
        const startEpoch = page._modeEpoch || 0;
        const shouldCommit = () => !this.cancelled && token === this.sessionToken && page._pageMode !== 'safePatch' && (page.version || 0) === startVer && (page._modeEpoch || 0) === startEpoch;
        try {
          const jobP = this.convertPage(this.app.session, page, { onYield: this._makeYieldHook(pageId, token), shouldCommit });
          this.currentJobPromise = jobP;
          const r = await jobP;
          if (this.currentJobPromise === jobP) this.currentJobPromise = null;
          if (token !== this.sessionToken) break;
          page.storyPending = false;
          if (r && r.aborted && !page._storyConverted) { /* page mode or user edit superseded background conversion */ }
          else if (r && r.noop) page._storyNoop = true;
          else if (shouldCommit() || page._storyConverted) this._finishConvertedPage(page, v);
        } catch (err) {
          page.storyPending = false;
          page._storyNoop = true;
          console.error('storyQueue page failed', err);
        } finally {
          this.activePageIds.delete(pageId);
          this.activePageId = this.activePageIds.size ? this.activePageIds.values().next().value : null;
          if (v && v.setPreparing) v.setPreparing(false);
        }
        this._notify();
        if (!this.fastMode && !this.cancelled && this.queue.length && token === this.sessionToken && this.yieldMs > 0) {
          const nextQueued = this.queue[0];
          const gapMs = (nextQueued !== this._openPageId() && this._isEcoBackground()) ? STORY_ECO_DELAY_MS : this.yieldMs;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') await fastYield();
          else await new Promise((r) => setTimeout(r, gapMs));
        }
        // If fast mode was turned off mid-drain, retire extra worker loops cleanly
        if (workers.size > targetConcurrency()) break;
      }
    };

    const spawnNeeded = () => {
      const cap = targetConcurrency();
      while (workers.size < cap && this.queue.length > 0 && !this.cancelled && token === this.sessionToken) {
        let p;
        p = runWorker().finally(() => { workers.delete(p); });
        workers.add(p);
      }
    };
    this._spawnExtraWorkers = spawnNeeded;

    try {
      await withActiveJobLock('pdfflow-story-drain', async () => {
        spawnNeeded();
        while (workers.size > 0) {
          await Promise.all([...workers]);
          if (!this.cancelled && token === this.sessionToken && this.queue.length > 0) spawnNeeded();
        }
      });
    } finally {
      this._spawnExtraWorkers = null;
      this.currentJobPromise = null;
      this.activePageIds.clear();
      this.activePageId = null;
      this.running = false;
      this.activePromise = null;
      if (resolveDrainDone) resolveDrainDone();
      const s = this.app && this.app.session;
      const stillUnclassified = !this.cancelled && token === this.sessionToken && this._enqueueAllRequested
        && s && Array.isArray(s.pages) && s.pages.some((p) => p && p.srcIndex !== null && !p._targetTier && !p._storyConverted && !p._storyNoop && !p._pageMode);
      if (!stillUnclassified) {
        this._enqueueAllRequested = false;
        if (this._autoResetFast) {
          this._autoResetFast = false;
          this.fastMode = false;
          setFastSaveMode(false);
          resetTurboRafBypass();
        } else if (!this.fastMode) {
          setFastSaveMode(false);
          resetTurboRafBypass();
        }
      }
      const bgIdleCap = this.onDemandPromises.size ? 1 : 0;
      setStoryPixelPoolSize(1);
      setPdfjsWorkerPoolSize(1);
      setPdfjsBackgroundPoolSize(bgIdleCap);
      setMaxConcurrentRenders(2);
      setMaxBackgroundRenders(1);
      if (s && s.images) {
        const keep = collectSessionImageIds(s);
        s.images.prune(keep);
        if (imageStore() === s.images) imageStore().prune(keep);
      }
      if (token === this.sessionToken && !this.cancelled) this._scheduleSlowTrickle();
      this._notify();
    }
  }
}
