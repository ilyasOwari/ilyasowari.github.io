// Helpers for offline DOCX media resolution, floating anchors, and table grid/span metadata
import { parseXml, findChild, findChildren, findAll } from './docxZip.js';

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
};

function normalizeZipPath(rawTarget, baseDir = 'word') {
  let t = String(rawTarget || '').trim().replace(/\\/g, '/');
  try { t = decodeURIComponent(t); } catch (_) {}
  if (!t || /^(https?:|data:|mailto:|file:)/i.test(t)) return null;
  const parts = (t.startsWith('/') ? t.slice(1) : `${baseDir ? baseDir + '/' : ''}${t}`).split('/');
  const out = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}

function lookupZipFile(zip, normPath) {
  if (!zip || !zip.files || !normPath) return null;
  if (zip.files.has(normPath)) return { key: normPath, bytes: zip.files.get(normPath) };
  const withWord = normPath.startsWith('word/') ? normPath : `word/${normPath}`;
  if (zip.files.has(withWord)) return { key: withWord, bytes: zip.files.get(withWord) };
  const low = normPath.toLowerCase();
  const lowWord = withWord.toLowerCase();
  for (const [k, v] of zip.files.entries()) {
    const kl = k.toLowerCase();
    if (kl === low || kl === lowWord) return { key: k, bytes: v };
  }
  return null;
}

export function bytesToDataUrl(bytes, mime) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  if (typeof btoa === 'function') return `data:${mime};base64,${btoa(bin)}`;
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

export function parseRels(relsXml, zip, baseDir = 'word', targetMap = new Map()) {
  if (!relsXml) return targetMap;
  const doc = parseXml(relsXml);
  for (const rel of findAll(doc, 'Relationship')) {
    const id = rel.attrs.Id;
    const norm = normalizeZipPath(rel.attrs.Target, baseDir);
    if (!id || !norm) continue;
    const hit = lookupZipFile(zip, norm);
    if (!hit) continue;
    const ext = (hit.key.split('.').pop() || '').toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) continue;
    targetMap.set(id, { dataUrl: bytesToDataUrl(hit.bytes, mime), bytes: hit.bytes, mime, ext, path: hit.key });
  }
  return targetMap;
}

