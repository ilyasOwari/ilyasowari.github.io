import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fontIsBold } from '../src/engines/text/richStyle.js';
import { assignGlyphs, makeOccludedRecTest } from '../src/ui/workspace/glyphLayer.js';
import { inMultiSelectionBounds } from '../src/ui/workspace/interactionHelpers.js';

test('fix159.1: Tek hücre yap cancel button uses mergeCellConfirmNo (Vazgeç) and tr/en stay 1:1', async () => {
  const src = readFileSync('src/ui/modals/ae/aeAdjacentMerge.js', 'utf8');
  assert.match(src, /cancelBtn\.textContent\s*=\s*t\('mergeCellConfirmNo'\)/);
  assert.doesNotMatch(src, /cancelBtn\.textContent\s*=\s*t\('cancel'\)/);
  const tr = (await import('../src/i18n/tr.js')).default;
  const en = (await import('../src/i18n/en.js')).default;
  assert.equal(tr.mergeCellConfirmNo, 'Vazgeç');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort(), 'tr.js and en.js keys stay 1:1');
});

test('fix159.2: fontIsBold trusts resolved info.style.weight instead of overriding mislabeled CFF names', () => {
  // Mislabeled CFF font downgraded to weight 400 by fonts.js must NOT be forced bold by regex
  assert.equal(fontIsBold({ baseFont: 'SATKBE+Aptos-Black', style: { weight: 400, clean: 'Aptos-Black' } }), false);
  // Real bold fonts with weight >= 600 remain bold
  assert.equal(fontIsBold({ baseFont: 'KDZFIU+Aptos-Bold', style: { weight: 700, clean: 'Aptos-Bold' } }), true);
  assert.equal(fontIsBold({ baseFont: 'Brevia-BlackItalic', style: { weight: 900, clean: 'Brevia-BlackItalic' } }), true);
  // Fallback when style.weight is absent still uses name regex
  assert.equal(fontIsBold({ baseFont: 'Helvetica-Bold' }), true);
  assert.equal(fontIsBold({ baseFont: 'Helvetica' }), false);
});

test('fix159.3: occluded glyphs are excluded from assignGlyphs and partBuilder textPred', () => {
  const pbSrc = readFileSync('src/engines/export/partBuilder.js', 'utf8');
  assert.match(pbSrc, /clippedAway\(g\)\s*\|\|\s*g\._occluded/, 'partBuilder removes occluded glyphs');

  const an = {
    M: [1, 0, 0, -1, 0, 800],
    interp: {
      glyphs: [
        { idx: 0, x: 80, y: 750, Tr: 0, _occluded: true },   // UI (80, 50) hidden under cover
        { idx: 1, x: 100, y: 730, Tr: 0, _occluded: false }, // UI (100, 70) visible header
      ],
    },
  };
  const scale = 2;
  const isOcc = makeOccludedRecTest(an, scale);
  assert.ok(isOcc, 'occluded predicate created');
  const recOcc = { m: [10, 0, 0, 10, 80 * scale, 50 * scale], d: 'M 0 0 L 1 1' };
  const recVis = { m: [10, 0, 0, 10, 100 * scale, 70 * scale], d: 'M 0 0 L 1 1' };
  const part = { src: { x: 36, y: 40, w: 480, h: 52 } };
  const { own, rest } = assignGlyphs({ recs: [recOcc, recVis], scale }, [part], null, null, isOcc);
  assert.equal((own.get(part) || []).length, 1, 'part only receives visible glyph');
  assert.equal(own.get(part)[0], recVis);
  assert.equal(rest.length, 0, 'occluded glyph does not leak into page layer');
});

test('fix159.4: right-clicking empty right interior of a single selected _outerFrame stays inside selection bounds', () => {
  const card = { id: 'card3', x: 30, y: 548, bw: 535, bh: 160, s: 1, _outerFrame: true, parts: [] };
  const page = { id: 'p1', blocks: [card] };
  const sel = { pageId: 'p1', ids: new Set(['card3']) };
  // Right-click on empty right half of selected card -> true (opens card's context menu)
  assert.equal(inMultiSelectionBounds(page, sel, { x: 460, y: 620 }, () => false), true);
  // Right-click outside selected card -> false (opens empty page menu)
  assert.equal(inMultiSelectionBounds(page, sel, { x: 460, y: 740 }, () => false), false);
  // Ghost / locked background is ignored
  assert.equal(inMultiSelectionBounds(page, sel, { x: 460, y: 620 }, () => true), false);
  // Unselected -> false
  assert.equal(inMultiSelectionBounds(page, { pageId: 'p1', ids: new Set() }, { x: 460, y: 620 }, () => false), false);
});

