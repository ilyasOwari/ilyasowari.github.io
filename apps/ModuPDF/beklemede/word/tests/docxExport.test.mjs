// Verifies Word (.docx) export: STORE ZIP/CRC32 packaging, anchored text boxes
// with real paragraphs (no line-by-line splits), separate column text boxes,
// tables with cellFill shading, image embedding, and exclusion of lines/shapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { History, snapshotPage } from '../src/core/history.js';
import { Controller } from '../src/core/controller.js';
import { buildTableStyleProps } from '../src/core/tableStyle.js';
import { convertPageToWordFonts } from '../src/engines/text/wordFonts.js';
import { readZipBytes } from '../src/engines/export/zipStore.js';
import { buildDocx } from '../src/engines/export/docxExport.js';

function drawParas(page, { x, startY, lineStep, paraStep, size, font, paras }) {
  let y = startY;
  for (const lines of paras) {
    for (let i = 0; i < lines.length; i++) {
      page.drawText(lines[i], { x, y, size, font, color: rgb(0, 0, 0) });
      y -= i + 1 < lines.length ? lineStep : paraStep;
    }
  }
}

async function makeSessionFromPdfBytes(srcBytes) {
  await loadStd14().catch(() => null);
  const { doc } = await loadPdfLib(srcBytes);
  const fc = new FontCache(doc.context);
  const avail = new FontAvailability(doc.context);
  const an = analyzePage(doc, 0, fc);
  const page = {
    id: 'pg0',
    srcIndex: 0,
    w: an.geo.width,
    h: an.geo.height,
    blocks: structuredClone(an.seg.blocks),
    deleted: [],
    erase: [],
    whiteBg: false,
    version: 0,
  };
  page.initial = snapshotPage(page);
  const session = {
    name: 'TestBelgesi',
    srcBytes,
    pages: [page],
    history: new History(),
    selection: { pageId: null, ids: new Set() },
    dirty: false,
    avail,
    ensurePage: (p) => p,
    analysis: () => an,
    pageById: (id) => (id === page.id ? page : null),
  };
  const ctrl = new Controller(session, { emit: () => {} });
  return { session, ctrl, page, an };
}

test('tek sütunlu 3 paragraflı sayfa -> geçerli .docx ZIP/CRC32 ve 1 metin kutusunda 3 gerçek <w:p>', async () => {
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);

  const paras = [
    ['Birinci paragraf ilk satir kelimeleri burada devam ediyor', 've ikinci satirda duzgun sekilde tamamlanir.'],
    ['Ikinci paragraf yeni bir fikirle basliyor ve metin', 'alt satira dogru kirilmadan akmaktadir.'],
    ['Ucuncu paragraf kapanis bolumudur ve iki satirdan', 'olusarak tek metin kutusunda yer alir.'],
  ];
  drawParas(pagePdf, { x: 50, startY: 760, lineStep: 14, paraStep: 25, size: 11, font, paras });
  // Sayfada aktarılmaması gereken dekoratif bir çizgi
  pagePdf.drawLine({ start: { x: 50, y: 610 }, end: { x: 545, y: 610 }, thickness: 1, color: rgb(0, 0, 0) });

  const { session, ctrl, page } = await makeSessionFromPdfBytes(await docPdf.save());
  await convertPageToWordFonts(session, ctrl, page);

  const docxBytes = await buildDocx(session);
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.equal(docxBytes[2], 0x03);
  assert.equal(docxBytes[3], 0x04);

  const files = readZipBytes(docxBytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml']) {
    assert.ok(files.has(name), `${name} ZIP içinde bulunmalı`);
  }

  const docXml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.equal((docXml.match(/<w:txbxContent>/g) || []).length, 0, 'akışlı Word çıktısında metin kutusu olmamalı');

  const bodyInner = docXml.match(/<w:body>([\s\S]*)<w:sectPr/)?.[1] || '';
  const pMatches = bodyInner.match(/<w:p\b/g) || [];
  assert.equal(pMatches.length, 3, '6 satır yerine tam 3 adet gerçek <w:p> paragrafı doğrudan body içinde olmalı');
  assert.ok(/w:ascii="Arial"/.test(docXml), 'Helvetica -> Arial Word yazı tipine çevrilmiş olmalı');
});

