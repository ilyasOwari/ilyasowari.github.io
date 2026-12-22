// fix130: Arka planı sabitle / hayalet katman (background lock / ghost layer).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { topBlockAt, collides, deleteBlocks } from '../src/model/blockOps.js';
import { planMove, applyMovePlan, planMagnetMove, planResize, applyResizePlan } from '../src/model/clamp.js';
import {
  backgroundBlocksOf, lockAllBackgrounds, unlockAllBackgrounds, setBlocksBgLocked, documentBgLockActive,
  lockedBlockAtPoint, withoutLocked, isBgLocked,
} from '../src/model/bgLock.js';
import { toggleDocumentBgLock, toggleBlocksBgLock, bgLockMenuTarget } from '../src/app/bgLockCommands.js';

const rd = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const blk = (id, x, y, bw, bh, extra = {}) => ({ id, kind: 'text', x, y, bw, bh, s: 1, parts: [], ...extra });

// page: full-page backdrop image, a "behind" colour band, and two foreground text blocks
function mkPage(id = 'p1') {
  return {
    id, srcIndex: 0, w: 595, h: 842, deleted: [], erase: [], whiteBg: false, version: 0,
    blocks: [
      blk('bg', 0, 0, 595, 842, { kind: 'image', free: true, inserted: { type: 'image', imgId: 'i' + id } }),
      blk('band', 30, 30, 300, 120, { free: true, behind: true }),
      blk('t1', 60, 60, 120, 30),
      blk('t2', 60, 200, 120, 30),
    ],
  };
}
function mkSession(nPages = 2) {
  const s = new Session();
  s.pages = Array.from({ length: nPages }, (_, i) => mkPage('p' + (i + 1)));
  s.selection = { pageId: null, ids: new Set() };
  return s;
}
function mkApp(session) {
  const controller = new Controller(session, { emit: () => {} });
  const app = {
    session, controller, saves: 0,
    ribbon: { update() {} },
    scheduleSave() { app.saves++; },
    select(page, ids) {
      const keep = new Set(withoutLocked(page, ids || []));
      session.selection = { pageId: page ? page.id : null, ids: keep };
    },
  };
  return app;
}
const byId = (p, id) => p.blocks.find((b) => b.id === id);

test('fix130: ribbon Akış group has Sadece Metin (bgLock remains on right-click & mobile); tr/en keys are 1:1', () => {
  const g = RIBBON.find((x) => x.id === 'flow');
  assert.ok(g.items.some((it) => it.cmd === 'textOnly'), 'textOnly button in Akış');
  assert.equal(g.items.some((it) => it.cmd === 'bgLock'), false, 'bgLock moved off PC Ribbon to right-click/mobile');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  for (const k of ['bgLock', 'tipBgLock', 'bgLockOn', 'bgLockOff', 'ctxBgPin', 'ctxBgUnpin', 'textOnlyBtn', 'tipTextOnly', 'textOnlyBanner', 'textOnlyClose']) {
    assert.equal(typeof tr[k], 'string'); assert.equal(typeof en[k], 'string');
  }
  assert.equal(tr.ctxBgPin, 'Arka plan olarak sabitle');
  assert.equal(tr.ctxBgUnpin, 'Kilidi aç');
});

test('fix130: background detection works on every page kind (full-page, behind, ghost, large backdrop under content)', () => {
  const p = mkPage();
  assert.deepEqual(backgroundBlocksOf(p).map((b) => b.id).sort(), ['band', 'bg']);
  const ghost = { id: 'g', srcIndex: 0, w: 595, h: 842, blocks: [blk('gb', 0, 0, 595, 842, { free: true, behind: true, _cleanBg: true, _ghostBg: true }), blk('x', 50, 50, 80, 20)] };
  assert.deepEqual(backgroundBlocksOf(ghost).map((b) => b.id), ['gb']);
  const card = { id: 'c', srcIndex: 0, w: 595, h: 842, blocks: [blk('cardbg', 40, 100, 400, 300), blk('photo', 60, 120, 150, 100), blk('label', 60, 240, 120, 20)] };
  assert.deepEqual(backgroundBlocksOf(card).map((b) => b.id), ['cardbg']);
});

