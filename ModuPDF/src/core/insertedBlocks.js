// Helpers to open user-inserted text blocks/parts inside the unified stage Area Editor (Düzenle).
import { insParas, colorHexOf, layoutInserted, insFrame, insPadding } from '../engines/text/insertedLayout.js';
import { getManifest } from '../engines/text/fontMatch.js';
import { parseGoogleFontFile } from '../engines/text/googleFontLoader.js';
import { openAllModels, applyTextEdit } from '../engines/text/editSession.js';
import { blockRect, partRect } from '../model/blockOps.js';
import { computeShapeBodyFrac } from '../model/boxShapes.js';
import { boxSideInset, alignedOx } from '../engines/text/boxInset.js';
import { fallbackSrcIndex } from '../model/blockState.js';
import { hydrateImg, imgSrc } from './imageStore.js';
import { bakeImageEraseUrl } from '../engines/image/maskCrop.js';

export function insertedWritableRect(ins, br) {
  if (!ins || !br) return br;
  const pad = ins.box && (ins.box.fc || ins.box.bc) ? Math.max(3, (ins.box.bw || 1.5) + 2) : 0;
  const fb = ins.fixedBox;
  let rx = br.x, ry = br.y, rw = br.w, rh = br.h;
  let exactY = false;
  if (fb && fb.bw > 0 && fb.bh > 0 && Number.isFinite(fb.bodyOffY) && fb.bodyH > 0) {
    const sx = br.w / fb.bw, sy = br.h / fb.bh;
    rx = br.x + (fb.bodyOffX || 0) * sx;
    rw = (fb.bodyW || fb.bw) * sx;
    if (fb.manualX && Number.isFinite(fb.ox)) {
      // the text was dragged inside its box: the editor shows it where it is
      const bodyR = rx + rw;
      rx = br.x + fb.ox * sx - pad;
      rw = Math.max(24 + 2 * pad, bodyR - rx);
    }
    if (Number.isFinite(fb.oy) && fb.oy >= (fb.bodyOffY || 0) - 2) {
      ry = br.y + fb.oy * sy;
      rh = Math.max(14, ((fb.bodyOffY || 0) + fb.bodyH - fb.oy) * sy);
      exactY = true;
    } else {
      ry = br.y + (fb.bodyOffY || 0) * sy;
      rh = (fb.bodyH || fb.bh) * sy;
    }
    if (ins.box && (ins.box.shape === 'custom' || ins.box.shape === 'burst')) {
      const bf = computeShapeBodyFrac(ins.box);
      const maxBfW = (bf.x1 - bf.x0) * br.w;
      if (rw > maxBfW * 1.02) {
        rx += (rw - maxBfW) * 0.5;
        rw = maxBfW;
      }
    }
  } else if (ins.box && (ins.box.shape === 'custom' || ins.box.shape === 'burst' || ins.box.shape === 'thought' || ins.box.shape === 'oval')) {
    const bf = computeShapeBodyFrac(ins.box);
    rx = br.x + bf.x0 * br.w;
    ry = br.y + bf.y0 * br.h;
    rw = (bf.x1 - bf.x0) * br.w;
    rh = (bf.y1 - bf.y0) * br.h;
  }
  return {
    x: rx + pad,
    y: exactY ? ry : ry + pad,
    w: Math.max(24, rw - 2 * pad),
    h: Math.max(14, exactY ? Math.max(14, rh - pad) : rh - 2 * pad),
  };
}