test('fix159.5: real PDF MEB P1 verifies Aptos-Black is regular (400) and hidden İNGİLİZCE is filtered out', async (t) => {
  const dir = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
  if (!existsSync(dir)) { t.skip('real PDF folder not present'); return; }
  const mebFile = readdirSync(dir).find((f) => f.includes('MEB') && f.endsWith('.pdf'));
  if (!mebFile) { t.skip('MEB PDF not present'); return; }
  const { Session } = await import('../src/core/session.js');
  const { openAllModels, applyTextEdit } = await import('../src/engines/text/editSession.js');
  const { matchFont } = await import('../src/engines/text/fontMatch.js');
  const { FontAvailability } = await import('../src/engines/text/fontAvail.js');
  const { buildSourceForms } = await import('../src/engines/export/partBuilder.js');
  const s = await Session.open(new Uint8Array(readFileSync(`${dir}/${mebFile}`)), 'meb.pdf');
  const p1 = s.pages[0]; s.ensurePage(p1);
  const an1 = s.analysis(0);

  // 1) SATKBE+Aptos-Black (CFF, StemV=88, FontFamily='IWHXT X+ Aptos') must be regular (400), NOT bold
  const aptosBlack = an1.interp.glyphs.find((g) => g.font && g.font.baseFont === 'SATKBE+Aptos-Black')?.font;
  assert.ok(aptosBlack, 'Aptos-Black font found on MEB P1');
  assert.equal(aptosBlack.style.weight, 400, 'mislabeled CFF Aptos-Black resolves to regular weight 400');
  assert.equal(fontIsBold(aptosBlack), false, 'fontIsBold returns false for regular CFF Aptos-Black');
  const matched = await matchFont(aptosBlack);
  assert.ok(matched && (matched.weight || 400) < 600, `fallback font must be regular, got ${matched?.file} (weight ${matched?.weight})`);

  // Real bold fonts on the same page remain bold
  const realBold = an1.interp.glyphs.find((g) => g.font && g.font.baseFont === 'KDZFIU+Aptos-Bold')?.font;
  assert.ok(realBold && fontIsBold(realBold), 'real Aptos-Bold stays bold');

  // Friendship block opens without fake bold style in Düzenle AND edits render in regular fallback (never ArchivoBlack)
  const frBlk = p1.blocks.find((b) => b.y > 500 && b.y < 520 && b.bw > 400);
  const models = openAllModels(an1, frBlk.parts[0]);
  const anyBold = models.some((m) => m.paras.some((p) => (p.st || []).some((r) => r.s && r.s.b)));
  assert.equal(anyBold, false, 'Friendship block lines do not falsely light up Bold');
  const avail = new FontAvailability(s.workDoc);
  const editedParas = models[0].paras.map((p, i) => (i === 3 ? { ...p, text: p.text + 'NH' } : { ...p }));
  const editRes = await applyTextEdit({ an: an1, part: frBlk.parts[0], model: models[0], paras: editedParas, avail });
  assert.ok(editRes.edit.runs.length > 0, 'edited paragraph produces runs');
  assert.ok(editRes.edit.runs.every((r) => !/Black|Bold/i.test(r.font || '') && !r.synB), `edited runs stay regular, got: ${editRes.edit.runs.map((r) => r.font).join(', ')}`);

  // 2) Top header block buildSourceForms drops all occluded glyphs (İNGİLİZCE)
  const hdrBlk = p1.blocks.find((b) => b.y < 100 && b.bw > 300);
  assert.ok(hdrBlk, 'top header block found');
  const forms = buildSourceForms(s.workDoc, an1, hdrBlk.parts[0]);
  assert.ok(forms && forms.text, 'header text form built');
  const occTest = makeOccludedRecTest(an1, 2);
  assert.ok(occTest, 'MEB P1 occluded glyph tester created');
  const hiddenG0 = an1.interp.glyphs[0];
  const gx = an1.M[0] * hiddenG0.x + an1.M[2] * hiddenG0.y + an1.M[4];
  const gy = an1.M[1] * hiddenG0.x + an1.M[3] * hiddenG0.y + an1.M[5];
  assert.equal(occTest({ m: [10, 0, 0, 10, gx * 2, gy * 2] }), true, 'hidden İNGİLİZCE glyph is filtered out');
});

test('fix159.6: edited JS files stay <= 750 lines', () => {
  for (const f of [
    'src/ui/modals/ae/aeAdjacentMerge.js',
    'src/engines/pdf/fonts.js',
    'src/engines/text/richStyle.js',
    'src/engines/export/partBuilder.js',
    'src/ui/workspace/glyphLayer.js',
    'src/ui/workspace/pdfPageView.js',
    'src/ui/workspace/interactionHelpers.js',
  ]) {
    const lines = readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 750, `${f} has ${lines} lines (limit 750)`);
  }
});
