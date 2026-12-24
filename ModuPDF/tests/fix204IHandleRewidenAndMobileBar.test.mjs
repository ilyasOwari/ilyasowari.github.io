// fix204: '|' width handles - narrowing then widening back restores the original lines AND
// height; widening with the left handle then dragging back does not wrap before the handle
// reaches the text. Mobile inline format bar hugs its content (gaps only, same button sizes).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { openAllModels } from '../src/engines/text/editSession.js';
import { reflowPdfTextBlockWidth } from '../src/ui/workspace/pdfTextWidthResize.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };
const PDF = '/workspace/fix197/pdf2.pdf';
const HAVE = fs.existsSync(PDF);

async function setup() {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(PDF)));
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const session = { workDoc: doc, ensurePage() {}, analysis() { return an; }, fontById() { return null; } };
  const mk = () => ({ id: 'p0', srcIndex: 0, w: an.geo.width, h: an.geo.height, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] });
  const app = { session, controller: { s: {}, commit(p, l, fn) { return fn(p); } } };
  const find = (pg, tag) => pg.blocks.find((b) => { try { return openAllModels(an, b.parts[0]).map((m) => m.paras.map((p) => p.text).join(' ')).join(' ').includes(tag); } catch { return false; } });
  return { an, mk, app, find };
}
const state = (pg, id) => {
  const b = pg.blocks.find((x) => x.id === id);
  const p = b.parts[0];
  const ys = new Set(); let x0 = Infinity;
  for (const r of (p.edit && p.edit.runs) || []) if ((r.text || '').trim()) { ys.add(r.y.toFixed(1)); x0 = Math.min(x0, r.x); }
  return { b, x: b.x, right: b.x + b.bw, bw: b.bw, bh: b.bh, lines: ys.size, textX: x0 };
};
async function seq(S, tag, steps) {
  const pg = S.mk();
  const b0 = S.find(pg, tag);
  const orig = { x: b0.x, bw: b0.bw, bh: b0.bh, right: b0.x + b0.bw };
  let id = b0.id; const out = [];
  for (const [f, hd] of steps) {
    const n = await reflowPdfTextBlockWidth(S.app, pg, id, typeof f === 'number' && f < 5 ? orig.bw * f : f, hd);
    assert.ok(n, tag + ' resize ' + f + hd);
    id = n; out.push(state(pg, id));
  }
  return { orig, out };
}

test('fix204.1: narrow to 3-5+ lines then widen back restores the original lines and the box height shrinks back', { skip: !HAVE && 'PDF not present' }, async () => {
  const S = await setup();
  for (const hd of ['e', 'w']) {
    const { orig, out } = await seq(S, 'organise the assembly', [[0.5, hd], [0.25, hd], [1.0, hd], [0.5, hd], [1.0, hd]]);
    assert.ok(out[0].lines >= 3 && out[0].bh > orig.bh + 15, hd + ': narrow wraps to 3+ lines and grows: ' + out[0].lines + ' ' + out[0].bh.toFixed(1));
    assert.ok(out[1].lines >= 5 && out[1].bh > out[0].bh, hd + ': narrower grows more');
    for (const i of [2, 4]) {
      assert.ok(out[i].bh <= orig.bh + 0.5, hd + ': height back to original after widening (' + out[i].bh.toFixed(1) + ' vs ' + orig.bh.toFixed(1) + ')');
      assert.ok(out[i].lines <= 2, hd + ': unwrapped to original lines, got ' + out[i].lines);
    }
    assert.ok(out[3].lines >= 3, hd + ': narrowing again still wraps');
  }
});

test('fix204.2: widening with the left "|" handle and dragging back does not wrap while the box is still wider than the text', { skip: !HAVE && 'PDF not present' }, async () => {
  const S = await setup();
  for (const tag of ['organise the assembly', 'Sınıf  Yabancı']) {
    const { orig, out } = await seq(S, tag, [[2, 'w'], [1.25, 'w'], [1.005, 'w']]);
    for (const [i, st] of out.entries()) {
      assert.ok(Math.abs(st.right - orig.right) < 0.01, tag + ': left handle keeps the right edge');
      assert.ok(st.bh <= orig.bh + 1.5, tag + ' step ' + i + ': no premature wrap/growth, bh ' + st.bh.toFixed(1) + ' vs ' + orig.bh.toFixed(1));
    }
    if (tag.startsWith('organise')) for (const st of out) assert.ok(Math.abs(st.textX - (orig.x + 1.2)) < 0.6, 'left-aligned text stays at its natural left, got ' + st.textX.toFixed(2));
    // right handle unchanged: wide then back to original width keeps the layout
    const r = await seq(S, tag, [[2, 'e'], [1.005, 'e']]);
    assert.ok(r.out[1].bh <= orig.bh + 1.5, tag + ': right handle wide -> back keeps height');
  }
});

test('fix204.3: left-handle narrowing followed by the right handle keeps the shifted text at the left edge', { skip: !HAVE && 'PDF not present' }, async () => {
  const S = await setup();
  const { out } = await seq(S, 'organise the assembly', [[150, 'w'], [120, 'w'], [100, 'e']]);
  assert.ok(Math.abs(out[1].textX - (out[1].x + 1.2)) < 0.6, 'second left narrowing moves text with the left edge');
  assert.ok(Math.abs(out[2].textX - (out[1].x + 1.2)) < 0.6, 'right handle keeps the left edge and the text there');
});

test('fix204.4: mobile inline format bar is fit-content and centred, button sizes unchanged, desktop untouched', () => {
  const css = read('src/styles/inlineTextEdit.css');
  const i = css.indexOf('/* fix204');
  assert.ok(i > 0, 'fix204 block present');
  const blk = css.slice(i);
  assert.match(blk, /body\.mobile-ui \.ite-bar-mobile \{[^}]*width: max-content/);
  assert.match(blk, /left: 50% !important/);
  assert.match(blk, /translateX\(-50%\)/);
  assert.doesNotMatch(blk, /(^|[^-])(height|min-width|font-size):/m, 'button/icon sizes not changed');
  assert.match(css, /body\.mobile-ui \.ite-bar-mobile \.ite-btn \{\s*height: 34px;\s*min-width: 34px;/);
  assert.ok(!/\.ite-bar \{[^}]*max-content/.test(css), 'desktop bar unchanged');
  for (const sel of blk.match(/^[^{]+\{/gm) || []) assert.match(sel, /body\.mobile-ui/, 'only mobile selectors: ' + sel);
});

test('fix204.5: touched sources stay within 750 lines', () => {
  for (const f of ['src/ui/workspace/pdfTextWidthResize.js', 'src/styles/inlineTextEdit.css', 'src/ui/workspace/inlineTextEdit.js']) assert.ok(lineCount(f) <= 750, f);
});
