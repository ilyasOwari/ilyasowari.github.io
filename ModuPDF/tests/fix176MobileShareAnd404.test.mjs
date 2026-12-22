import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deliverDownloadBlob } from '../src/app/appActions.js';

function withMockEnv({ navigator: navMock, createObjectURL, revokeObjectURL, onClick }) {
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevDoc = globalThis.document;
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;
  const prevSetTimeout = globalThis.setTimeout;
  const clicked = [];

  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navMock });
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  globalThis.setTimeout = () => 0;
  globalThis.document = {
    body: { append() {} },
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        attrs: {},
        style: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        append() {},
        click() { clicked.push(el); if (onClick) onClick(el); },
        remove() {},
      };
      return el;
    },
  };

  return {
    clicked,
    restore() {
      if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
      globalThis.document = prevDoc;
      URL.createObjectURL = prevCreate;
      URL.revokeObjectURL = prevRevoke;
      globalThis.setTimeout = prevSetTimeout;
    },
  };
}

test('fix176.1: deliverDownloadBlob uses native Web Share Sheet on mobile when supported', async () => {
  const shared = [];
  let objUrlCalls = 0;
  const env = withMockEnv({
    navigator: {
      canShare: ({ files }) => Array.isArray(files) && files.length === 1,
      share: async (data) => { shared.push(data); },
    },
    createObjectURL: () => { objUrlCalls++; return 'blob:x'; },
    revokeObjectURL: () => {},
  });
  try {
    const res = await deliverDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'out.pdf', { preferShare: true });
    assert.equal(res, 'shared');
    assert.equal(shared.length, 1);
    assert.equal(shared[0].title, 'out.pdf');
    assert.equal(shared[0].files[0].name, 'out.pdf');
    assert.equal(objUrlCalls, 0);
  } finally { env.restore(); }
});

test('fix176.2: deliverDownloadBlob returns cancelled on AbortError without fallback download', async () => {
  let objUrlCalls = 0;
  const env = withMockEnv({
    navigator: {
      canShare: () => true,
      share: async () => { const e = new Error('cancelled'); e.name = 'AbortError'; throw e; },
    },
    createObjectURL: () => { objUrlCalls++; return 'blob:x'; },
    revokeObjectURL: () => {},
  });
  try {
    const res = await deliverDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'out.pdf', { preferShare: true });
    assert.equal(res, 'cancelled');
    assert.equal(objUrlCalls, 0);
  } finally { env.restore(); }
});

test('fix176.3: deliverDownloadBlob falls back to application/octet-stream on NotAllowedError (expired gesture)', async () => {
  const seenBlobs = [];
  const env = withMockEnv({
    navigator: {
      canShare: () => true,
      share: async () => { const e = new Error('expired'); e.name = 'NotAllowedError'; throw e; },
    },
    createObjectURL: (b) => { seenBlobs.push(b); return 'blob:safe'; },
    revokeObjectURL: () => {},
  });
  try {
    const res = await deliverDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'out.pdf', { preferShare: true });
    assert.equal(res, 'downloaded');
    assert.equal(seenBlobs.length, 1);
    assert.equal(seenBlobs[0].type, 'application/octet-stream');
    assert.equal(env.clicked[0].attrs.rel, 'noopener');
    assert.equal(env.clicked[0].attrs.download, 'out.pdf');
  } finally { env.restore(); }
});

test('fix176.4: desktop download skips Web Share and preserves application/pdf MIME type', async () => {
  let shareCalls = 0;
  const seenBlobs = [];
  const env = withMockEnv({
    navigator: {
      canShare: () => true,
      share: async () => { shareCalls++; },
    },
    createObjectURL: (b) => { seenBlobs.push(b); return 'blob:pc'; },
    revokeObjectURL: () => {},
  });
  try {
    const res = await deliverDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'pc.pdf', { preferShare: false });
    assert.equal(res, 'downloaded');
    assert.equal(shareCalls, 0);
    assert.equal(seenBlobs[0].type, 'application/pdf');
  } finally { env.restore(); }
});

test('fix176.5: 404.html redirects broken UUID paths cleanly and appActions.js stays <= 750 lines', () => {
  const html404 = fs.readFileSync('404.html', 'utf8');
  assert.match(html404, /window\.location\.replace/);
  assert.match(html404, /http-equiv="refresh"/);
  const n = fs.readFileSync('src/app/appActions.js', 'utf8').split(/\r?\n/).length;
  assert.ok(n <= 750, `appActions.js exceeded 750 lines (${n})`);
});
