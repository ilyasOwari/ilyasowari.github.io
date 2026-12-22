// "Blokları Boş Sayfalara Otomatik Yerleştir" modal dialog for DEPO items.
// Pastel card-based layout harmonised with the main Daylight Frosted Glass ribbon.
import { h } from '../common/dom.js';
import { openModal } from '../common/modal.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { packDepotItems } from '../../core/depotPacker.js';

const SVG_PORTRAIT = '<svg class="dp-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="1.75" width="9" height="12.5" rx="1.6"/></svg>';
const SVG_LANDSCAPE = '<svg class="dp-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.75" y="3.5" width="12.5" height="9" rx="1.6"/></svg>';
const SVG_COLS = '<svg class="dp-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2.5" width="5" height="11" rx="1.2"/><rect x="9" y="2.5" width="5" height="11" rx="1.2"/></svg>';
const SVG_INFO = '<svg class="dp-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v3.6M8 4.9h.01" stroke-linecap="round"/></svg>';

export function openDepotPackModal({ items = [], pageW = 595, pageH = 842, onConfirm } = {}) {
  const state = {
    orientation: 'portrait', // 'portrait' | 'landscape'
    margins: { mode: 'normal', top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 }, // cm
    insertPos: 'bottom',     // 'bottom' | 'afterCurrent' | 'top'
    replaceExisting: true,   // ON by default; clicking any insertPos pill turns it OFF automatically
    topMode: 'normal',       // 'normal' | 'firstTop' | 'allTop'
    titleText: '',
    titleSize: 'large',      // 'standard' | 'large' | 'xlarge'
    spacing: 'normal',       // 'tight' | 'normal' | 'solution'
    fitToPage: false,        // visible & active ONLY when spacing === 'tight'
    colMode: 'auto',         // 'auto' | 'one' | 'two'
    columnDivider: false,
    autoNumber: { on: false, style: 'dot', start: 1 },
  };

  const makePills = (options, getVal, setVal, testPrefix, extraRowCls = '') => {
    const btns = new Map();
    const row = h('div', { class: 'dp-pill-row' + (extraRowCls ? ' ' + extraRowCls : '') }, options.map(({ key, label, svg }) => {
      const b = h('button', {
        type: 'button',
        class: 'dp-pill' + (getVal() === key ? ' on' : ''),
        'data-testid': `${testPrefix}-${key}`,
        onclick: () => { setVal(key); syncUi(); },
      });
      if (svg) b.innerHTML = `${svg}<span>${label}</span>`;
      else b.textContent = label;
      btns.set(key, b);
      return b;
    }));
    return { row, sync: () => { for (const [k, b] of btns) b.classList.toggle('on', getVal() === k); } };
  };

  // --- Card 1: Sayfa Yapısı & Kenar Boşlukları ---
  const oriPills = makePills([
    { key: 'portrait', label: t('depotOriPortrait'), svg: SVG_PORTRAIT },
    { key: 'landscape', label: t('depotOriLandscape'), svg: SVG_LANDSCAPE },
  ], () => state.orientation, (v) => { state.orientation = v; }, 'dp-ori', 'dp-ori-row');

  const marginPills = makePills([
    { key: 'narrow', label: t('depotMarginNarrow') },
    { key: 'normal', label: t('depotMarginNormal') },
    { key: 'custom', label: t('depotMarginCustom') },
  ], () => state.margins.mode, (v) => {
    state.margins.mode = v;
    if (v === 'narrow') Object.assign(state.margins, { top: 1.0, bottom: 1.0, left: 1.0, right: 1.0 });
    else if (v === 'normal') Object.assign(state.margins, { top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 });
    syncMarginInputs();
  }, 'dp-margin');

  const mInputs = {};
  const mkMarginField = (side, labelKey, arrow) => {
    const inp = h('input', {
      type: 'number',
      class: 'dp-cm-inp',
      min: '0.3',
      max: '6.0',
      step: '0.1',
      value: state.margins[side].toFixed(1),
      'data-testid': `dp-margin-${side}`,
      oninput: () => {
        const n = Number(inp.value);
        if (Number.isFinite(n) && n >= 0.3 && n <= 6.0) {
          state.margins[side] = Math.round(n * 10) / 10;
          syncUi();
        }
      },
      onblur: () => { inp.value = state.margins[side].toFixed(1); },
    });
    mInputs[side] = inp;
    return h('label', { class: 'dp-cm-field' },
      h('span', { class: 'dp-cm-lbl' }, t(labelKey)),
      h('span', { class: 'dp-cm-box' },
        h('span', { class: 'dp-cm-arr' }, arrow),
        inp,
        h('span', { class: 'dp-cm-unit' }, 'cm'),
      ),
    );
  };
  const syncMarginInputs = () => {
    for (const side of ['top', 'bottom', 'left', 'right']) {
      if (mInputs[side]) mInputs[side].value = state.margins[side].toFixed(1);
    }
  };
  const customMarginBox = h('div', { class: 'dp-margins-custom', 'data-testid': 'dp-margins-custom', hidden: true },
    mkMarginField('top', 'depotMarginTop', '↑'),
    mkMarginField('bottom', 'depotMarginBottom', '↓'),
    mkMarginField('left', 'depotMarginLeft', '←'),
    mkMarginField('right', 'depotMarginRight', '→'),
  );

  // --- Card 2 Left: Sayfa İşlemleri & Ekleme Konumu ---
  const replaceBtn = h('button', {
    type: 'button',
    class: 'dp-replace-pill on',
    'aria-pressed': 'true',
    'data-testid': 'dp-replace-existing',
    onclick: () => { state.replaceExisting = !state.replaceExisting; syncUi(); },
  });
  replaceBtn.innerHTML = `${icon('trash', 'icon icon-sm')}<span>${t('depotReplacePages')}</span>`;

  const posPills = makePills([
    { key: 'bottom', label: t('depotPosBottom') },
    { key: 'afterCurrent', label: t('depotPosAfterCur') },
    { key: 'top', label: t('depotPosTop') },
  ], () => (state.replaceExisting ? null : state.insertPos), (v) => {
    state.replaceExisting = false;
    state.insertPos = v;
  }, 'dp-pos', 'dp-pos-row');

  // --- Card 2 Right: Sütun & Blok Düzeni ---
  const colPills = makePills([
    { key: 'auto', label: t('depotColAuto') },
    { key: 'one', label: t('depotColOne') },
    { key: 'two', label: t('depotColTwo') },
  ], () => state.colMode, (v) => { state.colMode = v; }, 'dp-col', 'dp-seg-pill');

  const divChk = h('input', {
    type: 'checkbox',
    'data-testid': 'dp-col-divider',
    onchange: () => { state.columnDivider = divChk.checked; syncUi(); },
  });
  const divRow = h('label', { class: 'dp-chk-row' }, divChk, h('span', {}, t('depotColDivider')));

  const spacingPills = makePills([
    { key: 'tight', label: t('depotSpaceTight') },
    { key: 'normal', label: t('depotSpaceNormal') },
    { key: 'solution', label: t('depotSpaceSolution') },
  ], () => state.spacing, (v) => {
    state.spacing = v;
    if (v !== 'tight') state.fitToPage = false;
  }, 'dp-space', 'dp-seg-pill');

  const fitPills = makePills([
    { key: 'orig', label: t('depotScale100') },
    { key: 'fit', label: t('depotScaleFit85') },
  ], () => (state.fitToPage ? 'fit' : 'orig'), (v) => { state.fitToPage = v === 'fit'; }, 'dp-fit', 'dp-seg-pill');

  const fitSec = h('div', { class: 'dp-sub-sec', 'data-testid': 'dp-fit-sec', hidden: true },
    h('div', { class: 'dp-sec-lab' }, t('depotScaleLabel')),
    fitPills.row,
  );

  // --- Card 3: Sayfa Üst Düzeni & Başlık + Otomatik Soru Numarası ---
  const topPills = makePills([
    { key: 'normal', label: t('depotTopNormal') },
    { key: 'firstTop', label: t('depotTopFirst') },
    { key: 'allTop', label: t('depotTopAll') },
  ], () => state.topMode, (v) => { state.topMode = v; }, 'dp-top');

  const titleInp = h('input', {
    type: 'text',
    class: 'dp-title-inp',
    placeholder: t('depotTitlePh'),
    'data-testid': 'dp-title-inp',
    oninput: () => { state.titleText = titleInp.value; syncUi(); },
  });

  const titleSizePills = makePills([
    { key: 'standard', label: t('depotTitleStd') },
    { key: 'large', label: t('depotTitleLarge') },
    { key: 'xlarge', label: t('depotTitleXLarge') },
  ], () => state.titleSize, (v) => { state.titleSize = v; }, 'dp-tsize', 'dp-size-row');

  const autoNumChk = h('input', {
    type: 'checkbox',
    'data-testid': 'dp-autonum',
    onchange: () => { state.autoNumber.on = autoNumChk.checked; syncUi(); },
  });
  const autoNumRow = h('label', { class: 'dp-chk-row' }, autoNumChk, h('span', {}, t('depotAutoNum')));
  const autoNumStylePills = makePills([
    { key: 'dot', label: t('depotAutoNumDot') },
    { key: 'paren', label: t('depotAutoNumParen') },
  ], () => state.autoNumber.style, (v) => { state.autoNumber.style = v; }, 'dp-anstyle', 'dp-seg-pill');
  const autoNumOpts = h('div', { class: 'dp-autonum-opts', hidden: true }, autoNumStylePills.row);

  // --- Footer info pill ---
  const summaryTxt = h('span', {});
  const summaryPill = h('div', { class: 'dp-sum-pill', 'data-testid': 'dp-pack-summary' });
  summaryPill.innerHTML = SVG_INFO;
  summaryPill.append(summaryTxt);

  const syncUi = () => {
    oriPills.sync();
    marginPills.sync();
    customMarginBox.hidden = state.margins.mode !== 'custom';
    replaceBtn.classList.toggle('on', !!state.replaceExisting);
    replaceBtn.setAttribute('aria-pressed', String(!!state.replaceExisting));
    posPills.sync();
    posPills.row.classList.toggle('is-muted', !!state.replaceExisting);
    topPills.sync();
    titleSizePills.sync();
    spacingPills.sync();
    fitPills.sync();
    colPills.sync();
    autoNumStylePills.sync();
    autoNumOpts.hidden = !state.autoNumber.on;
    fitSec.hidden = state.spacing !== 'tight';
    divRow.hidden = state.colMode === 'one';

    const plan = packDepotItems(items, { ...state, pageW, pageH });
    const colTxt = plan.usedTwoCols ? t('depotSum2Col') : t('depotSum1Col');
    const scaleTxt = plan.scalePct < 100
      ? t('depotSumScale').replace('{pct}', String(plan.scalePct))
      : '%100';
    const oriTxt = state.orientation === 'landscape' ? t('depotOriLandscape') : t('depotOriPortrait');
    summaryTxt.textContent = t('depotSumLineOri')
      .replace('{n}', String(items.length))
      .replace('{p}', String(plan.pages.length))
      .replace('{col}', colTxt)
      .replace('{scale}', scaleTxt)
      .replace('{ori}', oriTxt);
  };

  const cardHead = (svgHtml, label) => {
    const el = h('div', { class: 'dp-card-head' });
    el.innerHTML = `${svgHtml}<span>${label}</span>`;
    return el;
  };

  const card1 = h('section', { class: 'dp-card-sec dp-sec-lavender' },
    cardHead(SVG_PORTRAIT, t('depotCardPageSetup')),
    h('div', { class: 'dp-c1-grid' },
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotOriLabel')), oriPills.row),
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotMarginLabel')), marginPills.row, customMarginBox),
    ),
  );

  const card2Left = h('section', { class: 'dp-card-sec dp-sec-rose' },
    cardHead(icon('page', 'dp-ico'), t('depotCardPageActions')),
    h('div', { class: 'dp-sec' },
      h('div', { class: 'dp-sec-lab' }, t('depotPosLabel')),
      replaceBtn,
      posPills.row,
    ),
  );

  const card2Right = h('section', { class: 'dp-card-sec dp-sec-mint' },
    cardHead(SVG_COLS, t('depotCardColBlocks')),
    h('div', { class: 'dp-c2r-grid' },
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotColLabel')), colPills.row, divRow),
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotSpaceLabel')), spacingPills.row, fitSec),
    ),
  );

  const card3 = h('section', { class: 'dp-card-sec dp-sec-amber' },
    cardHead(icon('pageSetup', 'dp-ico'), t('depotCardTopHeader')),
    h('div', { class: 'dp-c3-grid' },
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotTopLabel')), topPills.row),
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotTitleLabel')), titleInp, titleSizePills.row),
      h('div', { class: 'dp-sec' }, h('div', { class: 'dp-sec-lab' }, t('depotAutoNumTitle')), autoNumRow, autoNumOpts),
    ),
  );

  const body = h('div', { class: 'modal-body dp-modal-body' },
    card1,
    h('div', { class: 'dp-mid-grid' }, card2Left, card2Right),
    card3,
  );

  const okBtn = h('button', { type: 'button', class: 'btn primary dp-confirm-btn', 'data-testid': 'dp-pack-confirm' }, t('depotPackConfirm'));
  const cancelBtn = h('button', { type: 'button', class: 'btn dp-cancel-btn', 'data-testid': 'dp-pack-cancel' }, t('cancel'));
  const foot = h('div', { class: 'modal-foot dp-pack-foot' }, summaryPill, h('div', { class: 'grow' }), cancelBtn, okBtn);

  const titleNode = h('div', { class: 'dp-head-stack' },
    h('div', { class: 'dp-head-main' }, t('depotPackTitle')),
    h('div', { class: 'dp-head-sub' }, t('depotPackSub')),
  );
  const m = openModal({ title: titleNode, body, foot, cls: 'dp-pack-modal', closeOnBackdrop: true });

  okBtn.onclick = () => {
    const out = {
      ...state,
      margins: { ...state.margins },
      autoNumber: { ...state.autoNumber },
    };
    m.close(out);
    if (onConfirm) onConfirm(out);
  };
  cancelBtn.onclick = () => m.close(null);

  syncUi();
  return m;
}
