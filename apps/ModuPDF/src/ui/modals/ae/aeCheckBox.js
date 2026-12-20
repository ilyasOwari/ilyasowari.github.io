// Ribbon "İşaret kutusu" controller: add/change square, rectangle, or circle checkboxes before/after rows with smart cleanup.
import { checkBoxGeom, cbSig, isChoiceOptionToken } from '../../../engines/text/checkBoxOps.js';
import { glyphIsBold } from '../../../engines/text/richStyle.js';

// A choice section is one option word, or a column made only of option words (TRUE / TRUE / ...).
const isChoiceText = (t) => { const w = String(t || '').trim().split(/\s+/).filter(Boolean); return !!w.length && w.every(isChoiceOptionToken); };
export const isChoiceSection = (s) => !!(s && (s._choiceForRow || isChoiceText(s.model && s.model.text)));

// Editor models carry the glyphs, not a line.bold flag: a line is bold when most of its ink glyphs are.
const lineBold = (l) => {
  if (l.bold != null) return !!l.bold;
  const ink = (l.glyphs || []).filter((g) => !g.space && (g.uni || '').trim());
  return ink.length > 0 && ink.filter((g) => glyphIsBold(g.g || g)).length > ink.length / 2;
};
const allBold = (x) => !!(x && x.model && x.model.lines && x.model.lines.length && x.model.lines.every(lineBold));

export function filterCheckBoxTargets(secs) {
  const nonChoice = (secs || []).filter((s) => !isChoiceSection(s));
  if (nonChoice.length >= 2) {
    const firstAllBold = allBold(nonChoice[0]);
    const nonBoldRest = nonChoice.slice(1).filter((x) => !allBold(x));
    const restItems = nonBoldRest.reduce((n, x) => n + Math.max(1, (x.model.paras || []).length), 0);
    if (firstAllBold && restItems >= 2) return nonChoice.slice(1);
  }
  return nonChoice;
}

