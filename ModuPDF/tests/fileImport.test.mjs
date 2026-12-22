import test from 'node:test';
import assert from 'node:assert/strict';
import { isImageFile, fitImageIntoA4, buildA4ImagePage, A4_W, A4_H } from '../src/engines/import/imageImport.js';
import { useImageStore, ImageStore } from '../src/core/imageStore.js';

function makeStoredZip(entries) {
  const enc = new TextEncoder();
  const parts = [];
  const cd = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameB = enc.encode(name);
    const dataB = typeof content === 'string' ? enc.encode(content) : content;
    const lh = new Uint8Array(30 + nameB.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(8, 0, true); // stored
    ldv.setUint32(18, dataB.length, true);
    ldv.setUint32(22, dataB.length, true);
    ldv.setUint16(26, nameB.length, true);
    lh.set(nameB, 30);
    parts.push(lh, dataB);

    const ch = new Uint8Array(46 + nameB.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint32(20, dataB.length, true);
    cdv.setUint32(24, dataB.length, true);
    cdv.setUint16(28, nameB.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameB, 46);
    cd.push(ch);
    offset += lh.length + dataB.length;
  }
  const cdSize = cd.reduce((s, b) => s + b.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);
  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let p = 0;
  for (const b of [...parts, ...cd, eocd]) { out.set(b, p); p += b.length; }
  return out;
}

test('isImageFile & buildA4ImagePage place wide/tall images proportionally onto standard vertical A4', () => {
  useImageStore(new ImageStore());
  assert.equal(isImageFile({ name: 'photo.webp', type: 'image/webp' }), true);
  assert.equal(isImageFile({ name: 'scan.bmp', type: '' }), true);
  assert.equal(isImageFile({ name: 'doc.pdf', type: 'application/pdf' }), false);

  const wide = fitImageIntoA4(1600, 900);
  assert.ok(Math.abs((wide.bw / wide.bh) - (1600 / 900)) < 0.02);
  assert.ok(wide.bw <= A4_W - 48 + 0.1 && wide.bh <= A4_H - 48 + 0.1);

  const pg = buildA4ImagePage('data:image/png;base64,AA==', 800, 1200);
  assert.equal(pg.w, A4_W);
  assert.equal(pg.h, A4_H);
  assert.equal(pg.srcIndex, null);
  assert.equal(pg.blocks.length, 1);
  assert.equal(pg.blocks[0].free, true);
  assert.equal(pg.blocks[0].inserted.type, 'image');
  assert.ok(pg.initial && pg.initial.blocks.length === 1);
});

