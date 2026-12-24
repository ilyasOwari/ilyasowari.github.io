// Compact formatting bar of the text editor: bold / italic / underline, colour
// swatches, bigger / smaller, font picker. Works on the current selection.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { setFontCss } from './richText.js';
import { pickUniformClearStyle } from './sectionEditorOps.js';
import { pickDominantFontAndSize } from './ae/aeStyleMenu.js';
import { customSwatch } from '../common/colorPick.js';
import { createCheckBoxPopover } from './ae/aeCheckBoxPop.js';
import { createCharSpacePopover } from './charSpacePopover.js';
import { createLinkPopover } from './rtLinks.js';
import { ensureGoogleFontFace } from '../../engines/text/googleFontLoader.js';
import { matchedFontLabelOfEditors } from './matchedFontLabel.js';

export const SWATCHES = [
  ['#1f1f1f', 'clBlack'], ['#d62828', 'clRed'], ['#e9b400', 'clYellow'],
];
let facesDone = false;
export function registerLibraryFaces(man) {
  if (facesDone) return; facesDone = true;
  for (const m of man) {
    try { document.fonts.add(new FontFace(`PFL ${m.family}`, `url(assets/fonts/${m.file})`, { weight: String(m.weight || 400), style: m.italic ? 'italic' : 'normal' })); } catch (e) { /* ignore */ }
  }
}

