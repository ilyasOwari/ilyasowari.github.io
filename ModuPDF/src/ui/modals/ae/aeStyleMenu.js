// Two-option "Stili temizle" dropdown menu:
//   1) "Tüm biçimi sıfırla" (full reset)
//   2) "Yazı tipini ve aralıkları eşitle" (unify dominant font/size + reset letter & line spacing,
//      while preserving colors, bold/italic/underline, boxes, and paragraph indents).
import { h } from '../../common/dom.js';
import { t } from '../../../i18n/i18n.js';
import { icon } from '../../../../assets/icons/icons.js';
import { pickUniformClearStyle } from '../sectionEditorOps.js';

export function pickDominantFontAndSize(targetList, fonts) {
  const fontCounts = new Map();
  const sizeCounts = new Map();
  const origIdMap = new Map();
  for (const f of fonts?.orig || []) {
    if (!f || !f.id) continue;
    origIdMap.set(f.id, f.id);
    const bare = f.id.startsWith('orig:') ? f.id.slice(5) : f.id;
    origIdMap.set(bare, f.id);
    origIdMap.set(`orig:${bare}`, f.id);
  }
  const resolveOrigId = (rawId) => {
    if (!rawId) return null;
    if (origIdMap.has(rawId)) return origIdMap.get(rawId);
    const prefixed = rawId.startsWith('orig:') ? rawId : `orig:${rawId}`;
    return origIdMap.has(prefixed) ? origIdMap.get(prefixed) : null;
  };
  for (const item of targetList || []) {
    const ed = item && item.ed ? item.ed : item;
    if (!ed || !ed.value) continue;
    const paras = ed.value() || [];
    const m = ed.model || {};
    const cg = m.charGlyph || m.origCharGlyph || [];
    const pbs = ed._paraBs || [];
    const rng = item && item.range ? item.range : null;
    const i0 = rng && Number.isInteger(rng.i0) ? Math.max(0, rng.i0) : 0;
    const i1 = rng && Number.isInteger(rng.i1) ? Math.min(paras.length - 1, rng.i1) : paras.length - 1;
    const baseSz = Number(ed.baseSize) > 0 ? Math.round(Number(ed.baseSize) * 2) / 2 : 0;
    let gOff = 0;
    for (let pi = 0; pi < i0; pi++) gOff += Array.from((paras[pi] && paras[pi].text) || '').length;
    for (let pi = i0; pi <= i1; pi++) {
      const p = paras[pi];
      if (!p || !p.text) continue;
      const chars = Array.from(p.text);
      const a = (rng && pi === i0 && Number.isInteger(rng.s0)) ? Math.max(0, rng.s0) : 0;
      const b = (rng && pi === i1 && Number.isInteger(rng.e1)) ? Math.min(chars.length, rng.e1) : chars.length;
      const stAt = new Array(chars.length).fill(null);
      for (const r of p.st || []) {
        for (let k = Math.max(0, r.a); k < Math.min(chars.length, r.b); k++) stAt[k] = r.s || null;
      }
      const paraBase = Number(pbs[pi]) > 0 ? Math.round(Number(pbs[pi]) * 2) / 2 : baseSz;
      for (let k = a; k < b; k++) {
        if (!chars[k] || /^\s$/.test(chars[k])) continue;
        const st = stAt[k] || {};
        const gl = cg[gOff + k];
        const fKey = st.f || resolveOrigId(gl && gl.g && gl.g.font && gl.g.font.id);
        if (fKey) fontCounts.set(fKey, (fontCounts.get(fKey) || 0) + 1);
        const glSz = gl && gl.g && gl.g.hsize > 0 ? Math.round(gl.g.hsize * 2) / 2 : 0;
        const z = Number(st.z) > 0 ? Math.round(Number(st.z) * 2) / 2 : (glSz || paraBase);
        if (z > 0) sizeCounts.set(z, (sizeCounts.get(z) || 0) + 1);
      }
      gOff += chars.length;
    }
  }
  const topKey = (map) => {
    let bestK = null, bestC = -1;
    for (const [k, c] of map) if (c > bestC) { bestC = c; bestK = k; }
    return bestK;
  };
  const domF = topKey(fontCounts);
  const domZ = topKey(sizeCounts);
  const fallback = pickUniformClearStyle((targetList || []).map((x) => (x && x.ed) || x), fonts);
  return {
    font: domF || fallback.font,
    setSize: domZ > 0 ? domZ : fallback.setSize,
  };
}

export function createClearStyleMenu({ keepDown, onResetAll, onNormalize }) {
  const btn = h('button', {
    type: 'button',
    class: 'rt-btn rt-spacing rt-clear-btn',
    'data-testid': 'te-clear-style',
    'data-tip': t('tblClearStyleTip'),
    'aria-label': t('tblClearStyle'),
    onpointerdown: keepDown,
    html: icon('erase', 'icon icon-sm') + `<span>${t('tblClearStyle')}</span>`,
  });

  const mkOpt = (testid, title, fn) => h('button', {
    type: 'button',
    class: 'rt-cs-menu-opt',
    'data-testid': testid,
    onpointerdown: keepDown,
    onclick: (e) => {
      e.stopPropagation();
      close();
      fn && fn();
    },
  }, h('span', { class: 'rt-cs-menu-title' }, title));

  const pop = h('div', { class: 'bx-pop rt-clear-pop', hidden: true, 'data-testid': 'te-clear-style-pop' },
    mkOpt('te-clear-reset-all', t('clearStyleResetAll'), onResetAll),
    mkOpt('te-clear-normalize', t('clearStyleNormalize'), onNormalize));

  const close = () => {
    pop.hidden = true;
    btn.classList.remove('on');
  };
  const toggle = () => {
    if (!pop.hidden) { close(); return; }
    if (pop.parentNode !== document.body) {
      document.querySelectorAll('body > .rt-clear-pop').forEach((n) => { if (n !== pop) n.remove(); });
      document.body.appendChild(pop);
    }
    pop.hidden = false;
    btn.classList.add('on');
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth || 256;
    const hPx = pop.offsetHeight || 112;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px';
    pop.style.top = (r.bottom + 6 + hPx <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - hPx - 6)) + 'px';
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  const onDocDown = (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) close();
  };
  document.addEventListener('pointerdown', onDocDown, true);
  return {
    btn,
    pop,
    close,
    destroy: () => {
      document.removeEventListener('pointerdown', onDocDown, true);
      pop.remove();
    },
  };
}