// fix185: the twin a not-yet-edited Story text will switch to (null otherwise)
export function storyEditFontOf(ins) {
  if (!ins || !ins.editFont || ins.editFont === ins.font) return null;
  return /^Carlito-/.test(ins.font || '') ? ins.editFont : null;
}
const alOf = (ins) => (ins && (ins.align === 'center' || ins.align === 'right') ? ins.align : null);
function styledParasForIns(ins, man) {
  // fix185: Story text keeps a Carlito placeholder font until edited and switches to
  // its closest twin (ins.editFont, possibly an on-demand Google Font) on the first
  // edit. The editor must show / write that twin, never the Carlito placeholder.
  const effFile = storyEditFontOf(ins) || ins.font;
  const g = parseGoogleFontFile(effFile);
  const base = g
    ? { family: g.id, weight: g.weight || 400, italic: !!g.italic }
    : ((man || []).find((m) => m.file === effFile) || (man || []).find((m) => m.file === 'Carlito-Regular.ttf') || (man && man[0]) || { family: 'Carlito', weight: 400, italic: false });
  const sz = ins.size || 12;
  const col = colorHexOf(ins);
  const fam = 'lib:' + (base.family || 'Carlito');
  const b = (base.weight || 400) >= 600;
  const it = !!base.italic;
  const baseStyle = { z: sz, c: col, f: fam, ...(b ? { b: 1 } : {}), ...(it ? { i: 1 } : {}), ...(alOf(ins) ? { al: alOf(ins) } : {}), ...(ins.charSpacing ? { cs: ins.charSpacing } : {}) };
  return insParas(ins).map((p) => {
    const len = Array.from(p.text || '').length;
    if (!len) return { text: '', marker: false, ...(alOf(ins) ? { align: alOf(ins) } : {}) };
    const st = [{ a: 0, b: len, s: { ...baseStyle } }];
    if (Array.isArray(p.st) && p.st.length) {
      const merged = Array.from({ length: len }, () => ({ ...baseStyle }));
      for (const r of p.st) for (let k = Math.max(0, r.a); k < Math.min(len, r.b); k++) merged[k] = { ...merged[k], ...r.s };
      const outSt = [];
      for (let k = 0; k < len; k++) {
        const s = merged[k];
        const sig = JSON.stringify(s);
        const prev = outSt[outSt.length - 1];
        if (prev && prev._sig === sig && prev.b === k) prev.b = k + 1;
        else outSt.push({ a: k, b: k + 1, s, _sig: sig });
      }
      return { text: p.text, marker: false, ...(alOf(ins) ? { align: alOf(ins) } : {}), st: outSt.map(({ a, b: end, s }) => ({ a, b: end, s })) };
    }
    return { text: p.text, marker: false, ...(alOf(ins) ? { align: alOf(ins) } : {}), st };
  });
}

export function fallbackEditFromIns(ins, man = null) {
  const paras = styledParasForIns(ins, man);
  return {
    clusters: [{ clusterKey: 'ins0', paras, runs: [], removeGlyphs: [], marks: [], dropGfx: [], dropBoxes: [], k: 1, delta: 0, deltaX: 0 }],
    removeGlyphs: [], runs: [], marks: [], dropGfx: [], dropBoxes: [], delta: 0, deltaX: 0, k: 1,
  };
}

async function buildInsPreparedEdit(an, ins, rect, man, avail) {
  const sz = ins.size || 12;
  const estLines = Math.max(
    1,
    insParas(ins).length,
    (ins.lineStep && rect.h) ? Math.floor(rect.h / Math.max(6, ins.lineStep)) : Math.floor(rect.h / Math.max(8, sz * 1.25)),
  );
  const baseW = Math.max(40, (ins.maxW && Number.isFinite(ins.maxW)) ? Math.min(rect.w + 2, ins.maxW) : rect.w);
  const basePart = {
    id: 'ins0', kind: 'obj', obj: 'text', addedText: true,
    ocr: !!(ins.ocrBgHex || ins.align === 'center' || ins.lineStep),
    lineStep: ins.lineStep || undefined,
    origLines: estLines,
    insFont: (ins && ins.font) || 'Carlito-Regular.ttf',
    insColor: (ins && Array.isArray(ins.color)) ? ins.color.slice(0, 3) : null,
    refGlyphIdx: -1, fontSize: sz, baseW,
    src: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
    full: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
    keep: [], keepG: [], dw: rect.w, dh: rect.h,
  };
  const paras = styledParasForIns(ins, man);
  const model = openAllModels(an, basePart)[0];
  if (alOf(ins)) model.align = alOf(ins);
  const hasBubble = !!(ins && ins.box && (ins.box.fc || ins.box.bc));
  const stepPt = (ins && ins.lineStep) || (sz * 1.25);
  const maxGrowY = hasBubble ? stepPt * 1.15 : Infinity;
  const maxGrowX = hasBubble ? Math.min(72, Math.max(18, rect.w * 0.22)) : Infinity;
  const { edit } = await applyTextEdit({
    an, part: basePart, model, paras,
    avail: avail || { canDraw: () => -1 },
    canGrow: Number.isFinite(maxGrowY) ? (dy) => dy <= maxGrowY + 0.1 : () => true,
    canGrowX: Number.isFinite(maxGrowX) ? (dx) => dx <= maxGrowX + 0.1 : () => true,
    canGrowLeft: () => false,
  });
  return {
    ...edit,
    clusters: [{
      clusterKey: model.clusterKey, area: { ...model.area },
      paras: edit.paras, charSrc: edit.charSrc, lineEndAt: edit.lineEndAt,
      runs: edit.runs, removeGlyphs: edit.removeGlyphs || [], marks: edit.marks || [],
      dropGfx: edit.dropGfx || [], dropBoxes: edit.dropBoxes || [], k: edit.k || 1,
    }],
  };
}

