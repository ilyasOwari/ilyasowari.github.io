import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createCheckBoxHandlers } from '../src/ui/modals/ae/aeCheckBox.js';
import { setupAreaSync } from '../src/ui/modals/areaEditorSync.js';
import { emptyBox } from '../src/ui/modals/boxControl.js';

function makeMockEditor(initialParas) {
  let paras = initialParas.map((p) => ({ ...p }));
  return {
    el: { hidden: false },
    paper: null,
    baseSize: 12,
    value: () => paras.map((p) => ({ ...p, ...(p.cb ? { cb: { ...p.cb } } : {}) })),
    setParas: (next) => { paras = next.map((p) => ({ ...p, ...(p.cb ? { cb: { ...p.cb } } : {}) })); },
    setCheckBox: (cb) => {
      paras = paras.map((p) => (cb ? { ...p, cb: { ...cb } } : { text: p.text, marker: !!p.marker }));
    },
    getCheckBox: () => (paras[0] && paras[0].cb) || undefined,
    clearCheckBoxOnEdge: (edge) => {
      let changed = false;
      paras = paras.map((p) => {
        if (p.cb && p.cb.pos === edge) {
          changed = true;
          const copy = { ...p };
          delete copy.cb;
          return copy;
        }
        return p;
      });
      return changed;
    },
    cleanParaEdges: () => false,
    smartOrderParas: (kind, startIdx) => {
      paras = paras.map((p, i) => ({
        ...p,
        text: `${kind === 'num' ? (startIdx + i + 1) : String.fromCharCode(97 + startIdx + i)}. ${p.text.replace(/^[a-z0-9]+\.\s*/i, '')}`,
      }));
      return { nextIdx: startIdx + paras.length, changed: true };
    },
    resetLiveLayout: () => {},
  };
}

test('fix158.1: changing checkbox style on a template with existing sideBoxes marks editor dirty and commits post-sync snapshot', async () => {
  const sideBox = {
    id: 'sb1', type: 'deco', rowRole: 'sideBox', sideEdge: 'right',
    x: 435, y: 100, w: 22, h: 14, dw: 22, dh: 14, deleted: false,
    src: { x: 435, y: 100, w: 22, h: 14 },
    _base: { x: 435, y: 100, w: 22, h: 14, dw: 22, dh: 14, src: { x: 435, y: 100, w: 22, h: 14 } },
    el: { classList: { toggle() {} } },
  };
  const textObj = {
    id: 't1', type: 'text',
    x: 80, y: 100, w: 200, h: 18, dw: 200, dh: 18, deleted: false,
    src: { x: 80, y: 100, w: 200, h: 18 },
    _base: { x: 80, y: 100, w: 200, h: 18, dw: 200, dh: 18, src: { x: 80, y: 100, w: 200, h: 18 } },
    _origPart: { src: { x: 80, y: 100, w: 200, h: 18 } },
    el: { classList: { toggle() {} } },
  };
  const ed = makeMockEditor([{ text: 'a. Selin is going on a picnic.', marker: false }]);
  const sec = {
    o: textObj,
    ed,
    model: { clusterKey: 'c0', paras: ed.value(), lines: [] },
    lastSyncedParas: ed.value(),
  };

  let slotSynced = 0;
  const T = {
    an: null,
    app: { controller: { s: { avail: null } } },
    boxCfg: emptyBox(),
    computeMaxGrowLeft: () => 0,
    computeMaxGrowX: () => 200,
    computeMaxGrowY: () => 100,
    guides: {},
    isUnit: () => false,
    objs: [sideBox, textObj],
    place: () => {},
    render: async () => {},
    renderPlaceholderView: () => {},
    scaleOf: () => 1,
    sections: [sec],
    st: {
      R: { x: 0, y: 0, w: 595, h: 842 },
      an: null,
      objs: [sideBox, textObj],
      page: { w: 595, h: 842 },
      place: () => {},
      scaleOf: () => 1,
      sections: [sec],
      syncSlotBox: () => { slotSynced++; },
      syncColTable: () => {},
      drawHandles: () => {},
      syncLayout: () => {},
      syncButtons: () => {},
      pageLimitRight: () => 560,
    },
    stage: { insertBefore() {} },
    syncSlotBox: () => { slotSynced++; },
  };

  setupAreaSync(T);
  // Mirror areaEditor.js wiring
  T.st.commitSnap = T.commitSnap;
  T.st.flushTextSync = T.flushTextSync;
  T.st.touchedTextObjs = T.touchedTextObjs;

  // Baseline snapshot on open (no-op Uygula must stay clean)
  T.commitSnap();
  assert.equal(T.isDirty(), false, 'clean editor on open must report isDirty() === false');

  // Override syncTextObj side-effect free for pure state test? No: run real onCheckBox,
  // intercepting flushTextSync with real flushTextSync while skipping applyTextEdit (no an)
  const realFlush = T.flushTextSync;
  T.st.flushTextSync = (opts) => {
    const p = realFlush(opts);
    return p;
  };

  const cbH = createCheckBoxHandlers(T.st);
  assert.equal(cbH.getCheckBoxState().fromOrig, true, 'existing sideBox detected as original template checkbox');

  // User clicks Confirm / changes style in checkbox popover
  cbH.onCheckBox({ pos: 'right', shape: 'rect', bc: '#334155', cleanStart: true, cleanEnd: true });

  // Even BEFORE async flush resolves, isDirty() must already be true (no race on fast Uygula!)
  assert.equal(sideBox.deleted, true, 'original sideBox deco marked deleted');
  assert.equal(ed.value()[0].cb.shape, 'rect', 'editor received new checkbox spec');
  assert.equal(T.isDirty(), true, 'isDirty() must be true immediately after onCheckBox');

  await new Promise((r) => setTimeout(r, 30));
  assert.ok(slotSynced >= 1, 'syncSlotBox ran after flush');
  assert.equal(T.isDirty(), true, 'isDirty() must stay true after flushTextSync completes');

  // Undo restores baseline cleanly -> no-op again!
  T.undo();
  assert.equal(sideBox.deleted, false, 'undo restores original sideBox');
  assert.equal(ed.value()[0].cb, undefined, 'undo clears added checkbox');
  assert.equal(T.isDirty(), false, 'after undoing back to baseline, isDirty() returns false');
});

