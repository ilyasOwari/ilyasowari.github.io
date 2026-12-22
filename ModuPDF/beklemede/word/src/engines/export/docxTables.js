// Word (.docx) table builders: edited tableSpec tables (including Faz 2 scanned tables)
// and raw PDF grid tables, with in-cell image embedding and original palette preservation.
import { openAllModels } from '../text/editSession.js';
import { cellFill, migrateTableStyle } from '../../core/tableStyle.js';
import { rgbToHex6 } from './docxXml.js';

function dedupSortedCoords(vals, tol = 2.0) {
  const sorted = vals.slice().sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1] > tol) out.push(v);
    else out[out.length - 1] = (out[out.length - 1] + v) * 0.5;
  }
  return out;
}

export function buildEditedTableItem(b, gridPart, anS, modelToDocxParas, cellImages = new Map()) {
  const ts = gridPart.edit && gridPart.edit.tableSpec;
  if (!ts || !Array.isArray(ts.xs) || ts.xs.length < 2 || !Array.isArray(ts.ys) || ts.ys.length < 2) return null;
  const bs = b.s || 1;
  const gSc = bs * (gridPart.sc || 1);
  const gx0 = b.x + (gridPart.dx || 0) * bs;
  const gy0 = b.y + (gridPart.dy || 0) * bs;
  const style = migrateTableStyle(ts);

  const nRows = ts.ys.length - 1;
  const nCols = ts.xs.length - 1;
  const colWidthsPt = [];
  for (let c = 0; c < nCols; c++) colWidthsPt.push(Math.max(10, (ts.xs[c + 1] - ts.xs[c]) * gSc));
  const rowHeightsPt = [];
  for (let r = 0; r < nRows; r++) rowHeightsPt.push(Math.max(10, (ts.ys[r + 1] - ts.ys[r]) * gSc));

  const cellMap = new Map();
  for (const p of b.parts || []) {
    if (!p.cell || p.cell.row == null || p.cell.col == null) continue;
    const key = `${p.cell.row}:${p.cell.col}`;
    if (!cellMap.has(key)) cellMap.set(key, []);
    cellMap.get(key).push(p);
  }

  const rows = [];
  for (let r = 0; r < nRows; r++) {
    const rowCells = [];
    for (let c = 0; c < nCols; c++) {
      const fillRgb = cellFill(style.pattern, style.color, r, c, ts.origPalette, style.custom);
      const isWhite = fillRgb && fillRgb[0] >= 253 && fillRgb[1] >= 253 && fillRgb[2] >= 253;
      const fillHex = fillRgb && !isWhite ? rgbToHex6(fillRgb) : null;

      const cParts = cellMap.get(`${r}:${c}`) || [];
      const paras = [];
      let vAlign = 'center';
      for (const cp of cParts) {
        if (cp.cell && cp.cell.vAlign) vAlign = cp.cell.vAlign;
        const cSc = bs * (cp.sc || 1);
        const effAn = anS || { seg: { glyphs: [] }, links: [] };
        const models = openAllModels(effAn, cp);
        for (const m of models) {
          const hasAny = (m.paras || []).some((pr) => (pr.text || '').length > 0);
          if (hasAny) paras.push(...modelToDocxParas(m, effAn, cSc));
        }
      }
      const images = cellImages.get(`${r}:${c}`) || [];
      rowCells.push({ fillHex, vAlign, paras, images });
    }
    rows.push(rowCells);
  }

  return {
    y: gy0 + (ts.ys[0] - gridPart.src.y) * gSc,
    item: {
      kind: 'table',
      table: {
        x: gx0 + (ts.xs[0] - gridPart.src.x) * gSc,
        y: gy0 + (ts.ys[0] - gridPart.src.y) * gSc,
        colWidthsPt,
        rowHeightsPt,
        borderHex: rgbToHex6(ts.borderColor) || 'CBD5E1',
        borderWidthPt: ts.borderWidth ?? 0.75,
        outerBorder: ts.outerBorder !== false,
        innerH: ts.innerH !== false,
        innerV: ts.innerV !== false && !ts.noVertLines,
        rows,
      },
    },
  };
}

