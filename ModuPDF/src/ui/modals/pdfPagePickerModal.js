// Selective PDF page / range picker modal with IntersectionObserver lazy thumbnail rendering.
// Opens when merging a multi-page (>=2) PDF so users can pick all pages, type a range
// (e.g. "2, 5-8, 14"), or click lightweight lazy-rendered page thumbnails without UI lag.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';
import { renderPageThumbFast } from '../../engines/render/pdfjs.js';

/** Parses a 1-based page range string ("2, 5-8, 14") into sorted unique 0-based indices. */
export function parsePageRange(input, totalPages) {
  const n = Math.max(0, Math.floor(Number(totalPages) || 0));
  if (!n) return [];
  const raw = String(input || '').trim();
  if (!raw) return [];
  const out = new Set();
  for (const seg of raw.split(/[,;]+/)) {
    const s = seg.trim();
    if (!s) continue;
    const rangeM = s.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeM) {
      let a = Number(rangeM[1]), b = Number(rangeM[2]);
      if (a > b) [a, b] = [b, a];
      a = Math.max(1, a); b = Math.min(n, b);
      for (let k = a; k <= b; k++) out.add(k - 1);
      continue;
    }
    const singleM = s.match(/^(\d+)$/);
    if (singleM) {
      const k = Number(singleM[1]);
      if (k >= 1 && k <= n) out.add(k - 1);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Formats sorted 0-based page indices into a compact 1-based range string ("2, 5-8, 14"). */
export function formatPageRange(indices) {
  const sorted = [...new Set((indices || []).filter((i) => Number.isInteger(i) && i >= 0))].sort((a, b) => a - b);
  if (!sorted.length) return '';
  const parts = [];
  let start = sorted[0], prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) { prev = cur; continue; }
    parts.push(start === prev ? String(start + 1) : `${start + 1}-${prev + 1}`);
    start = cur; prev = cur;
  }
  return parts.join(', ');
}

/** Applies a thumbnail click (with Shift+Click contiguous range selection) to `selected`. */
export function applyPagePickerClick(selected, lastAnchorIdx, clickedIdx, shiftKey) {
  if (shiftKey && Number.isInteger(lastAnchorIdx)) {
    const a = Math.min(lastAnchorIdx, clickedIdx);
    const b = Math.max(lastAnchorIdx, clickedIdx);
    const targetOn = selected.has(lastAnchorIdx);
    for (let k = a; k <= b; k++) {
      if (targetOn) selected.add(k);
      else selected.delete(k);
    }
    return clickedIdx;
  }
  if (selected.has(clickedIdx)) selected.delete(clickedIdx);
  else selected.add(clickedIdx);
  return clickedIdx;
}

