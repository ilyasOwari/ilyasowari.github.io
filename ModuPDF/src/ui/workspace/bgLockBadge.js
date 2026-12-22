// fix136/fix141: clickable "Arka plan olarak sabitle" lock badge (workspace only, never exported).
// The locked block itself stays click-through (pointer-events: none); only this
// button receives clicks. Rendered in pageView.bgLockLayerEl (above all .block
// elements so nothing covers it), always inside the block's top-left corner.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { blockRect } from '../../model/blockOps.js';
import { bgLockGroupIds } from '../../model/bgLock.js';
import { openModal } from '../common/modal.js';
import { toggleBlocksBgLock } from '../../app/bgLockCommands.js';

const LOCK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" fill="#fff"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const BADGE = 28;

/** Always true: badge sits inside the block's top-left corner. */
export function bgLockBadgeInside() { return true; }

export function askConfirmBgUnlock() {
  if (typeof document === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); } };
    const done = (v) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      try { m.close(); } catch { /* */ }
      resolve(!!v);
    };
    const body = h('div', { class: 'modal-body', style: { width: '400px' } },
      h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink-2)' } }, t('bgUnlockConfirmBody')));
    const bCancel = h('button', { type: 'button', class: 'btn', 'data-testid': 'bg-unlock-cancel', onclick: () => done(false) }, t('cancel'));
    const bOk = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'bg-unlock-ok', onclick: () => done(true) }, t('bgUnlockConfirmOk'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), bCancel, bOk);
    const m = openModal({ title: t('bgUnlockConfirmTitle'), body, foot, tone: 'info', closeOnBackdrop: true, onClose: () => done(false) });
    document.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => { try { bOk.focus(); } catch { /* */ } });
  });
}

async function onBadgeClick(app, page, id) {
  const ok = await askConfirmBgUnlock();
  if (!ok) return;
  const p = app.session.pageById ? app.session.pageById(page.id) || page : page;
  const b0 = (p.blocks || []).find((x) => x.id === id);
  const unlockIds = b0 ? bgLockGroupIds(p, b0) : [id];
  toggleBlocksBgLock(app, p, unlockIds, false);
  const unlocked = unlockIds.filter((uid) => {
    const b = (p.blocks || []).find((x) => x.id === uid);
    return b && !b.bgLocked;
  });
  if (unlocked.length && app.select) app.select(p, unlocked);
}

function groupMembersOf(page, b) {
  if (!b || !b.bgLockGroup || !page || !Array.isArray(page.blocks)) return [b];
  const members = page.blocks.filter((x) => x && x.bgLocked && !x._cleanBg && !x._ghostBg && x.bgLockGroup === b.bgLockGroup);
  return members.length ? members : [b];
}

function unionRectOf(blocks) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const blk of blocks) {
    const r = blockRect(blk);
    if (r.x < x0) x0 = r.x;
    if (r.y < y0) y0 = r.y;
    if (r.x + r.w > x1) x1 = r.x + r.w;
    if (r.y + r.h > y1) y1 = r.y + r.h;
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Create / update / remove the badge of one locked block (or lock group) in the page overlay layer. */
export function syncBgLockBadge(view, b, el, locked) {
  const oldInEl = el && el.querySelector(':scope > .bg-lock-badge');
  if (oldInEl) oldInEl.remove();
  const layer = view && view.bgLockLayerEl;
  const host = layer || el;
  if (!host) return;
  const findBtn = () => (layer
    ? [...layer.children].find((c) => c.dataset && c.dataset.blockId === b.id)
    : host.querySelector(':scope > .bg-lock-badge'));
  let btn = findBtn();
  const members = locked ? groupMembersOf(view && view.page, b) : [];
  const isGroupRep = !locked || !b.bgLockGroup || members[0] === b;
  if (!locked || !isGroupRep) { if (btn) btn.remove(); return; }
  if (!btn) {
    btn = h('button', { type: 'button', class: 'bg-lock-badge inside', 'data-testid': 'bg-lock-badge', html: LOCK_SVG });
    const stop = (e) => { e.stopPropagation(); };
    btn.addEventListener('pointerdown', stop);
    btn.addEventListener('mousedown', stop);
    btn.addEventListener('dblclick', stop);
    btn.addEventListener('contextmenu', (e) => { e.stopPropagation(); });
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      onBadgeClick(view.app, view.page, btn.dataset.blockId || b.id).catch((err) => console.error(err));
    });
    host.append(btn);
  }
  btn.dataset.blockId = b.id;
  if (b.bgLockGroup) btn.dataset.lockGroup = b.bgLockGroup;
  else delete btn.dataset.lockGroup;
  btn.title = t('bgLockBadgeTip');
  btn.setAttribute('aria-label', t('bgLockBadgeTip'));
  btn.classList.add('inside');
  if (layer) {
    const r = members.length > 1 ? unionRectOf(members) : blockRect(b);
    const z = view.z || 1;
    const inset = Math.max(0, Math.min(8, (Math.min(r.w, r.h) * z - BADGE) / 2));
    btn.style.left = Math.round(r.x * z + inset) + 'px';
    btn.style.top = Math.round(r.y * z + inset) + 'px';
  }
}

/** Remove badges for blocks no longer present on the page. */
export function pruneBgLockBadges(view, keepIds) {
  const layer = view && view.bgLockLayerEl;
  if (!layer) return;
  for (const ch of [...layer.children]) {
    if (!keepIds || !keepIds.has(ch.dataset.blockId)) ch.remove();
  }
}
