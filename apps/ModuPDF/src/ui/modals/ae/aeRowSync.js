// Row-card and enclosure vertical/horizontal synchronization for Düzenle.
// Handles multi-line statement growth/shrinkage together with paired TRUE/FALSE choices,
// right-hand checkboxes (sideBox), answer bars, and enclosing panels.
import { clone } from '../areaEditorShared.js';
import { keepsPitch, lsDeltaUi } from './aeLineStack.js';
import { growEnclosingBg } from './aeGrowBg.js';
import { fitLinesToRoom } from './aeFitRoom.js';

export function setupAeRowSync(T) {
  const { objs, isUnit, scaleOf, place, render } = T;

  function relayoutDeletedRowsInUnit(u) {
    if (!u || !u._base || u.deleted || u.type === 'bg') return false;
    const items = objs.filter((x) => x !== u && x._base && !isUnit(x) && !x.badge && !x.addedText
      && x._base.x + x._base.w / 2 >= u._base.x - 2 && x._base.x + x._base.w / 2 <= u._base.x + u._base.w + 2
      && x._base.y >= u._base.y - 2 && x._base.y + x._base.h <= u._base.y + u._base.h + 4);
    if (items.length < 2) return false;
    const sorted = items.slice().sort((a, b) => a._base.y - b._base.y);
    const vRows = [];
    for (const it of sorted) {
      let r = vRows.find((q) => Math.abs(q.y - it._base.y) < 4);
      if (!r) { r = { y: it._base.y, items: [] }; vRows.push(r); }
      r.items.push(it);
    }
    if (vRows.length < 2 || !vRows.some((r) => r.items.every((it) => it.deleted && !it._mergedDeleted))) return false;
    const s0 = scaleOf(u);
    const uBase = u._base;
    const topPad = Math.max(2, Math.min(8, vRows[0].y - uBase.y - 1));
    const botPad = Math.max(2, Math.min(5, topPad));
    const bands = vRows.map((r, ri) => ({
      deleted: r.items.every((it) => it.deleted && !it._mergedDeleted),
      y0: ri === 0 ? uBase.y + topPad : r.y + 1.5,
      y1: ri < vRows.length - 1 ? vRows[ri + 1].y + 1.5 : uBase.y + uBase.h - botPad,
      items: r.items,
    }));
    const cuts = [];
    let removedSum = 0;
    for (const bnd of bands) {
      if (bnd.deleted) {
        const y0s = u.src.y + (bnd.y0 - uBase.y) / s0;
        const y1s = u.src.y + (bnd.y1 - uBase.y) / s0;
        if (cuts.length && Math.abs(cuts[cuts.length - 1].y1 - y0s) < 0.8) cuts[cuts.length - 1].y1 = y1s;
        else cuts.push({ y0: y0s, y1: y1s });
        removedSum += (bnd.y1 - bnd.y0);
      } else {
        for (const it of bnd.items) {
          it.y = it._base.y - removedSum;
          place(it);
        }
      }
    }
    if (!cuts.length) {
      u.edit = uBase.edit ? clone(uBase.edit) : null;
      u.dh = uBase.dh; u.h = u.dh * s0;
    } else {
      const cutSrc = cuts.reduce((a, c) => a + (c.y1 - c.y0), 0);
      u.edit = { ...(uBase.edit ? clone(uBase.edit) : {}), removeGlyphs: [], runs: [], cuts, delta: -cutSrc };
      u.dh = Math.max(4, uBase.dh - cutSrc);
      u.h = u.dh * s0;
    }
    place(u); render(u);
    return true;
  }

  async function syncRowCard(card, { renderPreview = true } = {}) {
    if (!card || !card.rows || !card.rows.length) return;
    const baseScaleOf = (u) => u._base.w / (u._base.nine ? u._base.nine.w : u._base.dw);
    const curCardDxUi = Math.max(0, ...card.rows.map((r) => (r.text.deleted ? 0 : Math.max(0, ((r.text.edit && r.text.edit.deltaX) || 0) * scaleOf(r.text)))));
    const ddxUi = curCardDxUi - (card.baseCardDxUi || 0);
    const prevBot = card.panel && !card.panel.deleted
      ? (card.panel.y + card.panel.h)
      : Math.max(...[...card.memberSet].filter((x) => !x.deleted).map((x) => x.y + x.h));
    const renderQueue = [];
    let accDy = 0;
    // a row whose letters only got smaller keeps its pitch (no crowding after a
    // font change); only a row that lost lines (or was deleted) pulls up
    const secs = T.sections || null;
    const rowDH = (t) => {
      if (t._mergedDeleted) return 0;
      const raw = t.deleted ? -t._base.h : (t.h - t._base.h);
      return raw < 0 && !t.deleted && keepsPitch(t, secs) ? 0 : raw;
    };
    const anyGrown = card.rows.some((r) => !r.text.deleted && r.text.h - r.text._base.h > 0.5);
    // "Satır aralığı" on the statements: the gap below each row changes; the
    // panel (or the picture) behind the card grows with it (see below).
    // Only between rows of the same kind: a title row above the statements keeps its gap.
    const hasCh = (r) => !!(r && r.choices && r.choices.length);
    // once the rows are spread apart, a choice is centred on its own statement
    // (the original small offsets would drift into the neighbouring gap)
    const spread = anyGrown || card.rows.some((r) => !r.text.deleted && hasCh(r) && Math.abs(lsDeltaUi(r.text, secs, scaleOf)) > 0.05);
    card.rows.forEach((r, ri) => {
      const pr = ri > 0 ? card.rows[ri - 1] : null;
      if (pr && !pr.text.deleted && hasCh(pr) === hasCh(r)) accDy += lsDeltaUi(pr.text, secs, scaleOf);
      const t = r.text;
      if (!t.deleted) {
        t.y = t._base.y + accDy;
        place(t);
      }
      const dH = rowDH(t);
      const origTextH = (t._origPart ? t._origPart.src.h : t._base.src.h) * scaleOf(t);
      const totalRowGrow = t.deleted ? 0 : Math.max(0, t.h - origTextH);
      const sortedChoices = (r.choices || []).filter((c) => !c.deleted && c._base).sort((a, b) => a._base.x - b._base.x);
      for (let ci = 0; ci < sortedChoices.length; ci++) {
        const ch = sortedChoices[ci];
        if (t.deleted) { ch.deleted = true; place(ch); continue; }
        ch.y = (spread || t.h > t._base.h + 0.5) ? t.y + (t.h - ch.h) * 0.5 : ch._base.y + (t.y - t._base.y);
        if (card.choiceColXs && card.choiceColXs[ci] != null) ch.x = card.choiceColXs[ci];
        place(ch);
      }
      for (const bar of r.bars) {
        if (bar.deleted) continue;
        if (t.deleted) { bar.deleted = true; place(bar); continue; }
        const scB = baseScaleOf(bar);
        const origWUi = bar._base.src.w * scB;
        const newW = Math.max(origWUi, bar._base.w + ddxUi);
        const newY = bar._base.y + accDy + dH;
        const resized = Math.abs(newW - bar.w) > 0.25;
        bar.y = newY;
        bar.w = newW;
        if (Math.abs(newW - origWUi) > 0.3) {
          bar.nine = { w: newW / scB, h: bar._base.src.h };
          bar.dw = bar.nine.w;
        } else {
          bar.nine = null;
          bar.dw = bar._base.src.w;
        }
        place(bar);
        if (renderPreview && resized) renderQueue.push(render(bar));
      }
      for (const box of r.boxes) {
        if (box.deleted) continue;
        if (t.deleted) { box.deleted = true; place(box); continue; }
        const scX = baseScaleOf(box);
        const origHUi = box._base.src.h * scX;
        box.x = box.sideEdge === 'right'
          ? Math.max(box._base.x - (card.baseCardDxUi || 0), box._base.x + ddxUi)
          : box._base.x;
        const boxGrow = totalRowGrow > 0.5 ? Math.min(totalRowGrow * 0.65, origHUi * 0.9, 18 * scX) : 0;
        const newH = origHUi + boxGrow;
        const baseBoxGrow = Math.max(0, box._base.h - origHUi);
        const curRowTop = t._base.y + accDy;
        const baseRelY = box._base.y - t._base.y - (t._base.h - origTextH - baseBoxGrow) * 0.35;
        box.y = curRowTop + baseRelY + (totalRowGrow - boxGrow) * 0.35;
        const resized = Math.abs(newH - box.h) > 0.25;
        box.h = newH;
        if (boxGrow > 0.3) {
          box.nine = { w: box._base.src.w, h: newH / scX };
          box.dh = box.nine.h;
        } else {
          box.nine = null;
          box.dh = box._base.src.h;
        }
        place(box);
        if (renderPreview && resized) renderQueue.push(render(box));
      }
      accDy += dH;
    });
    // no room left on the page even after pushing what is below: shrink the card's lines uniformly
    const fitK = fitLinesToRoom(T, [...card.memberSet].filter((x) => x !== card.panel), place);
    if (fitK < 1) {
      const ms = [...card.memberSet].filter((x) => x !== card.panel && x._base);
      const H0 = Math.max(...ms.map((m) => m._base.y + m._base.h)) - Math.min(...ms.map((m) => m._base.y));
      accDy = (H0 + accDy) * fitK - H0;
    }
    if (card.panel && !card.panel.deleted) {
      const u = card.panel;
      const scU = baseScaleOf(u);
      const origWUi = u._base.src.w * scU, origHUi = u._base.src.h * scU;
      const newW = Math.max(origWUi, u._base.w + ddxUi);
      const newH = Math.max(origHUi, u._base.h + accDy);
      const resized = Math.abs(newW - u.w) > 0.25 || Math.abs(newH - u.h) > 0.25;
      u.w = newW;
      u.h = newH;
      if (Math.abs(newW - origWUi) > 0.3 || Math.abs(newH - origHUi) > 0.3) {
        u.nine = { w: newW / scU, h: newH / scU };
        u.dw = u.nine.w;
        u.dh = u.nine.h;
      } else {
        u.nine = null;
        u.dw = u._base.src.w;
        u.dh = u._base.src.h;
      }
      place(u);
      if (renderPreview && resized) renderQueue.push(render(u));
    }
    // no vector panel: a merged picture that clearly holds the whole card grows
    // downward by as much as the card's content moved down
    if (!(card.panel && !card.panel.deleted)) await growEnclosingBg([...card.memberSet], objs, place);
    const newBot = card.panel && !card.panel.deleted
      ? (card.panel.y + card.panel.h)
      : Math.max(...[...card.memberSet].filter((x) => !x.deleted).map((x) => x.y + x.h));
    if (Number.isFinite(prevBot) && Number.isFinite(newBot)) {
      const deltaBot = newBot - prevBot;
      if (Math.abs(deltaBot) > 0.5) {
        for (const x of objs) {
          if (x.deleted || x.ocr || x.ocrPatch || card.memberSet.has(x)) continue;
          if ((x.cell && x.cell.col != null) || (x.edit && x.edit.tableSpec)) continue;
          if (x.y >= prevBot - 4) { x.y += deltaBot; place(x); }
        }
      }
    }
    if (renderQueue.length) await Promise.all(renderQueue);
  }

  function syncPairedChoices(o) {
    if (!o._pairedChoices || !o._pairedChoices.length || !o._base) return;
    const growH = Math.max(0, (o.deleted ? 0 : o.h) - o._base.h);
    for (const ch of o._pairedChoices) {
      if (ch.deleted || !ch._base) continue;
      ch.y = o.y + (ch._base.y - o._base.y) + growH * 0.5;
      place(ch);
    }
  }

  function adjustEnclosureAndSibs(o, prevY, prevH, prevBot) {
    if (o.cell && o.cell.col != null) return;
    const newBot = o.deleted ? prevY : o.y + o.h;
    const dH = (o.deleted ? 0 : o.h) - prevH;
    const hit = objs.find((u) => {
      if (u === o || u.deleted || !isUnit(u) || !u._base) return false;
      const b = o._base || o, cxo = b.x + b.w / 2;
      return cxo >= u._base.x - 2 && cxo <= u._base.x + u._base.w + 2 && b.y >= u._base.y - 4 && b.y + b.h <= u._base.y + u._base.h + 4 && relayoutDeletedRowsInUnit(u);
    });
    if (hit || Math.abs(dH) <= 0.5) return;
    if (o.badge || (o.ocr && !o._encBox)) return;
    const pairedSet = new Set(o._pairedChoices || []);
    if (dH < -0.5) {
      if (o.cell) return;
      syncPairedChoices(o);
      for (const x of objs) {
        if (x === o || x.deleted || x.ocr || x.ocrPatch || pairedSet.has(x)) continue;
        if ((x.cell && x.cell.col != null && !x._isChoiceFor) || (x.edit && x.edit.tableSpec)) continue;
        if (isUnit(x) && prevY >= x.y - 4 && prevBot <= x.y + x.h + 4) continue;
        const overlapX = Math.min(x.x + x.w, o.x + o.w) - Math.max(x.x, o.x) > 1;
        const isRowChoice = !!(x._isChoiceFor && x._isChoiceFor !== o && Math.min(x._isChoiceFor.x + x._isChoiceFor.w, o.x + o.w) - Math.max(x._isChoiceFor.x, o.x) > 1);
        if ((overlapX || isRowChoice) && (isRowChoice ? x._isChoiceFor.y >= prevY + 4 : x.y >= prevBot - 4)) {
          x.y += dH;
          place(x);
        }
      }
      for (const u of objs) {
        if (u === o || u.deleted || !isUnit(u)) continue;
        const cxo = o.x + o.w / 2;
        if (cxo < u.x - 1 || cxo > u.x + u.w + 1 || prevY < u.y - 4 || prevBot > u.y + u.h + 4) continue;
        const sameRowInU = objs.filter((x) => x !== o && !x.deleted && !isUnit(x) && x.x + x.w / 2 >= u.x && x.x + x.w / 2 <= u.x + u.w && x.y >= u.y - 4 && (x._base ? x._base.y + x._base.h : x.y + x.h) <= (o._base ? o._base.y + o._base.h : prevBot) + 4);
        const otherMaxBot = sameRowInU.length ? Math.max(...sameRowInU.map((x) => x.y + x.h)) : -Infinity;
        const shrink = Math.min(0, Math.max(newBot, otherMaxBot) - prevBot);
        if (shrink >= -0.5) continue;
        if (u.type === 'bg') {
          const nw = u.nine ? u.nine.w : u.src.w;
          const s0 = u.w / nw;
          u.h = Math.max(12, u.h + shrink);
          u.nine = { w: nw, h: u.h / s0 };
        } else {
          const s0 = scaleOf(u);
          const cutSrc = (u.edit && u.edit.oldBottom) || Math.max(u.src.y + 6, Math.min(u.src.y + u.src.h - 2, u.src.y + (prevBot - u.y) / s0));
          const curDelta = (u.edit && u.edit.delta) || 0;
          const rawDelta = curDelta + shrink / s0;
          const newDelta = Math.max(-(cutSrc - u.src.y - 4), rawDelta);
          if (Math.abs(newDelta) < 0.01 && (!u.edit || !u.edit.deltaX)) {
            u.edit = null; u.dh = u.src.h; u.h = u.dh * s0;
          } else {
            u.edit = { removeGlyphs: [], runs: [], ...(u.edit || {}), oldBottom: cutSrc, delta: newDelta };
            u.dh = u.src.h + newDelta; u.h = u.dh * s0;
          }
        }
        place(u); render(u);
      }
    } else if (dH > 0.5) {
      syncPairedChoices(o);
      const oRow = o.cell ? (o.cell.gridRow ?? o.cell.row) : null;
      const sameRow = objs.filter((x) => {
        if (x === o || x.deleted || isUnit(x)) return false;
        if (pairedSet.has(x)) return true;
        if (oRow != null && x.cell) {
          const xRow = x.cell.gridRow ?? x.cell.row;
          if (xRow != null) return xRow === oRow;
        }
        return x.type === 'text' && Math.abs(x.y - prevY) < 6;
      });
      const sameRowSet = new Set([o, ...sameRow]);
      const prevRowBot = Math.max(prevBot, ...sameRow.map((r) => r.y + r.h));
      const newRowBot = Math.max(prevRowBot, newBot);
      const rowGrow = newRowBot - prevRowBot;
      if (rowGrow > 0.5) {
        const rowX0 = Math.min(o.x, ...sameRow.map((r) => r.x));
        const rowX1 = Math.max(o.x + o.w, ...sameRow.map((r) => r.x + r.w));
        for (const x of objs) {
          if (x === o || x.deleted || x.ocr || x.ocrPatch || sameRowSet.has(x)) continue;
          const isTblObj = !!((x.cell && x.cell.col != null && !x._isChoiceFor) || (x.edit && x.edit.tableSpec));
          if (isTblObj && (o.cell || x.y < prevRowBot - 4)) continue;
          if (isUnit(x) && x.y <= prevY + 2 && x.y + x.h >= prevRowBot - 2) continue;
          const overlapX = Math.min(x.x + x.w, rowX1) - Math.max(x.x, rowX0) > 1;
          const isRowChoice = !!(x._isChoiceFor && x._isChoiceFor !== o && Math.min(x._isChoiceFor.x + x._isChoiceFor.w, rowX1) - Math.max(x._isChoiceFor.x, rowX0) > 1);
          if ((overlapX || isRowChoice) && (x.y > prevY + 4 || (x._isChoiceFor && x._isChoiceFor.y > prevY + 4))) {
            x.y += rowGrow;
            place(x);
          }
        }
        for (const u of objs) {
          if (u === o || u.deleted || !isUnit(u)) continue;
          if (u.y <= prevY + 2 && u.y + u.h >= prevRowBot - 2 && o.x + o.w / 2 >= u.x && o.x + o.w / 2 <= u.x + u.w) {
            if (u.type === 'bg') {
              const nw = u.nine ? u.nine.w : u.src.w;
              const s0 = u.w / nw;
              u.h += rowGrow;
              u.nine = { w: nw, h: u.h / s0 };
            } else {
              const s0 = scaleOf(u);
              const prevUh = u.h;
              u.h += rowGrow;
              const dSrc = rowGrow / s0;
              const cutSrc = u.src.y + (prevRowBot - u.y - 0.5) / s0;
              const curDelta = (u.edit && u.edit.delta) || 0;
              u.edit = { removeGlyphs: [], runs: [], ...(u.edit || {}), oldBottom: (u.edit && u.edit.oldBottom) || Math.max(u.src.y + 3, Math.min(u.src.y + u.src.h - 1, cutSrc)), delta: curDelta + dSrc, stripH: Math.max(2, Math.min(6, prevH * 0.4 / s0)) };
              u.dh = u.src.h + u.edit.delta;
              if (prevUh <= 0) u.h = u.dh * s0;
            }
            place(u); render(u);
          }
        }
      } else if (dH > 0.5) {
        for (const x of objs) {
          if (x === o || x.deleted || x.ocr || x.ocrPatch || sameRowSet.has(x)) continue;
          if ((x.cell && x.cell.col != null && !x._isChoiceFor) || (x.edit && x.edit.tableSpec)) continue;
          if (isUnit(x) && x.y <= prevY + 2 && x.y + x.h >= prevRowBot - 2) continue;
          const hOv = Math.min(o.x + o.w, x.x + x.w) - Math.max(o.x, x.x);
          if (hOv > 2 && x.y >= prevBot - 4 && x.y < newBot + 2) {
            x.y = newBot + 2;
            place(x);
          }
        }
      }
    }
  }

  return { relayoutDeletedRowsInUnit, syncRowCard, adjustEnclosureAndSibs };
}
