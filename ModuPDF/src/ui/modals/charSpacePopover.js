// Compact letter-spacing ("Harf aralığı": Dar / Normal / Geniş) popover for richToolbar.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';

const PRESETS = [
  { val: -0.04, key: 'rtCsTight' },
  { val: 0, key: 'rtCsNormal' },
  { val: 0.05, key: 'rtCsWide' },
];

export function createCharSpacePopover({ keep, runAll, getCsVal, onOpenWillShow }) {
  const csBtn = h('button', {
    type: 'button',
    class: 'rt-btn rt-spacing',
    'data-testid': 'rt-charspace',
    'data-tip': t('rtCharSpace'),
    'aria-label': t('rtCharSpace'),
    onpointerdown: keep,
    onclick: () => toggle(),
    html: icon('charSpacing', 'icon icon-sm') + `<span>${t('rtCharSpace')}</span>`,
  });

  const btns = PRESETS.map((p) => h('button', {
    type: 'button',
    class: 'rt-btn rt-cs-opt',
    'data-testid': `rt-cs-${p.key}`,
    onpointerdown: keep,
    onclick: () => { csPop.hidden = true; runAll({ cs: p.val || null }); sync(); },
  }, t(p.key)));

  const csPop = h('div', {
    class: 'bx-pop rt-sp-pop',
    hidden: true,
    'data-testid': 'rt-charspace-pop',
    style: { width: 'auto', padding: '6px 8px', display: 'flex', gap: '6px' },
  }, ...btns);

  const sync = () => {
    const cur = Number(getCsVal()) || 0;
    csBtn.classList.toggle('on', Math.abs(cur) > 0.005);
    PRESETS.forEach((p, i) => {
      btns[i].classList.toggle('on', Math.abs(cur - p.val) <= 0.015);
    });
  };

  const toggle = () => {
    if (!csPop.hidden) { csPop.hidden = true; return; }
    onOpenWillShow && onOpenWillShow();
    sync();
    if (csPop.parentNode !== document.body) {
      document.querySelectorAll('body > [data-testid="rt-charspace-pop"]').forEach((n) => { if (n !== csPop) n.remove(); });
      document.body.appendChild(csPop);
    }
    csPop.hidden = false;
    const r = csBtn.getBoundingClientRect();
    csPop.style.left = Math.max(8, Math.min(window.innerWidth - (csPop.offsetWidth || 190) - 8, r.left)) + 'px';
    const hPx = csPop.offsetHeight || 100;
    csPop.style.top = (r.bottom + 6 + hPx <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - hPx - 8)) + 'px';
  };

  return { csBtn, csPop, btns, sync, toggle };
}
