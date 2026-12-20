// Shared right-edge floating dock holding "Düzenlenebilir" (Story bar) on top
// and "DEPO" right below it, so expanding/collapsing "Düzenlenebilir" smoothly
// shifts "DEPO" down/up automatically with zero overlap.
import { h } from '../common/dom.js';

export function ensureRightFloatDock() {
  let dock = document.getElementById('right-float-dock');
  if (!dock) {
    dock = h('div', { id: 'right-float-dock', class: 'right-float-dock' });
    document.body.append(dock);
  }
  return dock;
}
