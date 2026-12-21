// Builds a Word (.docx) package from an EditSession (V2):
// - Flow paragraphs, multi-column layout tables with wide-gap spacers
// - Native Word tables (<w:tbl>) with cellFill shading & in-cell image embedding
// - Dark banner shading (ocrBgHex), text-box borders/fills, <w:vertAlign>, <w:hyperlink>
// - Adaptive page margins; excludes _cleanBg/watermark sheets and decorative borders
import { PDFDocument } from '../../../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../pdf/fonts.js';
import { analyzePage } from '../pdf/analyze.js';
import { loadStd14 } from '../pdf/std14.js';
import { openAllModels } from '../text/editSession.js';
import { styleAt, glyphIsBold, glyphIsItalic } from '../text/richStyle.js';
import { cbDocxSymbol } from '../text/checkBoxOps.js';
import { toWordFont } from '../text/wordFonts.js';
import { insParas } from '../text/insertedLayout.js';
import { srcIndexOf } from '../../model/blockState.js';
import { imgSrc } from '../../core/imageStore.js';
import { detectModelVecBox } from '../text/wordPrepare.js';
import { dataUrlToBytes } from './inserted.js';
import { makeZipBytes } from './zipStore.js';
import { buildEditedTableItem, buildRawGridTableItem, buildFallbackTableBackdropPng } from './docxTables.js';
import {
  contentTypesXml,
  rootRelsXml,
  docRelsXml,
  stylesXml,
  computePageMargins,
  fitPageItemsToBudget,
  sectionPrXml,
  renderFlowItems,
  documentXml,
  rgbToHex6,
  fillToHex6,
} from './docxXml.js';

function fontLookupMap(an) {
  const byId = new Map();
  for (const g of (an && an.seg && an.seg.glyphs) || []) {
    if (g && g.g && g.g.font) byId.set(String(g.g.font.id), g.g.font);
  }
  return byId;
}

function modelLineStepPt(model, scale, baseSizePt) {
  const step = model.area && model.area.step;
  return step && step > 0 ? step * scale : baseSizePt * 1.25;
}