test('fix130: ribbon toggle locks backgrounds on ALL pages and unlocks them again', () => {
  const s = mkSession(3);
  const app = mkApp(s);
  toggleDocumentBgLock(app);
  for (const p of s.pages) {
    assert.equal(byId(p, 'bg').bgLocked, true);
    assert.equal(byId(p, 'band').bgLocked, true);
    assert.ok(!byId(p, 't1').bgLocked && !byId(p, 't2').bgLocked);
  }
  assert.equal(documentBgLockActive(s), true);
  toggleDocumentBgLock(app);
  for (const p of s.pages) assert.ok(p.blocks.every((b) => !b.bgLocked));
  assert.equal(documentBgLockActive(s), false);
});

test('fix130: right-click "Arka plan olarak sabitle / Kilidi aç" on an individual block', () => {
  const s = mkSession(1);
  const app = mkApp(s);
  const p = s.pages[0];
  s.selection = { pageId: p.id, ids: new Set(['t2']) };
  const tgt = bgLockMenuTarget(app, p, { x: 70, y: 210 });
  assert.deepEqual(tgt, { ids: ['t2'], locked: false });
  toggleBlocksBgLock(app, p, tgt.ids, true);
  assert.equal(byId(p, 't2').bgLocked, true);
  assert.equal(s.selection.ids.size, 0, 'locking deselects the block');
  // locked block is click-through, so the page menu resolves it from the point
  const lt = bgLockMenuTarget(app, p, { x: 70, y: 210 });
  assert.deepEqual(lt, { ids: ['t2'], locked: true });
  assert.equal(lockedBlockAtPoint(p, { x: 70, y: 210 }).id, 't2');
  toggleBlocksBgLock(app, p, lt.ids, false);
  assert.ok(!byId(p, 't2').bgLocked);
});