export async function normalizeInsertedForEdit(session, page, ids, avail = null) {
  const si = fallbackSrcIndex(session, page);
  const an = si !== null && si !== undefined ? session.analysis(si) : null;
  const man = await getManifest().catch(() => []);
  const av = avail || (session && session.avail) || null;
  const set = new Set(ids);
  for (const b of page.blocks || []) {
    if (!set.has(b.id)) continue;
    if (b.inserted && b.inserted.type === 'text') {
      const wr = insertedWritableRect(b.inserted, blockRect(b));
      b._preparedEdit = await buildInsPreparedEdit(an, b.inserted, wr, man, av);
    } else if (b.inserted && b.inserted.type === 'image') {
      // Foreground inserted/orphan/cutout images own only their own `b.erase` rects;
      // `page.erase` lives on the page base layer underneath them (e.g. orphanInk /
      // scanRegionOps base holes) and must never white-out the image inside Düzenle.
      const ownEr = Array.isArray(b.erase) ? b.erase : [];
      if (ownEr.length) b._bakedDataUrl = await bakeImageEraseUrl(imgSrc(b.inserted), b.bw, b.bh, ownEr);
    } else if (Array.isArray(b.parts)) {
      const pw = page.w || 595, ph = page.h || 842;
      for (const p of b.parts) {
        if (p.kind === 'instext' && p.inserted) {
          const wr = insertedWritableRect(p.inserted, partRect(b, p));
          p._preparedEdit = await buildInsPreparedEdit(an, p.inserted, wr, man, av);
        } else if (p.kind === 'insimg' && p.img && p.erase && p.erase.length) {
          const filtered = p.erase.filter((e) => !e.cleanBgId && !e.storyBaseWipe && !e.baked
            && !(e.x <= 1 && e.y <= 1 && e.w >= pw * 0.85 && e.h >= ph * 0.85));
          if (filtered.length) p._bakedDataUrl = await bakeImageEraseUrl(imgSrc(p.img), p.dw, p.dh, filtered);
        }
      }
    }
  }
}

export function clearPreparedInserted(page, ids) {
  const set = new Set(ids);
  for (const b of page.blocks || []) {
    if (!set.has(b.id)) continue;
    delete b._preparedEdit;
    delete b._bakedDataUrl;
    if (Array.isArray(b.parts)) for (const p of b.parts) { delete p._preparedEdit; delete p._bakedDataUrl; }
  }
}

export function insToStageObj(id, ins, rect, preparedEdit = null, extra = null) {
  if (ins && ins.type === 'image') {
    const imgObj = hydrateImg(ins);
    if (extra && extra.bakedDataUrl) imgObj.dataUrl = extra.bakedDataUrl;
    return { id, type: 'img', img: imgObj, x: rect.x, y: rect.y, w: rect.w, h: rect.h, dw: rect.w, dh: rect.h };
  }
  const wr = ins && ins.box && (ins.box.fc || ins.box.bc) ? insertedWritableRect(ins, rect) : rect;
  const sz = (ins && ins.size) || 12;
  const w = Math.max(40, wr.w || 150), h = Math.max(18, wr.h || sz * 1.4);
  const origLines = Math.max(
    1,
    insParas(ins || { paras: [{ text: '' }] }).length,
    (ins && ins.lineStep && wr.h) ? Math.floor(wr.h / Math.max(6, ins.lineStep)) : (wr.h > sz * 1.9 ? Math.floor(wr.h / Math.max(8, sz * 1.25)) : 1),
  );
  const baseW = (ins && ins.maxW && Number.isFinite(ins.maxW)) ? Math.min(w, ins.maxW) : w;
  const src = { x: wr.x, y: wr.y, w, h };
  const ocrBgHex = (extra && extra.ocrBgHex) || (ins && ins.ocrBgHex) || undefined;
  const boxFillHex = (ins && ins.box && ins.box.fc) || undefined;
  const hasBubbleBox = !!(ins && ins.box && (ins.box.fc || ins.box.bc));
  const isLinked = !!(extra && extra.linked);
  const stepPt = (ins && ins.lineStep) || (sz * 1.25);
  return {
    id, type: 'text', addedText: true, refGlyphIdx: -1, fontSize: sz, baseW, origLines,
    insFont: (ins && ins.font) || 'Carlito-Regular.ttf',
    insColor: (ins && Array.isArray(ins.color)) ? ins.color.slice(0, 3) : null,
    ...(!hasBubbleBox && !isLinked ? { _freeInsText: true } : {}),
    ...(hasBubbleBox ? { _bubbleMaxGrowY: stepPt * 1.15, _bubbleMaxGrowX: Math.min(72, Math.max(18, w * 0.22)) } : {}),
    ...(ins && ins.lineStep ? { lineStep: ins.lineStep } : {}),
    ...(ocrBgHex ? { ocrBgHex } : {}),
    ...(boxFillHex ? { boxFillHex } : {}),
    ...(extra && extra.ocr ? { ocr: true } : {}),
    src: { ...src }, full: { ...src }, keep: [], keepG: [],
    edit: preparedEdit || fallbackEditFromIns(ins || { paras: [{ text: '' }], size: sz }),
    nine: null, dw: w, dh: h, x: wr.x, y: wr.y, w, h,
  };
}

