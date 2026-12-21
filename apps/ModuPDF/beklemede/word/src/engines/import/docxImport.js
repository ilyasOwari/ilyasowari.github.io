// Offline Word (.docx) importer: converts paragraphs, headings, styles, images,
// tables (borderless layout columns + bordered grids), and <w:cols> multi-column
// sections into modular blocks on standard vertical A4 pages (1:1 page breaks).
import { newId } from '../../model/blockOps.js';
import { putImage } from '../../core/imageStore.js';
import { snapshotPage } from '../../core/history.js';
import { layoutInserted, insFrame } from '../text/insertedLayout.js';
import { buildTableStyleProps } from '../../core/tableStyle.js';
const QUICK_GRAY_CUSTOM = { koyu: [203, 213, 225], ilk: [241, 245, 249], ikinci: [255, 255, 255] };
import { A4_W, A4_H } from './imageImport.js';
import { unzipDocx, parseXml, findChild, findChildren, findAll } from './docxZip.js';
import { parseRels, extractDrawingMedia, parseTblGridWidths, readCellMeta } from './docxMedia.js';

export function isDocxFile(file) {
  if (!file) return false;
  if (/\.docx$/i.test(file.name || '')) return true;
  return file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
}

const hexToRgb = (hx) => {
  if (!hx || !/^[0-9a-f]{6}$/i.test(hx)) return null;
  const n = parseInt(hx, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function parseRunProps(rPr) {
  if (!rPr) return {};
  const out = {};
  const bEl = findChild(rPr, 'b');
  if (bEl && bEl.attrs.val !== '0' && bEl.attrs.val !== 'false') out.b = 1;
  const iEl = findChild(rPr, 'i');
  if (iEl && iEl.attrs.val !== '0' && iEl.attrs.val !== 'false') out.i = 1;
  const uEl = findChild(rPr, 'u');
  if (uEl && uEl.attrs.val !== 'none') out.u = 1;
  const szEl = findChild(rPr, 'sz');
  if (szEl && Number(szEl.attrs.val) > 0) out.z = Math.round((Number(szEl.attrs.val) / 2) * 10) / 10;
  const colEl = findChild(rPr, 'color');
  if (colEl && colEl.attrs.val && colEl.attrs.val !== 'auto' && /^[0-9a-f]{6}$/i.test(colEl.attrs.val)) {
    out.c = '#' + colEl.attrs.val.toLowerCase();
  }
  return out;
}

function parseStyles(stylesXml) {
  const map = new Map();
  if (!stylesXml) return map;
  const root = parseXml(stylesXml);
  const stylesEl = findChild(root, 'styles');
  if (!stylesEl) return map;
  const defRPr = findChild(findChild(findChild(stylesEl, 'docDefaults'), 'rPrDefault'), 'rPr');
  if (defRPr) map.set('__default__', parseRunProps(defRPr));
  for (const st of findChildren(stylesEl, 'style')) {
    const id = st.attrs.styleId;
    if (!id) continue;
    const pPr = findChild(st, 'pPr');
    const rPr = parseRunProps(findChild(st, 'rPr'));
    const jc = findChild(pPr, 'jc')?.attrs?.val;
    const sp = findChild(pPr, 'spacing');
    const spaceAfter = sp && Number(sp.attrs.after) > 0 ? Math.min(24, Number(sp.attrs.after) / 20) : 0;
    const align = jc === 'center' ? 'center' : (jc === 'right' ? 'right' : null);
    map.set(id, { ...rPr, align, spaceAfter });
  }
  if (!map.has('Heading1')) map.set('Heading1', { z: 18, b: 1, spaceAfter: 6 });
  if (!map.has('Heading2')) map.set('Heading2', { z: 14, b: 1, spaceAfter: 5 });
  if (!map.has('Title')) map.set('Title', { z: 22, b: 1, align: 'center', spaceAfter: 8 });
  return map;
}

function unwrapChildren(nodes, out = []) {
  for (const ch of nodes || []) {
    if (!ch) continue;
    if (ch.local === 'AlternateContent') {
      const pick = findChild(ch, 'Choice') || findChild(ch, 'Fallback');
      if (pick) unwrapChildren(pick.children, out);
    } else if (ch.local === 'sdt') {
      const sc = findChild(ch, 'sdtContent');
      if (sc) unwrapChildren(sc.children, out);
    } else if (ch.local === 'ins' || ch.local === 'smartTag') {
      unwrapChildren(ch.children, out);
    } else {
      out.push(ch);
    }
  }
  return out;
}

function mergeDocxRels(zip) {
  const media = parseRels(zip.readText('word/_rels/document.xml.rels'), zip, 'word');
  for (const [k, v] of zip.files.entries()) {
    if (/^word\/_rels\/(?:header|footer)\d*\.xml\.rels$/i.test(k)) {
      parseRels(new TextDecoder('utf-8').decode(v), zip, 'word', media);
    }
  }
  return media;
}

function readSectProps(sectPr) {
  if (!sectPr) return { numCols: 1, colGap: 20, marginL: 46, marginR: 46, marginT: 44, marginB: 44, continuous: false, landscape: false };
  const colsEl = findChild(sectPr, 'cols');
  const numCols = Math.max(1, Math.min(4, Number(colsEl?.attrs?.num) || 1));
  const colGap = colsEl && Number(colsEl.attrs.space) > 0 ? Math.max(8, Math.min(48, Number(colsEl.attrs.space) / 20)) : 20;
  const mar = findChild(sectPr, 'pgMar');
  const clampM = (v, def) => (Number(v) > 0 ? Math.max(18, Math.min(96, Number(v) / 20)) : def);
  const typeVal = findChild(sectPr, 'type')?.attrs?.val;
  const pgSz = findChild(sectPr, 'pgSz');
  const szW = Number(pgSz?.attrs?.w) || 0, szH = Number(pgSz?.attrs?.h) || 0;
  const landscape = pgSz?.attrs?.orient === 'landscape' || (szW > szH && szH > 0);
  return {
    numCols,
    colGap,
    marginL: clampM(mar?.attrs?.left, 46),
    marginR: clampM(mar?.attrs?.right, 46),
    marginT: clampM(mar?.attrs?.top, 44),
    marginB: clampM(mar?.attrs?.bottom, 44),
    continuous: typeVal === 'continuous',
    landscape,
  };
}

function extractParaContent(pNode, styles, mediaMap) {
  const pPr = findChild(pNode, 'pPr');
  const pStyleId = findChild(pPr, 'pStyle')?.attrs?.val;
  const defSt = styles.get('__default__') || {};
  const pSt = (pStyleId && styles.get(pStyleId)) || {};
  const jc = findChild(pPr, 'jc')?.attrs?.val;
  const align = jc === 'center' ? 'center' : (jc === 'right' ? 'right' : (pSt.align || 'left'));
  const hasNumPr = !!findChild(pPr, 'numPr');
  const sp = findChild(pPr, 'spacing');
  const spaceAfter = sp && Number(sp.attrs.after) >= 0 ? Math.min(24, Number(sp.attrs.after) / 20) : (pSt.spaceAfter || 5);
  const pageBreakBefore = !!findChild(pPr, 'pageBreakBefore');

  const events = [];
  let text = '';
  const charSt = [];
  let hasLastRenderedBreak = false;

  const pushText = (str, stObj) => {
    for (const ch of Array.from(str)) {
      text += ch;
      charSt.push(stObj);
    }
  };
  if (hasNumPr) pushText('• ', { ...defSt, ...pSt });

  const walkRun = (rNode) => {
    const rPr = parseRunProps(findChild(rNode, 'rPr'));
    const mergedSt = { ...defSt, ...pSt, ...rPr };
    for (const ch of unwrapChildren(rNode.children)) {
      if (ch.local === 't') pushText(ch.text || '', mergedSt);
      else if (ch.local === 'tab') pushText('    ', mergedSt);
      else if (ch.local === 'br') {
        const bt = ch.attrs.type;
        if (bt === 'page' || bt === 'column') events.push({ kind: 'break', type: bt });
        else pushText('\n', mergedSt);
      } else if (ch.local === 'lastRenderedPageBreak') {
        hasLastRenderedBreak = true;
        events.push({ kind: 'break', type: 'page' });
      } else if (ch.local === 'drawing' || ch.local === 'pict' || ch.local === 'object' || ch.local === 'AlternateContent') {
        const { images, textBoxes } = extractDrawingMedia(ch, mediaMap, styles, extractParaContent);
        for (const inner of textBoxes) {
          if (inner.text) pushText((text ? '\n' : '') + inner.text, mergedSt);
          for (const ev of inner.events || []) if (ev.kind === 'image') events.push(ev);
        }
        for (const im of images) {
          events.push({
            kind: 'image', url: im.dataUrl, w: im.wPt, h: im.hPt,
            floating: im.floating, anchorX: im.anchorX, anchorY: im.anchorY,
          });
        }
      }
    }
  };

  for (const ch of unwrapChildren(pNode.children)) {
    if (ch.local === 'r') walkRun(ch);
    else if (ch.local === 'hyperlink') {
      for (const hr of findChildren(ch, 'r')) walkRun(hr);
    } else if (ch.local === 'lastRenderedPageBreak') {
      hasLastRenderedBreak = true;
      events.push({ kind: 'break', type: 'page' });
    }
  }

  return { text, charSt, align, spaceAfter, pageBreakBefore, events, hasLastRenderedBreak, defSize: pSt.z || defSt.z || 11, pSt };
}

function buildStyledParas(text, charSt, align) {
  const lines = [];
  const rawLines = text.split('\n');
  let off = 0;
  for (const ln of rawLines) {
    const arr = Array.from(ln);
    const st = [];
    for (let i = 0; i < arr.length; i++) {
      const s = { ...(charSt[off + i] || {}) };
      delete s.align; delete s.spaceAfter;
      if (!Object.keys(s).length) continue;
      const sig = JSON.stringify(s);
      const prev = st[st.length - 1];
      if (prev && prev._sig === sig && prev.b === i) prev.b = i + 1;
      else st.push({ a: i, b: i + 1, s, _sig: sig });
    }
    lines.push({
      text: ln,
      ...(align && align !== 'left' ? { align } : {}),
      ...(st.length ? { st: st.map(({ a, b, s }) => ({ a, b, s })) } : {}),
    });
    off += arr.length + 1;
  }
  return lines;
}

async function buildTextBlock(paraInfo, x, y, maxW) {
  const trimmed = paraInfo.text.replace(/\s+$/, '');
  if (!trimmed) return null;
  const paras = buildStyledParas(trimmed, paraInfo.charSt, paraInfo.align);
  const firstSt = paraInfo.charSt.find(Boolean) || {};
  const sz = firstSt.z || paraInfo.defSize || 11;
  const ins = {
    type: 'text',
    paras,
    size: sz,
    font: firstSt.b ? 'Carlito-Bold.ttf' : 'Carlito-Regular.ttf',
    color: firstSt.c ? hexToRgb(firstSt.c) : [29, 36, 51],
    align: paraInfo.align || 'left',
    maxW: Math.max(40, maxW),
    box: null,
  };
  const L = await layoutInserted(ins);
  const F = insFrame(ins, L);
  return {
    id: newId('b'),
    kind: 'inserted',
    x,
    y,
    s: 1,
    bw: F.bw,
    bh: F.bh,
    parts: [],
    free: true,
    inserted: ins,
  };
}

function tableHasVisibleBorders(tblNode) {
  const bEl = findChild(findChild(tblNode, 'tblPr'), 'tblBorders');
  if (!bEl) return true;
  const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
  const vals = sides.map((s) => findChild(bEl, s)?.attrs?.val).filter(Boolean);
  if (!vals.length) return true;
  return !vals.every((v) => v === 'none' || v === 'nil');
}

async function buildDocxTableBlock(tblNode, x0, y0, maxW, styles, mediaMap) {
  const trs = unwrapChildren(tblNode.children).filter((n) => n.local === 'tr');
  if (!trs.length) return null;
  const rowsData = trs.map((tr) => unwrapChildren(tr.children).filter((n) => n.local === 'tc').map((tc) => {
    const ps = unwrapChildren(tc.children).filter((n) => n.local === 'p').map((p) => extractParaContent(p, styles, mediaMap));
    const txt = ps.map((p) => p.text.trim()).filter(Boolean).join('\n');
    const st0 = ps.flatMap((p) => p.charSt).find(Boolean) || {};
    const imgs = ps.flatMap((p) => p.events.filter((e) => e.kind === 'image'));
    const meta = readCellMeta(tc);
    return { txt, st0, align: ps[0]?.align || 'left', imgs, ...meta };
  }));
  const nRows = rowsData.length;
  const nCols = Math.max(1, ...rowsData.map((r) => r.reduce((s, c) => s + (c.gridSpan || 1), 0)));
  const colWidths = parseTblGridWidths(tblNode, nCols, maxW);
  const xs = [x0];
  for (let c = 0; c < nCols; c++) xs.push(xs[xs.length - 1] + colWidths[c]);
  const padX = 5, padY = 4;
  const cellLayouts = [];
  const rowHeights = new Array(nRows).fill(22);

  for (let r = 0; r < nRows; r++) {
    let col = 0;
    for (const cell of rowsData[r]) {
      if (col >= nCols) break;
      const span = Math.min(cell.gridSpan || 1, nCols - col);
      const cellW = colWidths.slice(col, col + span).reduce((a, b) => a + b, 0);
      const availW = Math.max(20, cellW - 2 * padX);
      let usedH = 0;
      let ins = null, F = null;
      if (cell.vMerge !== 'continue') {
        if (cell.txt) {
          const sz = cell.st0.z || 10;
          ins = {
            type: 'text',
            paras: cell.txt.split('\n').map((t) => ({ text: t })),
            size: sz,
            font: (r === 0 || cell.st0.b) ? 'Carlito-Bold.ttf' : 'Carlito-Regular.ttf',
            color: cell.st0.c ? hexToRgb(cell.st0.c) : [29, 36, 51],
            align: cell.align,
            maxW: availW,
            box: null,
          };
          const L = await layoutInserted(ins);
          F = insFrame(ins, L);
          usedH += F.bh;
        }
        const imgLayouts = [];
        for (const im of cell.imgs || []) {
          const k = Math.min(1, availW / Math.max(1, im.w), 160 / Math.max(1, im.h));
          const dw = Math.round(im.w * k * 10) / 10;
          const dh = Math.round(im.h * k * 10) / 10;
          imgLayouts.push({ url: im.url, dw, dh, offY: usedH + (usedH > 0 ? 3 : 0) });
          usedH += dh + (usedH > 0 ? 3 : 0);
        }
        rowHeights[r] = Math.max(rowHeights[r], usedH + padY * 2);
        cellLayouts.push({ r, c: col, cellDx: xs[col] - x0, ins, F, imgLayouts });
      }
      col += span;
    }
  }
  const ys = [y0];
  for (let r = 0; r < nRows; r++) ys.push(ys[ys.length - 1] + rowHeights[r]);
  const totalW = xs[xs.length - 1] - x0, totalH = ys[ys.length - 1] - y0;
  const hdrFill = rowsData[0]?.find((c) => c.fillHex)?.fillHex;
  const styleProps = buildTableStyleProps('ust', 'ozel', {
    headerBg: hdrFill ? hexToRgb(hdrFill.slice(1)) : null,
    bodyBg: [255, 255, 255], altRowBg: null, borderColor: [203, 213, 225],
    borderWidth: 0.75, innerH: true, innerV: true, outerBorder: true, radius: 0, borderStyle: 'solid',
  }, QUICK_GRAY_CUSTOM);

  const parts = [{
    id: newId('p'), kind: 'obj', obj: 'deco', addedTable: true,
    src: { x: x0, y: y0, w: totalW, h: totalH }, full: { x: x0, y: y0, w: totalW, h: totalH },
    keep: [], keepG: [], editable: false,
    edit: { removeGlyphs: [], runs: [], delta: 0, deltaX: 0, tableSpec: { xs, ys, gridMoved: true, ...styleProps } },
    dw: totalW, dh: totalH, dx: 0, dy: 0, sc: 1,
  }];
  for (const cl of cellLayouts) {
    const rowTop = ys[cl.r] - y0;
    if (cl.ins && cl.F) {
      parts.push({
        id: newId('p'), kind: 'instext', src: null, editable: false, inserted: cl.ins,
        dx: cl.cellDx + padX, dy: rowTop + padY, dw: cl.F.bw, dh: cl.F.bh, sc: 1,
      });
    }
    for (const im of cl.imgLayouts || []) {
      parts.push({
        id: newId('p'), kind: 'insimg', src: null, editable: false,
        inserted: { type: 'image', imgId: putImage(im.url) },
        dx: cl.cellDx + padX, dy: rowTop + padY + im.offY, dw: im.dw, dh: im.dh, sc: 1,
      });
    }
  }
  return { id: newId('b'), kind: 'group', x: x0, y: y0, s: 1, bw: totalW, bh: totalH, parts, free: true };
}

function paginateOverflowBlocks(blocks, marginT, marginB, pageH = A4_H) {
  if (!blocks.length) return [];
  const limit = pageH - marginB;
  const maxBot = Math.max(...blocks.map((b) => b.y + b.bh));
  if (maxBot <= limit) return [];
  // Split blocks whose bottom exceeds page limit cleanly onto a continuation page instead of overlapping
  const sorted = [...blocks].sort((a, b) => a.y - b.y || a.x - b.x);
  const keep = [];
  const overflow = [];
  for (const b of sorted) {
    if (keep.length > 0 && b.y + b.bh > limit) overflow.push(b);
    else keep.push(b);
  }
  if (!overflow.length) return [];
  blocks.length = 0;
  blocks.push(...keep);
  const minY = Math.min(...overflow.map((b) => b.y));
  const shift = minY - marginT;
  for (const b of overflow) b.y -= shift;
  return overflow;
}

export async function importDocxBytesAsPages(bytes, opts = {}) {
  const basePortW = opts && opts.pageW > 40 ? Math.min(opts.pageW, opts.pageH > 40 ? opts.pageH : A4_H) : A4_W;
  const basePortH = opts && opts.pageH > 40 ? Math.max(opts.pageW > 40 ? opts.pageW : A4_W, opts.pageH) : A4_H;
  const zip = await unzipDocx(bytes);
  const docXml = zip.readText('word/document.xml');
  if (!docXml) throw new Error('word/document.xml missing');
  const styles = parseStyles(zip.readText('word/styles.xml'));
  const mediaMap = mergeDocxRels(zip);
  const root = parseXml(docXml);
  const body = findChild(findChild(root, 'document'), 'body');
  if (!body) throw new Error('word:body missing');

  // Unwrap Content Controls (<w:sdt>) & <mc:AlternateContent> so all paragraphs/tables are preserved
  const flattenBodyNodes = (nodes, out = []) => {
    for (const ch of nodes || []) {
      if (!ch || ch.local === 'sectPr') continue;
      if (ch.local === 'sdt') {
        const sc = findChild(ch, 'sdtContent');
        if (sc) flattenBodyNodes(sc.children, out);
      } else if (ch.local === 'AlternateContent') {
        const choice = findChild(ch, 'Choice') || findChild(ch, 'Fallback');
        if (choice) flattenBodyNodes(choice.children, out);
      } else {
        out.push(ch);
      }
    }
    return out;
  };
  const bodySect = readSectProps(findChild(body, 'sectPr'));
  const sections = [];
  let curItems = [];
  for (const ch of flattenBodyNodes(body.children)) {
    curItems.push(ch);
    const pSect = ch.local === 'p' ? findChild(findChild(ch, 'pPr'), 'sectPr') : null;
    if (pSect) {
      sections.push({ items: curItems, props: readSectProps(pSect) });
      curItems = [];
    }
  }
  if (curItems.length || !sections.length) sections.push({ items: curItems, props: bodySect });

  const hasRenderedBreaks = docXml.includes('lastRenderedPageBreak');
  const pages = [];
  let curBlocks = [];
  let curProps = sections[0].props;
  let colIdx = 0;
  let curY = curProps.marginT;
  const pageDimsOf = (pr) => (pr && pr.landscape ? { w: basePortH, h: basePortW } : { w: basePortW, h: basePortH });

  const flushPage = (nextProps = curProps) => {
    const dim = pageDimsOf(curProps);
    let pending = curBlocks;
    while (pending.length || !pages.length) {
      const overflow = paginateOverflowBlocks(pending, curProps.marginT, curProps.marginB, dim.h);
      const pg = {
        id: newId('pg'), srcIndex: null, w: dim.w, h: dim.h,
        blocks: pending, deleted: [], erase: [], whiteBg: false, version: 1,
      };
      pg.initial = snapshotPage(pg);
      pages.push(pg);
      pending = overflow;
      if (!pending.length) break;
    }
    curBlocks = [];
    curProps = nextProps;
    colIdx = 0;
    curY = curProps.marginT;
  };

  const colGeom = () => {
    const dim = pageDimsOf(curProps);
    const usableW = Math.max(120, dim.w - curProps.marginL - curProps.marginR);
    const colW = (usableW - (curProps.numCols - 1) * curProps.colGap) / curProps.numCols;
    const colX = curProps.marginL + colIdx * (colW + curProps.colGap);
    return { colX, colW };
  };

  const advanceBreak = (type) => {
    if (type === 'column' && colIdx + 1 < curProps.numCols) {
      colIdx++;
      curY = curProps.marginT;
    } else {
      flushPage(curProps);
    }
  };

  const placeBlock = (blk, spaceAfter = 5) => {
    if (!blk) return;
    const dim = pageDimsOf(curProps);
    const limit = dim.h - curProps.marginB;
    if (!hasRenderedBreaks && curBlocks.length > 0 && curY + blk.bh > limit) {
      advanceBreak('column');
    }
    const { colX } = colGeom();
    blk.x = colX;
    blk.y = curY;
    curBlocks.push(blk);
    curY += blk.bh + spaceAfter;
  };

  for (let si = 0; si < sections.length; si++) {
    const sec = sections[si];
    if (si > 0) {
      if (!sec.props.continuous || sec.props.numCols !== curProps.numCols || sec.props.landscape !== curProps.landscape) flushPage(sec.props);
      else curProps = sec.props;
    }
    const curDim = pageDimsOf(curProps);
    for (const node of sec.items) {
      if (node.local === 'p') {
        const pInfo = extractParaContent(node, styles, mediaMap);
        if (pInfo.pageBreakBefore && curBlocks.length) flushPage(curProps);
        for (const ev of pInfo.events) {
          if (ev.kind === 'break') {
            if (curBlocks.length || ev.type === 'column') advanceBreak(ev.type);
          } else if (ev.kind === 'image') {
            const { colX, colW } = colGeom();
            const k = Math.min(1, colW / Math.max(1, ev.w), (curDim.h - curProps.marginT - curProps.marginB) / Math.max(1, ev.h));
            const bw = Math.round(ev.w * k * 10) / 10, bh = Math.round(ev.h * k * 10) / 10;
            const imgBlk = {
              id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw, bh,
              parts: [], free: true, inserted: { type: 'image', imgId: putImage(ev.url) },
            };
            if (ev.floating && ev.anchorX != null) {
              const ax = Math.max(curProps.marginL, Math.min(curDim.w - curProps.marginR - bw, ev.anchorX));
              imgBlk.x = ax;
              imgBlk.y = ev.anchorY != null ? Math.max(curProps.marginT, Math.min(curDim.h - curProps.marginB - bh, ev.anchorY)) : curY;
              curBlocks.push(imgBlk);
              if (ax < colX + colW * 0.45 && imgBlk.y <= curY + 8) curY = Math.max(curY, imgBlk.y + bh + 6);
            } else {
              placeBlock(imgBlk, 6);
            }
          }
        }
        const { colW } = colGeom();
        const tb = await buildTextBlock(pInfo, 0, curY, colW);
        if (tb) placeBlock(tb, pInfo.spaceAfter);
      } else if (node.local === 'tbl') {
        const { colX, colW } = colGeom();
        if (!tableHasVisibleBorders(node)) {
          // Borderless layout table -> import each column's text & images side-by-side
          const trs = unwrapChildren(node.children).filter((n) => n.local === 'tr');
          for (const tr of trs) {
            if (!hasRenderedBreaks && curBlocks.length > 0 && curY + 28 > curDim.h - curProps.marginB) {
              advanceBreak('column');
            }
            const tcs = unwrapChildren(tr.children).filter((n) => n.local === 'tc');
            const colWidths = parseTblGridWidths(node, tcs.length, Math.max(40, colW - Math.max(0, tcs.length - 1) * 10));
            let rowMaxH = 0;
            const rowStartY = curY;
            let cx = colX;
            for (let ci = 0; ci < tcs.length; ci++) {
              let cy = rowStartY;
              const subW = colWidths[ci] || 40;
              for (const p of unwrapChildren(tcs[ci].children).filter((n) => n.local === 'p')) {
                const pInfo = extractParaContent(p, styles, mediaMap);
                for (const ev of pInfo.events) {
                  if (ev.kind !== 'image') continue;
                  const k = Math.min(1, subW / Math.max(1, ev.w), (curDim.h - curProps.marginT - curProps.marginB) / Math.max(1, ev.h));
                  const bw = Math.round(ev.w * k * 10) / 10, bh = Math.round(ev.h * k * 10) / 10;
                  curBlocks.push({
                    id: newId('b'), kind: 'inserted', x: cx, y: cy, s: 1, bw, bh,
                    parts: [], free: true, inserted: { type: 'image', imgId: putImage(ev.url) },
                  });
                  cy += bh + 4;
                }
                const tb = await buildTextBlock(pInfo, cx, cy, subW);
                if (tb) { curBlocks.push(tb); cy += tb.bh + 4; }
              }
              rowMaxH = Math.max(rowMaxH, cy - rowStartY);
              cx += subW + 10;
            }
            curY = rowStartY + Math.max(12, rowMaxH) + 4;
          }
        } else {
          const tblBlk = await buildDocxTableBlock(node, colX, curY, colW, styles, mediaMap);
          if (tblBlk) placeBlock(tblBlk, 8);
        }
      }
    }
  }
  if (curBlocks.length || !pages.length) flushPage(curProps);
  return pages;
}