export function buildRawGridTableItem(b, p, gridModels, anS, modelToDocxParas) {
  const bs = b.s || 1;
  const s = bs * (p.sc || 1);
  const px0 = b.x + (p.dx || 0) * bs;
  const py0 = b.y + (p.dy || 0) * bs;
  const gfx = (anS && anS.atoms && anS.atoms.gfx) || [];

  const sx0 = p.src.x - 4, sy0 = p.src.y - 4, sx1 = p.src.x + p.src.w + 4, sy1 = p.src.y + p.src.h + 4;
  const rawXs = [], rawYs = [];
  let borderColor = [203, 213, 225];
  let borderWidth = 0.75;
  for (const g of gfx) {
    if (g.kind !== 'path' || !(g.fill || g.stroke)) continue;
    if (g.b.x1 < sx0 || g.b.x0 > sx1 || g.b.y1 < sy0 || g.b.y0 > sy1) continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    if (gh <= 3.8 && gw >= 12) {
      rawYs.push((g.b.y0 + g.b.y1) * 0.5);
      const lc = g.fill ? g.rgb : g.item && g.item.strokeRgb;
      if (lc && (lc[0] < 245 || lc[1] < 245 || lc[2] < 245)) borderColor = lc;
      if (g.item && g.item.lw) borderWidth = Math.max(0.5, Math.min(2, g.item.lw));
    } else if (gw <= 3.8 && gh >= 8) {
      rawXs.push((g.b.x0 + g.b.x1) * 0.5);
    } else if (gw >= Math.max(24, p.src.w * 0.45) && gh >= 8 && gh <= 45 && g.fill) {
      rawYs.push(g.b.y0, g.b.y1);
    }
  }

  let xs = dedupSortedCoords(rawXs, 2.5);
  let ys = dedupSortedCoords(rawYs, 2.5);
  const maxR = Math.max(...gridModels.map((m) => m.cell.gridRow));
  const maxC = Math.max(...gridModels.map((m) => m.cell.col));
  if (xs.length < maxC + 2) {
    xs = [p.src.x];
    for (let c = 0; c <= maxC; c++) {
      const inCol = gridModels.filter((m) => m.cell.col === c);
      const cw = inCol[0] && inCol[0].cell.colW ? inCol[0].cell.colW : (p.src.w / (maxC + 1));
      xs.push(xs[xs.length - 1] + cw);
    }
  }
  if (ys.length < maxR + 2) {
    ys = Array.from({ length: maxR + 2 }, (_, r) => p.src.y + (r * p.src.h) / (maxR + 1));
  }

  const nRows = ys.length - 1;
  const nCols = xs.length - 1;
  const byCell = new Map();
  for (const m of gridModels) {
    const key = `${m.cell.gridRow}:${m.cell.col}`;
    if (!byCell.has(key)) byCell.set(key, []);
    byCell.get(key).push(m);
  }

  const findCellBgHex = (x0, y0, x1, y1) => {
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    const hit = gfx
      .filter((g) => g.kind === 'path' && g.fill && g.rgb
        && cx >= g.b.x0 && cx <= g.b.x1 && cy >= g.b.y0 && cy <= g.b.y1
        && (g.b.x1 - g.b.x0) > (x1 - x0) * 0.5 && (g.b.y1 - g.b.y0) > (y1 - y0) * 0.5
        && (g.b.y1 - g.b.y0) < (ys[ys.length - 1] - ys[0]) * 0.65)
      .sort((a, b2) => a.area - b2.area)[0];
    if (!hit) return null;
    if (hit.rgb[0] >= 253 && hit.rgb[1] >= 253 && hit.rgb[2] >= 253) return null;
    return rgbToHex6(hit.rgb);
  };

  const rows = [];
  for (let r = 0; r < nRows; r++) {
    const rowCells = [];
    for (let c = 0; c < nCols; c++) {
      const ms = byCell.get(`${r}:${c}`) || [];
      const paras = ms.flatMap((m) => modelToDocxParas(m, anS, s));
      rowCells.push({ fillHex: findCellBgHex(xs[c], ys[r], xs[c + 1], ys[r + 1]), vAlign: 'center', paras });
    }
    rows.push(rowCells);
  }

  const tx = px0 + (xs[0] - p.src.x) * s;
  const ty = py0 + (ys[0] - p.src.y) * s;
  return {
    y: ty,
    item: {
      kind: 'table',
      table: {
        x: tx,
        y: ty,
        colWidthsPt: Array.from({ length: nCols }, (_, c) => Math.max(10, (xs[c + 1] - xs[c]) * s)),
        rowHeightsPt: Array.from({ length: nRows }, (_, r) => Math.max(10, (ys[r + 1] - ys[r]) * s)),
        borderHex: rgbToHex6(borderColor) || 'CBD5E1',
        borderWidthPt: borderWidth,
        outerBorder: true,
        innerH: true,
        innerV: true,
        rows,
      },
    },
  };
}