export function buildVirtualInsertCtx(session, page, pt, preset = null) {
  const si = fallbackSrcIndex(session, page);
  const an = si !== null && si !== undefined ? session.analysis(si) : null;
  const pw = page.w || 595, ph = page.h || 842;
  const w = Math.min(240, Math.max(90, pw - pt.x - 20));
  const sz = (preset && preset.size) || 12;
  const h = Math.max(22, Math.round(sz * 1.4));
  const x = Math.max(12, Math.min(pw - w - 12, pt.x));
  const y = Math.max(12, Math.min(ph - h - 12, pt.y));
  const ins = {
    type: 'text', paras: [{ text: '' }], size: sz,
    font: preset && preset.bold ? 'Carlito-Bold.ttf' : 'Carlito-Regular.ttf',
    color: (preset && preset.color) || [29, 36, 51], box: null,
  };
  const obj = insToStageObj('oins1', ins, { x, y, w, h }, fallbackEditFromIns(ins));
  return { R: { x, y, w, h }, an, si, ids: [], objects: [obj], page };
}

// was the text dragged on the stage (pt, block units) / does its alignment need
// the inset rule? A legacy centred box with no change keeps its old position.
function insTextPos(o, block, fb, align, oldAlign) {
  const s = block.s || 1;
  const dx = o && o.src ? (o.x - o.src.x) / s : 0;
  const dy = o && o.src ? (o.y - o.src.y) / s : 0;
  const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
  const aligned = !!(fb.alignX || align !== oldAlign);
  return { moved, dx: moved ? dx : 0, dy: moved ? dy : 0, aligned };
}