test('iki sütunlu sayfa (3 + 3 paragraf) -> kenarlıksız düzen tablosunda 2 sütun', async () => {
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.TimesRoman);

  const leftParas = [
    ['Sol sutun birinci paragraf ilk satir metni burada baslar', 've ikinci satirda devami yer alir.'],
    ['Sol sutun ikinci paragraf ayri bir fikirle devam eder', 've alt satirda cumle tamamlanir.'],
    ['Sol sutun ucuncu paragraf son kismi olusturur ve burada', 'duzgun sekilde biter.'],
  ];
  const rightParas = [
    ['Sag sutun birinci paragraf kendi kolonunda yer alir ve', 'ikinci satirda noktalanir.'],
    ['Sag sutun ikinci paragraf sol sutundan tamamen bagimsiz', 'olarak asagi akar.'],
    ['Sag sutun ucuncu paragraf kolonun son bolumudur ve iki', 'satirdan olusur.'],
  ];
  drawParas(pagePdf, { x: 45, startY: 760, lineStep: 13, paraStep: 23, size: 10, font, paras: leftParas });
  drawParas(pagePdf, { x: 320, startY: 760, lineStep: 13, paraStep: 23, size: 10, font, paras: rightParas });

  const { session } = await makeSessionFromPdfBytes(await docPdf.save());
  const files = readZipBytes(await buildDocx(session));
  const docXml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.equal((docXml.match(/<w:txbxContent>/g) || []).length, 0, 'akışlı çıktıda metin kutusu olmamalı');
  const tcMatches = [...docXml.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)];
  assert.equal(tcMatches.length, 2, 'iki sütun için kenarlıksız düzen tablosunda 2 <w:tc> sütunu üretilmeli');
  for (let i = 0; i < 2; i++) {
    const ps = tcMatches[i][1].match(/<w:p\b/g) || [];
    assert.equal(ps.length, 3, `sütun ${i + 1} hücresinde 3 gerçek <w:p> paragrafı olmalı`);
  }
  assert.ok(/w:ascii="Times New Roman"/.test(docXml));
});