function encodeRawRgbaPngDataUrl(rgba, w, h) {
  const rowLen = 1 + w * 4;
  const raw = new Uint8Array(h * rowLen);
  for (let y = 0; y < h; y++) {
    raw[y * rowLen] = 0;
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * rowLen + 1);
  }
  const chunks = [];
  for (let off = 0; off < raw.length; off += 65535) chunks.push(raw.subarray(off, Math.min(raw.length, off + 65535)));
  const zlibLen = 2 + chunks.reduce((s, c) => s + 5 + c.length, 0) + 4;
  const zlib = new Uint8Array(zlibLen);
  zlib[0] = 0x78; zlib[1] = 0x01;
  let zp = 2;
  chunks.forEach((c, idx) => {
    zlib[zp++] = idx === chunks.length - 1 ? 1 : 0;
    zlib[zp++] = c.length & 255; zlib[zp++] = (c.length >> 8) & 255;
    const nlen = (~c.length) & 0xffff;
    zlib[zp++] = nlen & 255; zlib[zp++] = (nlen >> 8) & 255;
    zlib.set(c, zp); zp += c.length;
  });
  let s1 = 1, s2 = 0;
  for (let i = 0; i < raw.length; i++) { s1 = (s1 + raw[i]) % 65521; s2 = (s2 + s1) % 65521; }
  new DataView(zlib.buffer).setUint32(zp, ((s2 << 16) | s1) >>> 0, false);

  const crc = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const mkChunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, w, false); idv.setUint32(4, h, false);
  ihdr[8] = 8; ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = mkChunk('IHDR', ihdr), c2 = mkChunk('IDAT', zlib), c3 = mkChunk('IEND', new Uint8Array(0));
  const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let p = 0;
  for (const part of [sig, c1, c2, c3]) { png.set(part, p); p += part.length; }
  if (typeof Buffer !== 'undefined') return 'data:image/png;base64,' + Buffer.from(png).toString('base64');
  let bin = '';
  for (let i = 0; i < png.length; i++) bin += String.fromCharCode(png[i]);
  return 'data:image/png;base64,' + btoa(bin);
}

// Pure-JS table backdrop raster fallback for headless DOCX export (no DOM needed).
export function buildFallbackTableBackdropPng(anS, p, rw, rh) {
  if (!p || !p.src || rw < 4 || rh < 4) return null;
  const sc = Math.min(2, 600 / Math.max(rw, rh));
  const W = Math.max(8, Math.round(rw * sc)), H = Math.max(8, Math.round(rh * sc));
  const rgba = new Uint8Array(W * H * 4);
  const paintRect = (rx, ry, rrw, rrh, rgb) => {
    const x0 = Math.max(0, Math.floor(rx * sc)), y0 = Math.max(0, Math.floor(ry * sc));
    const x1 = Math.min(W, Math.ceil((rx + rrw) * sc)), y1 = Math.min(H, Math.ceil((ry + rrh) * sc));
    const r = Math.round(rgb[0] ?? 0), g = Math.round(rgb[1] ?? 0), b = Math.round(rgb[2] ?? 0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  };
  const gfx = (anS && anS.atoms && anS.atoms.gfx) || [];
  const items = (p.keep && p.keep.length) ? p.keep.map((i) => gfx[i]).filter(Boolean) : gfx;
  const sx = rw / Math.max(1, p.src.w), sy = rh / Math.max(1, p.src.h);
  for (const g of items) {
    if (!g || !g.b || g.kind !== 'path') continue;
    if (g.b.x1 < p.src.x - 2 || g.b.x0 > p.src.x + p.src.w + 2 || g.b.y1 < p.src.y - 2 || g.b.y0 > p.src.y + p.src.h + 2) continue;
    const x = (g.b.x0 - p.src.x) * sx, y = (g.b.y0 - p.src.y) * sy;
    const w = (g.b.x1 - g.b.x0) * sx, h = (g.b.y1 - g.b.y0) * sy;
    if (g.fill && g.rgb) paintRect(x, y, Math.max(1, w), Math.max(1, h), g.rgb);
    if (g.stroke) {
      const col = (g.item && g.item.strokeRgb) || [51, 65, 85];
      const lw = Math.max(0.8, (g.item && g.item.lw) || 0.8);
      if (w <= 3.8 || h <= 3.8) paintRect(x, y, Math.max(lw, w), Math.max(lw, h), col);
      else {
        paintRect(x, y, w, lw, col); paintRect(x, y + h - lw, w, lw, col);
        paintRect(x, y, lw, h, col); paintRect(x + w - lw, y, lw, h, col);
      }
    }
  }
  return encodeRawRgbaPngDataUrl(rgba, W, H);
}
