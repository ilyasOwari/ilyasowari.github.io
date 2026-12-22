// Case-insensitive, Turkish-aware document-wide Find & Replace with per-hit leading-case preservation.
import * as ops from '../../model/blockOps.js';
import { srcIndexOf } from '../../model/blockState.js';
import { openAllModels, applyTextEdit, inheritSiblingIndent } from './editSession.js';
import { layoutInserted, insFrame, insParas } from './insertedLayout.js';
import { styleAt } from './richStyle.js';
import { FontAvailability } from './fontAvail.js';
import { commitMulti } from '../../core/pageOps.js';
import { normSearch } from './docSearch.js';

/** Matches case of the leading letter when matched token starts uppercase and replacement starts lowercase. */
export function matchCaseReplacement(matchedText, newVal) {
  const rep = String(newVal ?? '');
  const mChars = Array.from(String(matchedText || ''));
  const rChars = Array.from(rep);
  if (!mChars.length || !rChars.length) return rep;
  const firstM = mChars[0], firstR = rChars[0];
  const mIsUpper = firstM === firstM.toLocaleUpperCase('tr-TR') && firstM !== firstM.toLocaleLowerCase('tr-TR');
  const rIsLower = firstR === firstR.toLocaleLowerCase('tr-TR') && firstR !== firstR.toLocaleUpperCase('tr-TR');
  if (mIsUpper && rIsLower) {
    rChars[0] = firstR.toLocaleUpperCase('tr-TR');
    return rChars.join('');
  }
  return rep;
}

function buildCharNormMap(text) {
  const chars = Array.from(text || '');
  let norm = '';
  const map = [];
  for (let i = 0; i < chars.length; i++) {
    const lc = normSearch(chars[i]);
    for (let k = 0; k < lc.length; k++) {
      norm += lc[k];
      map.push(i);
    }
  }
  return { chars, norm, map };
}

function rangesFromCharStyles(arr) {
  const out = [];
  let cur = null;
  for (let i = 0; i < arr.length; i++) {
    const sig = arr[i].s ? JSON.stringify(arr[i].s) : '';
    if (!cur || cur.sig !== sig) {
      cur = { a: i, b: i + 1, s: arr[i].s, sig };
      out.push(cur);
    } else {
      cur.b = i + 1;
    }
  }
  return out.filter((r) => r.s && Object.keys(r.s).length).map(({ a, b, s }) => ({ a, b, s: { ...s } }));
}

function replaceInPara(para, query, newVal, targetNormIdx = null, occState = null) {
  const q = normSearch(query).trim();
  if (!q || !para || !para.text) return { para, count: 0 };
  const { chars, norm, map } = buildCharNormMap(para.text);
  const matches = [];
  let from = 0;
  while (from <= norm.length - q.length) {
    const idx = norm.indexOf(q, from);
    if (idx < 0) break;
    const i0 = map[idx], i1 = map[idx + q.length - 1] + 1;
    const occOk = occState ? (occState.cur++ === occState.want) : (targetNormIdx === null || idx === targetNormIdx);
    if (occOk) matches.push({ i0, i1 });
    from = idx + Math.max(1, q.length);
  }
  if (!matches.length) return { para, count: 0 };
  const styled = chars.map((ch, i) => ({ ch, s: styleAt(para, i) }));
  for (let mi = matches.length - 1; mi >= 0; mi--) {
    const { i0, i1 } = matches[mi];
    const origSlice = styled.slice(i0, i1).map((x) => x.ch).join('');
    const replStr = matchCaseReplacement(origSlice, newVal);
    const refStyle = styled[i0] && styled[i0].s ? { ...styled[i0].s } : null;
    const replArr = Array.from(replStr).map((ch) => ({ ch, s: refStyle ? { ...refStyle } : null }));
    styled.splice(i0, i1 - i0, ...replArr);
  }
  const nextText = styled.map((x) => x.ch).join('');
  const nextSt = rangesFromCharStyles(styled);
  const nextPara = { ...para, text: nextText };
  if (nextSt.length) nextPara.st = nextSt; else delete nextPara.st;
  return { para: nextPara, count: matches.length };
}