// `frame`: the inner area (page units) of the bubble / box a linked text sits in
export async function applySingleInsertedEdit(origBlock, objs, extraBox = undefined, frame = null, pageW = 0) {
  if (!origBlock || !origBlock.inserted || origBlock.inserted.type !== 'text') return false;
  const active = (objs || []).filter((o) => !o.deleted);
  if (active.length !== 1 || active[0].type !== 'text') return false;
  const o = active[0];
  const cl = o.edit && o.edit.clusters && o.edit.clusters[0];
  const rawParas = (cl && cl.paras) || (o.edit && o.edit.paras) || [];
  const hasText = rawParas.some((p) => (p.text || '').trim());
  if (!hasText && !(extraBox && (extraBox.fc || extraBox.bc))) return 'delete';

  const oldIns = origBlock.inserted;
  const paras = rawParas.map((p) => ({
    text: p.text || '',
    ...(Array.isArray(p.st) && p.st.length ? { st: p.st.map((r) => ({ a: r.a, b: r.b, s: { ...r.s } })) } : {}),
  }));
  const firstSt = paras.flatMap((p) => p.st || []).map((r) => r.s).find(Boolean) || {};
  const align = (rawParas.find((p) => p.align) && rawParas.find((p) => p.align).align) || firstSt.al || oldIns.align || 'left';
  const kEff = (cl && cl.k > 0 && cl.k < 0.995) ? cl.k : 1;
  const rawSize = Number(firstSt.z) > 0 ? Number(firstSt.z) : (oldIns.size || 12);
  const size = kEff < 0.995 ? Math.max(5.5, Math.round(rawSize * kEff * 10) / 10) : rawSize;
  if (kEff < 0.995) {
    for (const p of paras) if (Array.isArray(p.st)) for (const r of p.st) if (r.s && r.s.z) r.s.z = Math.max(5.5, Math.round(r.s.z * kEff * 10) / 10);
  }
  const charSpacing = Number(firstSt.cs) || 0;

  let nextBox = oldIns.box ? { ...oldIns.box } : null;
  if (extraBox !== undefined) {
    if (extraBox && (extraBox.fc || extraBox.bc)) {
      nextBox = { ...extraBox };
      if (oldIns.box && oldIns.box.shape === 'custom' && extraBox.shape === 'custom' && Array.isArray(oldIns.box.customPaths)) {
        nextBox.customPaths = oldIns.box.customPaths;
        if (oldIns.box.bodyFrac) nextBox.bodyFrac = oldIns.box.bodyFrac;
      } else if (nextBox.shape !== 'custom') {
        delete nextBox.customPaths;
        delete nextBox.bodyFrac;
      }
    } else nextBox = null;
  }

  const nextIns = {
    ...oldIns,
    paras,
    size,
    align,
    ...(charSpacing ? { charSpacing } : {}),
    box: nextBox,
  };
  if (nextIns.textStroke && nextIns.textStroke.autoLight) {
    const hx = firstSt.c || colorHexOf(nextIns);
    if (/^#[0-9a-f]{6}$/i.test(hx)) {
      const r = parseInt(hx.slice(1, 3), 16), g = parseInt(hx.slice(3, 5), 16), b = parseInt(hx.slice(5, 7), 16);
      if (0.299 * r + 0.587 * g + 0.114 * b < 185) delete nextIns.textStroke;
    }
  }
  if (!charSpacing) delete nextIns.charSpacing;
  delete nextIns.fixedBox;
  // edited text: the closest bundled font to the original one (story text), unless the user chose a font
  const textChanged = paras.map((p) => p.text).join('\n') !== (oldIns.paras || []).map((p) => p.text || '').join('\n');
  const userChangedFont = nextIns.font !== oldIns.font && !(oldIns.editFont && nextIns.font === oldIns.editFont);
  const hasSizeChange = (ps, ops) => {
    const szOf = (arr) => (arr || []).flatMap((p) => p.st || []).map((r) => (r.s && r.s.z > 0 ? Number(r.s.z) : 0)).filter(Boolean);
    const a = szOf(ps), b = szOf(ops);
    if (a.length !== b.length) return a.some((v) => Math.abs(v - (oldIns.size || 12)) > 0.05);
    return a.some((v, idx) => Math.abs(v - b[idx]) > 0.05);
  };
  const userChangedSize = Math.abs((nextIns.size || 12) - (oldIns.size || 12)) > 0.05 || hasSizeChange(paras, oldIns.paras);
  const userChangedLs = Math.abs((Number(firstSt.ls) || 0) - (Number(((oldIns.paras || []).flatMap((p) => p.st || []).map((r) => r.s).find(Boolean) || {}).ls) || 0)) > 0.05;
  // Clear stale original PDF baselines (paraYs) once text/font/size/line-spacing changes
  if (textChanged || userChangedFont || userChangedSize || userChangedLs) delete nextIns.paraYs;
  // Clear automatic Story -0.04 tracking before calibration so edited text is never double-compressed
  const userKeptAutoCs = oldIns._autoCharSpacing && Math.abs((charSpacing || 0) - (oldIns.charSpacing || 0)) < 1e-4;
  if (oldIns._autoCharSpacing && (textChanged || !userKeptAutoCs)) {
    delete nextIns._autoCharSpacing;
    if (userKeptAutoCs) {
      delete nextIns.charSpacing;
      for (const p of nextIns.paras) if (Array.isArray(p.st)) for (const r of p.st) if (r.s && r.s.cs !== undefined) delete r.s.cs;
    }
  }
  if (oldIns.origW > 0) nextIns.origW = oldIns.origW;
  if (oldIns.origTotalW > 0) nextIns.origTotalW = oldIns.origTotalW;
  if (oldIns.origLineCount > 0) nextIns.origLineCount = oldIns.origLineCount;
  if (oldIns._calibrated) nextIns._calibrated = true;
  if (oldIns.editFont && textChanged && nextIns.font === oldIns.font) {
    const fam = (f) => 'lib:' + String(f || '').replace(/-[^-]*\.ttf$/, '');
    const was = fam(oldIns.font), now = fam(oldIns.editFont);
    nextIns.font = oldIns.editFont;
    for (const p of nextIns.paras) for (const r of p.st || []) if (r.s && r.s.f === was) r.s.f = now;
  }
  // First real edit replacing original PDF font outlines with a bundled font:
  // calibrate font size so original line capacity matches the original rendered width.
  if (textChanged && !oldIns._calibrated && !userChangedFont && !userChangedSize && (oldIns.orig || oldIns.origTotalW > 0)) {
    const Lprobe = await layoutInserted({ ...nextIns, paras: oldIns.paras || nextIns.paras, maxW: 0, charSpacing: 0 });
    const probeLines = Lprobe.lines || [];
    const probeTotalW = probeLines.reduce((s, ln) => s + (ln.width || 0), 0);
    const probeMaxW = Math.max(1, ...probeLines.map((ln) => ln.width || 0));
    const targetTotalW = oldIns.origTotalW > 0 ? oldIns.origTotalW : Math.max(10, origBlock.bw * (origBlock.s || 1) - 2 * insPadding(oldIns));
    const targetMaxW = oldIns.origW > 0 ? oldIns.origW : Math.max(10, origBlock.bw * (origBlock.s || 1) - 2 * insPadding(oldIns));
    if (probeTotalW > 10 && targetTotalW > 10) {
      const totalRatio = targetTotalW / probeTotalW;
      const maxLineRatio = probeLines.length >= (oldIns.origLineCount || 1) ? Math.max(10, targetMaxW - 0.5) / probeMaxW : 1;
      const wRatio = Math.min(totalRatio, maxLineRatio);
      if (wRatio < 0.995) {
        const scale = Math.max(0.76, Math.min(1, Math.floor(wRatio * 1000) / 1000));
        nextIns.size = Math.max(5.5, Math.round(nextIns.size * scale * 100) / 100);
        for (const p of nextIns.paras) if (Array.isArray(p.st)) for (const r of p.st) if (r.s && r.s.z) r.s.z = Math.max(5.5, Math.round(r.s.z * scale * 100) / 100);
        if (oldIns.lineStep) nextIns.lineStep = oldIns.lineStep;
      }
    }
    nextIns._calibrated = true;
  }

  const isFreeUnboxed = !nextBox && !origBlock._link;
  if (isFreeUnboxed) {
    if (oldIns._userMaxW && oldIns.maxW > 0) {
      nextIns.maxW = oldIns.maxW;
      nextIns._userMaxW = true;
    } else {
      // Unboxed, unlinked Story / free text expands freely up to the page edge:
      // clear stale narrow maxW so joining 2 lines into 1 stays on 1 line.
      nextIns.maxW = 0;
    }
  }
  let L0 = await layoutInserted(nextIns);
  if (isFreeUnboxed && pageW > 40) {
    const pageMaxW = Math.max(40, Math.round(pageW - 16));
    if (actualLineW(L0) + 2 * insPadding(nextIns) > pageMaxW) {
      nextIns.maxW = pageMaxW;
      L0 = await layoutInserted(nextIns);
    }
  }
  if (oldIns.fixedBox && oldIns.fixedBox.bw > 0 && oldIns.fixedBox.bh > 0 && nextBox) {
    const fb = oldIns.fixedBox;
    const bf = computeShapeBodyFrac(nextBox);
    const pad = Math.max(3, Math.min(10, (nextIns.size || 12) * 0.4)) + (nextBox.bc ? nextBox.bw || 0 : 0);
    const bodyFracW = Math.max(0.4, bf.x1 - bf.x0);
    const bodyFracH = Math.max(0.35, bf.y1 - bf.y0);
    const oneLineH = (oldIns.lineStep || (oldIns.size || 12) * 1.25) * 1.15;
    const maxBw = fb.bw * 1.22;
    const maxBh = fb.bh + oneLineH / bodyFracH;
    const maxInnerW = Math.max(24, maxBw * bodyFracW - 2 * pad);
    const maxInnerH = Math.max(14, maxBh * bodyFracH - 2 * pad);
    if (L0.w > maxInnerW * 1.02 || L0.h > maxInnerH * 1.02) {
      nextIns.maxW = Math.round(maxInnerW);
      L0 = await layoutInserted(nextIns);
      let guard = 0;
      while ((actualLineW(L0) > maxInnerW * 1.02 || L0.h > maxInnerH * 1.02) && nextIns.size > 5.5 && guard++ < 28) {
        const nextSz = Math.max(5.5, Math.round((nextIns.size - 0.5) * 10) / 10);
        const ratio = nextSz / Math.max(1, nextIns.size);
        nextIns.size = nextSz;
        if (nextIns.lineStep) nextIns.lineStep = Math.round(nextIns.lineStep * ratio * 10) / 10;
        for (const p of nextIns.paras) if (Array.isArray(p.st)) for (const r of p.st) if (r.s && r.s.z) r.s.z = Math.max(5.5, Math.round(r.s.z * ratio * 10) / 10);
        L0 = await layoutInserted(nextIns);
      }
    }
    const bw = Math.min(maxBw, Math.max(fb.bw, (L0.w + 2 * pad) / bodyFracW));
    const bh = Math.min(maxBh, Math.max(fb.bh, (L0.h + 2 * pad) / bodyFracH));
    const bodyOffX = bf.x0 * bw, bodyOffY = bf.y0 * bh;
    const bodyW = bodyFracW * bw, bodyH = bodyFracH * bh;
    const sy = fb.bh > 0 ? (bh / fb.bh) : 1;
    const rawOy = Number.isFinite(fb.oy)
      ? (fb.oy + (fb.textH || L0.h) * 0.5) * sy - L0.h * 0.5
      : bodyOffY + (bodyH - L0.h) * 0.5;
    let ox = bodyOffX + Math.max(pad * 0.5, (bodyW - L0.w) * 0.5);
    let oy = Math.max(bodyOffY + pad * 0.5, Math.min(bodyOffY + bodyH - L0.h - pad * 0.5, rawOy));
    // alignment inside the box (shape-aware inset) and a manual drag of the text
    const pos = insTextPos(o, origBlock, fb, align, oldIns.align || 'left');
    const extraFb = {};
    if (pos.moved || (fb.manualX && align === (oldIns.align || 'left'))) {
      const sx = fb.bw > 0 ? bw / fb.bw : 1;
      const ins0 = boxSideInset(nextBox, bw, bh, bodyOffX, bodyW, nextIns.size);
      const lo = Math.min(ins0.l * 0.5, Math.max(0, (bw - L0.w) * 0.5)), hi = Math.max(lo, bw - ins0.r * 0.5 - L0.w);
      ox = Math.max(lo, Math.min(hi, (Number.isFinite(fb.ox) ? fb.ox * sx : ox) + pos.dx));
      if (pos.moved) oy = Math.max(0, Math.min(bh - L0.h, (Number.isFinite(fb.oy) ? fb.oy * sy : oy) + pos.dy));
      else if (fb.manualY && Number.isFinite(fb.oy)) oy = Math.max(0, Math.min(bh - L0.h, fb.oy * sy));
      extraFb.manualX = true;
      if (pos.moved || fb.manualY) extraFb.manualY = true;
    } else if (pos.aligned) {
      ox = alignedOx(align, L0.w, bw, boxSideInset(nextBox, bw, bh, bodyOffX, bodyW, nextIns.size));
      extraFb.alignX = align;
    }
    nextIns.fixedBox = { bw, bh, bodyOffX, bodyOffY, bodyW, bodyH, ox, oy, textH: L0.h, ...extraFb };
  }
  const fr = !nextBox && origBlock._link && frame && frame.w > 10 && frame.h > 6 ? frame : null;
  const fit = (nextBox || isFreeUnboxed) ? null : await fitToOrigArea(nextIns, origBlock, L0, fr);
  if (fit) L0 = fit;
  const F = insFrame(nextIns, L0);
  const s = origBlock.s || 1;
  const oldCx = origBlock.x + (origBlock.bw * s) * 0.5;
  const oldCy = origBlock.y + (origBlock.bh * s) * 0.5;
  const oldX = origBlock.x, oldR = origBlock.x + origBlock.bw * s, oldY = origBlock.y;
  origBlock.inserted = nextIns;
  origBlock.bw = F.bw;
  origBlock.bh = F.bh;
  origBlock.s = 1;
  origBlock.x = Math.max(0, oldCx - F.bw * 0.5);
  origBlock.y = Math.max(0, oldCy - F.bh * 0.5);
  if (fit && fr) {
    // inside the bubble: same alignment edge / centre, same vertical centre, kept inside its inner area
    const s0 = Math.max(fr.x, oldX), r0 = Math.min(fr.x + fr.w, oldR);
    origBlock.x = align === 'left' ? s0 : align === 'right' ? r0 - F.bw : oldCx - F.bw * 0.5;
    origBlock.x = Math.max(fr.x, Math.min(fr.x + fr.w - F.bw, origBlock.x));
    origBlock.y = Math.max(fr.y, Math.min(fr.y + fr.h - F.bh, oldCy - F.bh * 0.5));
  } else if (!nextBox && !fr) {
    // free text stays anchored by alignment edge and top baseline even when shorter
    if (align === 'left') origBlock.x = oldX;
    else if (align === 'right') origBlock.x = Math.max(0, oldR - F.bw);
    else origBlock.x = Math.max(0, oldCx - F.bw * 0.5);
    if (pageW > 0) origBlock.x = Math.max(0, Math.min(Math.max(0, pageW - F.bw), origBlock.x));
    origBlock.y = oldY;
  }
  return true;
}

