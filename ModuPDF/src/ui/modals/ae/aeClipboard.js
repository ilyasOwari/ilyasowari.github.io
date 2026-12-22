// Shared cross-modal clipboard for "Düzenle" (Area Editor):
// persists copied/cut stage objects (images/photos, single or multi-selected)
// and rich/plain text across closing one block's "Düzenle" and opening another.
import { h } from '../../common/dom.js';
import { readPara, rangesOf } from '../richText.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

let sharedClip = null; // { kind: 'stage'|'text', items?, text?, paras?, prevOsText?, sourceId?, at }

export function getAeClip() {
  return sharedClip;
}

export function clearAeClip() {
  sharedClip = null;
}

export function setAeTextClip(text, paras = null) {
  if (!text) return;
  sharedClip = {
    kind: 'text',
    text: String(text),
    paras: paras ? clone(paras) : null,
    at: Date.now(),
  };
}

export function setAeStageClip(items, { sourceId = null, prevOsText = '' } = {}) {
  if (!Array.isArray(items) || !items.length) return;
  sharedClip = {
    kind: 'stage',
    items: clone(items),
    prevOsText: prevOsText || '',
    sourceId,
    at: Date.now(),
  };
}

// Captures one or more selected stage objects (images or PDF photos) with relative offsets.
export function captureStageObjects(selectedObjs) {
  const valid = (selectedObjs || []).filter((o) => o && !o.deleted && (o.type === 'img' || o.type === 'photo'));
  if (!valid.length) return [];
  const minX = Math.min(...valid.map((o) => o.x || 0));
  const minY = Math.min(...valid.map((o) => o.y || 0));
  const out = [];
  for (const o of valid) {
    let imgSpec = null;
    if (o.type === 'img' && o.img && o.img.dataUrl) {
      imgSpec = clone(o.img);
    } else if (o.type === 'photo' && o.canvas && o.canvas.width > 0 && o.canvas.height > 0) {
      try {
        imgSpec = { dataUrl: o.canvas.toDataURL('image/png'), anchor: 0, wrap: false, width: 1 };
      } catch { imgSpec = null; }
    }
    if (!imgSpec) continue;
    out.push({
      type: 'img',
      img: imgSpec,
      w: Math.max(8, o.w || 40),
      h: Math.max(8, o.h || 40),
      dx: (o.x || 0) - minX,
      dy: (o.y || 0) - minY,
    });
  }
  return out;
}

// Extracts combined plain text + rich paragraph specs from AreaEditor multiRanges (e.g. after Ctrl+A).
export function extractMultiRangesRich(multiRanges) {
  if (!Array.isArray(multiRanges) || !multiRanges.length) return null;
  const textParts = [];
  const parasOut = [];
  for (const r of multiRanges) {
    if (!r || !r.ed || !r.ed.paper) continue;
    const pEls = [...r.ed.paper.children];
    for (let i = r.i0; i <= Math.min(r.i1, pEls.length - 1); i++) {
      const ch = readPara(pEls[i]);
      const a = i === r.i0 ? Math.max(0, r.s0) : 0;
      const b = i === r.i1 ? Math.min(ch.length, r.e1) : ch.length;
      const slice = ch.slice(a, b);
      const txt = slice.map((c) => c.ch).join('');
      textParts.push(txt);
      parasOut.push({ text: txt, st: rangesOf(slice) });
    }
  }
  const text = textParts.join('\n');
  return text ? { text, paras: parasOut } : null;
}

// Deletes text across all active multiRanges (for Ctrl+X after Ctrl+A or multi-cell drag).
export function clearMultiRangesSelection(st, { commitSnap, renderMultiRanges }) {
  const mr = st.multiRanges;
  if (!Array.isArray(mr) || !mr.length) return false;
  if (commitSnap) commitSnap();
  let firstEd = null;
  for (const r of mr) {
    if (!r || !r.ed || !r.ed.paper) continue;
    if (!firstEd) firstEd = r.ed;
    const pEls = [...r.ed.paper.children];
    const allWhole = r.i0 === 0 && r.s0 === 0 && r.i1 >= pEls.length - 1
      && (!pEls[pEls.length - 1] || r.e1 >= readPara(pEls[pEls.length - 1]).length);
    if (allWhole && r.ed.setParas) {
      r.ed.setParas([{ text: '', marker: false }]);
    } else if (r.ed.replaceRangeWith) {
      r.ed.replaceRangeWith(r, [[]]);
    } else if (r.ed.setParas) {
      const cur = r.ed.value ? r.ed.value() : [];
      const next = cur.map((p, idx) => {
        if (idx < r.i0 || idx > r.i1) return p;
        const chars = Array.from(p.text || '');
        const a = idx === r.i0 ? Math.max(0, r.s0) : 0;
        const b = idx === r.i1 ? Math.min(chars.length, r.e1) : chars.length;
        return { ...p, text: chars.slice(0, a).concat(chars.slice(b)).join(''), st: undefined };
      });
      r.ed.setParas(next.length ? next : [{ text: '', marker: false }]);
    }
  }
  st.multiRanges = [];
  if (renderMultiRanges) renderMultiRanges();
  if (firstEd && firstEd.focusEnd) firstEd.focusEnd();
  if (commitSnap) commitSnap();
  return true;
}