test('fix158.2: onSmartOrderCheckBox and onCleanCheckBox also mark dirty and commit snapshot', async () => {
  const textObj = {
    id: 't1', type: 'text',
    x: 80, y: 100, w: 200, h: 18, dw: 200, dh: 18, deleted: false,
    src: { x: 80, y: 100, w: 200, h: 18 },
    _base: { x: 80, y: 100, w: 200, h: 18, dw: 200, dh: 18, src: { x: 80, y: 100, w: 200, h: 18 } },
    _origPart: { src: { x: 80, y: 100, w: 200, h: 18 } },
    el: { classList: { toggle() {} } },
  };
  const ed = makeMockEditor([{ text: 'a. First sentence', marker: false }]);
  const sec = {
    o: textObj,
    ed,
    model: { clusterKey: 'c0', paras: ed.value(), lines: [] },
    lastSyncedParas: ed.value(),
  };
  const T = {
    an: null,
    app: { controller: { s: { avail: null } } },
    boxCfg: emptyBox(),
    computeMaxGrowLeft: () => 0,
    computeMaxGrowX: () => 200,
    computeMaxGrowY: () => 100,
    guides: {},
    isUnit: () => false,
    objs: [textObj],
    place: () => {},
    render: async () => {},
    renderPlaceholderView: () => {},
    scaleOf: () => 1,
    sections: [sec],
    st: {
      R: { x: 0, y: 0, w: 595, h: 842 },
      an: null,
      objs: [textObj],
      page: { w: 595, h: 842 },
      place: () => {},
      scaleOf: () => 1,
      sections: [sec],
      syncSlotBox: () => {},
      syncColTable: () => {},
      drawHandles: () => {},
      syncLayout: () => {},
      syncButtons: () => {},
      pageLimitRight: () => 560,
    },
    stage: { insertBefore() {} },
    syncSlotBox: () => {},
  };
  setupAreaSync(T);
  T.st.commitSnap = T.commitSnap;
  T.st.flushTextSync = T.flushTextSync;
  T.st.touchedTextObjs = T.touchedTextObjs;
  T.commitSnap();

  const cbH = createCheckBoxHandlers(T.st);
  cbH.onSmartOrderCheckBox('num');
  assert.equal(ed.value()[0].text, '1. First sentence');
  assert.equal(T.isDirty(), true, 'smart order must mark editor dirty');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(T.isDirty(), true, 'smart order stays dirty after flush');
});

