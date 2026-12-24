// Builds a PDF whose "i" letters are drawn as vector shapes (no text), the way
// some design tools export them, plus control lines that must stay untouched.
// usage: node tests/tools/makeVectorFixture.mjs out.pdf
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../../vendor/pdf-lib.esm.min.js';

export async function makeVectorFixture() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 420]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.1, 0.1, 0.12);
  // one line; letters "i" become two rectangles (stem + dot)
  const line = (text, x, y, size) => {
    for (const ch of text) {
      if (ch === 'i') {
        const u = size / 1000;
        page.drawRectangle({ x: x + 69 * u, y, width: 139 * u, height: 532 * u, color: black });
        page.drawRectangle({ x: x + 69 * u, y: y + 590 * u, width: 139 * u, height: 128 * u, color: black });
        x += font.widthOfTextAtSize('i', size);
      } else {
        page.drawText(ch, { x, y, size, font, color: black });
        x += font.widthOfTextAtSize(ch, size);
      }
    }
  };
  line('District Health Director', 40, 360, 26);
  line('Aile Hekimligi Poliklinigi', 40, 310, 26);
  // control: real text, plus an arrow icon after it and an underline
  page.drawText('Minimal Office', { x: 40, y: 250, size: 26, font, color: black });
  const w = font.widthOfTextAtSize('Minimal Office', 26);
  page.drawSvgPath('M 0 0 L 14 9 L 0 18 Z', { x: 40 + w + 8, y: 250 + 19, color: black });
  page.drawText('Second line text', { x: 40, y: 200, size: 18, font, color: black });
  page.drawRectangle({ x: 40, y: 196, width: font.widthOfTextAtSize('Second line text', 18), height: 1.2, color: black });
  return doc.save();
}

if (process.argv[1] && process.argv[1].endsWith('makeVectorFixture.mjs')) {
  fs.writeFileSync(process.argv[2] || 'vector-i.pdf', await makeVectorFixture());
}