async function prepareInsertedUpdate(insObj, query, newVal, target = null) {
  const paras = insParas(insObj);
  let count = 0;
  const nextParas = paras.map((p, pi) => {
    if (target && target.paraIdx != null && pi !== target.paraIdx) return p;
    const r = replaceInPara(p, query, newVal, target ? target.normIdx : null);
    count += r.count;
    return r.para;
  });
  if (!count) return null;
  const nextIns = { ...insObj, paras: nextParas.map((p) => ({ ...p })), lines: undefined };
  const L = await layoutInserted(nextIns);
  const F = insFrame(nextIns, L);
  return { inserted: nextIns, bw: Math.max(insObj.maxW > 0 && Number.isFinite(insObj.maxW) ? F.bw : F.bw, F.bw), bh: F.bh };
}

async function preparePartUpdate(session, page, block, part, query, newVal, target = null) {
  const si = srcIndexOf(page, block);
  const an = (si !== null && si !== undefined && typeof session.analysis === 'function') ? session.analysis(si) : null;
  if (!an) return null;
  const models = openAllModels(an, part);
  if (!models.length) return null;
  // a paragraph cut across two parts keeps its first-line indent
  inheritSiblingIndent(models, (block.parts || []).filter((q) => q !== part && q.src && q.editable !== false).flatMap((q) => { try { return openAllModels(an, q); } catch (_) { return []; } }));

  const bs = block.s || 1, sc = bs * (part.sc || 1);
  const q = normSearch(query).trim();
  const subs = [];
  let dx = 0, dy = 0, cutX = null, oldBottom = null, count = 0;
  const occState = target && target.partOcc != null ? { cur: 0, want: target.partOcc } : (target ? { cur: 0, want: 0 } : null);
  const avail = session.avail || (session.workDoc ? new FontAvailability(session.workDoc.context) : null);

  const fits = (dw, dh) => {
    const r = { x: block.x + part.dx * bs, y: block.y + part.dy * bs, w: dw * sc, h: dh * sc };
    return r.x + r.w <= page.w + 0.5 && r.y + r.h <= page.h + 0.5;
  };
  const keepGrowth = (e) => {
    if (e.delta && Math.abs(e.delta) > 0.01) { dy = e.delta; oldBottom = e.oldBottom; }
    if (e.deltaX && e.deltaX > dx) { dx = e.deltaX; cutX = e.cutX; }
  };

  for (const m of models) {
    let modelHitCount = 0;
    const nextParas = m.paras.map((p) => {
      const r = replaceInPara(p, q, newVal, null, occState);
      modelHitCount += r.count;
      count += r.count;
      return r.para;
    });
    if (!modelHitCount) {
      if (m.prevEdit) { subs.push(m.prevEdit); keepGrowth(m.prevEdit); }
      continue;
    }
    const res = await applyTextEdit({
      an, part, model: m, paras: nextParas, avail,
      canGrow: m.isLast ? (d) => fits(part.src.w + dx, part.src.h + d) : () => false,
      canGrowX: m.badge ? null : (d) => fits(part.src.w + Math.max(dx, d), part.src.h + dy),
    });
    subs.push(res.edit);
    keepGrowth(res.edit);
  }
  if (!count) return null;
  const merged = {
    clusters: subs,
    removeGlyphs: subs.flatMap((e) => e.removeGlyphs || []),
    runs: subs.flatMap((e) => e.runs || []),
    marks: subs.flatMap((e) => e.marks || []),
    dropGfx: subs.flatMap((e) => e.dropGfx || []),
    dropBoxes: subs.flatMap((e) => e.dropBoxes || []),
    delta: dy, oldBottom, deltaX: dx, cutX, k: 1,
  };
  return { partId: part.id, edit: merged, dh: Math.max(part.src.h, part.src.h + dy), dw: Math.max(part.src.w, part.src.w + dx), count };
}

function applyBlockUpdateSync(page, blockId, upd) {
  const b = ops.findBlock(page, blockId);
  if (!b) return;
  if (upd.type === 'inserted') {
    b.inserted = upd.inserted; b.bw = upd.bw; b.bh = upd.bh;
  } else if (upd.type === 'instext') {
    const pt = b.parts.find((p) => p.id === upd.partId);
    if (pt) { pt.inserted = upd.inserted; pt.dw = upd.dw; pt.dh = upd.dh; ops.recalcBlock(b); }
  } else if (upd.type === 'part') {
    const pt = b.parts.find((p) => p.id === upd.partId);
    if (pt) { pt.edit = upd.edit; pt.dw = upd.dw; pt.dh = upd.dh; ops.recalcBlock(b); }
  }
}