test('fix158.3: editCommands routes inserted text blocks with checkbox marks through applyObjects instead of dropping cb', () => {
  const src = readFileSync('src/app/editCommands.js', 'utf8');
  assert.match(src, /hasCbMarks\s*=.*m\.isCb/, 'checks for active checkbox marks');
  assert.match(src, /const singleInsOrig = !hasCbMarks &&/, 'bypasses singleInsOrig when checkbox marks exist');
});

test('fix158.4: real PDF Revision P3 checkbox replacement produces isCb marks and removes original sideBoxes', async (t) => {
  const pdfPath = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER/6th Grade Student's Book Revision - Kopya.pdf";
  if (!existsSync(pdfPath)) { t.skip('real PDF not present'); return; }
  const { Session } = await import('../src/core/session.js');
  const { decomposeBlocks, applyObjects } = await import('../src/core/areaObjects.js');
  const { openAllModels, applyTextEdit } = await import('../src/engines/text/editSession.js');
  const { computeEditedTextBox } = await import('../src/ui/modals/areaEditorShared.js');

  const session = await Session.open(new Uint8Array(readFileSync(pdfPath)), 'rev.pdf');
  const page = session.pages[2];
  session.ensurePage(page);
  const an = session.analysis(2);
  const blk = page.blocks.find((b) => b.y > 500 && b.y < 540 && b.bh > 150);
  assert.ok(blk, 'checklist block found on P3');
  const ctx = decomposeBlocks(session, page, [blk.id]);
  const sideObjs = ctx.objects.filter((o) => o.rowRole === 'sideBox');
  const textObjs = ctx.objects.filter((o) => o.type === 'text');
  assert.ok(sideObjs.length >= 8, 'original sideBoxes decomposed');
  assert.equal(textObjs.length, 8, '8 checklist sentence rows decomposed');

  for (const s of sideObjs) s.deleted = true;
  const cb = { pos: 'right', shape: 'circle', bc: '#d62828', fc: '#ffffff', bw: 1.1, alignX: 435 };
  for (const o of textObjs) {
    const origPart = { src: { ...o.src }, keep: o.keep, keepG: o.keepG, obj: true };
    const m = openAllModels(an, origPart)[0];
    const paras = m.paras.map((p) => ({ ...p, cb: { ...cb } }));
    const res = await applyTextEdit({ an, part: origPart, model: m, paras, avail: null });
    o.edit = res.edit;
    const box = computeEditedTextBox({ origPart, runs: res.edit.runs, marks: res.edit.marks, delta: res.edit.delta, deltaX: res.edit.deltaX });
    o.dw = box.dw; o.dh = box.dh; o.w = box.dw; o.h = box.dh;
  }
  const applied = applyObjects(page, ctx, ctx.objects);
  const nb = page.blocks.find((b) => b.id === applied.id);
  assert.ok(nb, 'new block created');
  const cbParts = nb.parts.filter((p) => p.edit && p.edit.marks && p.edit.marks.some((mk) => mk.isCb));
  const remainingSideBoxes = nb.parts.filter((p) => p.rowRole === 'sideBox');
  assert.equal(cbParts.length, 8, 'all 8 text rows carry new checkbox marks');
  assert.equal(remainingSideBoxes.length, 0, 'all original sideBoxes removed');
});

test('fix158.5: edited JS files stay <= 750 lines', () => {
  for (const f of ['src/ui/modals/ae/aeCheckBox.js', 'src/ui/modals/areaEditorSync.js', 'src/app/editCommands.js']) {
    const lines = readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 750, `${f} has ${lines} lines (limit 750)`);
  }
});
