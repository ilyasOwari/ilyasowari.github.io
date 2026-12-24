import test from 'node:test';
import assert from 'node:assert/strict';
import { startShapePointDrag } from '../src/ui/workspace/shapeInteractions.js';

function mkNode() {
  return {
    style: {},
    dataset: {},
    classList: { add() {}, toggle() {}, remove() {} },
    querySelectorAll() { return []; },
    insertBefore() {},
    append() {},
    setAttribute() {},
    addEventListener() {},
  };
}

test('fix139: startShapePointDrag drags line, arrow, and curvedArrow endpoints diagonally without ReferenceError', () => {
  const listeners = new Map();
  globalThis.window = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  globalThis.document = {
    createElement: mkNode,
    createElementNS: mkNode,
    createTextNode: () => ({}),
  };
  for (const shape of ['line', 'arrow', 'curvedArrow']) {
    const blk = {
      id: 'b1', x: 50, y: 50, bw: 160, bh: 40, s: 1,
      inserted: {
        type: 'shape', shape,
        p1: { x: 14, y: 20 }, p2: { x: 146, y: 20 },
        ...(shape === 'curvedArrow' ? { cp: { x: 80, y: -10 } } : {}),
      },
    };
    const view = {
      z: 1,
      page: { id: 'p1', w: 595, h: 842, blocks: [blk] },
      blockEls: new Map([['b1', { el: mkNode() }]]),
      el: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      position() {},
    };
    let committed = false;
    const app = {
      hideFloating() {},
      showFloating() {},
      controller: {
        commit(pg, _k, fn) { committed = fn(pg); },
      },
    };
    const ok = startShapePointDrag({ pointerId: 1, preventDefault() {}, stopPropagation() {} }, view, app, 'b1', 'p2', null);
    assert.equal(ok, true, `startShapePointDrag failed for ${shape}`);
    // Drag p2 diagonally down-right to (260, 180)
    listeners.get('pointermove')({ pointerId: 1, clientX: 260, clientY: 180 });
    listeners.get('pointerup')({ pointerId: 1 });
    assert.equal(committed, true, `commit did not run for ${shape}`);
    assert.ok(blk.bh > 100, `diagonal drag should expand height for ${shape}, got bh=${blk.bh}`);
  }
});