export function openPdfPagePickerModal({ fileName = 'PDF', pdfjsDoc, totalPages, lockedInsertIndex = null }) {
  return new Promise((resolve) => {
    const selected = new Set(Array.from({ length: totalPages }, (_, i) => i));
    let lastAnchorIdx = null;
    let mode = 'all'; // 'all' | 'custom'
    let position = lockedInsertIndex != null ? 'locked' : 'afterCurrent';
    let aborted = false;

    const rAll = h('input', { type: 'radio', name: 'pp-mode', value: 'all', checked: true });
    const rCustom = h('input', { type: 'radio', name: 'pp-mode', value: 'custom' });
    const rangeInp = h('input', {
      type: 'text',
      class: 'pp-range-inp',
      'data-testid': 'pp-range-input',
      placeholder: t('ppRangePlaceholder'),
      value: `1-${totalPages}`,
    });
    const selToggleBtn = h('button', { type: 'button', class: 'btn pp-mini-btn' }, t('ppDeselectAll'));
    const topBar = h('div', { class: 'pp-top' },
      h('label', { class: 'pp-radio' }, rAll, h('span', {}, t('ppAllPages').replace('{n}', String(totalPages)))),
      h('label', { class: 'pp-radio pp-radio-range' }, rCustom, h('span', {}, t('ppCustomRange')), rangeInp),
      selToggleBtn);

    const grid = h('div', { class: 'pp-grid', 'data-testid': 'pp-grid' });
    const cards = [];
    const renderQueue = [];
    const blobUrls = [];
    let activeWorkers = 0;
    const CONCURRENCY = 2;
    const runWorker = async () => {
      activeWorkers++;
      while (renderQueue.length && !aborted) {
        const job = renderQueue.shift();
        if (!job || job.done) continue;
        job.done = true;
        try {
          const pg = await pdfjsDoc.getPage(job.idx + 1);
          let url = '';
          try {
            if (aborted) break;
            const dpr = Math.min(1.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
            url = await renderPageThumbFast(pg, Math.round(140 * dpr));
          } finally {
            try { pg.cleanup(); } catch { /* ignore */ }
          }
          if (aborted) { if (url.startsWith('blob:')) URL.revokeObjectURL(url); break; }
          if (url.startsWith('blob:')) blobUrls.push(url);
          job.img.src = url;
          job.img.classList.add('ready');
        } catch { /* ignore */ }
      }
      activeWorkers--;
    };
    const pumpRender = () => {
      while (activeWorkers < CONCURRENCY && renderQueue.length && !aborted) runWorker();
    };

    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          for (const en of entries) {
            if (!en.isIntersecting) continue;
            const idx = Number(en.target.dataset.idx);
            const c = cards[idx];
            if (c && !c.queued) {
              c.queued = true;
              renderQueue.push(c);
              io.unobserve(en.target);
            }
          }
          pumpRender();
        }, { root: grid, rootMargin: '180px 0px' })
      : null;

    const addBtn = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'pp-confirm' });
    const syncUi = ({ fromInput = false } = {}) => {
      const cnt = selected.size;
      const allOn = cnt === totalPages;
      if (!fromInput) {
        mode = allOn ? 'all' : 'custom';
        rAll.checked = mode === 'all';
        rCustom.checked = mode === 'custom';
        rangeInp.value = formatPageRange([...selected]);
      }
      selToggleBtn.textContent = allOn ? t('ppDeselectAll') : t('ppSelectAll');
      for (const c of cards) c.el.classList.toggle('on', selected.has(c.idx));
      addBtn.disabled = cnt === 0;
      addBtn.textContent = t('ppAddBtn').replace('{n}', String(cnt));
    };

    for (let i = 0; i < totalPages; i++) {
      const img = h('img', { class: 'pp-thumb', alt: '', decoding: 'async', draggable: 'false' });
      const badge = h('span', { class: 'pp-chk' }, '✓');
      const num = h('span', { class: 'pp-num' }, String(i + 1));
      const el = h('button', {
        type: 'button',
        class: 'pp-card on',
        'data-idx': String(i),
        onmousedown: (e) => { if (e && e.shiftKey) e.preventDefault(); },
        onclick: (e) => {
          lastAnchorIdx = applyPagePickerClick(selected, lastAnchorIdx, i, !!(e && e.shiftKey));
          syncUi();
        },
      }, h('div', { class: 'pp-thumb-wrap' }, img, badge), num);
      const rec = { idx: i, el, img, queued: false, done: false };
      cards.push(rec);
      grid.append(el);
      if (io) io.observe(el);
    }

    rAll.onchange = () => {
      if (!rAll.checked) return;
      lastAnchorIdx = null;
      selected.clear();
      for (let i = 0; i < totalPages; i++) selected.add(i);
      syncUi();
    };
    rCustom.onchange = () => {
      if (!rCustom.checked) return;
      mode = 'custom';
      rangeInp.focus();
      rangeInp.select();
    };
    rangeInp.addEventListener('focus', () => { rCustom.checked = true; mode = 'custom'; });
    rangeInp.addEventListener('input', () => {
      rCustom.checked = true;
      mode = 'custom';
      lastAnchorIdx = null;
      const parsed = parsePageRange(rangeInp.value, totalPages);
      selected.clear();
      for (const idx of parsed) selected.add(idx);
      syncUi({ fromInput: true });
    });
    rangeInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && selected.size > 0) {
        e.preventDefault();
        addBtn.click();
      }
    });
    selToggleBtn.onclick = () => {
      lastAnchorIdx = null;
      const allOn = selected.size === totalPages;
      selected.clear();
      if (!allOn) for (let i = 0; i < totalPages; i++) selected.add(i);
      syncUi();
    };

    let posSel = null;
    if (lockedInsertIndex != null) {
      posSel = h('div', { class: 'pp-pos-fixed' }, t('ppPosAtSlot').replace('{n}', String(lockedInsertIndex + 1)));
    } else {
      const sel = h('select', { class: 'pp-pos-sel', onchange: () => { position = sel.value; } },
        h('option', { value: 'afterCurrent' }, t('ppPosAfterCurrent')),
        h('option', { value: 'end' }, t('ppPosEnd')),
        h('option', { value: 'start' }, t('ppPosStart')));
      posSel = h('label', { class: 'pp-pos-wrap' }, h('span', {}, t('ppPosLabel')), sel);
    }

    const body = h('div', { class: 'pp-body' }, topBar, grid);
    const cancelBtn = h('button', { type: 'button', class: 'btn', onclick: () => finish(null) }, t('cancel'));
    addBtn.onclick = () => {
      const indices = [...selected].sort((a, b) => a - b);
      if (!indices.length) return;
      finish({ indices, position, lockedInsertIndex });
    };
    const foot = h('div', { class: 'modal-foot pp-foot' }, posSel, h('div', { class: 'grow' }), cancelBtn, addBtn);
    const modal = openModal({
      title: `${t('ppTitle')} — ${fileName}`,
      body,
      foot,
      cls: 'pp-modal',
      closeOnBackdrop: false,
      onClose: () => finish(null),
    });

    const onEsc = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };
    document.addEventListener('keydown', onEsc, true);

    let settled = false;
    function finish(val) {
      if (settled) return;
      settled = true;
      aborted = true;
      document.removeEventListener('keydown', onEsc, true);
      if (io) io.disconnect();
      for (const u of blobUrls) { try { URL.revokeObjectURL(u); } catch { /* */ } }
      try { modal.close(); } catch { /* */ }
      resolve(val);
    }

    syncUi();
  });
}