test('tablo sayfası -> <w:tbl> gerçek Word tablosu, hücre metinleri, cellFill dolguları ve resim desteği', async () => {
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);

  // Vektör 3x2 tablo çizgileri + metinler
  const xs = [60, 260, 480];
  const topY = 760;
  const rowH = 30;
  const ysPdf = [topY, topY - rowH, topY - 2 * rowH, topY - 3 * rowH];
  for (const y of ysPdf) pagePdf.drawLine({ start: { x: xs[0], y }, end: { x: xs[2], y }, thickness: 1, color: rgb(0.5, 0.5, 0.5) });
  for (const x of xs) pagePdf.drawLine({ start: { x, y: ysPdf[0] }, end: { x, y: ysPdf[3] }, thickness: 1, color: rgb(0.5, 0.5, 0.5) });

  const labels = [
    ['Baslik A', 'Baslik B'],
    ['Satir 1 Sol', 'Satir 1 Sag'],
    ['Satir 2 Sol', 'Satir 2 Sag'],
  ];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 2; c++) {
      pagePdf.drawText(labels[r][c], { x: xs[c] + 8, y: ysPdf[r] - 20, size: 10, font, color: rgb(0, 0, 0) });
    }
  }

  const { session, page } = await makeSessionFromPdfBytes(await docPdf.save());

  // 1) Ham (düzenlenmemiş) PDF tablosu <w:tbl> olarak aktarılmalı ve hücreler metin kutusu olarak tekrarlanmamalı
  const rawFiles = readZipBytes(await buildDocx(session));
  const rawDocXml = new TextDecoder().decode(rawFiles.get('word/document.xml'));
  assert.ok(rawDocXml.includes('<w:tbl>'), 'ham PDF tablosu <w:tbl> olarak aktarılmalı');
  assert.equal((rawDocXml.match(/<wps:txbx>/g) || []).length, 0, 'tablo hücreleri metin kutusu olarak çift yazılmamalı');
  for (const row of labels) for (const txt of row) assert.ok(rawDocXml.includes(txt), `${txt} tablo hücresinde yer almalı`);

  // 2) Stil uygulanmış (tableSpec: 'ustSol' + 'mavi') tablo + eklenmiş 1x1 PNG resmi
  const uiYs = [842 - ysPdf[0], 842 - ysPdf[1], 842 - ysPdf[2], 842 - ysPdf[3]];
  const origPal = {
    headerBg: null, bodyBg: [255, 255, 255], altRowBg: null, borderColor: [147, 197, 253],
    borderWidth: 0.75, innerH: true, innerV: true, outerBorder: true, radius: 0, borderStyle: 'solid',
    noVertLines: false, headerAccent: null,
  };
  const styleProps = buildTableStyleProps('ustSol', 'mavi', origPal, null);
  const blk = page.blocks[0];
  const cellParts = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 2; c++) {
      cellParts.push({
        id: `cp_${r}_${c}`,
        kind: 'obj',
        obj: 'text',
        addedText: true,
        fontSize: 10,
        baseW: xs[c + 1] - xs[c] - 12,
        src: { x: xs[c] + 6, y: uiYs[r] + 4, w: xs[c + 1] - xs[c] - 12, h: rowH - 8 },
        full: { x: xs[c] + 6, y: uiYs[r] + 4, w: xs[c + 1] - xs[c] - 12, h: rowH - 8 },
        keep: [],
        keepG: [],
        editable: true,
        cell: { row: r, gridRow: r, col: c },
        edit: { paras: [{ text: labels[r][c], marker: false }], charSrc: [], runs: [] },
        dx: xs[c] + 6 - blk.x,
        dy: uiYs[r] + 4 - blk.y,
        dw: xs[c + 1] - xs[c] - 12,
        dh: rowH - 8,
        sc: 1,
      });
    }
  }
  blk.parts = [
    {
      id: 'tbl_grid',
      kind: 'obj',
      obj: 'deco',
      addedTable: true,
      src: { x: xs[0], y: uiYs[0], w: xs[2] - xs[0], h: uiYs[3] - uiYs[0] },
      full: { x: xs[0], y: uiYs[0], w: xs[2] - xs[0], h: uiYs[3] - uiYs[0] },
      keep: [],
      keepG: [],
      editable: false,
      dx: xs[0] - blk.x,
      dy: uiYs[0] - blk.y,
      dw: xs[2] - xs[0],
      dh: uiYs[3] - uiYs[0],
      sc: 1,
      edit: { tableSpec: { xs, ys: uiYs, gridMoved: true, ...styleProps } },
    },
    ...cellParts,
  ];
  const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  page.blocks.push({
    id: 'img_blk',
    kind: 'inserted',
    x: 60,
    y: 300,
    s: 1,
    bw: 40,
    bh: 40,
    parts: [],
    free: true,
    inserted: { type: 'image', dataUrl: tinyPngDataUrl },
  });

  const styledFiles = readZipBytes(await buildDocx(session));
  assert.ok(styledFiles.has('word/media/image1.png'), 'eklenen PNG image1.png olarak gömülmeli');
  const styledDocXml = new TextDecoder().decode(styledFiles.get('word/document.xml'));
  assert.ok(styledDocXml.includes('w:fill="BAD6FC"'), 'mavi koyu vurgulu hücre dolgusu BAD6FC w:shd olarak yazılmalı');
  assert.ok(styledDocXml.includes('<wp:inline') && styledDocXml.includes('<pic:pic>'), 'resim akışlı wp:inline + pic:pic ile yerleştirilmeli');
});

