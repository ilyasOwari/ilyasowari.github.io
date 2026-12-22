// Inserted/story text is drawn as live vector SVG text (crisp at every zoom,
// never baked into a bitmap), laid out exactly like the PDF export.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';

function fakeSvgDom() {
  const mk = (tag) => ({
    tag, attrs: {}, children: [], style: {}, classList: { add() {} }, textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    append(...c) { this.children.push(...c); },
  });
  const prev = globalThis.document;
  globalThis.document = { createElementNS: (_ns, tag) => mk(tag) };
  return { mk, restore: () => { globalThis.document = prev; } };
}

test('paintInsertedSvg writes one <text> per run at the layout positions, in page points', async () => {
  const { mk, restore } = fakeSvgDom();
  try {
    const { paintInsertedSvg } = await import('../src/ui/workspace/insertedSvg.js');
    const ins = { type: 'text', paras: [{ text: 'Hello live text layer, wrapped onto two lines' }], size: 12, font: 'Carlito-Regular.ttf', color: [20, 30, 40], maxW: 120, box: null };
    const svg = mk('svg');
    const app = { fontFamilyFor: (f) => 'PF_' + f };
    const { L, F } = await paintInsertedSvg(app, ins, svg, 130, 60);
    const ref = await layoutInserted(ins);
    const RF = insFrame(ins, ref);
    assert.equal(svg.attrs.viewBox, '0 0 130 60', 'viewBox in points: scales with zoom, no bitmap');
    const g = svg.children[0];
    const texts = g.children.filter((n) => n.tag === 'text');
    const runs = ref.lines.flatMap((ln) => ln.runs.filter((r) => r.text).map((r) => ({ r, ln })));
    assert.ok(runs.length >= 2 && texts.length === runs.length);
    runs.forEach(({ r, ln }, i) => {
      const t = texts[i];
      assert.equal(t.textContent, r.text, 'real text content (selectable/searchable), not pixels');
      const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(t.attrs.transform);
      assert.ok(Math.abs(+m[1] - (RF.ox + r.x)) < 0.01 && Math.abs(+m[2] - (RF.oy + ln.baseline + r.dy)) < 0.01);
      assert.equal(t.attrs['font-family'], `"PF_${r.file}"`);
    });
    assert.ok(L && F);
  } finally { restore(); }
});
