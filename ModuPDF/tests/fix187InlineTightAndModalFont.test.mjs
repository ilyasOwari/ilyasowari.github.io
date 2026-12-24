import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { matchedFontLabelOf, matchedFontLabelOfEditors } from '../src/ui/modals/matchedFontLabel.js';
import { makeGoogleFontFile } from '../src/engines/text/googleFontLoader.js';
import { computeInlineFitFontSize } from '../src/ui/workspace/inlineTextEdit.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('fix187: inline quick-edit box uses tight line spacing (only scoped to .ite-host)', async () => {
  const css = await read('src/styles/inlineTextEdit.css');
  assert.match(css, /\.ite-host \.te-paper\s*\{[^}]*min-height:\s*1\.06em;[^}]*line-height:\s*1\.06;/s);
  assert.doesNotMatch(css, /\.ite-host \.te-paper\s*\{[^}]*line-height:\s*1\.28;/s);
  assert.match(css, /\.ite-host \.te-para\s*\{[^}]*min-height:\s*1\.06em;[^}]*margin:\s*0;[^}]*line-height:\s*1\.06;/s);
  const modals = await read('src/styles/modals.css');
  assert.match(modals, /\.te-para \{ position: relative; min-height: 1\.35em; margin: 0 0 2px;/);
});

test('fix187: inline bar has no font dropdown; keeps B/I/U, size, color, apply, cancel', async () => {
  const bar = await read('src/ui/workspace/inlineTextBar.js');
  assert.doesNotMatch(bar, /ite-font|fontPop|fontBtn|closeFontPop|setDefaultFontLabel/);
  for (const id of ['ite-size-minus', 'ite-size-val', 'ite-size-plus', 'ite-color', 'ite-apply', 'ite-cancel']) assert.ok(bar.includes(`'${id}'`), id);
  for (const k of ["mkToggle('b'", "mkToggle('i'", "mkToggle('u'"]) assert.ok(bar.includes(k), k);
  assert.match(bar, /bB, bI, bU,\s*h\('span', \{ class: 'ite-sep' \}\),\s*sizeMinus, sizeLabel, sizePlus,/);
  const ite = await read('src/ui/workspace/inlineTextEdit.js');
  assert.doesNotMatch(ite, /closeFontPop|setDefaultFontLabel|defaultFontLabel/);
  // matched font still applied to the inline editing box
  assert.match(ite, /ed\.paper\.style\.fontFamily = r\.css/);
  assert.match(ite, /matchFont\(primaryInfo\)\.then\(\(m\) => \(m \? applyMatched\(resolveInlineFontFile\(m\.file, man, fonts\)\)/);
});

test('fix187: modal toolbar shows the matched font label instead of rtFontDefault, reset option unchanged', async () => {
  const rt = await read('src/ui/modals/richToolbar.js');
  assert.match(rt, /import \{ matchedFontLabelOfEditors \} from '\.\/matchedFontLabel\.js'/);
  assert.match(rt, /const nameOf = \(id, ts = null\) => .*matchedLabelFor\(ts \|\| targets\(\)\) \|\| t\('rtFontDefault'\)/);
  assert.match(rt, /fontLabel\.textContent = nameOf\(s\.f \|\| null\);/);
  assert.match(rt, /fontLabel\.textContent = nameOf\(f \|\| null, ts\);/);
  // dropdown "reset to original" item still present and still clears the font
  assert.ok(rt.includes("rt-font-item rt-font-def"));
  assert.match(rt, /runAll\(\{ font: null \}\); \} \}, t\('rtFontDefault'\)\)/);
});

test('fix187: matched label resolves inserted / Story fonts and falls back safely', async () => {
  const fonts = { orig: [], lib: [{ id: 'lib:Fredoka', family: 'Fredoka', name: 'Fredoka' }, { id: 'lib:Carlito', family: 'Carlito', name: 'Carlito' }] };
  const man = [{ file: 'Carlito-Regular.ttf', family: 'Carlito' }];
  // Story text: single lib:<Family> style font wins over the insFont placeholder
  const story = { paras: [{ text: 'Sciences', st: [{ a: 0, b: 8, s: { f: 'lib:Fredoka' } }] }], insFont: 'Carlito-Regular.ttf' };
  assert.equal(await matchedFontLabelOf(story, fonts, man), 'Fredoka');
  // inserted text without style font: model.insFont (bundled file or gfont:)
  assert.equal(await matchedFontLabelOf({ paras: [{ text: 'a', st: [] }], insFont: 'Carlito-Regular.ttf' }, fonts, man), 'Carlito');
  assert.equal(await matchedFontLabelOf({ paras: [], insFont: makeGoogleFontFile('Nunito', 400, false) }, fonts, man), 'Nunito');
  // mixed style fonts -> null (caller shows "Orijinal Yazı Tipi")
  const mixed = { paras: [{ text: 'ab', st: [{ s: { f: 'lib:Fredoka' } }, { s: { f: 'lib:Carlito' } }] }] };
  assert.equal(await matchedFontLabelOf(mixed, fonts, man), null);
  assert.equal(await matchedFontLabelOf(null, fonts, man), null);
  assert.equal(await matchedFontLabelOf({ paras: [] }, fonts, man), null);
  // several editors: agree -> label, differ -> null
  assert.equal(await matchedFontLabelOfEditors([{ model: story }, { model: { paras: [], insFont: makeGoogleFontFile('Fredoka', 700, false) } }], fonts, man), 'Fredoka');
  assert.equal(await matchedFontLabelOfEditors([{ model: story }, { model: { paras: [], insFont: 'Carlito-Regular.ttf' } }], fonts, man), null);
  assert.equal(await matchedFontLabelOfEditors([], fonts, man), null);
});

