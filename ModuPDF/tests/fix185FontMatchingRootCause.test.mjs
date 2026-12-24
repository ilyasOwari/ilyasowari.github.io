import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFileSync } from 'node:fs';
import { storyEditFontOf, fallbackEditFromIns } from '../src/core/insertedBlocks.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { pickVariant } from '../src/engines/text/richStyle.js';
import { resolveFontTwin, TWIN_MAP, googleRunWeight, parseGoogleFontFile } from '../src/engines/text/googleFontLoader.js';
import { getManifest, loadFallbackFont } from '../src/engines/text/fontMatch.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('fix185: unedited Story text (Carlito placeholder + editFont twin) opens in the editor with its twin, not Carlito', async () => {
  const man = await getManifest();
  const ins = {
    type: 'text', font: 'Carlito-Bold.ttf', editFont: 'gfont:Fredoka-700', size: 32, color: [1, 0.87, 0.35], align: 'center',
    paras: [{ text: 'Classroom' }, { text: 'Life' }],
  };
  assert.equal(storyEditFontOf(ins), 'gfont:Fredoka-700');
  const ed = fallbackEditFromIns(ins, man);
  const st = ed.clusters[0].paras.flatMap((p) => p.st || []).map((r) => r.s);
  assert.ok(st.length >= 2);
  for (const s of st) {
    assert.equal(s.f, 'lib:Fredoka', 'editor style font is the Fredoka twin');
    assert.equal(s.b, 1, 'bold twin weight 700 keeps Bold on');
  }
});

test('fix185: storyEditFontOf never overrides a user-chosen or non-placeholder font', () => {
  assert.equal(storyEditFontOf({ font: 'Tinos-Regular.ttf', editFont: 'gfont:Fredoka-700' }), null);
  assert.equal(storyEditFontOf({ font: 'Carlito-Regular.ttf' }), null);
  assert.equal(storyEditFontOf({ font: 'Carlito-Regular.ttf', editFont: 'Carlito-Regular.ttf' }), null);
  // an explicit font stored in the paragraph styles wins over the base style
  const man = [];
  const ed = fallbackEditFromIns({ font: 'Carlito-Bold.ttf', editFont: 'gfont:Fredoka-700', size: 20, paras: [{ text: 'Abc', st: [{ a: 0, b: 3, s: { f: 'lib:Carlito' } }] }] }, man);
  assert.equal(ed.clusters[0].paras[0].st[0].s.f, 'lib:Carlito');
});

test('fix185: inserted-text layout draws lib:<GoogleFont> and gfont base fonts with the Google twin (no Carlito fallback)', async () => {
  const L = await layoutInserted({ type: 'text', font: 'gfont:Fredoka-700', size: 32, paras: [{ text: 'Classroom Lifea', st: [{ a: 0, b: 15, s: { f: 'lib:Fredoka', b: 1 } }] }] });
  const files = new Set(L.lines.flatMap((l) => l.runs.map((r) => r.file)));
  assert.deepEqual([...files], ['gfont:Fredoka-700']);
  const L2 = await layoutInserted({ type: 'text', font: 'Carlito-Bold.ttf', size: 20, paras: [{ text: 'Maths', st: [{ a: 0, b: 5, s: { f: 'lib:Gluten', b: 1 } }] }] });
  const files2 = new Set(L2.lines.flatMap((l) => l.runs.map((r) => r.file)));
  assert.deepEqual([...files2], ['gfont:Gluten-700']);
});

test('fix185: pickVariant resolves Google families once the index is loaded (layoutInserted loads it)', async () => {
  const man = await getManifest();
  const src = await read('src/engines/text/insertedLayout.js');
  assert.match(src, /await ensureGoogleFontIndexLoaded\(\)/);
  const v = pickVariant(man, 'Fredoka', true, false);
  assert.ok(v && v.file === 'gfont:Fredoka-700', JSON.stringify(v));
});

