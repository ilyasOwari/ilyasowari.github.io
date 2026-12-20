import test from 'node:test';
import assert from 'node:assert/strict';
import { syncSelOutline } from '../src/ui/workspace/selOutline.js';

function makeMockEl(tag = 'div', svgCount = 0) {
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    className: 'block',
    style: {},
    attrs: {},
    children,
    parentNode: null,
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { c.parentNode = this; children.push(c); return c; },
    remove() {
      if (this.parentNode) {
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
      }
    },
    querySelectorAll(sel) {
      if (sel === 'svg') return children.filter((c) => c.tagName === 'SVG');
      return [];
    },
    cloneNode(deep) {
      const c = makeMockEl(tag, 0);
      c.className = this.className;
      c.style = { ...this.style };
      if (deep) for (const ch of children) c.appendChild(ch.cloneNode(true));
      return c;
    },
  };
  for (let i = 0; i < svgCount; i++) el.appendChild(makeMockEl('svg', 0));
  return el;
}

test('syncSelOutline renders sketch ghost overlay for pure live text (zTier=4) covered by a selected visual block (zTier=1)', () => {
  const parent = makeMockEl('div');
  const picEl = makeMockEl('div', 0);
  picEl.style.zIndex = '15';
  const txtEl = makeMockEl('div', 1);
  parent.appendChild(picEl);
  parent.appendChild(txtEl);

  const picBlk = { id: 'pic1', x: 20, y: 20, bw: 300, bh: 220, s: 1, parts: [] };
  const txtBlk = { id: 'txt1', x: 60, y: 60, bw: 120, bh: 40, s: 1, parts: [] };

  const view = {
    page: { id: 'pg1', blocks: [picBlk, txtBlk] },
    app: { session: { selection: { pageId: 'pg1', ids: new Set(['pic1']) } } },
    blockEls: new Map([
      ['pic1', { el: picEl, zTier: 1 }],
      ['txt1', { el: txtEl, zTier: 4 }],
    ]),
    selOutlineEls: [],
  };

  syncSelOutline(view);
  assert.equal(view.selOutlineEls.length, 1, 'sketch outline ghost created for covered pure live text (zTier=4)');
  assert.equal(view.selOutlineEls[0].className, 'block sel-text-outline');
  assert.equal(view.selOutlineEls[0].style.zIndex, '16', 'ghost sits cleanly above selected visual block');
  assert.equal(view.selOutlineEls[0].querySelectorAll('svg').length, 1, 'cloned SVG text inside ghost');

  // Selecting the pure live text itself (zTier=4) does NOT create a ghost
  view.app.session.selection.ids = new Set(['txt1']);
  syncSelOutline(view);
  assert.equal(view.selOutlineEls.length, 0);
});
