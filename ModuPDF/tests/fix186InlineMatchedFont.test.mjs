import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getManifest } from '../src/engines/text/fontMatch.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('fix186: inlineTextEdit handles gfont: in model.insFont and loads bundled local PFL faces', async () => {
  const ite = await read('src/ui/workspace/inlineTextEdit.js');
  assert.match(ite, /import \{ registerLibraryFaces \} from '\.\.\/modals\/richToolbar\.js'/);
  assert.match(ite, /function resolveInlineFontFile\(file, man, fonts\)/);
  assert.match(ite, /if \(isGoogleFontFile\(file\)\)/);
  assert.match(ite, /ensureGoogleFontFace\(pf\.id, pf\.weight, pf\.italic\)/);
  assert.match(ite, /registerLibraryFaces\(man\)/);
  assert.match(ite, /document\.fonts\.load\(`16px "PFL \$\{m\.family\}"`\)/);
  assert.match(ite, /else if \(model\.insFont\) \{\s*fontReady = applyMatched\(resolveInlineFontFile\(model\.insFont, man, fonts\)\)/);
  assert.match(ite, /matchFont\(primaryInfo\)\.then\(\(m\) => \(m \? applyMatched\(resolveInlineFontFile\(m\.file, man, fonts\)\)/);
  // fix187: the inline bar has no font label any more; the box still draws with the matched font.
  assert.match(ite, /ed\.paper\.style\.fontFamily = r\.css/);
  assert.doesNotMatch(ite, /setDefaultFontLabel|defaultFontLabel/);
  // manifest really has bundled families used for local PFL faces
  const man = await getManifest();
  assert.ok(man.some((m) => m.family === 'Carlito'));
});

test('fix186/fix187: inlineTextBar has no font picker; compact bar keeps apply and cancel', async () => {
  const bar = await read('src/ui/workspace/inlineTextBar.js');
  assert.doesNotMatch(bar, /ite-font|fontPop|setDefaultFontLabel|defaultFontLabel/);
  // compact bar kept
  assert.match(bar, /ite-cancel/);
  assert.match(bar, /ite-apply/);
});
