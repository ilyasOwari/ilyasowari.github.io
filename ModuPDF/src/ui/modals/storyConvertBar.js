// Top-right glassmorphic expandable card showing Story conversion status + page/range controls.
// Mounted first inside the shared right-float-dock so DEPO smoothly shifts below it when opened.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { toast } from '../common/toast.js';
import { openModal } from '../common/modal.js';
import { parsePageRange } from '../../app/ocrBatch.js';
import { ensureRightFloatDock } from '../workspace/rightFloatDock.js';

const SVG_EDIT_GRAD = `<svg class="sb-ico" viewBox="0 0 18 18" fill="none" aria-hidden="true">
  <defs><linearGradient id="sbPenG" x1="2" y1="16" x2="16" y2="2" gradientUnits="userSpaceOnUse">
    <stop offset="0%" stop-color="#2dd4bf"/><stop offset="100%" stop-color="#6366f1"/>
  </linearGradient></defs>
  <path d="M12.6 2.8a1.85 1.85 0 0 1 2.6 2.6L6.7 13.9l-3.7 1 1-3.7 8.6-8.4Z" fill="url(#sbPenG)" fill-opacity=".18" stroke="url(#sbPenG)" stroke-width="1.5" stroke-linejoin="round"/>
  <path d="M10.9 4.5l2.6 2.6" stroke="url(#sbPenG)" stroke-width="1.4" stroke-linecap="round"/>
</svg>`;

const SVG_CHEVRON = '<svg class="sb-chev" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 5.25 7 8.75l3.5-3.5"/></svg>';

export function askTurboConfirm() {
  if (typeof document === 'undefined' || !document.getElementById('overlay-root')) {
    return Promise.resolve(typeof confirm === 'function' ? confirm(t('storyBarTurboConfirm')) : true);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(!!v); } };
    const body = h('div', { class: 'modal-body', style: { width: '340px', fontSize: '13.5px', lineHeight: '1.45' } }, t('storyBarTurboConfirm'));
    const okBtn = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'story-turbo-ok' }, t('ok'));
    const cancelBtn = h('button', { type: 'button', class: 'btn', 'data-testid': 'story-turbo-cancel' }, t('cancel'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), cancelBtn, okBtn);
    const m = openModal({
      title: t('storyBarTurboBtn'),
      body,
      foot,
      tone: 'warn',
      closeOnBackdrop: true,
      onClose: () => finish(false),
    });
    cancelBtn.onclick = () => { finish(false); m.close(); };
    okBtn.onclick = () => { finish(true); m.close(); };
  });
}

export const STORY_BAR_MAX_PAUSE_MS = 3000;

