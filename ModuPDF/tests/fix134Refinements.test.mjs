import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('fix134: src/main.js imports mergeTextCellsOnMainPage from ./app/mergeTextCellCommand.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  assert.match(src, /import\s*\{\s*mergeTextCellsOnMainPage\s*\}\s*from\s*'\.\/app\/mergeTextCellCommand\.js'/);
  assert.match(src, /case 'mergeTextCell':[\s\S]*?mergeTextCellsOnMainPage\(/);
});

test('fix134: contextMenu removes Blokları birleştir (merge) and Çöz (ungroup) while keeping Tek hücre yap (N metin)', async () => {
  const { blockMenuItems } = await import('../src/ui/workspace/contextMenu.js');
  const page = { id: 'p1', blocks: [] };
  const b1 = { id: 'b1', x: 10, y: 10, w: 100, h: 20, parts: [{ kind: 'text', editable: true }] };
  const b2 = { id: 'b2', x: 10, y: 36, w: 100, h: 20, parts: [{ kind: 'text', editable: true }] };
  const bImg = { id: 'b3', type: 'img', x: 0, y: 0, w: 200, h: 200 };
  const fakeApp = {
    clipboard: null,
    session: { pages: [page], selection: { pageId: 'p1', ids: new Set(['b1', 'b2', 'b3']) } },
    cmdState: () => ({ enabled: true }),
    selBlocks: () => [b1, b2, bImg],
  };
  const items = blockMenuItems(fakeApp, page, true);
  const cmds = items.filter((it) => it && typeof it === 'object' && it.cmd).map((it) => it.cmd);
  assert.equal(cmds.includes('merge'), false, 'right-click menu must not include merge (Blokları birleştir)');
  assert.equal(cmds.includes('ungroup'), false, 'right-click menu must not include ungroup (Çöz)');
  const mergeCell = items.find((it) => it && it.cmd === 'mergeTextCell');
  assert.ok(mergeCell, 'right-click menu must still include mergeTextCell');
  assert.deepEqual(mergeCell.args.ids, ['b1', 'b2']);
  assert.match(mergeCell.label, /2/);
});

test('fix134: richText.js renders & reads Fluent emojis as inline <img class="te-emoji-inline" data-emoji="..."> with exact Unicode round-trip', async () => {
  // Minimal DOM mock for renderPara / readPara / offsetIn
  class MockNode {
    get textContent() { return (this.childNodes || []).map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join(''); }
    set textContent(v) { this.childNodes = v ? [Object.assign(new MockNode(), { nodeType: 3, data: String(v), parentNode: this })] : []; }
  }
  const mkEl = (tag) => {
    const el = new MockNode();
    Object.assign(el, {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      childNodes: [],
      dataset: {},
      style: {},
      attributes: {},
      isConnected: false,
      parentNode: null,
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') {
            const tn = Object.assign(new MockNode(), { nodeType: 3, data: n, parentNode: el });
            el.childNodes.push(tn);
          } else if (n) {
            n.parentNode = el;
            el.childNodes.push(n);
          }
        }
      },
      setAttribute(k, v) {
        el.attributes[k] = String(v);
        if (k.startsWith('data-')) {
          const dk = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          el.dataset[dk] = String(v);
        }
        if (k === 'class') el.className = String(v);
        if (k === 'src') el.src = String(v);
      },
    });
    return el;
  };
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  globalThis.Node = MockNode;
  globalThis.document = {
    createElement: mkEl,
    createTextNode: (data) => Object.assign(new MockNode(), { nodeType: 3, data: String(data), parentNode: null }),
  };
  try {
    const { renderPara, readPara, charsFrom, offsetIn } = await import('../src/ui/modals/richText.js');
    const para = mkEl('div');
    const sample = 'Hello 😀❤️ World!';
    const chars = charsFrom(sample, [{ a: 6, b: 9, s: { z: 36 } }]);
    renderPara(para, chars);

    const imgs = [];
    const collectImgs = (n) => {
      if (n.nodeType === 1 && n.tagName === 'IMG') imgs.push(n);
      for (const c of n.childNodes || []) collectImgs(c);
    };
    collectImgs(para);
    assert.equal(imgs.length, 2, 'both Fluent emojis (😀 and ❤️) should render as inline <img>');
    assert.equal(imgs[0].className, 'te-emoji-inline');
    assert.equal(imgs[0].dataset.emoji, '😀');
    assert.match(imgs[0].src, /assets\/emojis\//);
    assert.equal(imgs[1].dataset.emoji, '❤️');

    const back = readPara(para);
    assert.equal(back.map((c) => c.ch).join(''), sample, 'round-trip Unicode text must match 100%');
    assert.equal(back[6].s && back[6].s.z, 36, 'style on inline emoji <img> must round-trip');
    assert.equal(back[7].s && back[7].s.z, 36, 'style on multi-codepoint emoji ❤️ must round-trip');
    assert.equal(back[8].s && back[8].s.z, 36);

    const totalOff = offsetIn(para, para, para.childNodes.length);
    assert.equal(totalOff, Array.from(sample).length, 'offsetIn must count inline emoji codepoints identically to readPara');
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
});

test('fix134: aeAdjacentMerge never mutates Tek paragraf yap button and implements sticky mode + smart Esc', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/modals/ae/aeAdjacentMerge.js'), 'utf8');
  assert.equal(src.includes('is-merge-cell'), false, 'must never morph joinParaBtn into is-merge-cell');
  assert.equal(src.includes("joinParaBtn.innerHTML"), false, 'must never overwrite joinParaBtn label/icon');
  assert.match(src, /let stickyMode = false/);
  assert.match(src, /window\.addEventListener\('keydown', onWindowKey, true\)/);
  assert.match(src, /ae-merge-float-bar/);
  assert.match(src, /ae-merge-cell-go/);
  assert.match(src, /ae-merge-cell-cancel/);
});

test('fix134: i18n tr/en keys match 1:1 and all modified files are <= 750 lines', async () => {
  const tr = (await import('../src/i18n/tr.js')).default || (await import('../src/i18n/tr.js')).tr;
  const en = (await import('../src/i18n/en.js')).default || (await import('../src/i18n/en.js')).en;
  const trKeys = Object.keys(tr).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(trKeys, enKeys, 'tr.js and en.js must have identical keys');
  assert.ok(tr.mergeCellPickMore && en.mergeCellPickMore);
  assert.ok(tr.cancel && en.cancel);

  const files = [
    'src/main.js',
    'src/ui/workspace/contextMenu.js',
    'src/ui/modals/richText.js',
    'src/ui/modals/sectionEditor.js',
    'src/ui/modals/ae/aeToolbar.js',
    'src/ui/modals/ae/aeAdjacentMerge.js',
    'src/styles/workspace.css',
    'src/i18n/tr.js',
    'src/i18n/en.js',
  ];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').length;
    assert.ok(lines <= 750, `${f} has ${lines} lines (limit 750)`);
  }
});