test('fix130: locked background is ignored by hit-test and selection helpers', () => {
  const p = mkPage();
  lockAllBackgrounds({ pages: [p] });
  const hit = topBlockAt(p.blocks, { x: 400, y: 600 }, () => 0, (b) => !!(b._cleanBg || b._ghostBg || b.bgLocked));
  assert.equal(hit, null, 'empty area over locked backdrop hits nothing');
  const hit2 = topBlockAt(p.blocks, { x: 70, y: 70 }, () => 0, (b) => !!(b._cleanBg || b._ghostBg || b.bgLocked));
  assert.equal(hit2.id, 't1', 'foreground block on top of locked background wins');
  assert.deepEqual(withoutLocked(p, ['bg', 't1', 'band']), ['t1']);
  const src = rd('src/ui/workspace/interactions.js');
  assert.match(src, /b\.bgLocked \|\| \(pg && isSafePatchEmbedded/, 'pointer hit-test treats locked background as ghost');
  assert.match(rd('src/main.js'), /withoutLocked\(page, \[\.\.\.keepSet\]\)/, 'select() drops locked ids');
});

test('fix130: locked background cannot be moved, resized, deleted or pushed by Mıknatıs', () => {
  const p = mkPage();
  // make background non-free so magnet/collision logic would normally consider it
  byId(p, 'bg').free = false;
  lockAllBackgrounds({ pages: [p] });
  const bg0 = { ...byId(p, 'bg') };
  applyMovePlan(p, ['bg'], { dx: 20, dy: 20, shifts: new Map() });
  assert.equal(byId(p, 'bg').x, bg0.x);
  applyMovePlan(p, ['t1'], { dx: 5, dy: 5, shifts: new Map([['bg', 30]]) });
  assert.equal(byId(p, 'bg').y, bg0.y, 'magnet shift never pushes locked background');
  assert.equal(applyResizePlan(p, { id: 'bg', s: 0.5, x: 0, y: 0, push: 0 }), false);
  assert.equal(deleteBlocks(p, ['bg', 'band']), false);
  assert.ok(byId(p, 'bg') && byId(p, 'band'), 'locked background survives delete');
  const s = mkSession(1);
  byId(s.pages[0], 'bg').free = false;
  lockAllBackgrounds(s);
  const c = new Controller(s, { emit: () => {} });
  c.remove(s.pages[0], ['bg']);
  assert.ok(byId(s.pages[0], 'bg'));
});

test('fix130: foreground blocks move/resize freely over a locked background (no collision)', () => {
  const mk = () => {
    const p = mkPage();
    byId(p, 'bg').free = false;
    return p;
  };
  const unlocked = mk();
  assert.equal(collides(unlocked, byId(unlocked, 't1'), { x: 300, y: 400, s: 1 }, new Set()), true, 'baseline: full-page block is an obstacle');
  const p = mk();
  lockAllBackgrounds({ pages: [p] });
  assert.equal(collides(p, byId(p, 't1'), { x: 300, y: 400, s: 1 }, new Set()), false);
  const mv = planMove(p, ['t1'], 240, 340);
  assert.ok(mv && Math.abs(mv.dx - 240) < 0.01 && Math.abs(mv.dy - 340) < 0.01, 'move is not blocked by locked background');
  const mm = planMagnetMove(p, ['t1'], 240, 340, { lockPage: false });
  assert.ok(mm && Math.abs(mm.dx - 240) < 0.01 && Math.abs(mm.dy - 340) < 0.01, 'magnet move is not blocked');
  assert.equal(byId(p, 'bg').x, 0);
  const rz = planResize(p, 't1', 2, 'se', true);
  assert.ok(rz && rz.f > 1.9, 'resize grows freely over locked background: ' + (rz && rz.f));
  assert.deepEqual(rz.pushIds, [], 'locked background is never in the push list');
});

test('fix130: undo/redo restore lock state; serialization (autosave) keeps it', () => {
  const s = mkSession(2);
  const app = mkApp(s);
  toggleDocumentBgLock(app);
  assert.equal(s.history.canUndo(), true);
  app.controller.undo(s.pages[0]);
  assert.ok(s.pages.every((p) => p.blocks.every((b) => !b.bgLocked)), 'undo unlocks');
  app.controller.redo(s.pages[0]);
  assert.ok(s.pages.every((p) => byId(p, 'bg').bgLocked), 'redo re-locks');
  const p = s.pages[0];
  toggleBlocksBgLock(app, p, ['t2'], true);
  assert.equal(byId(p, 't2').bgLocked, true);
  app.controller.undo(p);
  assert.ok(!byId(s.pages[0], 't2').bgLocked);
  app.controller.redo(p);
  assert.equal(byId(s.pages[0], 't2').bgLocked, true);
  const saved = JSON.parse(JSON.stringify(s.pages.map((pg) => ({ blocks: pg.blocks }))));
  assert.equal(saved[0].blocks.find((b) => b.id === 'bg').bgLocked, true);
  assert.equal(saved[0].blocks.find((b) => b.id === 't2').bgLocked, true);
  assert.match(rd('src/core/autosave.js'), /blocks: p\.blocks/, 'autosave stores blocks verbatim');
  unlockAllBackgrounds(s);
  setBlocksBgLocked(p, ['t1'], true);
  assert.equal(isBgLocked(byId(p, 't1')), true);
});

test('fix130: lock flag never changes rendering/export code paths (no UI artifact in PDF)', () => {
  for (const f of ['src/engines/export/exporter.js', 'src/engines/export/inserted.js', 'src/engines/export/partBuilder.js', 'src/engines/render/preview.js']) {
    assert.ok(!rd(f).includes('bgLocked'), f + ' ignores bgLocked');
  }
  const css = rd('src/styles/blocks.css');
  assert.match(css, /\.blocks \.block\.bg-locked \{ pointer-events: none !important; \}/);
  assert.match(rd('src/ui/workspace/pdfPageView.js'), /classList\.toggle\('bg-locked'/);
});