export function mountStoryConvertBar(app, queue) {
  let expanded = false;
  let barPaused = false;
  let turboModalOpen = false;
  let pauseExpireTimer = 0;
  const clearPauseTimer = () => {
    if (pauseExpireTimer) { clearTimeout(pauseExpireTimer); pauseExpireTimer = 0; }
  };
  const setBarPause = (on, { autoResumeMs = 0 } = {}) => {
    clearPauseTimer();
    const next = !!on;
    if (barPaused !== next) {
      barPaused = next;
      if (typeof queue.setUiPaused === 'function') queue.setUiPaused(next);
    }
    if (next && autoResumeMs > 0 && !turboModalOpen) {
      pauseExpireTimer = setTimeout(() => {
        pauseExpireTimer = 0;
        if (!turboModalOpen) setBarPause(false);
      }, autoResumeMs);
    }
  };

  const icoEl = h('span', { class: 'sb-bar-ico', html: SVG_EDIT_GRAD });
  const statusEl = h('span', { class: 'sb-bar-status' });
  const pctEl = h('span', { class: 'sb-bar-pct' });
  const stopBtn = h('button', {
    type: 'button', class: 'sb-bar-stop', 'data-testid': 'story-bar-stop', hidden: true,
    onclick: () => { setBarPause(false); queue.cancel(); },
  }, t('storyBarStop'));
  const toggleBtn = h('button', {
    type: 'button', class: 'sb-bar-toggle', 'data-testid': 'story-bar-toggle',
    title: t('storyBarToggleTip'),
    html: SVG_CHEVRON,
    onclick: () => setExpanded(!expanded),
  });

  const progFill = h('div', { class: 'sb-bar-fill' });
  const progBar = h('div', { class: 'sb-bar-prog', hidden: true }, progFill);

  const pickInp = h('input', {
    type: 'text', class: 'sb-bar-inp', placeholder: t('storyBarPickPh'), 'data-testid': 'story-bar-pick',
  });
  const pickApply = h('button', {
    type: 'button', class: 'btn sb-bar-apply',
    onclick: () => {
      const pages = (app.session && app.session.pages) || [];
      const indices = parsePageRange(pickInp.value, pages.length);
      if (!indices || !indices.length) { toast(t('storyBarInvalidRange'), { error: true }); return; }
      const ids = indices.map((i) => pages[i] && pages[i].id).filter(Boolean);
      setExpanded(false);
      queue.enqueuePages(ids, { front: true });
    },
  }, t('storyBarApply'));

  const fromInp = h('input', { type: 'number', min: 1, class: 'sb-bar-num', placeholder: t('storyBarFromPh'), 'data-testid': 'story-bar-from' });
  const toInp = h('input', { type: 'number', min: 1, class: 'sb-bar-num', placeholder: t('storyBarToPh'), 'data-testid': 'story-bar-to' });
  const rangeApply = h('button', {
    type: 'button', class: 'btn sb-bar-apply',
    onclick: () => {
      const pages = (app.session && app.session.pages) || [];
      let a = parseInt(fromInp.value, 10), b = parseInt(toInp.value, 10);
      if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < 1 || a > pages.length || b > pages.length) {
        toast(t('storyBarInvalidRange'), { error: true });
        return;
      }
      if (a > b) [a, b] = [b, a];
      const ids = pages.slice(a - 1, b).map((p) => p.id);
      setExpanded(false);
      queue.enqueuePages(ids, { front: true });
    },
  }, t('storyBarApply'));

  const allBtn = h('button', {
    type: 'button', class: 'btn primary sb-bar-all', 'data-testid': 'story-bar-all',
    onclick: () => { setExpanded(false); queue.enqueueAll(); },
  }, t('storyBarAllBtn'));

  const turboBtn = h('button', {
    type: 'button', class: 'btn sb-bar-turbo', 'data-testid': 'story-bar-turbo',
    onclick: async () => {
      turboModalOpen = true;
      setBarPause(true);
      let ok = false;
      try { ok = await askTurboConfirm(); } finally {
        turboModalOpen = false;
        setBarPause(false);
      }
      if (!ok) return;
      setExpanded(false);
      if (typeof queue.enqueueAllFast === 'function') queue.enqueueAllFast();
      else {
        if (typeof queue.setFastMode === 'function') queue.setFastMode(true);
        queue.enqueueAll();
      }
    },
  }, t('storyBarTurboBtn'));

  const bodyEl = h('div', { class: 'sb-bar-body', hidden: true },
    h('div', { class: 'sb-bar-sec' },
      h('div', { class: 'sb-bar-lab' }, t('storyBarPickLabel')),
      h('div', { class: 'sb-bar-row' }, pickInp, pickApply)),
    h('div', { class: 'sb-bar-sec' },
      h('div', { class: 'sb-bar-lab' }, t('storyBarRangeLabel')),
      h('div', { class: 'sb-bar-row' }, fromInp, h('span', { class: 'sb-bar-sep' }, '–'), toInp, rangeApply)),
    allBtn,
    turboBtn);

  const headEl = h('div', {
    class: 'sb-bar-head',
    onclick: (e) => {
      if (e.target.closest('.sb-bar-stop') || e.target.closest('.sb-bar-toggle')) return;
      setExpanded(!expanded);
    },
  }, icoEl, statusEl, pctEl, stopBtn, toggleBtn);

  const el = h('aside', { class: 'story-bar', 'data-testid': 'story-convert-bar', hidden: true },
    headEl,
    progBar,
    bodyEl);

  // Briefly pause background Story work on touch/open (capped at 5s so leaving the menu
  // open never stalls conversion); Turbo confirm pauses separately while modal is open.
  el.addEventListener('pointerdown', () => {
    if (typeof queue.noteActivity === 'function') queue.noteActivity();
    if (!turboModalOpen) setBarPause(true, { autoResumeMs: STORY_BAR_MAX_PAUSE_MS });
  }, true);

  const setExpanded = (v) => {
    expanded = !!v;
    bodyEl.hidden = !expanded;
    el.classList.toggle('is-expanded', expanded);
    if (expanded && !turboModalOpen) setBarPause(true, { autoResumeMs: STORY_BAR_MAX_PAUSE_MS });
    else if (!turboModalOpen) setBarPause(false);
  };

  let wantsVisible = false;

  const update = (state) => {
    if (!state) return;
    const storyTotal = state.storyTotal ?? state.totalConvertible ?? 0;
    const storyDone = state.storyDone ?? state.convertedCount ?? 0;
    const storyRemaining = state.storyRemaining ?? Math.max(0, storyTotal - storyDone);
    const unclassified = state.unclassifiedCount || 0;
    // Keep denominator fixed at full source-page count (srcTotal) once a multi-page Story doc
    // is active so the pill climbs monotonically (e.g. 1/13 -> 5/13 -> 13/13) instead of shrinking
    // from 13 to 10 as modular/non-Story pages finish classifying.
    const useSrcTotal = Number.isFinite(state.srcTotal) && state.srcTotal >= storyTotal && storyTotal >= 2;
    const total = useSrcTotal
      ? state.srcTotal
      : Math.max(0, storyTotal + (storyTotal >= 2 ? unclassified : 0));
    const done = useSrcTotal
      ? Math.max(0, Math.min(total, total - storyRemaining - unclassified))
      : storyDone;
    // Show ONLY for multi-page Story documents (2+ Story pages) and keep visible until
    // BOTH every page in the PDF has been classified AND every Story page has finished converting.
    const showable = storyTotal >= 2 && (storyRemaining > 0 || unclassified > 0);
    if (!showable) {
      el.hidden = true;
      setExpanded(false);
    } else if (wantsVisible) {
      el.hidden = false;
    }
    pctEl.textContent = `${done}/${Math.max(1, total)}`;
    const isWorking = !!(state.running || state.autoActive);
    if (isWorking) {
      statusEl.textContent = t('storyBarPreparing');
      progBar.hidden = false;
      progFill.style.width = `${Math.round((done / Math.max(1, total)) * 100)}%`;
      stopBtn.hidden = false;
      el.classList.add('is-running');
    } else {
      const readyLabel = t('storyBarReady').split(':')[0].trim();
      statusEl.textContent = readyLabel || t('storyBarReady').replace('{done}', String(done)).replace('{n}', String(Math.max(1, total)));
      progBar.hidden = true;
      stopBtn.hidden = true;
      el.classList.remove('is-running');
    }
    fromInp.max = String(state.totalPages || Math.max(1, total));
    toInp.max = String(state.totalPages || Math.max(1, total));
    allBtn.disabled = done >= total && !isWorking;
    turboBtn.disabled = (done >= total && !isWorking) || !!(isWorking && state.fastMode);
  };

  const dock = ensureRightFloatDock();
  dock.insertBefore(el, dock.firstChild);
  update(queue.getState());

  return {
    el,
    update,
    show() { wantsVisible = true; update(queue.getState()); },
    hide() { wantsVisible = false; el.hidden = true; setExpanded(false); },
    destroy() { setBarPause(false); el.remove(); },
  };
}