test('ortali cok satirli baslik ve kalin alt baslik -> doğrudan body içinde akışlı paragraflar, girinti yok', async () => {
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);
  const bold = await docPdf.embedFont(StandardFonts.HelveticaBold);

  // (a) Ortalı çok satırlı başlık + altında kalın alt başlık (sayfanın üst bölümünde tek parça / tek kutu olarak)
  const centerX = 297.5;
  const centeredLines = [
    { txt: 'T.C. ATATURK UNIVERSITESI', f: font, sz: 10, y: 780 },
    { txt: 'ACIK VE UZAKTAN OGRETIM FAKULTESI', f: font, sz: 10, y: 766 },
    { txt: 'SOSYAL HIZMET LISANS VE LISANS TAMAMLAMA PROGRAMLARI', f: font, sz: 10, y: 752 },
    { txt: 'FAALIYET RAPORU', f: bold, sz: 11, y: 734 },
  ];
  for (const ln of centeredLines) {
    const w = ln.f.widthOfTextAtSize(ln.txt, ln.sz);
    pagePdf.drawText(ln.txt, { x: centerX - w / 2, y: ln.y, size: ln.sz, font: ln.f, color: rgb(0, 0, 0) });
  }

  // (b) Gövde bölümünde kalın alt başlık ve girintili alt maddeler içeren tek blok
  const bodyX = 60;
  pagePdf.drawText('Katildigim gorusmeler: Ilk paragraf sola yasli satirda baslar', { x: bodyX, y: 630, size: 10, font, color: rgb(0, 0, 0) });
  pagePdf.drawText('ve burada tamamlanir.', { x: bodyX, y: 616, size: 10, font, color: rgb(0, 0, 0) });
  pagePdf.drawText('Yuruttugum Diger Mesleki Calismalar', { x: bodyX, y: 594, size: 10, font: bold, color: rgb(0, 0, 0) });
  pagePdf.drawText('Kurumsal Oryantasyon: Girintili alt madde burada yer alir', { x: bodyX + 20, y: 572, size: 10, font, color: rgb(0, 0, 0) });
  pagePdf.drawText('ve ikinci satirda biter.', { x: bodyX + 20, y: 558, size: 10, font, color: rgb(0, 0, 0) });

  const { session, page } = await makeSessionFromPdfBytes(await docPdf.save());
  // Her bölümü tek parça (1 blok = 1 part) halinde tutarak DOCX dışa aktarımını test et
  const headerPart = {
    id: 'p_hdr',
    kind: 'text',
    editable: true,
    src: { x: 110, y: 842 - 792, w: 380, h: 72 },
    dw: 380,
    dh: 72,
    dx: 0,
    dy: 0,
    sc: 1,
  };
  const bodyPart = {
    id: 'p_body',
    kind: 'text',
    editable: true,
    src: { x: 55, y: 842 - 642, w: 460, h: 95 },
    dw: 460,
    dh: 95,
    dx: 0,
    dy: 0,
    sc: 1,
  };
  page.blocks = [
    { id: 'b_hdr', kind: 'text', x: headerPart.src.x, y: headerPart.src.y, bw: headerPart.src.w, bh: headerPart.src.h, s: 1, parts: [headerPart] },
    { id: 'b_body', kind: 'text', x: bodyPart.src.x, y: bodyPart.src.y, bw: bodyPart.src.w, bh: bodyPart.src.h, s: 1, parts: [bodyPart] },
  ];

  const files = readZipBytes(await buildDocx(session));
  const docXml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.equal((docXml.match(/<w:txbxContent>/g) || []).length, 0, 'akışlı çıktıda metin kutusu olmamalı');

  assert.ok(!docXml.includes('w:firstLine'), 'ortalı başlıkta firstLine girintisi üretilmemeli');
  assert.ok(docXml.includes('w:val="center"'), 'ortalı başlık center hizalı olmalı');
  assert.ok(docXml.includes('T.C. ATATURK UNIVERSITESI') && docXml.includes('FAALIYET RAPORU'));
  assert.ok(docXml.includes('Yuruttugum Diger Mesleki Calismalar') && docXml.includes('Kurumsal Oryantasyon'));
});

test('OCR yama resimleri (p.inline) Word çıktısında atlanır, gerçek resimler wp:inline gömülür', async () => {
  const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const session = {
    pages: [{
      id: 'p1', srcIndex: null, w: 595, h: 842, deleted: [], erase: [],
      blocks: [{
        id: 'b1', kind: 'group', x: 50, y: 50, s: 1, bw: 200, bh: 120,
        parts: [
          { id: 'ocr_patch', kind: 'insimg', inline: true, dx: 0, dy: 0, dw: 80, dh: 20, sc: 1, img: { dataUrl: tinyPngDataUrl, iw: 80, ih: 20 } },
          { id: 'real_img', kind: 'insimg', dx: 0, dy: 40, dw: 100, dh: 60, sc: 1, img: { dataUrl: tinyPngDataUrl, iw: 100, ih: 60 } },
        ],
      }],
    }],
  };
  const files = readZipBytes(await buildDocx(session));
  assert.ok(files.has('word/media/image1.png'), 'gerçek resim gömülmeli');
  assert.ok(!files.has('word/media/image2.png'), 'p.inline OCR yaması atlanmalı');
  const xml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.equal((xml.match(/<wp:inline\b/g) || []).length, 1);
});