export function richToolbar({ editors, fonts, man, lead = [], afterFormat = [], mid = [], afterSpacing = [], tail = [], defaultName = null, linkInTools = false, fontInTools = false, sizeInTools = false, swatchesInTools = false, getMultiRanges = null, onMultiApplied = null, sizeField = false, onAlign = null, getAlignState = null, onCheckBox = null, getCheckBoxState = null, onCleanCheckBox = null, onSmartOrderCheckBox = null, objectLinks = null }) {
  if (man) registerLibraryFaces(man);
  const famOf = new Map();
  if (fonts) { for (const f of fonts.orig) famOf.set(f.id, f.family); for (const f of fonts.lib) famOf.set(f.id, f.family); }
  setFontCss((id) => (famOf.has(id) ? `"PFL ${famOf.get(id)}", sans-serif` : null));
  // fix187: without an explicit st.f, show the matched font's readable name (e.g. Fredoka)
  // instead of "Orijinal Yazı Tipi"; falls back safely when it cannot be resolved / is mixed.
  const matchedCache = new WeakMap();
  let matchedPending = false;
  const matchedLabelFor = (ts) => {
    const eds = (ts || []).map((x) => x.ed).filter((e) => e && e.model && !e.badge);
    if (!eds.length) return null;
    const got = eds.map((e) => matchedCache.get(e.model));
    if (got.some((v) => v === undefined)) {
      if (!matchedPending) {
        matchedPending = true;
        Promise.all(eds.map(async (e) => { if (!matchedCache.has(e.model)) matchedCache.set(e.model, await matchedFontLabelOfEditors([e], fonts, man)); }))
          .catch(() => {}).then(() => { matchedPending = false; refresh(); });
      }
      return null;
    }
    if (got.some((v) => !v)) return null;
    return got.every((v) => v === got[0]) ? got[0] : null;
  };
  const nameOf = (id, ts = null) => { const all = fonts ? fonts.orig.concat(fonts.lib) : []; const f = all.find((x) => x.id === id); return f ? f.name : (id ? (defaultName || t('rtFontDefault')) : (defaultName || matchedLabelFor(ts || targets()) || t('rtFontDefault'))); };
  const allVisibleNonBadgeEds = () => editors.filter((e) => {
    if (e.badge || !e.paper || !e.paper.isConnected) return false;
    const wrap = e.el || e.paper;
    return !wrap.hidden && !wrap.closest('[hidden]');
  });
  const allVisibleParas = () => allVisibleNonBadgeEds().flatMap((e) => [...e.paper.querySelectorAll(':scope > .te-para')]);
  const hasLiveSelIn = (ed) => {
    const s = getSelection();
    return !!(ed && s && s.rangeCount && !s.getRangeAt(0).collapsed && ed.paper && ed.paper.contains(s.anchorNode));
  };
  const current = () => { const s = getSelection(); return s.rangeCount ? editors.find((e) => e.paper.contains(s.anchorNode)) : null; };
  // the full colour chooser takes the focus: remember the text selection first
  let saved = null;
  const remember = () => {
    const s = getSelection();
    const ed = current();
    const collapsed = !(s && s.rangeCount && !s.getRangeAt(0).collapsed);
    saved = ed && s.rangeCount ? { ed, r: s.getRangeAt(0).cloneRange(), collapsed, sel: !collapsed ? ed.saveSelection() : null } : null;
  };
  const restore = () => { if (!saved) return; const s = getSelection(); s.removeAllRanges(); s.addRange(saved.r); };
  const run = (op) => {
    const mr = getMultiRanges ? getMultiRanges() : null;
    if (mr && mr.length) {
      // one decision for the whole multi-cell selection: all on -> off, otherwise on
      if (op.toggle || op.vpos) {
        const key = op.toggle || op.vpos;
        const states = mr.map((r) => (r.ed && r.ed.rangeAllOn ? r.ed.rangeAllOn(key, r) : null)).filter((v) => v !== null);
        op = { ...op, on: !(states.length && states.every(Boolean)) };
      }
      let ok = false;
      for (const r of mr) if (r.ed && r.ed.applyStyle(op, r)) ok = true;
      if (!ok) return;
      onMultiApplied && onMultiApplied();
      refresh();
      return;
    }
    const ed = current();
    if (ed && hasLiveSelIn(ed)) {
      if (!ed.applyStyle(op)) return;
      refresh();
      return;
    }
    const ts = targets();
    if (!ts.length) return;
    if (op.toggle || op.vpos) {
      const key = op.toggle || op.vpos;
      const states = ts.map((x) => (x.ed.rangeAllOn ? x.ed.rangeAllOn(key, x.range) : null)).filter((v) => v !== null);
      op = { ...op, on: !(states.length && states.every(Boolean)) };
    }
    let ok = false;
    ts.forEach((x, idx) => {
      if (x.ed.applyStyle(op, x.range, { batch: idx < ts.length - 1 })) ok = true;
    });
    if (!ok) return;
    refresh();
  };
  const clearAllStyle = (clearBlockBox) => {
    const ts = targets();
    if (!ts.length) return;
    const { font, setSize } = pickUniformClearStyle(ts.map((x) => x.ed), fonts);
    const clearOp = {
      clear: true,
      ...(font ? { font } : {}),
      ...(setSize > 0 ? { setSize } : {}),
    };
    ts.forEach((x, idx) => {
      const batch = idx < ts.length - 1;
      x.ed.applyStyle(clearOp, x.range, { batch });
    });
    if (clearBlockBox) clearBlockBox();
    if (getMultiRanges && getMultiRanges()?.length) onMultiApplied && onMultiApplied();
    refresh();
  };
  const normalizeTypography = () => {
    const ts = targets();
    if (!ts.length) return;
    const { font, setSize } = pickDominantFontAndSize(ts, fonts);
    const normOp = {
      font: font ?? null,
      ...(setSize > 0 ? { setSize } : {}),
      cs: 0,
      ls: 0,
    };
    ts.forEach((x, idx) => {
      const batch = idx < ts.length - 1;
      x.ed.applyStyle(normOp, x.range, { batch });
    });
    if (getMultiRanges && getMultiRanges()?.length) onMultiApplied && onMultiApplied();
    refresh();
  };
  // Size and font also work without a selection: then the whole text the caret
  // was last in (the cell) gets them. The last editor / selection is remembered
  // because the size field takes the focus.
  let lastEd = null, lastRange = null;
  const trackSel = () => {
    const ed = current();
    if (!ed) return;
    lastEd = ed;
    const s = getSelection();
    lastRange = s.rangeCount && !s.getRangeAt(0).collapsed ? ed.saveSelection() : null;
  };
  const targets = () => {
    const mr = getMultiRanges ? getMultiRanges() : null;
    if (mr && mr.length) return mr.filter((r) => r.ed).map((r) => ({ ed: r.ed, range: r }));
    const ed = current();
    const s = getSelection();
    if (ed && s.rangeCount && !s.getRangeAt(0).collapsed) return [{ ed, range: null }];
    if (!ed && lastRange && lastEd && editors.includes(lastEd) && lastEd.paper.isConnected) {
      return [{ ed: lastEd, range: lastRange }];
    }
    const all = allVisibleNonBadgeEds();
    if (all.length) return all.map((e) => ({ ed: e, range: e.wholeRange() }));
    const visAny = editors.filter((e) => e.paper && e.paper.isConnected && !(e.el || e.paper).hidden && !(e.el || e.paper).closest('[hidden]'));
    return visAny.map((e) => ({ ed: e, range: e.wholeRange() }));
  };
  const runAll = (op) => {
    const ts = targets();
    let ok = false;
    ts.forEach((x, idx) => {
      if (x.ed.applyStyle(op, x.range, { batch: idx < ts.length - 1 })) ok = true;
    });
    if (!ok) return;
    if (getMultiRanges && getMultiRanges()?.length) onMultiApplied && onMultiApplied();
    refresh();
  };
  const keep = (e) => e.preventDefault();
  const bindHoldRepeat = (btn, fn) => {
    let holdT = null, holdI = null, handled = false;
    const stop = () => {
      if (holdT) { clearTimeout(holdT); holdT = null; }
      if (holdI) { clearInterval(holdI); holdI = null; }
    };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.disabled) return;
      e.preventDefault();
      handled = true;
      fn();
      holdT = setTimeout(() => {
        holdI = setInterval(() => { if (btn.disabled) stop(); else fn(); }, 65);
      }, 300);
    });
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('blur', stop);
    btn.addEventListener('click', (e) => {
      if (handled) { handled = false; e.preventDefault(); return; }
      if (!btn.disabled) fn();
    });
  };
  const hasMulti = () => { const mr = getMultiRanges ? getMultiRanges() : null; return !!(mr && mr.length); };
  const tb = (key, label, tip, op) => h('button', { class: 'rt-btn rt-' + key, 'data-testid': 'rt-' + key, 'data-tip': tip, 'aria-label': tip, onpointerdown: keep, onclick: () => run(op) }, label);
  const bB = tb('b', 'B', t('rtBold'), { toggle: 'b' });
  const bI = tb('i', 'I', t('rtItalic'), { toggle: 'i' });
  const bU = tb('u', 'U', t('rtUnderline'), { toggle: 'u' });
  const sw = h('div', { class: 'rt-swatches' },
    h('button', { class: 'rt-sw rt-sw-none', 'data-testid': 'rt-color-none', 'data-tip': t('rtOrigColor'), 'aria-label': t('rtOrigColor'), onpointerdown: keep, onclick: () => run({ color: null }) }),
    ...SWATCHES.map(([c, k]) => h('button', { class: 'rt-sw', 'data-testid': 'rt-color', 'data-color': c, 'data-tip': t(k), 'aria-label': t(k), style: { background: c }, onpointerdown: keep, onclick: () => run({ color: c }) })),
    customSwatch({ testid: 'rt-color-custom', beforeOpen: remember, onPick: (c) => { restore(); run({ color: c }); remember(); } }));
  const bSup = h('button', { class: 'rt-btn rt-v', 'data-testid': 'rt-sup', 'data-tip': t('rtSup'), 'aria-label': t('rtSup'), onpointerdown: keep, onclick: () => run({ vpos: 'sup' }), html: '<span class="rt-v-lbl">x<sup>2</sup></span>' });
  const bSub = h('button', { class: 'rt-btn rt-v', 'data-testid': 'rt-sub', 'data-tip': t('rtSub'), 'aria-label': t('rtSub'), onpointerdown: keep, onclick: () => run({ vpos: 'sub' }), html: '<span class="rt-v-lbl">x<sub>2</sub></span>' });
  const minusSvg = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9"/></svg>`;
  const plusSvg = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>`;
  const smaller = h('button', { class: 'rt-btn rt-size', 'data-testid': 'rt-smaller', 'data-tip': t('rtSmaller'), 'aria-label': t('rtSmaller'), html: minusSvg });
  const bigger = h('button', { class: 'rt-btn rt-size', 'data-testid': 'rt-bigger', 'data-tip': t('rtBigger'), 'aria-label': t('rtBigger'), html: plusSvg });
  bindHoldRepeat(smaller, () => runAll({ size: -1 }));
  bindHoldRepeat(bigger, () => runAll({ size: +1 }));
  const sizeInp = h('input', { type: 'number', class: 'rt-size-inp', 'data-testid': 'rt-size', min: 3, max: 200, step: 0.5, 'data-tip': t('rtSize'), 'aria-label': t('rtSize'), placeholder: '–' });
  // Enter and the later blur both report a change: apply each typed value once
  let sizeShown = '';
  const applySizeInp = () => {
    if (sizeInp.value === sizeShown) return;
    const v = parseFloat(String(sizeInp.value).replace(',', '.'));
    if (!(v >= 3 && v <= 200)) { sizeInp.value = sizeShown; return; }
    sizeShown = sizeInp.value;
    runAll({ setSize: Math.round(v * 2) / 2 });
  };
  sizeInp.addEventListener('pointerdown', () => trackSel());
  sizeInp.addEventListener('focus', () => { sizeShown = sizeInp.value; });
  sizeInp.addEventListener('change', applySizeInp);
  sizeInp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); applySizeInp(); }
    if (e.key === 'Escape') { e.preventDefault(); refresh(); sizeInp.blur(); }
  });
  const sizeWrap = h('label', { class: 'rt-size-wrap' }, sizeInp, h('span', { class: 'rt-size-unit' }, 'pt'));
  const fontLabel = h('span', { class: 'rt-font-name' }, defaultName || t('rtFontDefault'));
  const fontBtn = h('button', { class: 'rt-font', 'data-testid': 'rt-font', 'data-tip': t('rtFont'), onpointerdown: keep, onclick: () => toggleList() }, fontLabel, h('span', { class: 'rt-caret' }, '▾'));
  const list = h('div', { class: 'rt-font-list', hidden: true });
  const item = (f) => h('button', {
    class: 'rt-font-item' + (f.remote ? ' rt-font-remote' : ''),
    'data-font': f.id,
    style: { fontFamily: `"PFL ${f.family}", sans-serif` },
    onpointerdown: keep,
    onclick: () => {
      list.hidden = true;
      if (f.remote) ensureGoogleFontFace(f.family).catch(() => {});
      runAll({ font: f.id });
    },
  }, f.name);
  const localLib = fonts ? fonts.lib.filter((f) => !f.remote) : [];
  const remoteLib = fonts ? fonts.lib.filter((f) => f.remote) : [];
  if (fonts) {
    list.append(h('button', { class: 'rt-font-item rt-font-def', 'data-font': '', onpointerdown: keep, onclick: () => { list.hidden = true; runAll({ font: null }); } }, t('rtFontDefault')));
    if (fonts.orig.length) { list.append(h('div', { class: 'rt-font-head' }, t('rtFontOrig'))); fonts.orig.forEach((f) => list.append(item(f))); }
    list.append(h('div', { class: 'rt-font-head' }, t('rtFontLib'))); localLib.forEach((f) => list.append(item(f)));
    if (remoteLib.length) {
      list.append(h('div', { class: 'rt-font-head' }, t('rtFontDisplay')));
      remoteLib.forEach((f) => list.append(item(f)));
    }
  }
  const fontWrap = h('div', { class: 'rt-font-wrap' }, fontBtn);
  const closePops = (except = null) => {
    if (except !== list && !list.hidden) list.hidden = true;
    if (except !== alignPop && !alignPop.hidden) { alignPop.hidden = true; syncAlignPop(); }
    if (except !== spacingPop && !spacingPop.hidden) { spacingPop.hidden = true; setSpacingMode(false); }
    if (except !== cbPop && cbPop && !cbPop.hidden) { cbPop.hidden = true; syncCbPop(); }
    if (except !== csPop && csPop && !csPop.hidden) csPop.hidden = true;
    if (except !== linkPop && !linkPop.hidden) linkPop.hidden = true;
  };
  const toggleList = () => {
    if (!targets().length) return;
    if (!list.hidden) { list.hidden = true; return; }
    closePops(list);
    if (list.parentNode !== document.body) {
      document.querySelectorAll('body > .rt-font-list').forEach((n) => { if (n !== list) n.remove(); });
      document.body.appendChild(list);
    }
    const ts = targets();
    let curFont = '';
    if (ts.length && ts[0].ed && ts[0].ed.fontOf) {
      const f0 = ts[0].ed.fontOf(ts[0].range);
      if (f0) curFont = f0;
    }
    list.querySelectorAll('.rt-font-item').forEach((it) => it.classList.toggle('on', (it.dataset.font || '') === curFont));
    list.hidden = false;
    if (remoteLib.length) remoteLib.forEach((f) => ensureGoogleFontFace(f.family).catch(() => {}));
    const r = fontBtn.getBoundingClientRect();
    const w = list.offsetWidth || 240;
    const hPx = list.offsetHeight || 280;
    list.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px';
    const topPos = r.bottom + 4 + hPx <= window.innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - hPx - 4);
    list.style.top = topPos + 'px';
  };
  const { linkBtn, linkPop, openLinkPop, linkInText, linkInUrl, prepareInline, applyInline, removeInline } = createLinkPopover({
    editors, keep, current, remember, restore, refresh,
    getSaved: () => saved,
    clearSaved: () => { saved = null; },
    beforeOpen: () => closePops(linkPop),
    objectLinks,
  });
  const spacingBtn = h('button', { type: 'button', class: 'rt-btn rt-spacing', 'data-testid': 'rt-spacing', 'data-tip': t('rtSpacing'), 'aria-label': t('rtSpacing'), onpointerdown: keep, onclick: () => toggleSpacingPop(), html: icon('lineSpacing', 'icon icon-sm') + `<span>${t('rtSpacing')}</span>` });
  let spDragCleanup = null;
  const setSpacingMode = (on) => {
    spacingBtn.classList.toggle('picking', !!on);
    const area = el.closest('.modal')?.querySelector('.te-area');
    if (!area) return;
    area.classList.toggle('te-spacing-mode', !!on);
    if (spDragCleanup) { spDragCleanup(); spDragCleanup = null; }
    if (!on) {
      area.querySelectorAll('.te-sp-hit').forEach((n) => n.classList.remove('te-sp-hit'));
      return;
    }
    const allParas = () => [...area.querySelectorAll('.te-para')];
    const paraNear = (node) => {
      const e = node && (node.nodeType === 1 ? node : node.parentElement);
      return e && (e.closest('.te-para') || e.closest('.te-paper')?.querySelector('.te-para') || e.closest('.te-row')?.querySelector('.te-para'));
    };
    // Preserve only an explicit multi-cell or non-collapsed browser text selection
    if (!area.querySelector('.te-para.te-sp-hit')) {
      const mr = getMultiRanges ? getMultiRanges() : null;
      if (mr && mr.length) {
        for (const r of mr) {
          const ps = r.ed && r.ed.paper ? [...r.ed.paper.querySelectorAll(':scope > .te-para')] : [];
          for (let i = r.i0; i <= r.i1; i++) ps[i]?.classList.add('te-sp-hit');
        }
      } else {
        const sel = getSelection();
        const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
        if (r && !r.collapsed && area.contains(r.commonAncestorContainer)) {
          for (const p of allParas()) if (r.intersectsNode(p)) p.classList.add('te-sp-hit');
        }
      }
    }
    let startPara = null, multiDrag = false;
    const onDown = (e) => {
      if (e.button !== 0 || !area.classList.contains('te-spacing-mode')) return;
      startPara = paraNear(e.target);
      multiDrag = false;
      area.querySelectorAll('.te-sp-hit').forEach((n) => n.classList.remove('te-sp-hit'));
      const onMove = (ev) => {
        if (!startPara) return;
        const curP = paraNear(document.elementFromPoint(ev.clientX, ev.clientY));
        if (!curP) return;
        if (curP.closest('.te-paper, .te-badge') !== startPara.closest('.te-paper, .te-badge')) multiDrag = true;
        if (!multiDrag) return;
        getSelection()?.removeAllRanges();
        const ps = allParas();
        const i0 = ps.indexOf(startPara), i1 = ps.indexOf(curP);
        if (i0 < 0 || i1 < 0) return;
        const lo = Math.min(i0, i1), hi = Math.max(i0, i1);
        ps.forEach((p, idx) => p.classList.toggle('te-sp-hit', idx >= lo && idx <= hi));
      };
      const onUp = () => {
        if (!multiDrag) {
          const ed = current();
          if (ed && ed.getRangeBounds) {
            const b = ed.getRangeBounds();
            if (b) for (let i = b.i0; i <= b.i1; i++) b.paras[i]?.classList.add('te-sp-hit');
          } else if (startPara) {
            startPara.classList.add('te-sp-hit');
          }
        }
        startPara = null;
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
      };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
    };
    area.addEventListener('pointerdown', onDown, true);
    spDragCleanup = () => area.removeEventListener('pointerdown', onDown, true);
  };
  const minSafeLs = () => {
    const area = el.closest('.modal')?.querySelector('.te-area');
    const hits = area ? [...area.querySelectorAll('.te-para.te-sp-hit')] : [];
    const ed0 = current();
    const targets = hits.length ? hits : (hasLiveSelIn(ed0) ? [...ed0.paper.querySelectorAll(':scope > .te-para')] : allVisibleParas());
    if (!targets.length) return -10;
    let minAllowed = -10;
    for (const p of targets) {
      const cs = getComputedStyle(p);
      const fs = parseFloat(cs.fontSize) || 12;
      const lh = parseFloat(cs.lineHeight) || fs * 1.2;
      const slack = Math.max(0, Math.floor(lh - fs * 0.88));
      minAllowed = Math.max(minAllowed, -slack);
    }
    return minAllowed;
  };
  const currentSpacingVal = () => {
    const area = el.closest('.modal')?.querySelector('.te-area');
    const hits = area ? [...area.querySelectorAll('.te-para.te-sp-hit')] : [];
    if (hits.length) {
      const vals = hits.map((p) => Number(p.dataset.ls) || 0);
      return vals.every((v) => v === vals[0]) ? vals[0] : 0;
    }
    const ed = current();
    if (ed && hasLiveSelIn(ed)) {
      const s = ed.selectionStyle() || {};
      return Number(s.ls) || 0;
    }
    const ps = allVisibleParas();
    if (ps.length) {
      const vals = ps.map((p) => Number(p.dataset.ls) || 0);
      if (vals.every((v) => v === vals[0])) return vals[0];
    }
    return 0;
  };
  const applySpacingVal = (raw) => {
    const minLs = minSafeLs();
    const v = Math.max(minLs, Math.min(30, Math.round(Number(raw) || 0)));
    const area = el.closest('.modal')?.querySelector('.te-area');
    const hits = area ? [...area.querySelectorAll('.te-para.te-sp-hit')] : [];
    const mr = getMultiRanges ? getMultiRanges() : null;
    let applied = false;
    if (hits.length) {
      for (const p of hits) {
        const ed = editors.find((e) => e.paper && e.paper.contains(p));
        if (ed && ed.applyLsToPara && ed.applyLsToPara(p, v)) applied = true;
      }
    } else if (mr && mr.length) {
      for (const r of mr) if (r.ed && r.ed.applyStyle({ ls: v }, r)) applied = true;
      if (applied && onMultiApplied) onMultiApplied();
    } else {
      const ed = current();
      if (ed && hasLiveSelIn(ed)) {
        applied = ed.applyStyle({ ls: v });
      } else if (saved && !saved.collapsed && saved.sel && saved.ed && !saved.ed.badge) {
        applied = saved.ed.applyStyle({ ls: v }, saved.sel);
      } else {
        for (const e of allVisibleNonBadgeEds()) {
          for (const p of e.paper.querySelectorAll(':scope > .te-para')) {
            if (e.applyLsToPara && e.applyLsToPara(p, v)) applied = true;
          }
        }
      }
    }
    if (!applied) return;
    refresh();
    syncSpacingPop(v);
  };
  const spDec = h('button', { type: 'button', class: 'rt-sp-step', 'data-testid': 'rt-sp-dec', 'aria-label': '-' }, '−');
  const spInput = h('input', {
    type: 'number', class: 'rt-sp-inp', min: '-10', max: '30', step: '1', value: '0', 'data-testid': 'rt-sp-input',
    oninput: () => {
      const n = Number(spInput.value);
      if (spInput.value !== '' && spInput.value !== '-' && Number.isFinite(n)) applySpacingVal(n);
    },
    onkeydown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applySpacingVal(spInput.value); spacingPop.hidden = true; setSpacingMode(false); }
      else if (e.key === 'Escape') { e.preventDefault(); spacingPop.hidden = true; setSpacingMode(false); }
    },
  });
  const spInc = h('button', { type: 'button', class: 'rt-sp-step', 'data-testid': 'rt-sp-inc', 'aria-label': '+' }, '+');
  bindHoldRepeat(spDec, () => applySpacingVal((Number(spInput.value) || 0) - 1));
  bindHoldRepeat(spInc, () => applySpacingVal((Number(spInput.value) || 0) + 1));
  const spacingPop = h('div', { class: 'bx-pop rt-sp-pop', hidden: true, 'data-testid': 'rt-sp-pop' }, spDec, spInput, spInc);
  const syncSpacingPop = (curVal) => {
    const minLs = minSafeLs();
    const v = Math.max(minLs, Math.min(30, Math.round(Number(curVal) || 0)));
    spInput.value = String(v);
    spDec.disabled = v <= minLs;
    spInc.disabled = v >= 30;
  };
  const toggleSpacingPop = () => {
    if (!spacingPop.hidden) { spacingPop.hidden = true; setSpacingMode(false); return; }
    closePops(spacingPop);
    const ed = current();
    if (ed) remember();
    else saved = null;
    syncSpacingPop(currentSpacingVal());
    if (spacingPop.parentNode !== document.body) {
      document.querySelectorAll('body > .rt-sp-pop').forEach((n) => { if (n !== spacingPop) n.remove(); });
      document.body.appendChild(spacingPop);
    }
    spacingPop.hidden = false;
    setSpacingMode(true);
    const r = spacingBtn.getBoundingClientRect();
    spacingPop.style.left = Math.max(8, Math.min(window.innerWidth - 96, r.left)) + 'px';
    const hPx = spacingPop.offsetHeight || 110;
    spacingPop.style.top = (r.bottom + 6 + hPx <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - hPx - 8)) + 'px';
  };
  const SVG_ALIGN = 'viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const ALIGN_ICONS = {
    left: `<svg ${SVG_ALIGN}><path d="M3 4.5h12M3 7.5h8M3 10.5h11M3 13.5h7"/></svg>`,
    center: `<svg ${SVG_ALIGN}><path d="M3 4.5h12M5 7.5h8M3.5 10.5h11M5.5 13.5h7"/></svg>`,
    right: `<svg ${SVG_ALIGN}><path d="M3 4.5h12M7 7.5h8M4 10.5h11M8 13.5h7"/></svg>`,
    justify: `<svg ${SVG_ALIGN}><path d="M3 4.5h12M3 7.5h12M3 10.5h12M3 13.5h12"/></svg>`,
    top: `<svg ${SVG_ALIGN}><path d="M3.5 3.5h11M9 6.5v8.5M6 9.5l3-3 3 3"/></svg>`,
    middle: `<svg ${SVG_ALIGN}><path d="M3.5 9h11M9 2.5v4.5M6.5 4.8L9 7.2l2.5-2.4M9 15.5V11M6.5 13.2L9 10.8l2.5 2.4"/></svg>`,
    bottom: `<svg ${SVG_ALIGN}><path d="M3.5 14.5h11M9 3v8.5M6 8.5l3 3 3-3"/></svg>`,
  };
  const alignBtn = h('button', { type: 'button', class: 'rt-btn rt-spacing rt-align', 'data-testid': 'rt-align', 'data-tip': t('rtAlign'), 'aria-label': t('rtAlign'), onpointerdown: keep, onclick: () => toggleAlignPop(), html: icon('alignLeft', 'icon icon-sm') + `<span>${t('rtAlign')}</span>` });
  const alignHBtns = new Map();
  const alignVBtns = new Map();
  const curAlignState = () => {
    if (getAlignState) return getAlignState() || { hAlign: null, vAlign: null };
    const mr = getMultiRanges ? getMultiRanges() : null;
    const ed = current();
    const eds = (mr && mr.length)
      ? mr.map((r) => r.ed).filter(Boolean)
      : (hasLiveSelIn(ed) ? [ed] : allVisibleNonBadgeEds());
    if (!eds.length) return { hAlign: null, vAlign: null };
    const hVals = eds.map((e) => {
      const ha = e.getAlign ? e.getAlign() : undefined;
      return ha === undefined ? ((e.model && e.model.align) || 'left') : ha;
    });
    const vVals = eds.map((e) => (e.el && e.el.dataset && e.el.dataset.valign) || null);
    return {
      hAlign: hVals[0] != null && hVals.every((v) => v === hVals[0]) ? hVals[0] : null,
      vAlign: vVals[0] != null && vVals.every((v) => v === vVals[0]) ? vVals[0] : null,
    };
  };
  const syncAlignPop = () => {
    const stA = curAlignState();
    for (const [k, btn] of alignHBtns) btn.classList.toggle('on', stA.hAlign === k);
    for (const [k, btn] of alignVBtns) btn.classList.toggle('on', stA.vAlign === k);
    alignBtn.classList.toggle('on', !alignPop.hidden || !!(stA.hAlign && stA.hAlign !== 'left') || !!stA.vAlign);
  };
  const applyAlignAction = (payload) => {
    if (onAlign) {
      onAlign(payload);
    } else {
      const mr = getMultiRanges ? getMultiRanges() : null;
      if (mr && mr.length) {
        if (payload.hAlign) {
          for (const r of mr) r.ed?.setAlign?.(payload.hAlign, { range: r });
          onMultiApplied && onMultiApplied();
        }
      } else {
        const ed = current();
        const hasLive = ed && hasLiveSelIn(ed);
        const hasSavedLive = !hasLive && saved && !saved.collapsed && saved.r && saved.ed && !saved.ed.badge;
        if (hasLive) {
          if (payload.hAlign) ed.setAlign?.(payload.hAlign, { range: ed.getRangeBounds() });
          if (payload.vAlign && ed.el) ed.el.dataset.valign = payload.vAlign;
        } else if (hasSavedLive) {
          restore();
          if (payload.hAlign) saved.ed.setAlign?.(payload.hAlign, { range: saved.ed.getRangeBounds() });
          if (payload.vAlign && saved.ed.el) saved.ed.el.dataset.valign = payload.vAlign;
        } else {
          for (const e of allVisibleNonBadgeEds()) {
            if (payload.hAlign) e.setAlign?.(payload.hAlign);
            if (payload.vAlign && e.el) e.el.dataset.valign = payload.vAlign;
          }
        }
      }
    }
    refresh();
    syncAlignPop();
  };
  const mkPopAlignBtn = (testid, tipKey, iconKey, map, payload) => {
    const label = t(tipKey);
    const btn = h('button', {
      type: 'button', class: 'ae-align-btn', 'data-testid': testid, title: label, 'aria-label': label,
      html: ALIGN_ICONS[iconKey], onpointerdown: keep, onclick: (e) => { e.stopPropagation(); applyAlignAction(payload); },
    });
    map.set(iconKey, btn);
    return btn;
  };
  const alignPop = h('div', { class: 'bx-pop rt-align-pop', hidden: true, 'data-testid': 'rt-align-pop' },
    h('div', { class: 'rt-align-title' }, t('tblTextAlign')),
    h('div', { class: 'ae-align-grid-4' },
      mkPopAlignBtn('rt-align-left', 'tblAlignLeft', 'left', alignHBtns, { hAlign: 'left' }),
      mkPopAlignBtn('rt-align-center', 'tblAlignCenter', 'center', alignHBtns, { hAlign: 'center' }),
      mkPopAlignBtn('rt-align-right', 'tblAlignRight', 'right', alignHBtns, { hAlign: 'right' }),
      mkPopAlignBtn('rt-align-justify', 'tblAlignJustify', 'justify', alignHBtns, { hAlign: 'justify' })),
    h('div', { class: 'ae-align-grid' },
      mkPopAlignBtn('rt-valign-top', 'tblValignTop', 'top', alignVBtns, { vAlign: 'top' }),
      mkPopAlignBtn('rt-valign-middle', 'tblValignMiddle', 'middle', alignVBtns, { vAlign: 'middle' }),
      mkPopAlignBtn('rt-valign-bottom', 'tblValignBottom', 'bottom', alignVBtns, { vAlign: 'bottom' })));
  const toggleAlignPop = () => {
    if (!alignPop.hidden) { alignPop.hidden = true; syncAlignPop(); return; }
    closePops(alignPop);
    const ed = current();
    if (ed) remember();
    if (alignPop.parentNode !== document.body) {
      document.querySelectorAll('body > .rt-align-pop').forEach((n) => { if (n !== alignPop) n.remove(); });
      document.body.appendChild(alignPop);
    }
    alignPop.hidden = false;
    syncAlignPop();
    const r = alignBtn.getBoundingClientRect();
    alignPop.style.left = Math.max(8, Math.min(window.innerWidth - 184, r.left)) + 'px';
    const hPx = alignPop.offsetHeight || 60;
    alignPop.style.top = (r.bottom + 6 + hPx <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - hPx - 8)) + 'px';
  };
  const getCsVal = () => {
    const ed = current();
    if (ed && hasLiveSelIn(ed)) { const s = ed.selectionStyle() || {}; return Number(s.cs) || 0; }
    const ts = targets();
    for (const x of ts) { const s = x.ed?.selectionStyle?.(x.range); if (s && Number(s.cs)) return Number(s.cs); }
    return 0;
  };
  const { csBtn, csPop, btns: csBtns, sync: syncCsPop } = createCharSpacePopover({
    keep, runAll, getCsVal,
    onOpenWillShow: () => closePops(csPop),
  });
  let cbBtn = null, cbPop = null;
  let syncCbPop = () => {}, toggleCbPop = () => {};
  if (onCheckBox) {
    const built = createCheckBoxPopover({
      keep,
      onCheckBox,
      getCheckBoxState,
      onCleanCheckBox,
      onSmartOrderCheckBox,
      refresh,
      onOpenWillShow: () => closePops(cbPop),
    });
    cbBtn = built.cbBtn;
    cbPop = built.cbPop;
    syncCbPop = built.syncCbPop;
    toggleCbPop = built.toggleCbPop;
  }
  const onDocDown = (e) => {
    if (!fontWrap.contains(e.target) && !list.contains(e.target)) list.hidden = true;
    if (!linkPop.hidden && !linkPop.contains(e.target) && !e.target.closest('[data-testid="rt-link"]')) linkPop.hidden = true;
    if (!alignPop.hidden && !alignPop.contains(e.target) && !alignBtn.contains(e.target)) { alignPop.hidden = true; syncAlignPop(); }
    if (cbPop && !cbPop.hidden && !cbPop.contains(e.target) && !cbBtn.contains(e.target)) { cbPop.hidden = true; syncCbPop(); }
    if (!csPop.hidden && !csPop.contains(e.target) && !csBtn.contains(e.target)) csPop.hidden = true;
    if (!spacingPop.hidden && !spacingPop.contains(e.target) && !spacingBtn.contains(e.target)) { spacingPop.hidden = true; setSpacingMode(false); }
  };
  document.addEventListener('pointerdown', onDocDown, true);
  const sep = () => h('span', { class: 'rt-sep' });
  const sizeGroup = h('div', { class: 'rt-group rt-size-group' }, smaller, ...(sizeField ? [sizeWrap] : []), bigger);
  const el = h('div', { class: 'rt-bar', 'data-testid': 'rt-bar' },
    ...lead,
    h('div', { class: 'rt-group' }, bB, bI, bU, bSup, bSub),
    ...(swatchesInTools ? [] : [sw]),
    ...afterFormat,
    sep(), alignBtn,
    sep(), spacingBtn,
    sep(), csBtn,
    sep(), ...mid, ...(cbBtn ? [cbBtn] : []), ...afterSpacing,
    ...(sizeInTools ? [] : [sizeGroup]),
    ...(fontInTools ? [] : [fontWrap]),
    ...(linkInTools ? [] : [linkBtn]),
    ...tail);
  function refresh() {
    const ed = current();
    const mr = !ed && getMultiRanges ? getMultiRanges() : null;
    const tsFallback = !ed && (!mr || !mr.length) ? targets() : [];
    const s = ed ? ed.selectionStyle() || {}
      : (mr && mr.length && mr[0].ed ? mr[0].ed.selectionStyle(mr[0]) || {}
        : ((tsFallback[0] && tsFallback[0].ed && tsFallback[0].ed.selectionStyle && tsFallback[0].ed.selectionStyle(tsFallback[0].range)) || {}));
    linkBtn.classList.toggle('on', !!(s && s.link));
    const curLs = currentSpacingVal();
    spacingBtn.classList.toggle('on', !!((s && Number(s.ls)) || (!hasLiveSelIn(ed) && curLs)));
    syncAlignPop();
    syncCsPop();
    syncCbPop();
    if ((!spacingPop.hidden || (spInput.isConnected && spInput.offsetParent !== null)) && document.activeElement !== spInput) {
      syncSpacingPop(curLs);
    }
    bB.classList.toggle('on', !!s.b); bI.classList.toggle('on', !!s.i); bU.classList.toggle('on', !!s.u);
    bSup.classList.toggle('on', s.v === 'sup'); bSub.classList.toggle('on', s.v === 'sub');
    fontLabel.textContent = nameOf(s.f || null);
    if (sizeField && document.activeElement !== sizeInp) {
      // the selection's size; nothing selected: the whole text's size; blank when mixed
      const ts = targets();
      let v = null, mixed = false;
      for (const x of ts) {
        const z = x.ed.sizeOf ? x.ed.sizeOf(x.range) : null;
        if (z === null) { mixed = true; break; }
        if (v === null) v = z; else if (Math.abs(v - z) > 0.05) { mixed = true; break; }
      }
      sizeInp.value = !mixed && v !== null ? String(v) : '';
      sizeShown = sizeInp.value;
      // the font of the same text: one name, or blank-ish when mixed
      let f, fMixed = false;
      for (const x of ts) {
        const g = x.ed.fontOf ? x.ed.fontOf(x.range) : undefined;
        if (g === undefined) continue;
        if (g === null || (f !== undefined && f !== g)) { fMixed = true; break; }
        f = g;
      }
      if (fMixed) fontLabel.textContent = t('rtFontMixed');
      else if (f !== undefined) fontLabel.textContent = nameOf(f || null, ts);
    }
  }
  const onSel = () => { trackSel(); refresh(); };
  setTimeout(refresh, 0); // fix187: resolve the matched default font label once the bar is mounted
  document.addEventListener('selectionchange', onSel);
  const mobile = {
    alignHBtns: [...alignHBtns.values()],
    alignVBtns: [...alignVBtns.values()],
    syncAlignPop,
    spDec, spInput, spInc,
    openSpacingInline: () => {
      const ed = current();
      if (ed) remember(); else saved = null;
      syncSpacingPop(currentSpacingVal());
      setSpacingMode(true);
    },
    closeSpacingInline: () => setSpacingMode(false),
    csBtns,
    syncCsPop,
    linkInText,
    linkInUrl,
    prepareLinkInline: prepareInline,
    applyLinkInline: applyInline,
    removeLinkInline: removeInline,
    applyColor: (c) => run({ color: c }),
    customSwatchEl: sw.querySelector('.cp-custom'),
  };
  return { el, fontEl: fontWrap, sizeEl: sizeGroup, swatchesEl: sw, styleGroup: el.querySelector('.rt-group'), alignBtn, spacingBtn, csBtn, cbBtn, openLinkPop, clearAllStyle, normalizeTypography, refresh, mobile, destroy: () => {
    document.removeEventListener('selectionchange', onSel);
    document.removeEventListener('pointerdown', onDocDown, true);
    if (spDragCleanup) { try { spDragCleanup(); } catch { /* */ } }
    spacingPop.remove(); csPop.remove(); alignPop.remove(); linkPop.remove(); list.remove(); if (cbPop) cbPop.remove();
  } };
}