function isDarkHex(hex6) {
  if (!hex6 || hex6.length !== 6) return false;
  const r = parseInt(hex6.slice(0, 2), 16);
  const g = parseInt(hex6.slice(2, 4), 16);
  const b = parseInt(hex6.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 145;
}

function registerHyperlink(url, linkState) {
  if (!linkState || typeof url !== 'string') return null;
  const u = url.trim();
  if (!u || !/^(https?:\/\/|mailto:|tel:)/i.test(u)) return null;
  if (linkState.byUrl.has(u)) return linkState.byUrl.get(u);
  const rId = `rIdLink${linkState.list.length + 1}`;
  linkState.byUrl.set(u, rId);
  linkState.list.push({ rId, url: u });
  return rId;
}

function boxStyleForDocx(box, ocrBgHex = null) {
  let shdHex = null;
  let border = null;
  if (ocrBgHex) {
    const hx = fillToHex6(ocrBgHex, null);
    if (hx && isDarkHex(hx)) shdHex = hx;
  }
  if (box) {
    if (box.fc && (box.fo === undefined || box.fo > 0.05)) {
      const fcHex = fillToHex6(box.fc, null);
      if (fcHex && fcHex !== 'FFFFFF') shdHex = fcHex;
    }
    if (box.bc && (box.bw === undefined || box.bw > 0) && (box.bo === undefined || box.bo > 0.05)) {
      const bcHex = fillToHex6(box.bc, '1E293B');
      border = { colorHex: bcHex, widthPt: box.bw > 0 ? box.bw : 1 };
    }
  }
  return { shdHex, border };
}

function modelToDocxParas(model, an, scale = 1, linkState = null) {
  const byId = fontLookupMap(an);
  const firstG = (model.charGlyph && model.charGlyph.find(Boolean))
    || (model.origCharGlyph && model.origCharGlyph.find(Boolean))
    || model.refGlyph
    || (model.lines && model.lines[0] && model.lines[0].glyphs && model.lines[0].glyphs.find(Boolean))
    || null;
  const fallbackSizePt = ((firstG && firstG.g && firstG.g.size) || (model.lines && model.lines[0] && model.lines[0].size) || 11) * scale;
  const lineStepPt = modelLineStepPt(model, scale, fallbackSizePt);
  const paraGapPt = model.area && model.area.paraGap > 0 ? model.area.paraGap * scale : 0;
  const paras = model.paras && model.paras.length ? model.paras : [{ text: '', marker: false }];

  const out = [];
  let charOffset = 0;
  let lastRealG = firstG;

  const buildRunForChar = (p, j, ch, absIdx) => {
    const rawGl = model.charGlyph && model.charGlyph[absIdx];
    if (rawGl) lastRealG = rawGl;
    const gl = rawGl || lastRealG;
    const st = styleAt(p, j);

    let srcFont = gl && gl.g ? gl.g.font : null;
    if (st && st.f) {
      if (st.f.startsWith('lib:')) srcFont = st.f.slice(4);
      else if (st.f.startsWith('orig:')) srcFont = byId.get(st.f.slice(5)) || srcFont;
      else srcFont = st.f;
    }

    const bold = st && ('b' in st) ? !!st.b : (gl && gl.g ? glyphIsBold(gl.g) : false);
    const italic = st && ('i' in st) ? !!st.i : (gl && gl.g ? glyphIsItalic(gl.g) : false);
    const wf = toWordFont(srcFont, { bold, italic });
    const underline = !!(st && st.u);
    const colorHex = (st && st.c) ? fillToHex6(st.c, '000000') : fillToHex6(gl && gl.g && gl.g.fill, '000000');
    const vert = st && (st.v === 'sup' || st.v === 'sub') ? st.v : '';
    const linkRId = st && st.link ? registerHyperlink(st.link, linkState) : null;

    let sizePt = (gl && gl.g && gl.g.size) || (model.lines && model.lines[0] && model.lines[0].size) || 11;
    if (st && st.z > 0) sizePt = st.z;
    else if (st && st.k > 0) sizePt *= st.k;
    sizePt = Math.max(4, Math.round(sizePt * scale * 2) / 2);

    const sig = `${wf.wordName}|${sizePt}|${bold ? 1 : 0}|${italic ? 1 : 0}|${underline ? 1 : 0}|${colorHex}|${vert}|${linkRId || ''}`;
    return { sig, text: ch, fontName: wf.wordName, sizePt, bold, italic, underline, colorHex, vert, linkRId };
  };

  const runsOfRange = (p, startJ, endJ, baseAbs) => {
    const runs = [];
    for (let j = startJ; j < endJ; j++) {
      const ch = Array.from(p.text || '')[j];
      const item = buildRunForChar(p, j, ch, baseAbs + j);
      const last = runs[runs.length - 1];
      if (last && last._sig === item.sig) last.text += item.text;
      else runs.push({ _sig: item.sig, text: item.text, fontName: item.fontName, sizePt: item.sizePt, bold: item.bold, italic: item.italic, underline: item.underline, colorHex: item.colorHex, vert: item.vert, linkRId: item.linkRId });
    }
    return runs.length
      ? runs.map(({ _sig, ...r }) => r)
      : [{ text: '', fontName: toWordFont(firstG && firstG.g && firstG.g.font).wordName, sizePt: fallbackSizePt, bold: false, italic: false, underline: false, colorHex: '000000' }];
  };

  const lineEnds = Array.isArray(model.lineEndAt) ? model.lineEndAt : [];
  for (let pi = 0; pi < paras.length; pi++) {
    const p = paras[pi];
    const text = p.text || '';
    const arr = Array.from(text);
    const align = p.align || (model.align === 'center' ? 'center' : 'left');
    const firstIndentPt = (align === 'left' && model.paraIndent && model.paraIndent[pi] && model.indent > 0) ? model.indent * scale : 0;
    const spaceAfterPt = pi < paras.length - 1 ? paraGapPt : 0;

    const splitPts = align === 'center'
      ? [...new Set(lineEnds.map((e) => e - charOffset).filter((e) => e > 0 && e < arr.length))].sort((a, b) => a - b)
      : [];

    const cbRun = (p.cb && p.cb.pos) ? {
      text: p.cb.pos === 'left' ? `${cbDocxSymbol(p.cb.shape)} ` : `  ${cbDocxSymbol(p.cb.shape)}`,
      fontName: 'Calibri',
      sizePt: Math.max(4, Math.round(fallbackSizePt * 2) / 2),
      bold: false, italic: false, underline: false,
      colorHex: fillToHex6(p.cb.bc, '334155'),
    } : null;

    if (splitPts.length > 0) {
      let curStart = 0;
      const bounds = [...splitPts, arr.length];
      const added = [];
      for (let bi = 0; bi < bounds.length; bi++) {
        let sIdx = curStart;
        const eIdx = bounds[bi];
        if (bi > 0) while (sIdx < eIdx && arr[sIdx] === ' ') sIdx++;
        if (sIdx < eIdx || bounds.length === 1) {
          added.push({
            align,
            firstIndentPt: 0,
            spaceBeforePt: 0,
            spaceAfterPt: bi === bounds.length - 1 ? spaceAfterPt : 0,
            lineStepPt,
            runs: runsOfRange(p, sIdx, eIdx, charOffset),
          });
        }
        curStart = bounds[bi];
      }
      if (cbRun && added.length) {
        if (p.cb.pos === 'left') added[0].runs.unshift(cbRun);
        else added[added.length - 1].runs.push({ ...cbRun });
      }
      out.push(...added);
    } else {
      const runs = runsOfRange(p, 0, arr.length, charOffset);
      if (cbRun) {
        if (p.cb.pos === 'left') runs.unshift(cbRun);
        else runs.push(cbRun);
      }
      out.push({ align, firstIndentPt, spaceBeforePt: 0, spaceAfterPt, lineStepPt, runs });
    }

    charOffset += arr.length + 1;
  }

  return out;
}

function insertedToDocxParas(ins, scale = 1, blockBox = null, blockOcrBg = null, linkState = null) {
  const wfBase = toWordFont(ins.font || 'Carlito-Regular.ttf');
  const baseSize = (ins.size || 14) * scale;
  const defHex = ins.color ? fillToHex6(ins.color, '000000') : '000000';
  const lineStepPt = ins.lineStep && ins.lineStep > 0 ? ins.lineStep * scale : baseSize * 1.25;
  const paraGapPt = ins.paraGap && ins.paraGap > 0 ? ins.paraGap * scale : 0;
  const { shdHex, border } = boxStyleForDocx(ins.box || blockBox, ins.ocrBgHex || blockOcrBg);
  const ps = insParas(ins);

  return ps.map((p, idx) => {
    const arr = Array.from(p.text || '');
    const runs = [];
    for (let j = 0; j < arr.length; j++) {
      const st = styleAt(p, j);
      const srcFont = st && st.f ? (st.f.startsWith('lib:') ? st.f.slice(4) : st.f) : (ins.font || 'Carlito-Regular.ttf');
      const bold = st && ('b' in st) ? !!st.b : wfBase.bold;
      const italic = st && ('i' in st) ? !!st.i : wfBase.italic;
      const wf = toWordFont(srcFont, { bold, italic });
      const underline = !!(st && st.u);
      const colorHex = (st && st.c) ? fillToHex6(st.c, defHex) : defHex;
      const vert = st && (st.v === 'sup' || st.v === 'sub') ? st.v : '';
      const linkRId = st && st.link ? registerHyperlink(st.link, linkState) : null;
      let sizePt = st && st.z > 0 ? st.z * scale : baseSize * ((st && st.k) || 1);
      sizePt = Math.max(4, Math.round(sizePt * 2) / 2);

      const sig = `${wf.wordName}|${sizePt}|${bold ? 1 : 0}|${italic ? 1 : 0}|${underline ? 1 : 0}|${colorHex}|${vert}|${linkRId || ''}`;
      const last = runs[runs.length - 1];
      if (last && last._sig === sig) last.text += arr[j];
      else runs.push({ _sig: sig, text: arr[j], fontName: wf.wordName, sizePt, bold, italic, underline, colorHex, vert, linkRId });
    }
    return {
      align: p.align || ins.align || 'left',
      firstIndentPt: 0,
      spaceBeforePt: 0,
      spaceAfterPt: idx < ps.length - 1 ? paraGapPt : 0,
      lineStepPt,
      shdHex,
      border,
      runs: runs.length
        ? runs.map(({ _sig, ...r }) => r)
        : [{ text: '', fontName: wfBase.wordName, sizePt: baseSize, bold: wfBase.bold, italic: wfBase.italic, underline: false, colorHex: defHex }],
    };
  });
}

function modelBoxOnPage(b, p, model) {
  const bs = b.s || 1;
  const s = bs * (p.sc || 1);
  const px0 = b.x + (p.dx || 0) * bs;
  const py0 = b.y + (p.dy || 0) * bs;
  const area = model.area || { left: p.src.x, top: p.src.y, right: p.src.x + p.src.w, bottom: p.src.y + p.src.h, step: 14 };

  let leftSrc = area.left;
  let rightSrc = Math.max(area.right || leftSrc, leftSrc);
  const hasCentered = (model.paras || []).some((pr) => pr.align === 'center') || model.align === 'center';
  if (hasCentered && model.container) {
    leftSrc = Math.min(leftSrc, model.container.x0 + 2);
    rightSrc = Math.max(rightSrc, model.container.x1 - 2);
  }
  if (model.lines && model.lines.length > 1) {
    rightSrc = Math.max(rightSrc, ...model.lines.map((l) => l.right));
  } else if (model.lines && model.lines.length === 1) {
    rightSrc = Math.max(model.lines[0].right, p.src.x + p.src.w + ((p.edit && p.edit.deltaX) || 0));
  }
  if (p.edit && Array.isArray(p.edit.runs) && p.edit.runs.length) {
    for (const r of p.edit.runs) {
      if (r.x != null) leftSrc = Math.min(leftSrc, r.x);
      if (r.x != null && r.w != null) rightSrc = Math.max(rightSrc, r.x + r.w);
    }
  }
  if (!model.badge && !model.cell && p.dw && p.kind !== 'box') {
    rightSrc = Math.max(rightSrc, p.src.x + p.dw);
  }
  if (hasCentered && model.lines && model.lines.length) {
    const tMinL = Math.min(...model.lines.map((l) => l.left));
    const tMaxR = Math.max(...model.lines.map((l) => l.right));
    if (p.kind === 'box') {
      leftSrc = tMinL;
      rightSrc = Math.max(rightSrc, tMaxR);
    }
  }

  const x = Math.max(0, px0 + (leftSrc - p.src.x) * s);
  const y = Math.max(0, py0 + (area.top - p.src.y) * s);
  const w = Math.max(20, (rightSrc - leftSrc) * s + 6);
  const h = Math.max(12, ((area.bottom || (area.top + 14)) - area.top) * s + 4);
  return { x, y, w, h, scale: s };
}

function registerDataUrlImage(dataUrl, mediaState) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const isPng = /^data:image\/png/i.test(dataUrl) || !/^data:image\/jpe?g/i.test(dataUrl);
  const ext = isPng ? 'png' : 'jpg';
  const bytes = dataUrlToBytes(dataUrl);
  if (!bytes || !bytes.length) return null;
  const idx = mediaState.list.length + 1;
  const rId = `rIdImg${idx}`;
  const fileName = `image${idx}.${ext}`;
  mediaState.list.push({ rId, fileName, ext, bytes });
  if (ext === 'png') mediaState.hasPng = true;
  else mediaState.hasJpg = true;
  return rId;
}

