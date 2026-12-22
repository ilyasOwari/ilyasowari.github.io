// Parked Word (docx) tests split out of tests/moduRibbonStep2.test.mjs; move back to tests/ to re-enable.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { Session } from '../src/core/session.js';
import { appActions } from '../src/app/appActions.js';
import { unlockDocxFeature, lockDocxFeature } from '../src/core/devFeatures.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const groupCmds = (id) => {
  const g = RIBBON.find((x) => x.id === id);
  return (g?.items || []).flatMap((it) => (it.items || [it]).map((x) => x.cmd || it.kind)).filter(Boolean);
};

test('ModuPDF Step 2: saveAsMenu drops PNG and preserves Owari2026 Word (.docx) gate', () => {
  const shown = [];
  const fakeApp = {
    contextMenu: { show(_x, _y, items) { shown.push(items); } },
  };
  const anchor = { getBoundingClientRect: () => ({ left: 400, bottom: 80 }) };

  const store = new Map();
  globalThis.window = { innerWidth: 1280 };
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  lockDocxFeature();
  appActions.saveAsMenu.call(fakeApp, anchor);
  const lockedCmds = shown[0].filter((i) => typeof i === 'object').map((i) => i.cmd + (i.args ? ':' + i.args.type : ''));
  assert.deepEqual(lockedCmds, ['savePdfAs', 'saveImg:jpg']);

  assert.equal(unlockDocxFeature('Owari2026'), true);
  appActions.saveAsMenu.call(fakeApp, anchor);
  const unlockedCmds = shown[1].filter((i) => typeof i === 'object').map((i) => i.cmd + (i.args ? ':' + i.args.type : ''));
  assert.deepEqual(unlockedCmds, ['savePdfAs', 'saveImg:jpg', 'saveDocx', 'wordFonts']);
  lockDocxFeature();
});

