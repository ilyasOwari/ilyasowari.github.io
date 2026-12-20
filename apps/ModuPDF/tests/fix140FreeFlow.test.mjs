// fix140: Ribbon Akış group (Serbest Akış, Mıknatıs, Arka Planı Sabitle) & Free Flow behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { Session } from '../src/core/session.js';
import { isFreeFlowOn, isBlockFree, clearInLayoutFlags, setFreeFlow, setMagnet } from '../src/core/freeFlow.js';
import { makeFree, unfree } from '../src/core/freeOps.js';
import { planMove, planMagnetMove } from '../src/model/clamp.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const mkBlk = (id, x, y, bw = 100, bh = 50, extra = {}) => ({
  id, x, y, bw, bh, s: 1, parts: [{ dx: 0, dy: 0, dw: bw, dh: bh, sc: 1 }], ...extra,
});
const mkPage = (blocks) => ({ id: 'p1', w: 595, h: 842, blocks });
const mkApp = (session, pg, ids) => ({
  session: { ...session, pages: [pg], selection: { pageId: pg.id, ids: new Set(ids) } },
  selBlocks: () => ids.map((id) => pg.blocks.find((x) => x.id === id)).filter(Boolean),
  cmdState: () => ({ enabled: true }),
});

test('fix140.1: Ribbon flow group has Serbest Akış (freeFlow icon) - Mıknatıs - Arka Planı Sabitle; lockPage removed', () => {
  const flow = RIBBON.find((g) => g.id === 'flow');
  assert.deepEqual(flow.items.map((x) => x.cmd), ['freeFlow', 'magnet', 'bgLock']);
  assert.equal(flow.items[0].icon, 'freeFlow');
  const pageBg = RIBBON.find((g) => g.id === 'pageBg');
  assert.equal(pageBg.items.some((x) => x.cmd === 'bgLock'), false);
  assert.equal(RIBBON.some((g) => g.items.some((x) => x.cmd === 'lockPage')), false);
});

test('fix140.2: Session.freeFlow defaults to true and lockPage defaults to false', () => {
  const s = new Session();
  assert.equal(s.freeFlow, true);
  assert.equal(s.lockPage, false);
  assert.equal(isFreeFlowOn(s), true);
  assert.equal(isBlockFree(s, mkBlk('b1', 0, 0)), true);
  assert.equal(isBlockFree(s, mkBlk('b2', 0, 0, 100, 50, { inLayout: true })), false);
});

test('fix140.3: Right-click hides free/layout toggle when Serbest Akış is ON (fix151) and shows it when OFF', () => {
  const b1 = mkBlk('b1', 50, 50);
  const pg = mkPage([b1]);

  // Serbest Akış ON: free/layout toggle is hidden from context menu; Katman stays enabled
  const onFree = blockMenuItems(mkApp({ freeFlow: true }, pg, ['b1']), pg, true).filter((x) => x !== '-').slice(1);
  assert.equal(onFree.some((x) => x.cmd === 'unfree' || x.cmd === 'makeFree'), false);
  assert.equal(onFree.find((x) => x.label === 'Katman').disabled, false);

  // Serbest Akış ON + opted into layout: toggle stays hidden; Katman disabled for inLayout block
  b1.inLayout = true;
  const onLayout = blockMenuItems(mkApp({ freeFlow: true }, pg, ['b1']), pg, true).filter((x) => x !== '-').slice(1);
  assert.equal(onLayout.some((x) => x.cmd === 'unfree' || x.cmd === 'makeFree'), false);
  assert.equal(onLayout.find((x) => x.label === 'Katman').disabled, true);
  delete b1.inLayout;

  // Serbest Akış OFF: default block is in layout -> "Serbest hareket ettir"
  const offLayout = blockMenuItems(mkApp({ freeFlow: false }, pg, ['b1']), pg, true).filter((x) => x !== '-').slice(1);
  assert.equal(offLayout[0].label, 'Serbest hareket ettir');
  assert.equal(offLayout[0].cmd, 'makeFree');

  // Serbest Akış OFF: explicitly free block -> "Düzene geri al"
  b1.free = true;
  const offFree = blockMenuItems(mkApp({ freeFlow: false }, pg, ['b1']), pg, true).filter((x) => x !== '-').slice(1);
  assert.equal(offFree[0].label, 'Düzene geri al');
  assert.equal(offFree[0].cmd, 'unfree');
});

test('fix140.4: makeFree / unfree / planMove / planMagnetMove honor freeFlow cleanly', () => {
  const b1 = mkBlk('b1', 50, 50, 100, 50);
  const b2 = mkBlk('b2', 60, 120, 100, 50);
  const pg = mkPage([b1, b2]);
  const s = { freeFlow: true, pages: [pg] };

  // In freeFlow ON, moving b1 down onto b2 is unclamped (only page edges clamp)
  const pm = planMove(pg, ['b1'], 0, 70, { forceFree: true, isFree: (b) => isBlockFree(s, b) });
  assert.equal(pm.dy, 70);
  assert.equal(pm.clamped, false);

  // Opt b1 into layout via unfree -> b1.inLayout = true; then back via makeFree
  assert.equal(unfree(pg, 'b1', s), true);
  assert.equal(b1.inLayout, true);
  assert.equal(isBlockFree(s, b1), false);
  // While b2 is still free, dragging b1 in layout ignores b2
  const pm2 = planMove(pg, ['b1'], 0, 70, { forceFree: false, isFree: (b) => isBlockFree(s, b) });
  assert.equal(pm2.dy, 70);
  // Magnet with b2 opted into layout pushes b2
  b2.inLayout = true;
  const mm = planMagnetMove(pg, ['b1'], 0, 50, { isFree: (b) => isBlockFree(s, b) });
  assert.ok(mm.shifts.has('b2'));

  assert.equal(makeFree(s, pg, 'b1', null), 'b1');
  assert.equal(b1.inLayout, undefined);

  clearInLayoutFlags(s);
  assert.equal(b2.inLayout, undefined);
});

test('fix140: tr/en key parity', () => {
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  assert.equal(tr.freeFlow, 'Serbest Akış');
  assert.equal(tr.ctxIncludeInLayout, 'Düzene dâhil et');
});