// Pastes one or more copied stage items onto the current block's stage (even across different blocks).
export function pasteStageItems(items, st, deps, { sameModal = false } = {}) {
  if (!Array.isArray(items) || !items.length) return [];
  const {
    R, stage, guides, objs, sections, lettering,
    wireObjEl, place, select, syncLayout, syncSlotBox, commitSnap, viewCenterSpot, markFresh,
  } = deps;
  if (commitSnap) commitSnap();

  const grpW = Math.max(8, ...items.map((it) => (it.dx || 0) + (it.w || 40)));
  const grpH = Math.max(8, ...items.map((it) => (it.dy || 0) + (it.h || 40)));
  const maxW = Math.max(24, R.w - 8);
  const maxH = Math.max(24, R.h - 8);
  const fitScale = Math.min(1, maxW / grpW, maxH / grpH);
  const effW = grpW * fitScale;
  const effH = grpH * fitScale;

  let baseX, baseY;
  if (sameModal && st.sel && !st.sel.deleted) {
    baseX = Math.max(R.x, Math.min(R.x + Math.max(0, R.w - effW), st.sel.x + 12));
    baseY = Math.max(R.y, Math.min(R.y + Math.max(0, R.h - effH), st.sel.y + 12));
  } else if (typeof viewCenterSpot === 'function') {
    const spot = viewCenterSpot(effW, effH);
    baseX = spot.x;
    baseY = spot.y;
  } else {
    baseX = R.x + Math.max(0, (R.w - effW) * 0.5);
    baseY = R.y + Math.max(0, (R.h - effH) * 0.5);
  }

  const created = [];
  for (const it of items) {
    if (!it || it.type !== 'img' || !it.img || !it.img.dataUrl) continue;
    const w = Math.max(8, (it.w || 40) * fitScale);
    const hVal = Math.max(8, (it.h || 40) * fitScale);
    const x = Math.max(R.x, Math.min(R.x + Math.max(0, R.w - w), baseX + (it.dx || 0) * fitScale));
    const y = Math.max(R.y, Math.min(R.y + Math.max(0, R.h - hVal), baseY + (it.dy || 0) * fitScale));
    const o = {
      id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      type: 'img',
      img: clone(it.img),
      x, y, w, h: hVal,
      keep: [], keepG: [],
    };
    o.el = h('div', { class: 'ae-obj ae-img', 'data-testid': 'ae-obj', 'data-type': 'img', 'data-oid': o.id });
    o.view = h('div', { class: 'ae-view' }, h('img', { src: o.img.dataUrl, draggable: 'false' }));
    o.el.append(o.view);
    wireObjEl(o);
    if (sections.length > 0 && !st.photoGridUi && !lettering) st.insertSideMode = true;
    objs.push(o);
    stage.insertBefore(o.el, guides);
    place(o);
    if (markFresh) markFresh(o);
    created.push(o);
  }

  if (!created.length) return [];
  syncLayout();
  if (created.length === 1) {
    select(created[0]);
  } else {
    select(created[0]);
    if (st.multiSel) {
      st.multiSel.clear();
      for (const o of created) {
        st.multiSel.add(o);
        o.el.classList.add('on');
      }
    }
    if (st.drawHandles) st.drawHandles();
  }
  syncSlotBox();
  if (!sameModal && typeof requestAnimationFrame === 'function' && typeof viewCenterSpot === 'function' && created.length === 1) {
    const o = created[0];
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (o.deleted || o.el.classList.contains('dragging')) return;
      const c = viewCenterSpot(o.w, o.h);
      o.x = c.x; o.y = c.y;
      place(o);
      syncSlotBox();
      if (commitSnap) commitSnap();
    }));
  } else if (commitSnap) {
    commitSnap();
  }
  return created;
}

// Reads an external image Blob/File from the OS clipboard and pastes it onto the stage.
export function pasteImageBlobToStage(blob, st, deps) {
  if (!blob || typeof FileReader === 'undefined') return;
  const rd = new FileReader();
  rd.onload = () => {
    const dataUrl = typeof rd.result === 'string' ? rd.result : '';
    if (!dataUrl) return;
    const im = new Image();
    im.onload = () => {
      const { R } = deps;
      const maxW = Math.max(40, R.w * 0.55);
      const maxH = Math.max(40, R.h * 0.55);
      const sc = Math.min(1, maxW / Math.max(1, im.naturalWidth), maxH / Math.max(1, im.naturalHeight));
      pasteStageItems([{
        type: 'img',
        img: { dataUrl, anchor: 0, wrap: false, width: 1 },
        w: Math.max(16, im.naturalWidth * sc),
        h: Math.max(16, im.naturalHeight * sc),
        dx: 0, dy: 0,
      }], st, deps, { sameModal: false });
    };
    im.src = dataUrl;
  };
  rd.readAsDataURL(blob);
}
