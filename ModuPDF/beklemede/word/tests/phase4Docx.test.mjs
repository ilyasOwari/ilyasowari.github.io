import test from 'node:test';
import assert from 'node:assert/strict';
import { readZipBytes } from '../src/engines/export/zipStore.js';
import { buildDocx } from '../src/engines/export/docxExport.js';
import { isDocxEnabled, verifyDocxPassword, unlockDocxFeature, lockDocxFeature } from '../src/core/devFeatures.js';
import { buildTableStyleProps } from '../src/core/tableStyle.js';

function makeMemStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('devFeatures: Word export is locked by default, rejects wrong password, unlocks with Owari2026 and relocks cleanly', () => {
  const st = makeMemStorage();
  assert.equal(isDocxEnabled(st), false);
  assert.equal(verifyDocxPassword('yanlis-sifre'), false);
  assert.equal(unlockDocxFeature('123456', st), false);
  assert.equal(isDocxEnabled(st), false);

  assert.equal(verifyDocxPassword('Owari2026'), true);
  assert.equal(unlockDocxFeature('Owari2026', st), true);
  assert.equal(isDocxEnabled(st), true);

  lockDocxFeature(st);
  assert.equal(isDocxEnabled(st), false);
});

test('buildDocx V2: skips _cleanBg paper sheet and keeps dark ocrBgHex banner shading & box borders', async () => {
  const session = {
    pages: [{
      id: 'p1', srcIndex: null, w: 595, h: 842, deleted: [], erase: [],
      blocks: [
        {
          id: 'bg_clean', kind: 'inserted', x: 0, y: 0, s: 1, bw: 595, bh: 842,
          parts: [], free: true, behind: true, _cleanBg: true,
          inserted: { type: 'image', dataUrl: tinyPngDataUrl },
        },
        {
          id: 'hdr_dark', kind: 'inserted', x: 40, y: 60, s: 1, bw: 515, bh: 28,
          parts: [], _ocrBlock: true, ocrBgHex: '#1e1e1e',
          inserted: {
            type: 'text',
            paras: [{ text: 'ÖĞRENCİ VE UYGULAMA BİLGİLERİ' }],
            size: 12,
            color: [255, 255, 255],
            ocrBgHex: '#1e1e1e',
          },
        },
        {
          id: 'note_box', kind: 'inserted', x: 40, y: 120, s: 1, bw: 240, bh: 40,
          parts: [],
          inserted: {
            type: 'text',
            paras: [{ text: 'Kutu içi not' }],
            size: 11,
            color: [0, 0, 0],
            box: { bc: '#2563eb', bw: 1.5, fc: '#eff6ff', fo: 1, bo: 1 },
          },
        },
      ],
    }],
  };

  const files = readZipBytes(await buildDocx(session));
  assert.equal(files.has('word/media/image1.png'), false, '_cleanBg dev görseli Word içine gömülmemeli');
  const docXml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.ok(docXml.includes('w:fill="1E1E1E"'), 'koyu OCR başlık şeridi w:shd olarak korunmalı');
  assert.ok(docXml.includes('w:fill="EFF6FF"') && docXml.includes('w:color="2563EB"'), 'metin kutusu dolgu ve kenarlığı yazılmalı');
});