// Adım 5: edited text stays inside the original lines' left / right edges
// (it wraps there) and only grows downward. A text linked to the bubble / box
// it sits in uses that frame's inner area instead (`fr`, never smaller than its
// own lines). What still overflows shrinks the whole block's font size
// together, only as much as needed. Returns the new layout, or null when it fits.
const actualLineW = (L) => Math.max(0, ...((L && L.lines) || []).map((ln) => ln.width || 0));

async function fitToOrigArea(ins, block, L0, fr = null) {
  const s = block.s || 1, pad = insPadding(ins);
  const isLinked = !!(fr || block._link);
  const W = isLinked
    ? Math.max(block.bw * s, fr ? fr.w : 0) - 2 - 2 * pad
    : Math.max(block.bw * s - 2 * pad, ins.origW || 0);
  const H = fr ? Math.max(block.bh * s, fr.h) - 2 * pad : block._link ? block.bh * s - 2 * pad : Infinity;
  const over = (L) => actualLineW(L) > W + 0.5 || L.h > H + 0.5;
  if (!(W > 10) || !over(L0)) return null;
  const mw = W + 2 * pad;
  if (!(ins.maxW > 0) || ins.maxW > mw) ins.maxW = mw;
  let L = await layoutInserted(ins), guard = 0;
  // Unlinked free text only wraps downward and never auto-shrinks the user's font size;
  // auto-shrink is reserved strictly for physically bounded linked bubbles / frames.
  if (!isLinked) return L;
  while (over(L) && ins.size > MIN_FIT && guard++ < 40) {
    const nextSz = Math.max(MIN_FIT, Math.round((ins.size - 0.25) * 100) / 100);
    const r = nextSz / ins.size;
    ins.size = nextSz;
    if (ins.lineStep) ins.lineStep = Math.round(ins.lineStep * r * 100) / 100;
    for (const p of ins.paras || []) for (const q of p.st || []) if (q.s && q.s.z) q.s.z = Math.round(q.s.z * r * 100) / 100;
    L = await layoutInserted(ins);
  }
  return L;
}
const MIN_FIT = 5.5;

// The usable inside of the bubble / box `mate` a text block is linked to: the
// part around the text centre that is the same distance from both edges (a
// tail or a side bulge is not counted), less a margin for the outline and corners.
export function linkedInnerArea(text, mate) {
  if (!text || !mate) return null;
  const ts = text.s || 1, ms = mate.s || 1;
  const cx = text.x + text.bw * ts / 2, cy = text.y + text.bh * ts / 2;
  const mx0 = mate.x, my0 = mate.y, mx1 = mate.x + mate.bw * ms, my1 = mate.y + mate.bh * ms;
  const hw = Math.min(cx - mx0, mx1 - cx), hh = Math.min(cy - my0, my1 - cy);
  if (!(hw > 4 && hh > 3)) return null;
  const w = 2 * hw * (1 - 2 * FRAME_MARGIN) - 2 * FRAME_LINE, h = 2 * hh * (1 - 2 * FRAME_MARGIN) - 2 * FRAME_LINE;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
export const FRAME_MARGIN = 0.08, FRAME_LINE = 1.5;
