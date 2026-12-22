// OpenXML (.docx) template and element builders for WordprocessingML + DrawingML (V2).
export const ptToTwip = (pt) => Math.max(0, Math.round((pt || 0) * 20));
export const ptToEmu = (pt) => Math.round((pt || 0) * 12700);
export const ptToHalfPt = (pt) => Math.max(2, Math.round((pt || 11) * 2));

const clampByte = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));

export function escXml(s) {
  return String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function rgbToHex6(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return null;
  return rgb.slice(0, 3).map((v) => clampByte(v).toString(16).padStart(2, '0').toUpperCase()).join('');
}

export function fillToHex6(fill, fallback = '000000') {
  if (!fill) return fallback;
  if (typeof fill === 'string') {
    const m = fill.trim().match(/^#?([0-9a-f]{6})$/i);
    return m ? m[1].toUpperCase() : fallback;
  }
  if (Array.isArray(fill)) return rgbToHex6(fill) || fallback;
  const args = Array.isArray(fill.args) ? fill.args : null;
  if (!args || !args.length) return fallback;
  const op = fill.op;
  if (op === 'g' || op === 'G') {
    const g = clampByte(args[0] * 255);
    return rgbToHex6([g, g, g]);
  }
  if ((op === 'rg' || op === 'RG') && args.length >= 3) {
    return rgbToHex6([args[0] * 255, args[1] * 255, args[2] * 255]);
  }
  if ((op === 'k' || op === 'K') && args.length >= 4) {
    const [c, m, y, k] = args;
    return rgbToHex6([(1 - c) * (1 - k) * 255, (1 - m) * (1 - k) * 255, (1 - y) * (1 - k) * 255]);
  }
  if ((op === 'sc' || op === 'scn') && args.length === 1) {
    const g = clampByte(args[0] * 255);
    return rgbToHex6([g, g, g]);
  }
  if ((op === 'sc' || op === 'scn') && args.length >= 3) {
    return rgbToHex6([args[0] * 255, args[1] * 255, args[2] * 255]);
  }
  return fallback;
}

export function contentTypesXml({ hasPng = false, hasJpg = false } = {}) {
  const pngDef = hasPng ? '<Default Extension="png" ContentType="image/png"/>' : '';
  const jpgDef = hasJpg ? '<Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="jpeg" ContentType="image/jpeg"/>' : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + pngDef
    + jpgDef
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + '</Types>';
}

export function rootRelsXml() {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '</Relationships>';
}

export function docRelsXml(media = [], links = []) {
  const imgRels = media.map((m) => (
    `<Relationship Id="${escXml(m.rId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${escXml(m.fileName)}"/>`
  )).join('');
  const linkRels = links.map((l) => (
    `<Relationship Id="${escXml(l.rId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escXml(l.url)}" TargetMode="External"/>`
  )).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + imgRels
    + linkRels
    + '</Relationships>';
}

export function stylesXml() {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:docDefaults>'
    + '<w:rPrDefault><w:rPr>'
    + '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>'
    + '<w:sz w:val="22"/><w:szCs w:val="22"/>'
    + '</w:rPr></w:rPrDefault>'
    + '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault>'
    + '</w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">'
    + '<w:name w:val="Normal"/><w:qFormat/>'
    + '<w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>'
    + '</w:style>'
    + '<w:style w:type="character" w:styleId="Hyperlink">'
    + '<w:name w:val="Hyperlink"/>'
    + '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr>'
    + '</w:style>'
    + '</w:styles>';
}

export function computePageMargins(items, pageW = 595, pageH = 842) {
  if (!items || !items.length) return { top: 28, right: 28, bottom: 28, left: 28 };
  const bs = items.map(itemBounds);
  const minX = Math.min(...bs.map((b) => b.x));
  const maxX = Math.max(...bs.map((b) => b.x + b.w));
  const minY = Math.min(...bs.map((b) => b.y));
  const maxY = Math.max(...bs.map((b) => b.y + b.h));
  const clampX = (v) => Math.max(14, Math.min(46, Math.round(v)));
  const clampY = (v) => Math.max(14, Math.min(40, Math.round(v)));
  return {
    left: clampX(minX),
    right: clampX(pageW - maxX),
    top: clampY(minY),
    bottom: clampY(pageH - maxY),
  };
}

function estimateParasHeight(paras, availW) {
  if (!paras || !paras.length) return 0;
  let total = 0;
  for (const p of paras) {
    const step = p.lineStepPt > 0 ? p.lineStepPt : 13;
    const text = (p.runs || []).map((r) => r.text || '').join('');
    const maxSz = (p.runs || []).reduce((m, r) => Math.max(m, r.sizePt || 11), 11);
    const estW = text.length * maxSz * 0.48;
    const lines = Math.max(1, Math.ceil(estW / Math.max(40, availW - (p.leftIndentPt || 0))));
    total += (p.spaceBeforePt || 0) + (p.spaceAfterPt || 0) + lines * step;
  }
  return total;
}

function estimateItemsHeight(items, contentW) {
  if (!items || !items.length) return 0;
  const sorted = items.map((it) => ({ it, r: itemBounds(it) })).sort((a, b) => (a.r.y - b.r.y) || (a.r.x - b.r.x));
  const bands = [];
  for (const e of sorted) {
    const last = bands[bands.length - 1];
    if (last && e.r.y < last.maxY - 4) {
      last.entries.push(e);
      last.maxY = Math.max(last.maxY, e.r.y + e.r.h);
    } else {
      bands.push({ entries: [e], y0: e.r.y, maxY: e.r.y + e.r.h });
    }
  }
  let totalH = 0;
  for (const band of bands) {
    let bandH = 0;
    const multi = band.entries.length > 1;
    const colShare = contentW / Math.max(1, band.entries.length);
    for (const { it, r } of band.entries) {
      let ih = r.h;
      if (it.kind === 'textbox') ih = Math.max(r.h * 0.85, estimateParasHeight(it.paras, multi ? colShare : Math.min(contentW, Math.max(r.w, 120))));
      else if (it.kind === 'table') {
        const rhSum = (it.table.rowHeightsPt || []).reduce((s, v, ri) => {
          const row = it.table.rows[ri] || [];
          const cellMax = row.reduce((mx, cell, ci) => Math.max(mx, estimateParasHeight(cell.paras, (it.table.colWidthsPt[ci] || 60) - 4)), 0);
          return s + Math.max(v, cellMax + 2);
        }, 0);
        ih = rhSum;
      } else if (it.kind === 'image') ih = it.img.h;
      bandH = Math.max(bandH, ih);
    }
    totalH += bandH;
  }
  return totalH;
}

/**
 * Compress margins, vertical spacing, row heights, and fonts proportionally so one PDF page never spills onto a second Word page.
 */
export function fitPageItemsToBudget(items, pageW = 595, pageH = 842, margins = { top: 28, bottom: 28, left: 28, right: 28 }) {
  if (!items || !items.length) return;
  const contentW = Math.max(120, pageW - (margins.left || 28) - (margins.right || 28));
  let availH = Math.max(120, pageH - (margins.top || 28) - (margins.bottom || 28));
  let estH = estimateItemsHeight(items, contentW);
  if (estH <= availH * 0.96) return;

  margins.top = Math.min(margins.top, 14);
  margins.bottom = Math.min(margins.bottom, 14);
  availH = Math.max(120, pageH - margins.top - margins.bottom);
  if (estH <= availH * 0.96) return;

  const scaleK = Math.max(0.7, (availH * 0.95) / Math.max(1, estH));
  const fontK = scaleK < 0.92 ? Math.max(0.8, scaleK * 1.05) : 1;
  const scaleParas = (ps) => {
    for (const p of ps || []) {
      if (p.lineStepPt > 0) p.lineStepPt = Math.max(7, p.lineStepPt * scaleK);
      if (p.spaceBeforePt > 0) p.spaceBeforePt *= scaleK * 0.7;
      if (p.spaceAfterPt > 0) p.spaceAfterPt *= scaleK * 0.7;
      if (fontK < 1) for (const r of p.runs || []) if (r.sizePt > 0) r.sizePt = Math.max(6, Math.round(r.sizePt * fontK * 2) / 2);
    }
  };
  for (const it of items) {
    if (it.kind === 'textbox') scaleParas(it.paras);
    else if (it.kind === 'table') {
      it.table.rowHeightsPt = (it.table.rowHeightsPt || []).map((v) => Math.max(8, v * scaleK));
      for (const row of it.table.rows || []) for (const cell of row) scaleParas(cell.paras);
    } else if (it.kind === 'image' && scaleK < 0.94) {
      it.img.w = Math.max(12, it.img.w * scaleK);
      it.img.h = Math.max(12, it.img.h * scaleK);
    }
  }
}

export function sectionPrXml(wPt, hPt, mar = 36) {
  const m = typeof mar === 'number' ? { top: mar, right: mar, bottom: mar, left: mar } : mar;
  const orient = wPt > hPt ? ' w:orient="landscape"' : '';
  return `<w:sectPr><w:pgSz w:w="${ptToTwip(wPt)}" w:h="${ptToTwip(hPt)}"${orient}/>`
    + `<w:pgMar w:top="${ptToTwip(m.top)}" w:right="${ptToTwip(m.right)}" w:bottom="${ptToTwip(m.bottom)}" w:left="${ptToTwip(m.left)}" w:header="0" w:footer="0" w:gutter="0"/>`
    + '</w:sectPr>';
}

function jcVal(align) {
  if (align === 'center') return 'center';
  if (align === 'right') return 'right';
  if (align === 'justify') return 'both';
  return 'left';
}

function buildParaBordersXml(b) {
  if (!b || !(b.widthPt > 0)) return '';
  const sz = Math.max(2, Math.round(b.widthPt * 8));
  const col = escXml(b.colorHex || '1E293B');
  const side = (tag) => `<w:${tag} w:val="single" w:sz="${sz}" w:space="4" w:color="${col}"/>`;
  return `<w:pBdr>${side('top')}${side('left')}${side('bottom')}${side('right')}</w:pBdr>`;
}

export function paraXml(p) {
  const jc = jcVal(p.align);
  const firstInd = p.firstIndentPt ? ` w:firstLine="${ptToTwip(p.firstIndentPt)}"` : '';
  const leftInd = p.leftIndentPt ? ` w:left="${ptToTwip(p.leftIndentPt)}"` : '';
  const ind = (firstInd || leftInd) ? `<w:ind${leftInd}${firstInd}/>` : '';
  const spBefore = ptToTwip(p.spaceBeforePt || 0);
  const spAfter = ptToTwip(p.spaceAfterPt || 0);
  const spLine = p.lineStepPt > 0
    ? ` w:line="${ptToTwip(p.lineStepPt)}" w:lineRule="exact"`
    : ' w:line="240" w:lineRule="auto"';
  const spacing = `<w:spacing w:before="${spBefore}" w:after="${spAfter}"${spLine}/>`;
  const pBdr = buildParaBordersXml(p.border);
  const shd = p.shdHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${escXml(p.shdHex)}"/>` : '';
  const pPr = `<w:pPr>${pBdr}${shd}${spacing}${ind}<w:jc w:val="${jc}"/></w:pPr>`;

  const runs = (p.runs || []).filter((r) => r.text !== undefined && r.text !== '').map((r) => {
    const fn = escXml(r.fontName || 'Calibri');
    const sz = ptToHalfPt(r.sizePt || 11);
    const b = r.bold ? '<w:b/><w:bCs/>' : '';
    const i = r.italic ? '<w:i/><w:iCs/>' : '';
    const color = r.colorHex ? `<w:color w:val="${escXml(r.colorHex)}"/>` : '';
    const u = r.underline ? '<w:u w:val="single"/>' : '';
    const va = r.vert === 'sup' ? '<w:vertAlign w:val="superscript"/>' : (r.vert === 'sub' ? '<w:vertAlign w:val="subscript"/>' : '');
    const rStyle = r.linkRId ? '<w:rStyle w:val="Hyperlink"/>' : '';
    const rXml = `<w:r><w:rPr>${rStyle}<w:rFonts w:ascii="${fn}" w:hAnsi="${fn}" w:cs="${fn}"/>${b}${i}${color}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>${u}${va}</w:rPr>`
      + `<w:t xml:space="preserve">${escXml(r.text)}</w:t></w:r>`;
    return r.linkRId ? `<w:hyperlink r:id="${escXml(r.linkRId)}" w:history="1">${rXml}</w:hyperlink>` : rXml;
  }).join('');

  return `<w:p>${pPr}${runs}</w:p>`;
}

function borderTag(tag, on, szEighthPt, colorHex) {
  if (!on) return `<w:${tag} w:val="none"/>`;
  return `<w:${tag} w:val="single" w:sz="${szEighthPt}" w:space="0" w:color="${escXml(colorHex)}"/>`;
}

export function tableXml(tbl, opts = {}) {
  const { pageW = 595, margins = { left: 36, right: 36 }, nextId = () => 1, inLayout = false } = opts;
  const contentW = Math.max(80, pageW - (margins.left || 36) - (margins.right || 36));
  const rawCols = tbl.colWidthsPt && tbl.colWidthsPt.length ? tbl.colWidthsPt : [80];
  const rawTotal = rawCols.reduce((s, w) => s + w, 0) || 1;
  const fitK = (!inLayout && rawTotal > contentW) ? contentW / rawTotal : 1;
  const colWidths = rawCols.map((w) => Math.max(10, w * fitK));
  const totalTwip = colWidths.reduce((s, w) => s + ptToTwip(w), 0);

  let tblAlign = '';
  if (!inLayout) {
    const tCx = (tbl.x || 0) + (rawTotal * fitK) * 0.5;
    if (Math.abs(tCx - pageW * 0.5) <= 22 && rawTotal * fitK < contentW * 0.94) {
      tblAlign = '<w:jc w:val="center"/>';
    } else if ((tbl.x || 0) - (margins.left || 36) >= 18) {
      const indPt = Math.min(contentW * 0.5, (tbl.x || 0) - (margins.left || 36));
      tblAlign = `<w:tblInd w:w="${ptToTwip(indPt)}" w:type="dxa"/>`;
    }
  }

  const sz = Math.max(2, Math.round((tbl.borderWidthPt ?? 0.75) * 8));
  const bHex = tbl.borderHex || 'CBD5E1';
  const outOn = tbl.outerBorder !== false && sz > 0;
  const inHOn = tbl.innerH !== false && sz > 0;
  const inVOn = tbl.innerV !== false && sz > 0;
  const borders = '<w:tblBorders>'
    + borderTag('top', outOn, sz, bHex)
    + borderTag('left', outOn, sz, bHex)
    + borderTag('bottom', outOn, sz, bHex)
    + borderTag('right', outOn, sz, bHex)
    + borderTag('insideH', inHOn, sz, bHex)
    + borderTag('insideV', inVOn, sz, bHex)
    + '</w:tblBorders>';
  const tblPr = '<w:tblPr>'
    + `<w:tblW w:w="${totalTwip}" w:type="dxa"/>`
    + tblAlign
    + borders
    + '<w:tblLayout w:type="fixed"/>'
    + '<w:tblCellMar><w:top w:w="10" w:type="dxa"/><w:left w:w="36" w:type="dxa"/><w:bottom w:w="10" w:type="dxa"/><w:right w:w="36" w:type="dxa"/></w:tblCellMar>'
    + '</w:tblPr>';
  const grid = '<w:tblGrid>' + colWidths.map((w) => `<w:gridCol w:w="${ptToTwip(w)}"/>`).join('') + '</w:tblGrid>';
  const trs = tbl.rows.map((row, ri) => {
    const rh = ptToTwip(tbl.rowHeightsPt[ri] || 18);
    const tcs = row.map((cell, ci) => {
      const cw = ptToTwip(colWidths[ci] || 40);
      const shd = cell.fillHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${escXml(cell.fillHex)}"/>` : '';
      const va = cell.vAlign === 'top' || cell.vAlign === 'bottom' ? cell.vAlign : 'center';
      const pXml = cell.paras && cell.paras.length ? cell.paras.map(paraXml).join('') : '';
      const iXml = cell.images && cell.images.length ? cell.images.map((im) => inlineImageXml(im, nextId())).join('') : '';
      const inner = (pXml + iXml) || '<w:p/>';
      return `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/>${shd}<w:vAlign w:val="${va}"/></w:tcPr>${inner}</w:tc>`;
    }).join('');
    return `<w:tr><w:trPr><w:trHeight w:val="${rh}" w:hRule="atLeast"/></w:trPr>${tcs}</w:tr>`;
  }).join('');
  return `<w:tbl>${tblPr}${grid}${trs}</w:tbl>`;
}

export function layoutRowTableXml(cols, pageContentW) {
  const totalTwip = ptToTwip(pageContentW);
  const borders = '<w:tblBorders>'
    + borderTag('top', false, 0, 'FFFFFF')
    + borderTag('left', false, 0, 'FFFFFF')
    + borderTag('bottom', false, 0, 'FFFFFF')
    + borderTag('right', false, 0, 'FFFFFF')
    + borderTag('insideH', false, 0, 'FFFFFF')
    + borderTag('insideV', false, 0, 'FFFFFF')
    + '</w:tblBorders>';
  const tblPr = '<w:tblPr>'
    + `<w:tblW w:w="${totalTwip}" w:type="dxa"/>`
    + borders
    + '<w:tblLayout w:type="fixed"/>'
    + '<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="30" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="30" w:type="dxa"/></w:tblCellMar>'
    + '</w:tblPr>';
  const grid = '<w:tblGrid>' + cols.map((c) => `<w:gridCol w:w="${ptToTwip(c.widthPt)}"/>`).join('') + '</w:tblGrid>';
  const tcs = cols.map((c) => {
    const cw = ptToTwip(c.widthPt);
    const inner = c.innerXml || '<w:p/>';
    return `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>${inner}</w:tc>`;
  }).join('');
  return `<w:tbl>${tblPr}${grid}<w:tr>${tcs}</w:tr></w:tbl>`;
}

export function inlineImageXml(img, id) {
  const cx = Math.max(12700, ptToEmu(img.w));
  const cy = Math.max(12700, ptToEmu(img.h));
  const jc = img.align === 'center' ? '<w:jc w:val="center"/>' : (img.align === 'right' ? '<w:jc w:val="right"/>' : '');
  const ind = !jc && img.leftIndentPt > 0 ? `<w:ind w:left="${ptToTwip(img.leftIndentPt)}"/>` : '';
  const pPr = (jc || ind) ? `<w:pPr>${ind}${jc}</w:pPr>` : '';
  return `<w:p>${pPr}<w:r><w:drawing>`
    + '<wp:inline distT="0" distB="0" distL="0" distR="0">'
    + `<wp:extent cx="${cx}" cy="${cy}"/>`
    + '<wp:effectExtent l="0" t="0" r="0" b="0"/>'
    + `<wp:docPr id="${id}" name="Picture ${id}"/>`
    + '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>'
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="${escXml(img.rId)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
    + '</pic:pic></a:graphicData></a:graphic>'
    + '</wp:inline></w:drawing></w:r></w:p>';
}

export function itemBounds(it) {
  if (it.kind === 'textbox') return it.box;
  if (it.kind === 'image') return it.img;
  const t = it.table;
  return {
    x: t.x || 0,
    y: t.y || 0,
    w: (t.colWidthsPt || []).reduce((a, c) => a + c, 0),
    h: (t.rowHeightsPt || []).reduce((a, c) => a + c, 0),
  };
}

export function renderFlowItems(items, pageW, nextId, margins = { left: 36, right: 36 }) {
  if (!items.length) return '<w:p/>';
  const sorted = items.map((it) => ({ it, r: itemBounds(it) }))
    .sort((a, b) => (a.r.y - b.r.y) || (a.r.x - b.r.x));
  const bands = [];
  for (const entry of sorted) {
    const last = bands[bands.length - 1];
    if (last && entry.r.y < last.maxY - 4) {
      last.entries.push(entry);
      last.maxY = Math.max(last.maxY, entry.r.y + entry.r.h);
    } else {
      bands.push({ entries: [entry], maxY: entry.r.y + entry.r.h });
    }
  }
  const marginL = margins.left || 36;
  const pageContentW = Math.max(120, (pageW || 595) - marginL - (margins.right || 36));
  const renderOne = (it, standalone) => {
    if (it.kind === 'textbox') {
      const rightOffset = it.box.x - marginL;
      const allCentered = it.paras.length > 0 && it.paras.every((pr) => pr.align === 'center');
      const paras = (standalone && !allCentered && rightOffset >= 48)
        ? it.paras.map((pr) => ({ ...pr, leftIndentPt: Math.min(pageContentW * 0.62, rightOffset) + (pr.leftIndentPt || 0) }))
        : it.paras;
      return paras.map(paraXml).join('');
    }
    if (it.kind === 'table') return tableXml(it.table, { pageW, margins, nextId, inLayout: !standalone });
    if (it.kind === 'image') {
      const centered = standalone && Math.abs((it.img.x + it.img.w / 2) - (pageW || 595) / 2) < 28;
      const rightOffset = it.img.x - marginL;
      const img = centered
        ? { ...it.img, align: 'center' }
        : (standalone && rightOffset >= 48 ? { ...it.img, leftIndentPt: Math.min(pageContentW * 0.62, rightOffset) } : it.img);
      return inlineImageXml(img, nextId());
    }
    return '';
  };

  const out = [];
  for (const band of bands) {
    if (band.entries.length === 1) {
      out.push(renderOne(band.entries[0].it, true));
      continue;
    }
    const cols = [];
    for (const entry of band.entries.slice().sort((a, b) => a.r.x - b.r.x)) {
      const hit = cols.find((c) => Math.min(c.x1, entry.r.x + entry.r.w) - Math.max(c.x0, entry.r.x) > 4);
      if (hit) {
        hit.entries.push(entry);
        hit.x0 = Math.min(hit.x0, entry.r.x);
        hit.x1 = Math.max(hit.x1, entry.r.x + entry.r.w);
      } else {
        cols.push({ x0: entry.r.x, x1: entry.r.x + entry.r.w, entries: [entry] });
      }
    }
    if (cols.length <= 1) {
      for (const e of band.entries) out.push(renderOne(e.it, true));
      continue;
    }
    cols.sort((a, b) => a.x0 - b.x0);
    // Preserve wide gaps (>= 72pt, e.g. left text vs right signature block) using spacer slots
    const maxGap = Math.max(0, ...cols.slice(1).map((c, i) => c.x0 - cols[i].x1));
    const useProportional = maxGap >= 72 || cols[0].x0 - marginL >= 72;
    let layoutCols;
    if (useProportional) {
      const slots = [];
      let cursorX = marginL;
      for (const c of cols) {
        const gapW = c.x0 - cursorX;
        if (gapW >= 24) slots.push({ w: gapW, innerXml: '<w:p/>' });
        c.entries.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
        slots.push({ w: Math.max(40, c.x1 - c.x0), innerXml: c.entries.map((e) => renderOne(e.it, false)).join('') || '<w:p/>' });
        cursorX = Math.max(cursorX, c.x1);
      }
      const totW = slots.reduce((s, x) => s + x.w, 0) || 1;
      layoutCols = slots.map((s) => ({ widthPt: Math.max(16, (s.w / totW) * pageContentW), innerXml: s.innerXml }));
    } else {
      const rawWs = cols.map((c) => Math.max(40, c.x1 - c.x0));
      const sumW = rawWs.reduce((a, b) => a + b, 0) || 1;
      layoutCols = cols.map((c, idx) => {
        c.entries.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
        return { widthPt: Math.max(40, (rawWs[idx] / sumW) * pageContentW), innerXml: c.entries.map((e) => renderOne(e.it, false)).join('') || '<w:p/>' };
      });
    }
    out.push(layoutRowTableXml(layoutCols, pageContentW));
  }
  const sep = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
  const joined = [];
  for (let i = 0; i < out.length; i++) {
    const prev = joined[joined.length - 1];
    if (prev && prev.endsWith('</w:tbl>') && out[i].startsWith('<w:tbl')) joined.push(sep);
    joined.push(out[i]);
  }
  return joined.join('');
}

export function documentXml(bodyXml) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document'
    + ' xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
    + ' xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing"'
    + ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    + ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
    + ' xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
    + ' xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"'
    + ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
    + ' xmlns:v="urn:schemas-microsoft-com:vml"'
    + ' mc:Ignorable="wp14">'
    + `<w:body>${bodyXml}</w:body>`
    + '</w:document>';
}