export function createCheckBoxHandlers(st) {
  const {
    R, an, objs, page, place, scaleOf, sections, syncSlotBox, commitSnap, flushTextSync, pageLimitRight,
  } = st;

  const visibleNonBadgeSecs = () => sections.filter((s) => !s.badge && !s.o.deleted && !s.cellDeleted && s.ed && !s.ed.el.hidden);

  const liveNonCollapsedSec = () => {
    const sel = typeof getSelection === 'function' ? getSelection() : null;
    if (!sel || !sel.rangeCount || sel.getRangeAt(0).collapsed) return null;
    const anc = sel.getRangeAt(0).commonAncestorContainer;
    return visibleNonBadgeSecs().find((s) => s.ed.paper && s.ed.paper.contains(anc)) || null;
  };

  const targetSecs = () => {
    const mr = st.multiRanges && st.multiRanges.length ? st.multiRanges : null;
    if (mr) {
      return mr.map((r) => ({ sec: visibleNonBadgeSecs().find((s) => s.ed === r.ed), range: r })).filter((x) => x.sec);
    }
    const live = liveNonCollapsedSec();
    if (live) return [{ sec: live, range: live.ed.getRangeBounds() }];
    return filterCheckBoxTargets(visibleNonBadgeSecs()).map((sec) => ({ sec, range: null }));
  };

  const sideBoxesForSecs = (secs) => {
    const out = new Set();
    const cards = new Set();
    for (const s of secs) {
      if (s.o && s.o._rowCard) {
        cards.add(s.o._rowCard);
        const row = s.o._rowCard.rows.find((r) => r.text === s.o);
        if (row) for (const b of row.boxes) out.add(b);
      } else if (s.o) {
        for (const u of objs) {
          const isSmallSideDeco = u.type === 'deco' && Math.min(u.y + u.h, s.o.y + s.o.h + 6) > Math.max(u.y, s.o.y - 6)
            && (u.rowRole === 'sideBox' || (!u.rowRole && u.w >= 5 && u.w <= 34 && u.h >= 5 && u.h <= 26
              && ((u.x >= s.o.x + s.o.w - 16 && u.x + u.w > s.o.x + s.o.w * 0.5) || u.x + u.w <= s.o.x + 12)));
          if (isSmallSideDeco) {
            if (!u.sideEdge) u.sideEdge = (u.x + u.w * 0.5 >= s.o.x + s.o.w * 0.5) ? 'right' : 'left';
            out.add(u);
          }
        }
      }
    }
    // fix157 (3.jpg): when targeting a rowCard's rows (e.g. 8 rows with 9 pink sideBoxes),
    // also sweep any orphan/extra sideBoxes inside that card's panel or vertical span.
    for (const card of cards) {
      const targeted = secs.filter((s) => s.o && s.o._rowCard === card);
      if (targeted.length < 2 && targeted.length < card.rows.length) continue;
      const p = card.panel;
      const minY = p ? p.y - 4 : Math.min(...targeted.map((s) => s.o.y)) - 12;
      const maxY = p ? p.y + p.h + 4 : Math.max(...targeted.map((s) => s.o.y + s.o.h)) + 28;
      for (const u of objs) {
        if (u.type !== 'deco' || u.rowRole !== 'sideBox') continue;
        if (u.y + u.h < minY || u.y > maxY) continue;
        if (p && (u.x + u.w < p.x - 16 || u.x > p.x + p.w + 16)) continue;
        out.add(u);
      }
    }
    return [...out];
  };

  // Drops inline PDF graphic checkboxes kept inside sec.o.keep at the left/right edge of its text lines
  const dropInlineEdgeGfx = (sec, edge) => {
    const o = sec && sec.o;
    const m = sec && sec.model;
    if (!o || !Array.isArray(o.keep) || !o.keep.length || !an || !an.atoms || !an.atoms.gfx || !m || !m.lines || !m.lines.length) return false;
    const minLeft = Math.min(...m.lines.map((l) => l.left ?? (l.b ? l.b.x0 : Infinity)));
    const maxRight = Math.max(...m.lines.map((l) => l.right ?? (l.b ? l.b.x1 : -Infinity)));
    const cont = m.container;
    const removed = [];
    for (const gi of o.keep) {
      const g = an.atoms.gfx[gi];
      if (!g || g.kind !== 'path' || !(g.fill || g.stroke) || !g.b) continue;
      const bw = g.b.x1 - g.b.x0, bh = g.b.y1 - g.b.y0;
      if (bw < 5 || bw > 34 || bh < 5 || bh > 26 || bw / bh > 3.5 || bh / bw > 2.5) continue;
      if (cont && Math.abs(bw - (cont.x1 - cont.x0)) < 4 && Math.abs(bh - (cont.y1 - cont.y0)) < 4) continue;
      const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
      const hasGlyph = m.lines.some((l) => (l.glyphs || []).some((gl) => !gl.space && gl.b
        && gl.b.x1 > g.b.x0 + 1 && gl.b.x0 < g.b.x1 - 1 && gl.b.y1 > g.b.y0 + 1 && gl.b.y0 < g.b.y1 - 1));
      if (hasGlyph) continue;
      const onRow = m.lines.some((l) => g.b.y1 >= l.baseline - l.size * 1.1 && g.b.y0 <= l.baseline + l.size * 0.6);
      if (!onRow) continue;
      if (edge === 'right' && (g.b.x0 >= maxRight - 2 || cx >= minLeft + (maxRight - minLeft) * 0.65 && g.b.x0 > maxRight - 36)) removed.push(gi);
      else if (edge === 'left' && g.b.x1 <= minLeft + 2) removed.push(gi);
    }
    if (!removed.length) return false;
    const dropSet = new Set(removed);
    o.keep = o.keep.filter((gi) => !dropSet.has(gi));
    return true;
  };

  const findEnclosingPanel = (tList) => {
    const rc = tList.map(({ sec }) => sec.o._rowCard && sec.o._rowCard.panel).find((p) => p && !p.deleted);
    if (rc) return rc;
    const tObjs = tList.map(({ sec }) => sec.o).filter((o) => o && !o.deleted);
    if (!tObjs.length) return null;
    const bs = tObjs.map((o) => o._base || o);
    const minX = Math.min(...bs.map((b) => b.x)), maxX = Math.max(...bs.map((b) => b.x + b.w));
    const minY = Math.min(...bs.map((b) => b.y)), maxY = Math.max(...bs.map((b) => b.y + b.h));
    const cands = objs.filter((u) => !u.deleted && (u.type === 'bg' || (u.type === 'deco' && !u.rowRole && u.w > 100 && u.h > 24))
      && u.x <= minX + 4 && u.x + u.w >= maxX - 4 && u.y <= minY + 6 && u.y + u.h >= maxY - 6)
      .sort((a, b) => (a.w * a.h) - (b.w * b.h));
    return cands[0] || null;
  };
  const getCheckBoxState = () => {
    const targets = targetSecs();
    if (!targets.length) return { pos: 'none', shape: 'square', bc: '#334155' };
    const vals = targets.map(({ sec }) => (sec.ed.getCheckBox ? sec.ed.getCheckBox() : undefined));
    const first = vals[0];
    if (first && typeof first === 'object' && vals.every((v) => v && typeof v === 'object' && cbSig(v) === cbSig(first))) {
      return { pos: first.pos, count: first.count || 1, shape: first.shape || 'square', bc: first.bc || '#334155', noBorder: !!first.noBorder };
    }
    if (vals.some((v) => v !== undefined)) {
      const any = vals.find((v) => v && typeof v === 'object');
      return { pos: null, count: (any && any.count) || 1, shape: (any && any.shape) || 'square', bc: (any && any.bc) || '#334155', noBorder: !!(any && any.noBorder) };
    }
    const orig = sideBoxesForSecs(targets.map((x) => x.sec)).filter((b) => !b.deleted);
    if (orig.length) {
      const edges = new Set(orig.map((b) => b.sideEdge).filter(Boolean));
      const pos = edges.size === 1 ? [...edges][0] : null;
      const avgRatio = orig.reduce((s, b) => s + b.w / Math.max(1, b.h), 0) / orig.length;
      return { pos, shape: avgRatio >= 1.35 ? 'rect' : 'square', bc: '#334155', fromOrig: true };
    }
    return { pos: 'none', shape: 'square', bc: '#334155' };
  };

  const cleanEdgeForTargets = (targets, origBoxes, edge, { keepNewEdge = null } = {}) => {
    for (const { sec, range } of targets) {
      if (keepNewEdge !== edge && sec.ed.clearCheckBoxOnEdge) sec.ed.clearCheckBoxOnEdge(edge, { silent: true, range });
      if (sec.ed.cleanParaEdges && sec.ed.cleanParaEdges(edge, { silent: true, range })) st.touchedTextObjs.add(sec.o);
      if (dropInlineEdgeGfx(sec, edge)) st.touchedTextObjs.add(sec.o);
    }
    for (const b of origBoxes) {
      if (!b.deleted && b.sideEdge === edge) { b.deleted = true; place(b); }
    }
  };

  const onCheckBox = ({ pos, count = 1, shape = 'square', bc = '#334155', noBorder = false, clearOther = true, cleanStart = false, cleanEnd = false }) => {
    const targets = targetSecs();
    if (!targets.length) return;
    commitSnap();
    const origBoxes = sideBoxesForSecs(targets.map((x) => x.sec));
    if (cleanStart) cleanEdgeForTargets(targets, origBoxes, 'left', { keepNewEdge: pos });
    if (cleanEnd) cleanEdgeForTargets(targets, origBoxes, 'right', { keepNewEdge: pos });
    if (pos === 'none') {
      for (const { sec, range } of targets) {
        if (sec.ed.setCheckBox) sec.ed.setCheckBox(null, { silent: true, range });
        st.touchedTextObjs.add(sec.o);
      }
      for (const b of origBoxes) {
        if (!b.deleted) { b.deleted = true; place(b); }
      }
    } else {
      for (const b of origBoxes) {
        if (!b.deleted && (b.sideEdge === pos || clearOther)) {
          b.deleted = true;
          place(b);
        }
      }
      const rightOrig = origBoxes.filter((b) => b.sideEdge === 'right');
      const useSharedRight = pos === 'right' && (targets.length >= 2 || rightOrig.length > 0);
      let sharedUiX = null;
      if (useSharedRight) {
        const refSec = targets[0].sec;
        const avgFs = targets.reduce((s, { sec }) => s + (sec.ed.baseSize || 11), 0) / targets.length;
        const scRef = scaleOf(refSec.o);
        const boxWUi = checkBoxGeom({ pos, count, shape }, avgFs).w * scRef;
        const panel = findEnclosingPanel(targets);
        if (rightOrig.length) {
          sharedUiX = Math.min(...rightOrig.map((b) => (b._base ? b._base.x : b.x)));
          if (panel) sharedUiX = Math.min(sharedUiX, panel.x + panel.w - boxWUi - 5);
        } else {
          const maxTextRightUi = Math.max(...targets.map(({ sec }) => {
            const ob = sec.o._base || sec.o;
            const scS = scaleOf(sec.o);
            const textW = (sec.o._origPart && sec.o._origPart.src ? sec.o._origPart.src.w : (ob.src ? ob.src.w : ob.dw)) * scS;
            return ob.x + textW;
          }));
          const gapUi = 6 * scRef;
          if (panel) {
            const panelChoices = visibleNonBadgeSecs().filter((s) => isChoiceSection(s) && s.o && !s.o.deleted
              && (s.o._base || s.o).x >= panel.x && (s.o._base || s.o).x + (s.o._base || s.o).w <= panel.x + panel.w + 4
              && (s.o._base || s.o).y >= panel.y && (s.o._base || s.o).y <= panel.y + panel.h);
            const choiceRightUi = panelChoices.length ? Math.max(...panelChoices.map((c) => (c.o._base || c.o).x + (c.o._base || c.o).w)) : maxTextRightUi;
            const insidePanelX = panel.x + panel.w - boxWUi - 6;
            sharedUiX = choiceRightUi + 4 <= insidePanelX ? insidePanelX : (choiceRightUi + gapUi);
          } else {
            sharedUiX = maxTextRightUi + gapUi;
            const limR = Math.min(pageLimitRight(refSec.o), ((page && page.w) || (st.ctx && st.ctx.page && st.ctx.page.w) || R.x + R.w) - 24) - boxWUi;
            sharedUiX = Math.min(sharedUiX, Math.max(maxTextRightUi + 3, limR));
          }
        }
      }
      for (const { sec, range } of targets) {
        const scO = scaleOf(sec.o);
        const ob = sec.o._base || sec.o;
        const cb = noBorder
          ? { pos, shape, noBorder: true, ...(count === 2 ? { count: 2 } : {}) }
          : { pos, shape, bc, fc: '#ffffff', bw: 1.1, ...(count === 2 ? { count: 2 } : {}) };
        if (useSharedRight && sharedUiX != null) {
          cb.alignX = ob.src.x + (sharedUiX - ob.x) / scO;
        }
        if (sec.ed.setCheckBox) sec.ed.setCheckBox(cb, { silent: true, range });
        st.touchedTextObjs.add(sec.o);
      }
    }
    if (st.renderMultiRanges) st.renderMultiRanges();
    Promise.resolve(flushTextSync()).then(() => { syncSlotBox(); commitSnap(); });
  };

  const onCleanCheckBox = (side) => {
    const targets = targetSecs();
    if (!targets.length) return;
    commitSnap();
    const edge = side === 'before' ? 'left' : 'right';
    let anyChanged = false;
    for (const { sec, range } of targets) {
      const clearedCb = sec.ed.clearCheckBoxOnEdge ? sec.ed.clearCheckBoxOnEdge(edge, { silent: true, range }) : false;
      const cleanedTxt = sec.ed.cleanParaEdges && sec.ed.cleanParaEdges(edge, { silent: true, range });
      const cleanedGfx = dropInlineEdgeGfx(sec, edge);
      if (clearedCb || cleanedTxt || cleanedGfx) {
        st.touchedTextObjs.add(sec.o);
        anyChanged = true;
      }
    }
    const origBoxes = sideBoxesForSecs(targets.map((x) => x.sec));
    for (const b of origBoxes) {
      if (!b.deleted && b.sideEdge === edge) {
        b.deleted = true;
        place(b);
        anyChanged = true;
      }
    }
    if (!anyChanged) return;
    if (st.renderMultiRanges) st.renderMultiRanges();
    Promise.resolve(flushTextSync()).then(() => { syncSlotBox(); commitSnap(); });
  };

  const onSmartOrderCheckBox = (kind) => {
    const targets = targetSecs();
    if (!targets.length) return;
    commitSnap();
    let idx = 0;
    let anyChanged = false;
    for (const { sec, range } of targets) {
      if (sec.ed && sec.ed.smartOrderParas) {
        const res = sec.ed.smartOrderParas(kind, idx, { silent: true, range, sep: '.' });
        idx = res.nextIdx;
        if (res.changed) {
          st.touchedTextObjs.add(sec.o);
          anyChanged = true;
        }
      }
    }
    if (!anyChanged) return;
    if (st.renderMultiRanges) st.renderMultiRanges();
    Promise.resolve(flushTextSync()).then(() => { syncSlotBox(); commitSnap(); });
  };

  return { getCheckBoxState, onCheckBox, onCleanCheckBox, onSmartOrderCheckBox };
}
