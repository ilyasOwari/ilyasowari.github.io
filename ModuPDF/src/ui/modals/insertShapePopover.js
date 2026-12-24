// Compact 2x4 grid popover for the Ribbon "Şekil" (Shape) tool — 8 vector shapes.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { SHAPE_DEFS, shapePreviewIcon } from '../../engines/shapes/shapeGeom.js';

let activePop = null;

export function openInsertShapePopover(anchor, { onPick } = {}) {
  if (activePop) {
    const sameAnchor = activePop.anchor === anchor;
    activePop.close();
    if (sameAnchor) return;
  }

  const grid = h('div', { class: 'is-grid', role: 'menu' }, SHAPE_DEFS.map((def) => {
    const label = t(def.labelKey);
    const btn = h('button', {
      type: 'button',
      class: 'is-cell',
      role: 'menuitem',
      'data-testid': `is-shape-${def.id}`,
      'data-shape': def.id,
      title: label,
      'aria-label': label,
      onclick: (e) => {
        e.stopPropagation();
        close();
        if (onPick) onPick(def.id);
      },
    });
    btn.innerHTML = `<span class="is-ico">${shapePreviewIcon(def.id)}</span><span class="is-lbl">${label}</span>`;
    return btn;
  }));

  const pop = h('div', { class: 'is-pop', 'data-testid': 'is-pop' },
    h('div', { class: 'is-head' }, t('shapeMenuTitle')),
    grid,
  );
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.body.append(pop);

  const ar = anchor ? anchor.getBoundingClientRect() : { left: 220, top: 60, bottom: 92 };
  const pr = pop.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(ar.left, window.innerWidth - pr.width - 8)) + 'px';
  const fitsBelow = ar.bottom + 4 + pr.height <= window.innerHeight - 8;
  pop.style.top = (fitsBelow ? ar.bottom + 4 : Math.max(8, (ar.top ?? ar.bottom) - pr.height - 8)) + 'px';

  const onDown = (e) => {
    if (!pop.contains(e.target) && (!anchor || !anchor.contains(e.target))) close();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  const onBlur = () => close();

  function close() {
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', onBlur);
    pop.remove();
    if (activePop && activePop.anchor === anchor) activePop = null;
  }

  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onBlur);
  activePop = { anchor, close };
}