/** Replaces the single active search hit and records one undoable commit. */
export async function replaceSingleHit(controller, session, hit, query, newVal) {
  if (!hit || !query || !session) return 0;
  const page = session.pageById(hit.pageId);
  if (!page) return 0;
  if (session.ensurePage) session.ensurePage(page);
  const b = ops.findBlock(page, hit.blockId);
  if (!b) return 0;
  let upd = null;
  if (hit.kind === 'inserted' && b.inserted?.type === 'text') {
    const r = await prepareInsertedUpdate(b.inserted, query, newVal, { paraIdx: hit.paraIdx, normIdx: hit.normIdx });
    if (r) upd = { type: 'inserted', ...r };
  } else if (hit.kind === 'instext') {
    const pt = b.parts.find((p) => p.id === hit.partId);
    const r = pt && pt.inserted ? await prepareInsertedUpdate(pt.inserted, query, newVal, { paraIdx: hit.paraIdx, normIdx: hit.normIdx }) : null;
    if (r) upd = { type: 'instext', partId: pt.id, inserted: r.inserted, dw: r.bw, bh: r.bh, dh: r.bh };
  } else {
    const pt = b.parts.find((p) => p.id === hit.partId) || b.parts.find((p) => p.src && p.editable !== false);
    const r = pt ? await preparePartUpdate(session, page, b, pt, query, newVal, hit) : null;
    if (r) upd = { type: 'part', ...r };
  }
  if (!upd) return 0;
  controller.commit(page, 'replace', (pg) => { applyBlockUpdateSync(pg, hit.blockId, upd); return true; });
  return 1;
}

/** Replaces every occurrence of `query` across all pages in one atomic undoable commitMulti step. */
export async function replaceAllHits(controller, session, query, newVal) {
  const q = normSearch(query).trim();
  if (!q || !session || !Array.isArray(session.pages)) return { count: 0, touchedPages: [] };
  const plan = [];
  let total = 0;

  for (const page of session.pages) {
    if (session.ensurePage) session.ensurePage(page);
    const pageUpds = [];
    for (const b of page.blocks || []) {
      if (!b || b._cleanBg || b.watermark) continue;
      if (b.inserted && b.inserted.type === 'text') {
        const paras = insParas(b.inserted);
        let cnt = 0;
        const nextParas = paras.map((p) => { const r = replaceInPara(p, q, newVal, null); cnt += r.count; return r.para; });
        if (cnt > 0) {
          const nextIns = { ...b.inserted, paras: nextParas.map((p) => ({ ...p })), lines: undefined };
          const L = await layoutInserted(nextIns);
          const F = insFrame(nextIns, L);
          pageUpds.push({ blockId: b.id, type: 'inserted', inserted: nextIns, bw: F.bw, bh: F.bh });
          total += cnt;
        }
        continue;
      }
      for (const p of b.parts || []) {
        if (p.decor) continue;
        if (p.kind === 'instext' && p.inserted) {
          const r = await prepareInsertedUpdate(p.inserted, q, newVal, null);
          if (r) {
            pageUpds.push({ blockId: b.id, type: 'instext', partId: p.id, inserted: r.inserted, dw: r.bw, dh: r.bh });
            total += insParas(p.inserted).reduce((acc, pa) => acc + replaceInPara(pa, q, newVal).count, 0);
          }
        } else if (p.src && p.editable !== false && p.obj !== 'deco' && p.obj !== 'bg' && p.obj !== 'photo') {
          const r = await preparePartUpdate(session, page, b, p, q, newVal, null);
          if (r) { pageUpds.push({ blockId: b.id, type: 'part', ...r }); total += r.count; }
        }
      }
    }
    if (pageUpds.length) plan.push({ page, pageUpds });
  }
  if (!plan.length) return { count: 0, touchedPages: [] };

  commitMulti(controller, 'replaceAll', () => {
    for (const { page, pageUpds } of plan) {
      for (const u of pageUpds) applyBlockUpdateSync(page, u.blockId, u);
    }
    return true;
  });
  return { count: total, touchedPages: plan.map((x) => x.page) };
}
