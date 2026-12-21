import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StoryQueue } from '../src/app/storyQueue.js';

test('fix116.1: aeVerify never calls session.analysis() inside a page-scan loop (no LRU eviction freeze)', () => {
  const src = fs.readFileSync('src/ui/modals/ae/aeVerify.js', 'utf8');
  const codeOnly = src.replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(codeOnly, /s\.analysis\s*\(/, 'aeVerify must use pageHint or read-only s.analyses.get, never s.analysis()');
  assert.match(codeOnly, /s\.analyses\.get\(p\.srcIndex\)\s*===\s*an/);
  assert.match(codeOnly, /const alive = \(\) => !st\.closed/);
});

test('fix116.2: Session.analyzeAllInBackground pauses for the actual .modal-back class (not .modal-backdrop)', () => {
  const modalSrc = fs.readFileSync('src/ui/common/modal.js', 'utf8');
  const sessSrc = fs.readFileSync('src/core/session.js', 'utf8');
  assert.match(modalSrc, /class:\s*'modal-back'/);
  assert.match(sessSrc, /querySelector\('\.modal-back'\)/);
  assert.doesNotMatch(sessSrc, /\.modal-backdrop/);
});

test('fix116.3: StoryQueue pauses when .modal-back is open and unblocks cleanly on cancel/reset', async () => {
  const q = new StoryQueue({ session: { pages: [] } }, { yieldMs: 0, autoTrickle: false });
  const prevDoc = globalThis.document;
  try {
    globalThis.document = { querySelector: (sel) => (sel === '.modal-back' ? {} : null) };
    assert.equal(q._isUiBlocked(), true);
    globalThis.document = { querySelector: () => null };
    assert.equal(q._isUiBlocked(), false);
  } finally {
    globalThis.document = prevDoc;
  }
  q.setUiPaused(true);
  let unblocked = false;
  const p = q._waitWhileUiPaused(q.sessionToken).then(() => { unblocked = true; });
  q.cancel();
  await p;
  assert.equal(unblocked, true);
});