function findCellSlotForRect(gridPart, b, rect) {
  const ts = gridPart?.edit?.tableSpec;
  if (!ts || !Array.isArray(ts.xs) || !Array.isArray(ts.ys)) return null;
  const bs = b.s || 1;
  const gSc = bs * (gridPart.sc || 1);
  const gx0 = b.x + (gridPart.dx || 0) * bs;
  const gy0 = b.y + (gridPart.dy || 0) * bs;
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  const sx = gridPart.src.x + (cx - gx0) / gSc;
  const sy = gridPart.src.y + (cy - gy0) / gSc;
  let rIdx = -1, cIdx = -1;
  for (let c = 0; c < ts.xs.length - 1; c++) if (sx >= ts.xs[c] - 1 && sx <= ts.xs[c + 1] + 1) { cIdx = c; break; }
  for (let r = 0; r < ts.ys.length - 1; r++) if (sy >= ts.ys[r] - 1 && sy <= ts.ys[r + 1] + 1) { rIdx = r; break; }
  return (rIdx >= 0 && cIdx >= 0) ? `${rIdx}:${cIdx}` : null;
}

async function extractPageItems(page, siOffset, getAn, mediaState, linkState, opts) {
  const items = [];
  const blocks = (page.blocks || []).slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));

  for (const b of blocks) {
    if (b.watermark || b._cleanBg) continue;
    const bs = b.s || 1;

    if (b.inserted) {
      if (b.inserted.type === 'text') {
        const paras = insertedToDocxParas(b.inserted, bs, b.box, b.ocrBgHex, linkState);
        if (paras.some((pr) => pr.runs.some((r) => r.text.trim()))) {
          items.push({
            y: b.y,
            item: { kind: 'textbox', box: { x: Math.max(0, b.x), y: Math.max(0, b.y), w: b.bw * bs + 6, h: b.bh * bs + 4 }, paras },
          });
        }
      } else if (b.inserted.type === 'image') {
        const rId = registerDataUrlImage(imgSrc(b.inserted), mediaState);
        if (rId) {
          items.push({ y: b.y, item: { kind: 'image', img: { x: Math.max(0, b.x), y: Math.max(0, b.y), w: b.bw * bs, h: b.bh * bs, rId } } });
        }
      }
      continue;
    }

    const si = siOffset(b);
    const anS = si !== null && si !== undefined ? await getAn(si) : null;
    const effAn = anS || { seg: { glyphs: [] }, links: [] };
    const { shdHex: blkShd, border: blkBorder } = boxStyleForDocx(b.box, b.ocrBgHex);
    const gridPart = b._imageTable ? null : (b.parts || []).find((p) => (p.edit && p.edit.tableSpec) || p.addedTable);
    const cellImages = new Map();

    const pushImageOrCell = (rect, dataUrl) => {
      const rId = registerDataUrlImage(dataUrl, mediaState);
      if (!rId) return;
      const cellKey = gridPart ? findCellSlotForRect(gridPart, b, rect) : null;
      if (cellKey) {
        if (!cellImages.has(cellKey)) cellImages.set(cellKey, []);
        cellImages.get(cellKey).push({ w: rect.w, h: rect.h, rId, align: 'center' });
      } else {
        items.push({ y: rect.y, item: { kind: 'image', img: { x: Math.max(0, rect.x), y: Math.max(0, rect.y), w: rect.w, h: rect.h, rId } } });
      }
    };

    const blkBoxes = [];
    for (const p of b.parts || []) {
      const s = bs * (p.sc || 1);
      if (p === gridPart || (gridPart && p.cell)) continue;
      if (p.decor) continue;
      if (p.obj === 'bg') continue;
      if (p.obj === 'deco') {
        if (p.src && ((p.keep && p.keep.length) || (p.diagram && p.keepG && p.keepG.length) || p.imageTableBg)) {
          const rw = (p.dw || p.src.w) * s, rh = (p.dh || p.src.h) * s;
          const fullSheet = rw > page.w * 0.85 && rh > page.h * 0.85;
          const overlapsText = !(p.diagram || p.imageTableBg) && (b.parts || []).some((tp) => tp !== p && tp.src && (tp.obj === 'text' || !tp.obj)
            && tp.src.x < p.src.x + p.src.w - 2 && tp.src.x + tp.src.w > p.src.x + 2
            && tp.src.y < p.src.y + p.src.h - 2 && tp.src.y + tp.src.h > p.src.y + 2);
          if (!fullSheet && !overlapsText && rw >= 6 && rh >= 6) {
            const rect = { x: b.x + (p.dx || 0) * bs, y: b.y + (p.dy || 0) * bs, w: rw, h: rh };
            const imgUrl = typeof opts.extractPartImage === 'function'
              ? await opts.extractPartImage(page, b, p, rect)
              : (p.imageTableBg ? buildFallbackTableBackdropPng(effAn, p, rw, rh) : null);
            if (imgUrl) pushImageOrCell(rect, imgUrl);
          }
        }
        continue;
      }

      if (p.kind === 'insimg' && p.img) {
        if (p.inline && !p.imageTableBg) continue; // OCR background cover patches are not exported to Word; _imageTable backdrops ARE exported
        const x = b.x + (p.dx || 0) * bs, y = b.y + (p.dy || 0) * bs;
        const w = (p.dw || p.img.iw) * s, h = (p.dh || p.img.ih) * s;
        pushImageOrCell({ x, y, w, h }, imgSrc(p.img));
        continue;
      }

      if (p.kind === 'instext' && p.inserted) {
        const paras = insertedToDocxParas(p.inserted, s, b.box, b.ocrBgHex, linkState);
        const x = b.x + (p.dx || 0) * bs, y = b.y + (p.dy || 0) * bs;
        const firstP = paras[0] || {};
        const styleSig = `${firstP.shdHex || ''}|${firstP.border ? firstP.border.colorHex : ''}`;
        blkBoxes.push({ badge: false, cell: false, styleSig, centered: paras.every((pr) => pr.align === 'center'), box: { x: Math.max(0, x), y: Math.max(0, y), w: (p.dw || 80) * s + 6, h: (p.dh || 20) * s + 4 }, paras });
        continue;
      }

      if (p.kind === 'image' || p.obj === 'photo') {
        if (typeof opts.extractPartImage === 'function') {
          const rect = { x: b.x + (p.dx || 0) * bs, y: b.y + (p.dy || 0) * bs, w: (p.dw || p.src.w) * s, h: (p.dh || p.src.h) * s };
          pushImageOrCell(rect, await opts.extractPartImage(page, b, p, rect));
        }
        continue;
      }

      if (p.kind === 'graphic') {
        if (typeof opts.extractPartImage === 'function' && p.src) {
          const rw = (p.dw || p.src.w) * s, rh = (p.dh || p.src.h) * s;
          if (rw >= 4 && rh >= 4 && Math.max(rw / rh, rh / rw) <= 120) {
            const rect = { x: b.x + (p.dx || 0) * bs, y: b.y + (p.dy || 0) * bs, w: rw, h: rh };
            pushImageOrCell(rect, await opts.extractPartImage(page, b, p, rect));
          }
        }
        continue;
      }
      if (p.editable === false || !p.src || (!anS && !p.addedText)) continue;

      if (p.kind === 'box' && typeof opts.extractPartImage === 'function' && anS && anS.atoms && anS.atoms.gfx) {
        const imgAtoms = anS.atoms.gfx.filter((g) => g.kind === 'image' && g.area > 300
          && g.b.x1 >= p.src.x - 1 && g.b.x0 <= p.src.x + p.src.w + 1
          && g.b.y1 >= p.src.y - 1 && g.b.y0 <= p.src.y + p.src.h + 1);
        for (const ga of imgAtoms) {
          const px0 = b.x + (p.dx || 0) * bs, py0 = b.y + (p.dy || 0) * bs;
          const rect = { x: px0 + (ga.b.x0 - p.src.x) * s, y: py0 + (ga.b.y0 - p.src.y) * s, w: (ga.b.x1 - ga.b.x0) * s, h: (ga.b.y1 - ga.b.y0) * s };
          const cw = Math.max(1, ga.b.x1 - ga.b.x0), ch = Math.max(1, ga.b.y1 - ga.b.y0);
          const cropPart = { ...p, src: { x: ga.b.x0, y: ga.b.y0, w: cw, h: ch }, dw: cw, dh: ch, edit: undefined, nine: undefined };
          pushImageOrCell(rect, await opts.extractPartImage(page, b, cropPart, rect));
        }
      }

      const models = openAllModels(effAn, p);
      if (!models.length) continue;

      const gridModels = b._imageTable ? [] : models.filter((m) => m.cell && m.cell.gridRow != null);
      if (gridModels.length >= 2) {
        items.push(buildRawGridTableItem(b, p, gridModels, effAn, (m, a, sc) => modelToDocxParas(m, a, sc, linkState)));
      }

      const textModels = models.filter((m) => !(gridModels.length >= 2 && m.cell && m.cell.gridRow != null));
      for (const m of textModels) {
        const hasAny = (m.paras || []).some((pr) => (pr.text || '').trim().length > 0);
        if (!hasAny) continue;
        const vecBox = detectModelVecBox(effAn, p, m);
        const effShd = blkShd || (vecBox && vecBox.shdHex) || null;
        const effBorder = blkBorder || (vecBox && vecBox.border) || null;
        const darkBg = !!(effShd && isDarkHex(effShd));
        const paras = modelToDocxParas(m, effAn, s, linkState).map((pr) => ({
          ...pr,
          ...(effShd && !pr.shdHex ? { shdHex: effShd } : {}),
          ...(effBorder && !pr.border ? { border: effBorder } : {}),
          runs: darkBg
            ? pr.runs.map((r) => (r.colorHex === '000000' ? { ...r, colorHex: 'FFFFFF' } : r))
            : pr.runs,
        }));
        const styleSig = `${effShd || ''}|${effBorder ? effBorder.colorHex : ''}`;
        const box = modelBoxOnPage(b, p, m);
        blkBoxes.push({ badge: !!m.badge, cell: !!m.cell, styleSig, centered: paras.every((pr) => pr.align === 'center'), box, paras });
      }
    }

    if (gridPart) {
      const tblItem = buildEditedTableItem(b, gridPart, anS, (m, a, sc) => modelToDocxParas(m, a, sc, linkState), cellImages);
      if (tblItem) items.push(tblItem);
    }

    blkBoxes.sort((a, c) => (a.box.y - c.box.y) || (a.box.x - c.box.x));
    const mergedBlk = [];
    for (const cur of blkBoxes) {
      const prev = mergedBlk[mergedBlk.length - 1];
      const canMergeInBlk = prev && !prev.badge && !cur.badge && !prev.cell && !cur.cell
        && prev.styleSig === cur.styleSig
        && cur.box.y >= prev.box.y + prev.box.h - 6
        && ((cur.centered && prev.centered) || Math.abs(cur.box.x - prev.box.x) <= 12);
      if (canMergeInBlk) {
        const gap = Math.max(2, cur.box.y - (prev.box.y + prev.box.h));
        if (prev.paras.length) prev.paras[prev.paras.length - 1].spaceAfterPt = Math.max(prev.paras[prev.paras.length - 1].spaceAfterPt || 0, gap);
        prev.paras.push(...cur.paras);
        const x0 = Math.min(prev.box.x, cur.box.x), y0 = Math.min(prev.box.y, cur.box.y);
        const x1 = Math.max(prev.box.x + prev.box.w, cur.box.x + cur.box.w);
        const y1 = Math.max(prev.box.y + prev.box.h, cur.box.y + cur.box.h);
        prev.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, scale: prev.box.scale };
        prev.centered = prev.centered && cur.centered;
      } else {
        mergedBlk.push(cur);
      }
    }
    for (const g of mergedBlk) {
      items.push({ y: g.box.y, item: { kind: 'textbox', box: g.box, paras: g.paras } });
    }
  }

  return items.sort((a, b) => a.y - b.y).map((entry) => entry.item);
}

