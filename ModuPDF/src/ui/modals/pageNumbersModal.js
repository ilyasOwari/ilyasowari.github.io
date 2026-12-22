// "Sayfa numaralandırma" dialog: on/off, position, edge distance (margin), font size, first number, skip page 1.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';
import { resolvePageNumMargin } from '../../model/pageNumbers.js';

export function openPageNumbers(app, cfg0, onDone) {
  const refPage = (app && app.currentPage && app.currentPage()) || { h: 842 };
  const initMargin = resolvePageNumMargin(cfg0, refPage);
  const initSize = Number.isFinite(cfg0 && cfg0.size) ? Math.max(8, Math.min(24, Math.round(cfg0.size))) : 11;
  const c = { ...cfg0, margin: initMargin, size: initSize };

  const on = h('input', { type: 'checkbox', 'data-testid': 'pn-on' });
  on.checked = cfg0 && cfg0.on === false && cfg0._explicitOff ? false : true;
  const pos = h('select', { 'data-testid': 'pn-pos' },
    ...['bc', 'bl', 'br', 'tc', 'tl', 'tr'].map((p) => h('option', { value: p }, t('pnPos_' + p))));
  pos.value = c.pos || 'bc';

  const start = h('input', { type: 'number', min: 0, max: 9999, value: c.start ?? 1, 'data-testid': 'pn-start', style: { width: '88px' } });
  const sizeInp = h('input', { type: 'number', min: 8, max: 24, value: initSize, 'data-testid': 'pn-size', style: { width: '88px' } });

  const marginRange = h('input', {
    type: 'range', min: 4, max: 90, step: 1, value: initMargin, 'data-testid': 'pn-margin-range',
    style: { flex: '1', accentColor: '#2563eb' },
  });
  const marginNum = h('input', {
    type: 'number', min: 4, max: 110, value: initMargin, 'data-testid': 'pn-margin',
    style: { width: '64px' },
  });
  marginRange.addEventListener('input', () => { marginNum.value = marginRange.value; });
  marginNum.addEventListener('input', () => {
    const v = Number(marginNum.value);
    if (Number.isFinite(v)) marginRange.value = String(Math.max(4, Math.min(90, Math.round(v))));
  });

  const skip = h('input', { type: 'checkbox', 'data-testid': 'pn-skip' });
  skip.checked = !!c.skipFirst;

  const body = h('div', { class: 'modal-body', style: { width: '400px' } },
    h('label', { class: 'switch' }, on, t('pnOn')),
    h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', {}, t('pnPos')), pos),
    h('div', { class: 'field' },
      h('label', {}, t('pnMargin')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flex: '1' } },
        marginRange, marginNum, h('span', { style: { fontSize: '11.5px', color: '#64748b' } }, 'pt'),
      ),
    ),
    h('div', { style: { fontSize: '11px', color: '#64748b', marginTop: '-4px', marginBottom: '6px' } }, t('pnMarginHint')),
    h('div', { class: 'field' }, h('label', {}, t('pnSize')), h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, sizeInp, h('span', { style: { fontSize: '11.5px', color: '#64748b' } }, 'pt'))),
    h('div', { class: 'field' }, h('label', {}, t('pnStart')), start),
    h('label', { class: 'switch', style: { marginTop: '6px' } }, skip, t('pnSkip')));

  const ok = h('button', { class: 'btn primary', 'data-testid': 'pn-ok' }, t('ok'));
  const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), h('button', { class: 'btn', onclick: () => m.close(null) }, t('cancel')), ok);
  const m = openModal({ title: t('pageNums'), body, foot });
  ok.onclick = () => {
    const rawSt = Number(start.value);
    const stNum = Number.isFinite(rawSt) ? Math.max(0, Math.round(rawSt)) : 1;
    const rawM = Number(marginNum.value);
    const mg = Number.isFinite(rawM) ? Math.max(4, Math.min(110, Math.round(rawM))) : 24;
    const rawSz = Number(sizeInp.value);
    const sz = Number.isFinite(rawSz) ? Math.max(8, Math.min(24, Math.round(rawSz))) : 11;
    m.close(true);
    onDone({ ...c, on: on.checked, pos: pos.value, start: stNum, size: sz, margin: mg, skipFirst: skip.checked });
  };
  return m;
}
