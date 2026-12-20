// Builds a browser-printed (Chrome) PDF of a score table like the user's
// '1. Öğrenci Puan Özeti ve Kutucuk Dağılım Tablosu': 9 columns, thin grey
// cell borders, light header, two-line cells, small red rounded boxes with
// two-line scores inside the cells, '—' dashes, a wider total box.
// usage: node tests/tools/makeScoreTable.mjs out.pdf  (needs playwright-core + Chrome)
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const rows = [
  ['Ali Metehan Gülşen (104)', 'Sayfa 1 + Sayfa 2 Tam', ['14 / 18', '14 / 14', '15 / 15', '14 / 14', '6 / 9', '9,5 / 10', '13 / 20'], '85,5 → 86'],
  ['Zaim Ayaz Gümüş (292)', 'Sayfa 1 + Sayfa 2 Tam', ['3 / 18', '7 / 14', '10 / 15', '0 / 14', '1,5 / 9', '2,5 / 10', '0 / 20'], '24'],
  ['Rüzgar Tozoğlu (259)', 'Sayfa 1 + Sayfa 2 Tam', ['0 / 18', '0 / 14', '10 / 15', '0 / 14', '3 / 9', '0 / 10', '12 / 20'], '25'],
  ['Gülüzar', 'Yalnızca Sayfa 2', ['—', '—', '15 / 15', '6,5 / 14', '4,5 / 9', '5 / 10', '20 / 20'], '51 / 68 (S.2)'],
  ['Melek Tahmaz (210)', 'Yalnızca Sayfa 1', ['5 / 18', '0 / 14', '—', '—', '—', '—', '—'], '5 / 32 (S.1)'],
];
const head = ['Öğrenci Adı Soyadı (No)', 'Sayfa Durumu', 'S1 (18p)', 'S2 (14p)', 'S3 (15p)', 'S4 (14p)', 'S5 (9p)', 'S6 (10p)', 'S7 (20p)', 'Toplam Puan Kutusu'];
const box = (s, wide) => (s === '—' ? '—' : `<span class="b${wide ? ' w' : ''}">${s}</span>`);
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4 landscape; margin: 14mm; }
body { font-family: 'Liberation Sans', Arial, sans-serif; color: #1f2937; }
h2 { color: #1e3a8a; font-size: 16pt; margin: 0 0 8pt; }
table { border-collapse: collapse; font-size: 9.5pt; }
th, td { border: 0.75pt solid #cbd5e1; padding: 5pt 6pt; text-align: left; vertical-align: top; }
th { background: #f1f5f9; font-weight: bold; }
td:first-child { font-weight: bold; width: 70pt; } td:nth-child(2) { width: 62pt; }
td:nth-child(n+3):not(:last-child) { width: 34pt; }
.b { display: inline-block; border: 1pt solid #dc2626; border-radius: 2pt; background: #fef2f2; color: #dc2626; font-weight: bold; padding: 1pt 3pt; width: 22pt; line-height: 1.25; }
.b.w { width: 52pt; font-size: 10.5pt; border-width: 1.5pt; }
</style></head><body><h2>1. Öğrenci Puan Özeti ve Kutucuk Dağılım Tablosu</h2>
<table><tr>${head.map((h, i) => `<th style="${i > 1 && i < 9 ? 'width:34pt' : i === 9 ? 'width:62pt' : ''}">${h}</th>`).join('')}</tr>
${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td>${r[2].map((s) => `<td>${box(s)}</td>`).join('')}<td>${box(r[3], true)}</td></tr>`).join('\n')}
</table><p style="font-size:10pt">Ölçüt Hatırlatması: Toplamda buçuk çıkarsa ve e-Okul kabul etmezse toplam yukarı yuvarlanır.</p></body></html>`;

const out = process.argv[2] || 'scoretable.pdf';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setContent(html);
fs.writeFileSync(out, await page.pdf({ format: 'A4', landscape: true, printBackground: true }));
await browser.close();
console.log('wrote', out);