export async function buildDocx(session, opts = {}) {
  await loadStd14().catch(() => null);

  let pdfDoc = null;
  let fc = null;
  const anCache = new Map();
  const getAn = async (si) => {
    if (si === null || si === undefined) return null;
    if (anCache.has(si)) return anCache.get(si);
    if (typeof session.analysis === 'function') {
      try {
        const a = session.analysis(si);
        if (a) { anCache.set(si, a); return a; }
      } catch { /* fallback to loading srcBytes */ }
    }
    if (!pdfDoc && session.srcBytes) {
      pdfDoc = await PDFDocument.load(session.srcBytes, { updateMetadata: false, throwOnInvalidObject: false });
      fc = new FontCache(pdfDoc.context);
    }
    if (pdfDoc) {
      const a = analyzePage(pdfDoc, si, fc);
      anCache.set(si, a);
      return a;
    }
    return null;
  };

  const mediaState = { list: [], hasPng: false, hasJpg: false };
  const linkState = { list: [], byUrl: new Map() };
  const pages = session.pages || [];
  let nextShapeId = 1;
  const bodyChunks = [];
  let lastMargins = { top: 36, right: 36, bottom: 36, left: 36 };

  for (let pi = 0; pi < pages.length; pi++) {
    const page = pages[pi];
    if (typeof session.ensurePage === 'function') session.ensurePage(page);
    const items = await extractPageItems(page, (b) => srcIndexOf(page, b), getAn, mediaState, linkState, opts);
    const margins = computePageMargins(items, page.w, page.h);
    fitPageItemsToBudget(items, page.w, page.h, margins);
    lastMargins = margins;
    bodyChunks.push(renderFlowItems(items, page.w, () => nextShapeId++, margins));

    if (pi < pages.length - 1) {
      bodyChunks.push(`<w:p><w:pPr>${sectionPrXml(page.w, page.h, margins)}</w:pPr></w:p>`);
    }
  }

  const lastPage = pages[pages.length - 1] || { w: 595, h: 842 };
  bodyChunks.push(sectionPrXml(lastPage.w, lastPage.h, lastMargins));

  const zipFiles = [
    { name: '[Content_Types].xml', data: contentTypesXml(mediaState) },
    { name: '_rels/.rels', data: rootRelsXml() },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml(mediaState.list, linkState.list) },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/document.xml', data: documentXml(bodyChunks.join('')) },
  ];
  for (const m of mediaState.list) {
    zipFiles.push({ name: `word/media/${m.fileName}`, data: m.bytes });
  }

  return makeZipBytes(zipFiles);
}