test('fix185: Google twin runs request their own weight on screen; inline editor registers font CSS before rendering', async () => {
  assert.equal(googleRunWeight('gfont:Fredoka-700'), '700');
  assert.equal(googleRunWeight('gfont:Gluten-400'), '400');
  assert.equal(googleRunWeight('Carlito-Bold.ttf'), undefined);
  assert.deepEqual(parseGoogleFontFile('gfont:ShantellSans-700i'), { id: 'ShantellSans', weight: 700, italic: true });
  assert.match(await read('src/ui/workspace/insertedSvg.js'), /'font-weight': googleRunWeight\(r\.file\)/);
  assert.match(await read('src/ui/workspace/insertedPaint.js'), /googleRunWeight\(r\.file\)/);
  const ite = await read('src/ui/workspace/inlineTextEdit.js');
  assert.ok(ite.indexOf('setFontCss(') < ite.indexOf('const ed = new SectionEditor('), 'setFontCss before SectionEditor');
});

test('fix185: Google twin TTF loads and embeds with fontkit + pdf-lib', async () => {
  const fb = await loadFallbackFont('gfont:Fredoka-700');
  assert.ok(fb && fb.bytes && fb.bytes.length > 1000);
  const { PDFDocument } = await import('../vendor/pdf-lib.esm.min.js');
  const fontkit = (await import('../vendor/fontkit.esm.js')).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await doc.embedFont(fb.bytes, { subset: true });
  assert.ok(f.widthOfTextAtSize('Classroom Lifea', 32) > 0);
  assert.ok((await doc.save()).length > 500);
});

test('fix185: sw.js is network-first (never serves stale cached app files while online)', async () => {
  const sw = await read('sw.js');
  const fetchPart = sw.slice(sw.indexOf("addEventListener('fetch'"));
  assert.ok(fetchPart.indexOf('fetch(req)') < fetchPart.indexOf('caches.match(req)'), 'network first, cache only as offline fallback');
});

test('fix185: TWIN_MAP covers common Canva/Word/Adobe/system fonts and only targets known families', async () => {
  const man = await getManifest();
  const idx = JSON.parse(await fs.promises.readFile(new URL('../assets/fonts/font-index.json', import.meta.url), 'utf8'));
  const local = new Set(man.map((m) => m.family));
  const google = new Set(idx.map((e) => e.id));
  assert.ok(Object.keys(TWIN_MAP).length >= 150, 'expanded twin map');
  for (const [k, v] of Object.entries(TWIN_MAP)) {
    if (v.local) assert.ok(local.has(v.local), `${k}: unknown local ${v.local}`);
    if (v.google) assert.ok(google.has(v.google), `${k}: unknown google ${v.google}`);
    if (v.fallback) assert.ok(local.has(v.fallback), `${k}: unknown fallback ${v.fallback}`);
  }
  for (const [name, want] of [['Gotham-Bold', 'Montserrat'], ['ProximaNova', 'Montserrat'], ['GillSansMT', 'OpenSans'], ['Baskerville', 'EBGaramond'], ['Didot', 'PlayfairDisplay'], ['CooperBlack', 'ArchivoBlack'], ['MarkerFelt-Thin', 'PatrickHand'], ['BrushScriptMT', 'Pacifico'], ['DINAlternate-Bold', 'FiraSans'], ['FranklinGothic-Medium', 'LiberationSans']]) {
    const t = resolveFontTwin(name);
    assert.ok(t && (t.google || t.local) === want, `${name} -> ${JSON.stringify(t)}`);
  }
});

test('fix185/fix187: compact inline bar keeps cancel and has no font button; Görsel Mod exit is high contrast', async () => {
  const bar = await read('src/ui/workspace/inlineTextBar.js');
  assert.match(bar, /ite-cancel/);
  assert.doesNotMatch(bar, /ite-font-btn/);
  const mp = await read('src/styles/mobilePaket2.css');
  assert.match(mp, /\.ps-exit-btn\s*\{[^}]*color:\s*#ff8080 !important;/s);
  assert.doesNotMatch(mp, /\.ps-exit-btn\s*\{[^}]*#b91c1c/s);
});