test('fix187 req4: inline box uses an outside outline and zero padding so text starts at the block origin', async () => {
  const css = await read('src/styles/inlineTextEdit.css');
  const host = /\.ite-host\s*\{([^}]*)\}/.exec(css)[1];
  assert.match(host, /outline:\s*2px solid #2563eb;/);
  assert.match(host, /outline-offset:\s*3px;/);
  assert.match(host, /border:\s*0;/);
  assert.match(host, /padding:\s*0(\s+2px)?;/);
  assert.doesNotMatch(host, /border:\s*2px/);
  const paper = /\.ite-host \.te-paper\s*\{([^}]*)\}/.exec(css)[1];
  assert.match(paper, /padding:\s*0(\s+2px)?;/);
});

test('fix187 req4: computeInlineFitFontSize scales to the target box, clamped to [0.65, 1.0], min 10px', () => {
  assert.equal(computeInlineFitFontSize(20, 100, 20, 100, 20), 20);
  assert.equal(computeInlineFitFontSize(20, 200, 20, 100, 20), 13);      // width overflow -> 0.65 clamp -> 13
  assert.equal(computeInlineFitFontSize(20, 100, 40, 100, 20), 13);      // height overflow -> 0.65 clamp
  assert.equal(computeInlineFitFontSize(20, 100, 25, 100, 20), 16);      // limiting ratio 0.8
  assert.equal(computeInlineFitFontSize(20, 50, 10, 100, 20), 20);     // smaller content -> 1.12 clamp
  assert.equal(computeInlineFitFontSize(12, 400, 80, 100, 20), 10);      // min 10px
  assert.equal(computeInlineFitFontSize(18, 0, 0, 100, 20), 18);         // nothing measurable -> unchanged
});

test('fix187 req4: zero-flash reveal - hidden until matched font (150 ms cap) and one-time fit are done', async () => {
  const ite = await read('src/ui/workspace/inlineTextEdit.js');
  assert.match(ite, /host\.style\.visibility = 'hidden';/);
  assert.match(ite, /bar\.el\.style\.visibility = 'hidden';/);
  assert.match(ite, /const targetW = Math\.max\(24, rect\.w \* z\), targetH = Math\.max\(12, rect\.h \* z\);/);
  assert.match(ite, /host\.style\.minWidth = targetW \+ 'px';/);
  assert.match(ite, /host\.style\.minHeight = targetH \+ 'px';/);
  assert.match(ite, /await Promise\.race\(\[fontReady, new Promise\(\(res\) => setTimeout\(res, 150\)\)\]\);/);
  // font is applied only after it is loaded and only before reveal
  assert.match(ite, /await r\.load\(\);[\s\S]{0,120}if \(closed \|\| revealed\) return;\s*ed\.paper\.style\.fontFamily = r\.css;/);
  const wait = ite.indexOf('await Promise.race([fontReady');
  const hide = ite.indexOf("blockDomEl.classList.add('ite-source-hidden')");
  const show = ite.indexOf("host.style.visibility = '';");
  const focus = ite.indexOf('ed.paper.focus(', wait);
  const repos = ite.indexOf('reposition();', wait);
  assert.ok(wait > 0 && hide > wait && show > hide && focus > show && repos > focus, 'reveal order');
  assert.equal(ite.split("blockDomEl.classList.add('ite-source-hidden')").length - 1, 1);
  // fit happens while hidden, before reveal, and never mutates model / baseSize / styles
  const fit = ite.indexOf('computeInlineFitFontSize(px, m.w, m.h, fitW, targetH)');
  assert.ok(fit > wait && fit < hide);
  const fitBlock = ite.slice(wait, hide);
  assert.doesNotMatch(fitBlock, /baseSize\s*=|model\.paras\s*=|\.st\.sz|s\.z\s*=/);
});
