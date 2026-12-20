import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getAeClip, clearAeClip, setAeStageClip, setAeTextClip,
  captureStageObjects, extractMultiRangesRich, clearMultiRangesSelection, pasteStageItems,
} from '../src/ui/modals/ae/aeClipboard.js';

function makeFakeEl(tag = 'div', attrs = {}) {
  const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    children: [],
    childNodes: [],
    dataset: {},
    style: {},
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
    },
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        this.children.push(n);
        this.childNodes.push(n);
        if (typeof n === 'object') n.parentNode = this;
      }
    },
    insertBefore(node, ref) {
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
      this.childNodes = [...this.children];
      if (typeof node === 'object') node.parentNode = this;
    },
    setAttribute(k, v) { if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); },
    get textContent() {
      return this.childNodes.map((c) => (typeof c === 'string' ? c : (c.nodeType === 3 ? c.nodeValue : c.textContent))).join('');
    },
    set textContent(v) {
      this.children = [];
      this.childNodes = v ? [{ nodeType: 3, nodeValue: String(v), data: String(v), textContent: String(v) }] : [];
    },
  };
  return el;
}

test('fix92.1: stage clipboard persists across modals, captures img & photo, and preserves multi-select offsets', () => {
  clearAeClip();
  const imgObj = {
    id: 'o1', type: 'img', x: 100, y: 120, w: 80, h: 60,
    img: { dataUrl: 'data:image/png;base64,AAA=', anchor: 0, wrap: false, width: 1 },
  };
  const photoObj = {
    id: 'o2', type: 'photo', x: 200, y: 150, w: 90, h: 50,
    canvas: { width: 90, height: 50, toDataURL: () => 'data:image/png;base64,BBB=' },
  };
  const captured = captureStageObjects([imgObj, photoObj]);
  assert.equal(captured.length, 2);
  assert.equal(captured[0].dx, 0);
  assert.equal(captured[0].dy, 0);
  assert.equal(captured[1].dx, 100);
  assert.equal(captured[1].dy, 30);
  assert.equal(captured[1].img.dataUrl, 'data:image/png;base64,BBB=');

  setAeStageClip(captured, { sourceId: 1, prevOsText: '' });
  const clip = getAeClip();
  assert.equal(clip.kind, 'stage');
  assert.equal(clip.items.length, 2);
  assert.equal(clip.sourceId, 1);
});

test('fix92.2: pasteStageItems pastes cross-modal into a smaller block B, scales to fit, opens stage, and selects items', () => {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class FakeNode {}
  globalThis.Node = FakeNode;
  const mkNodeEl = (tag) => Object.setPrototypeOf(makeFakeEl(tag), FakeNode.prototype);
  globalThis.document = {
    createElement: (tag) => mkNodeEl(tag),
    createTextNode: (txt) => Object.assign(new FakeNode(), { nodeType: 3, nodeValue: txt, textContent: txt }),
  };
  try {
    const clip = getAeClip();
    const st = { sel: null, multiSel: new Set(), photoGridUi: null, insertSideMode: false };
    const guides = mkNodeEl('div');
    const stage = mkNodeEl('div');
    stage.append(guides);
    const objs = [];
    let synced = 0, snapped = 0, selectedObj = null;
    const deps = {
      R: { x: 10, y: 20, w: 120, h: 100 }, // smaller than original 190x80 group -> must scale cleanly
      stage, guides, objs, sections: [{ o: {} }], lettering: false,
      wireObjEl: () => {},
      place: () => {},
      select: (o) => { selectedObj = o; st.sel = o; },
      syncLayout: () => { synced++; },
      syncSlotBox: () => {},
      commitSnap: () => { snapped++; },
      viewCenterSpot: (w, h) => ({ x: 10 + (120 - w) / 2, y: 20 + (100 - h) / 2 }),
      markFresh: () => {},
    };

    const created = pasteStageItems(clip.items, st, deps, { sameModal: false });
    assert.equal(created.length, 2);
    assert.equal(objs.length, 2);
    assert.equal(st.insertSideMode, true, 'must open side stage automatically in a text block');
    assert.ok(synced >= 1);
    assert.ok(snapped >= 2);
    assert.ok(selectedObj === created[0]);
    assert.equal(st.multiSel.size, 2);
    // All pasted items stay inside Block B bounds R
    for (const o of created) {
      assert.ok(o.x >= 10 && o.x + o.w <= 130.5, `x out of bounds: ${o.x} + ${o.w}`);
      assert.ok(o.y >= 20 && o.y + o.h <= 120.5, `y out of bounds: ${o.y} + ${o.h}`);
    }
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
});

test('fix92.3: extractMultiRangesRich + clearMultiRangesSelection handle Ctrl+A -> Ctrl+C/X across multiple cells', () => {
  const mkParaEl = (txt) => {
    const p = makeFakeEl('div');
    p.textContent = txt;
    return p;
  };
  const makeEd = (lines) => {
    const paper = makeFakeEl('div');
    lines.forEach((l) => paper.append(mkParaEl(l)));
    let curParas = lines.map((text) => ({ text, marker: false }));
    return {
      paper,
      focused: false,
      value: () => curParas,
      setParas: (ps) => { curParas = ps; },
      focusEnd() { this.focused = true; },
    };
  };
  const ed1 = makeEd(['First cell line']);
  const ed2 = makeEd(['Second cell line']);
  const st = {
    multiRanges: [
      { ed: ed1, i0: 0, s0: 0, i1: 0, e1: 15 },
      { ed: ed2, i0: 0, s0: 0, i1: 0, e1: 16 },
    ],
  };

  const rich = extractMultiRangesRich(st.multiRanges);
  assert.ok(rich);
  assert.equal(rich.text, 'First cell line\nSecond cell line');
  setAeTextClip(rich.text, rich.paras);
  assert.equal(getAeClip().kind, 'text');
  assert.equal(getAeClip().text, 'First cell line\nSecond cell line');

  let rendered = 0, snaps = 0;
  const cleared = clearMultiRangesSelection(st, {
    commitSnap: () => { snaps++; },
    renderMultiRanges: () => { rendered++; },
  });
  assert.equal(cleared, true);
  assert.equal(st.multiRanges.length, 0);
  assert.equal(ed1.value()[0].text, '');
  assert.equal(ed2.value()[0].text, '');
  assert.equal(ed1.focused, true);
  assert.equal(rendered, 1);
  assert.equal(snaps, 2);
});

test('fix92.4: aeContextMenu & sectionEditor wire Ctrl+C/X/V, cross-modal paste, and external image paste', () => {
  const ctxSrc = fs.readFileSync('./src/ui/modals/ae/aeContextMenu.js', 'utf8');
  assert.ok(ctxSrc.includes("key === 'x'") && ctxSrc.includes("key === 'c'") && ctxSrc.includes("key === 'v'"));
  assert.ok(ctxSrc.includes("addEventListener('paste', onModalPaste, true)"));
  assert.ok(ctxSrc.includes('pasteImageBlobToStage'));
  assert.ok(!ctxSrc.includes('let copiedStageObj = null'), 'stage clipboard must be shared across modals, not local');

  const edSrc = fs.readFileSync('./src/ui/modals/sectionEditor.js', 'utf8');
  assert.ok(edSrc.includes('setAeTextClip') && edSrc.includes('getAeClip'));
});
