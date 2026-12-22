// Word (.docx) is parked in beklemede/word/: the app must run without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { appActions } from '../src/app/appActions.js';

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('save menu offers only PDF and JPG (no Word items)', () => {
  const shown = [];
  globalThis.window = globalThis.window || { innerWidth: 1280 };
  appActions.saveAsMenu.call({ contextMenu: { show(_x, _y, items) { shown.push(items); } } }, { getBoundingClientRect: () => ({ left: 10, bottom: 10 }) });
  const cmds = shown[0].filter((i) => typeof i === 'object').map((i) => i.cmd + (i.args ? ':' + i.args.type : ''));
  assert.deepEqual(cmds, ['savePdfAs', 'saveCompressedPdf', 'saveImg:jpg']);
});

test('no app source imports a parked Word module; file pickers do not accept .docx', () => {
  const parked = ['docxExport', 'docxTables', 'docxXml', 'zipStore', 'docxImport', 'docxMedia', 'docxZip', 'wordFonts', 'wordPrepare', 'devFeatures'];
  const re = new RegExp(`/(${parked.join('|')})\\.js['"]`);
  for (const f of walk('src').filter((x) => x.endsWith('.js'))) assert.ok(!re.test(fs.readFileSync(f, 'utf8')), f);
  assert.ok(!/\.docx/.test(fs.readFileSync('index.html', 'utf8')));
  assert.ok(!/accept:[^\n]*\.docx/.test(fs.readFileSync('src/main.js', 'utf8')));
});