test('buildDocx V2: embeds images inside matching table cells instead of breaking tables', async () => {
  const origPal = {
    headerBg: [30, 30, 30], bodyBg: [255, 255, 255], altRowBg: null, borderColor: [148, 163, 184],
    borderWidth: 0.75, innerH: true, innerV: true, outerBorder: true, radius: 0, borderStyle: 'solid',
    noVertLines: false, headerAccent: null, cellFills: [[[30, 30, 30], [30, 30, 30]], [null, null]],
  };
  const sp = buildTableStyleProps(null, 'orijinal', origPal);
  const xs = [40, 260, 540], ys = [100, 130, 220];

  const session = {
    pages: [{
      id: 'p1', srcIndex: null, w: 595, h: 842, deleted: [], erase: [],
      blocks: [{
        id: 'tbl1', kind: 'group', x: 40, y: 100, s: 1, bw: 500, bh: 120,
        parts: [
          {
            id: 'grid', kind: 'obj', obj: 'deco', addedTable: true,
            src: { x: 40, y: 100, w: 500, h: 120 }, full: { x: 40, y: 100, w: 500, h: 120 },
            dx: 0, dy: 0, dw: 500, dh: 120, sc: 1, editable: false,
            edit: { tableSpec: { xs, ys, gridMoved: true, ...sp } },
          },
          {
            id: 'cell_txt', kind: 'obj', obj: 'text', addedText: true,
            src: { x: 46, y: 136, w: 200, h: 20 }, full: { x: 46, y: 136, w: 200, h: 20 },
            dx: 6, dy: 36, dw: 200, dh: 20, sc: 1, editable: true,
            cell: { row: 1, gridRow: 1, col: 0 },
            edit: { paras: [{ text: 'Sol hücre', marker: false }], charSrc: [], runs: [] },
          },
          {
            id: 'cell_sig', kind: 'insimg',
            dx: 280, dy: 40, dw: 120, dh: 50, sc: 1, editable: false,
            img: { dataUrl: tinyPngDataUrl, iw: 120, ih: 50 },
          },
        ],
      }],
    }],
  };

  const files = readZipBytes(await buildDocx(session));
  assert.ok(files.has('word/media/image1.png'), 'hücre içi görsel gömülmeli');
  const xml = new TextDecoder().decode(files.get('word/document.xml'));
  // Tablo içinde resim yalnızca ilgili <w:tc> içinde olmalı (tablo dışı ekstra <wp:inline> yok)
  const tblMatch = xml.match(/<w:tbl>[\s\S]*<\/w:tbl>/);
  assert.ok(tblMatch, 'gerçek Word tablosu üretilmeli');
  assert.ok(tblMatch[0].includes('<wp:inline'), 'görsel <w:tbl> hücresinin içine yerleştirilmeli');
  assert.equal((xml.match(/<wp:inline\b/g) || []).length, 1);
});

test('buildDocx V2: supports superscript/subscript vertAlign, clickable hyperlinks, and wide side-by-side gap spacers', async () => {
  const session = {
    pages: [{
      id: 'p1', srcIndex: null, w: 595, h: 842, deleted: [], erase: [],
      blocks: [
        {
          id: 'link_blk', kind: 'inserted', x: 40, y: 80, s: 1, bw: 200, bh: 40,
          parts: [],
          inserted: {
            type: 'text',
            paras: [{
              text: 'H2O sitesi',
              st: [
                { a: 1, b: 2, s: { v: 'sub' } },
                { a: 4, b: 10, s: { link: 'https://example.org', u: 1 } },
              ],
            }],
            size: 11,
            color: [0, 0, 0],
          },
        },
        // Wide gap on same horizontal band: left col x=40..180, right col x=380..540 (gap = 200pt >= 72pt)
        {
          id: 'sig_left', kind: 'inserted', x: 40, y: 200, s: 1, bw: 140, bh: 30,
          parts: [], inserted: { type: 'text', paras: [{ text: 'Hazırlayan' }], size: 11, color: [0, 0, 0] },
        },
        {
          id: 'sig_right', kind: 'inserted', x: 380, y: 200, s: 1, bw: 160, bh: 30,
          parts: [], inserted: { type: 'text', paras: [{ text: 'Onaylayan Yetkili' }], size: 11, color: [0, 0, 0] },
        },
      ],
    }],
  };

  const files = readZipBytes(await buildDocx(session));
  const relsXml = new TextDecoder().decode(files.get('word/_rels/document.xml.rels'));
  assert.ok(relsXml.includes('Target="https://example.org"') && relsXml.includes('TargetMode="External"'));
  const xml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.ok(xml.includes('<w:vertAlign w:val="subscript"/>'), 'gerçek subscript XML etiketi üretilmeli');
  assert.ok(xml.includes('<w:hyperlink r:id="rIdLink1"'), 'tıklanabilir hyperlink XML etiketi üretilmeli');
  const tcCount = (xml.match(/<w:tc>/g) || []).length;
  assert.equal(tcCount, 3, '200pt yatay boşluk için sol + boşluk + sağ olmak üzere 3 kolonlu düzen tablosu üretilmeli');
});