function parseCssLenPt(val) {
  if (!val) return 0;
  const m = String(val).match(/([\d.]+)\s*(pt|px|in|cm|mm)?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const u = (m[2] || 'pt').toLowerCase();
  if (u === 'in') return n * 72;
  if (u === 'cm') return n * 28.3465;
  if (u === 'mm') return n * 2.83465;
  if (u === 'px') return n * 0.75;
  return n;
}

function readAnchorInfo(node) {
  const anchor = findChild(node, 'anchor') || findAll(node, 'anchor')[0];
  if (!anchor) return { floating: false, anchorX: null, anchorY: null };
  const posH = findChild(anchor, 'positionH');
  const posV = findChild(anchor, 'positionV');
  const offH = posH ? findChild(posH, 'posOffset') : null;
  const offV = posV ? findChild(posV, 'posOffset') : null;
  const alignH = posH ? findChild(posH, 'align')?.text : '';
  let anchorX = offH && /^-?\d+$/.test(offH.text.trim()) ? parseInt(offH.text.trim(), 10) / 12700 : null;
  if (anchorX == null && alignH) {
    if (alignH === 'right') anchorX = 360;
    else if (alignH === 'center') anchorX = 180;
    else if (alignH === 'left') anchorX = 48;
  }
  const anchorY = offV && /^-?\d+$/.test(offV.text.trim()) ? parseInt(offV.text.trim(), 10) / 12700 : null;
  return { floating: true, anchorX, anchorY };
}

function readImageExtent(imgScope, fallbackScope) {
  const xfrm = findChild(imgScope, 'spPr') ? findChild(findChild(imgScope, 'spPr'), 'xfrm') : findAll(imgScope, 'xfrm')[0];
  const ext = (xfrm && findChild(xfrm, 'ext')) || findAll(fallbackScope, 'extent')[0];
  let wPt = 180, hPt = 135;
  if (ext && ext.attrs.cx && ext.attrs.cy) {
    wPt = Math.max(20, parseInt(ext.attrs.cx, 10) / 12700);
    hPt = Math.max(20, parseInt(ext.attrs.cy, 10) / 12700);
  } else {
    const style = imgScope.attrs?.style || '';
    const wm = style.match(/width\s*:\s*([^;]+)/i);
    const hm = style.match(/height\s*:\s*([^;]+)/i);
    if (wm) wPt = Math.max(20, parseCssLenPt(wm[1]));
    if (hm) hPt = Math.max(20, parseCssLenPt(hm[1]));
  }
  return { wPt, hPt };
}

export function extractDrawingMedia(node, mediaMap, styles, extractParaFn) {
  let target = node;
  if (node.local === 'AlternateContent') {
    const choice = findChild(node, 'Choice');
    const fb = findChild(node, 'Fallback');
    if (choice && (findAll(choice, 'blip').length || findAll(choice, 'txbxContent').length)) target = choice;
    else if (fb) target = fb;
  }

  const anchor = readAnchorInfo(target);
  const images = [];
  const seenBlips = new Set();

  for (const pic of findAll(target, 'pic')) {
    const blip = findAll(pic, 'blip')[0];
    if (!blip) continue;
    seenBlips.add(blip);
    const rId = blip.attrs.embed || blip.attrs.link || blip.attrs.id;
    const media = rId && mediaMap.get(rId);
    if (!media) continue;
    const { wPt, hPt } = readImageExtent(pic, target);
    images.push({ kind: 'img', ...media, wPt, hPt, ...anchor });
  }

  for (const blip of findAll(target, 'blip')) {
    if (seenBlips.has(blip)) continue;
    const rId = blip.attrs.embed || blip.attrs.link || blip.attrs.id;
    const media = rId && mediaMap.get(rId);
    if (!media) continue;
    const { wPt, hPt } = readImageExtent(target, target);
    images.push({ kind: 'img', ...media, wPt, hPt, ...anchor });
  }

  for (const imgData of findAll(target, 'imagedata')) {
    const rId = imgData.attrs.id || imgData.attrs.relid || imgData.attrs.pict;
    const media = rId && mediaMap.get(rId);
    if (!media) continue;
    const parentShape = findAll(target, 'shape').find((s) => findAll(s, 'imagedata').includes(imgData)) || target;
    const { wPt, hPt } = readImageExtent(parentShape, target);
    images.push({ kind: 'img', ...media, wPt, hPt, ...anchor });
  }

  const textBoxes = [];
  if (extractParaFn) {
    for (const tb of findAll(target, 'txbxContent')) {
      for (const p of findChildren(tb, 'p')) {
        const info = extractParaFn(p, styles, mediaMap);
        if (info.text.trim() || info.events.length) textBoxes.push(info);
      }
    }
  }
  return { images, textBoxes };
}

export function parseTblGridWidths(tblNode, nCols, maxW) {
  if (nCols <= 0) return [];
  const grid = findChild(tblNode, 'tblGrid');
  const gridCols = grid ? findChildren(grid, 'gridCol') : [];
  let raw = gridCols.slice(0, nCols).map((g) => Math.max(20, (parseInt(g.attrs.w || '0', 10) || 0) / 20));
  if (raw.length !== nCols || raw.some((w) => !w || w <= 20)) {
    const firstRow = findChildren(tblNode, 'tr')[0];
    const tcs = firstRow ? findChildren(firstRow, 'tc') : [];
    const fromTcs = [];
    for (const tc of tcs) {
      const tcPr = findChild(tc, 'tcPr');
      const tcW = tcPr && findChild(tcPr, 'tcW');
      const span = Math.max(1, parseInt(findChild(tcPr, 'gridSpan')?.attrs.val || '1', 10) || 1);
      const val = parseInt(tcW?.attrs.w || '0', 10) || 0;
      const typ = tcW?.attrs.type || 'dxa';
      const wPt = typ === 'pct' ? (val / 5000) * maxW : (val / 20);
      for (let s = 0; s < span; s++) fromTcs.push(wPt > 10 ? wPt / span : maxW / nCols);
    }
    raw = fromTcs.length === nCols ? fromTcs : new Array(nCols).fill(maxW / nCols);
  }
  const sum = raw.reduce((a, b) => a + b, 0) || maxW;
  const minW = Math.max(24, maxW * 0.06);
  let scaled = raw.map((w) => Math.max(minW, (w / sum) * maxW));
  const scaledSum = scaled.reduce((a, b) => a + b, 0);
  if (scaledSum > maxW + 0.5) scaled = scaled.map((w) => (w / scaledSum) * maxW);
  return scaled;
}

export function readCellMeta(tcNode) {
  const tcPr = findChild(tcNode, 'tcPr');
  const gridSpan = Math.max(1, parseInt(findChild(tcPr, 'gridSpan')?.attrs.val || '1', 10) || 1);
  const vmNode = tcPr ? findChild(tcPr, 'vMerge') : null;
  const vMerge = vmNode ? (vmNode.attrs.val === 'restart' ? 'restart' : 'continue') : null;
  const fillRaw = tcPr ? findChild(tcPr, 'shd')?.attrs.fill : null;
  const fillHex = fillRaw && /^[0-9a-f]{6}$/i.test(fillRaw) && fillRaw.toUpperCase() !== 'FFFFFF'
    ? `#${fillRaw.toUpperCase()}` : null;
  const borders = tcPr ? findChild(tcPr, 'tcBorders') : null;
  let hasBorder = false;
  if (borders) {
    for (const side of borders.children || []) {
      const v = (side.attrs?.val || '').toLowerCase();
      if (v && v !== 'none' && v !== 'nil') { hasBorder = true; break; }
    }
  }
  return { gridSpan, vMerge, fillHex, hasBorder };
}
