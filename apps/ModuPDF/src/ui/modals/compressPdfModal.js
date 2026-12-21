// Ribbon-harmonized "Sıkıştırılmış PDF" dialog:
// Left: red/coral "Maksimum Sıkıştırma" card (150-250 DPI single-layer artwork + original vector text).
// Right: unified blue/indigo 3-card standard group (Küçük Boyut / Dengeli / Yüksek Kalite, %50-%92).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { openModal } from '../common/modal.js';
import { COMPRESS_PRESETS, clampQuality, maxDimForQuality, formatBytes } from '../../engines/export/pdfCompress.js';
import {
  MAX_COMPRESS_MIN_DPI, MAX_COMPRESS_MAX_DPI, MAX_COMPRESS_DEFAULT_DPI, clampMaxDpi,
} from '../../engines/export/pdfCompressMax.js';

export function openCompressPdfModal({ onRun, initialQuality = 75, initialDpi = MAX_COMPRESS_DEFAULT_DPI, estimatedOrigBytes = 0, allowMax = true } = {}) {
  return new Promise((resolve) => {
    let mode = 'standard'; // 'standard' | 'max'
    let quality = clampQuality(initialQuality);
    let dpi = clampMaxDpi(initialDpi);
    let running = false;
    let finished = false;

    const presetCards = [];
    const maxCard = h('button', {
      type: 'button',
      class: 'cmp-preset-card cmp-max-card',
      role: 'radio',
      'data-testid': 'cmp-preset-max',
      onclick: () => {
        if (running) return;
        mode = 'max';
        syncUi();
      },
    },
    h('div', { class: 'cmp-preset-top' },
      h('span', { class: 'cmp-preset-name' }, t('compressPresetMax')),
    ),
    h('div', { class: 'cmp-preset-desc' }, t('compressPresetMaxDesc')));

    const stdGroup = h('div', { class: 'cmp-std-group' });
    const presetRow = h('div', { class: 'cmp-presets-row' + (allowMax ? '' : ' no-max'), role: 'radiogroup' }, ...(allowMax ? [maxCard] : []), stdGroup);

    const sliderLab = h('label', { class: 'cmp-slider-lab' }, t('compressQualityLabel'));
    const valBadge = h('span', { class: 'cmp-val-pill', 'data-testid': 'cmp-quality-val' }, `%${quality}`);
    const scaleMin = h('span', {}, '%50');
    const dimHint = h('span', { class: 'cmp-dim-hint' }, '');
    const scaleMax = h('span', {}, '%92');
    const slider = h('input', {
      type: 'range',
      class: 'cmp-slider',
      min: '50',
      max: '92',
      step: '1',
      value: String(quality),
      'data-testid': 'cmp-quality-slider',
    });

    const dpiTierHint = (d) => {
      if (d <= 170) return t('compressDpiHintLow');
      if (d <= 215) return t('compressDpiHintMid');
      return t('compressDpiHintHigh');
    };

    const safeIco = h('span', { class: 'cmp-safe-ico', html: icon('check', 'icon icon-sm') });
    const safeTxt = h('span', {}, t('compressSafeNote'));
    const safeNote = h('div', { class: 'cmp-safe-note', 'data-testid': 'cmp-note' }, safeIco, safeTxt);

    let modalEl = null;

    const syncUi = () => {
      const isMax = mode === 'max';
      if (modalEl) modalEl.classList.toggle('is-max', isMax);
      maxCard.classList.toggle('on', isMax);
      maxCard.setAttribute('aria-checked', isMax ? 'true' : 'false');

      if (isMax) {
        dpi = clampMaxDpi(dpi);
        slider.min = String(MAX_COMPRESS_MIN_DPI);
        slider.max = String(MAX_COMPRESS_MAX_DPI);
        slider.step = '5';
        slider.value = String(dpi);
        sliderLab.textContent = t('compressDpiLabel');
        valBadge.textContent = `${dpi} DPI`;
        const pct = ((dpi - MAX_COMPRESS_MIN_DPI) / (MAX_COMPRESS_MAX_DPI - MAX_COMPRESS_MIN_DPI)) * 100;
        slider.style.setProperty('--cmp-pct', `${pct.toFixed(1)}%`);
        scaleMin.textContent = `${MAX_COMPRESS_MIN_DPI} DPI`;
        scaleMax.textContent = `${MAX_COMPRESS_MAX_DPI} DPI`;
        dimHint.textContent = dpiTierHint(dpi);
        safeTxt.textContent = t('compressMaxNote');
        safeIco.innerHTML = icon('compress', 'icon icon-sm');
        safeNote.classList.add('is-max');
      } else {
        quality = clampQuality(quality);
        slider.min = '50';
        slider.max = '92';
        slider.step = '1';
        slider.value = String(quality);
        sliderLab.textContent = t('compressQualityLabel');
        valBadge.textContent = `%${quality}`;
        const pct = ((quality - 50) / (92 - 50)) * 100;
        slider.style.setProperty('--cmp-pct', `${pct.toFixed(1)}%`);
        scaleMin.textContent = '%50';
        scaleMax.textContent = '%92';
        dimHint.textContent = t('compressMaxDimHint').replace('{px}', String(maxDimForQuality(quality)));
        safeTxt.textContent = t('compressSafeNote');
        safeIco.innerHTML = icon('check', 'icon icon-sm');
        safeNote.classList.remove('is-max');
      }

      for (const { preset, el } of presetCards) {
        const active = !isMax && Math.abs(quality - preset.quality) <= 2;
        el.classList.toggle('on', active);
        el.setAttribute('aria-checked', active ? 'true' : 'false');
      }
    };

    const presetMeta = {
      small: { title: t('compressPresetSmall'), desc: t('compressPresetSmallDesc') },
      balanced: { title: t('compressPresetBalanced'), desc: t('compressPresetBalancedDesc') },
      high: { title: t('compressPresetHigh'), desc: t('compressPresetHighDesc') },
    };

    for (const preset of COMPRESS_PRESETS) {
      const meta = presetMeta[preset.id];
      const card = h('button', {
        type: 'button',
        class: 'cmp-preset-card cmp-std-card',
        role: 'radio',
        'data-testid': `cmp-preset-${preset.id}`,
        onclick: () => {
          if (running) return;
          mode = 'standard';
          quality = preset.quality;
          syncUi();
        },
      },
      h('div', { class: 'cmp-preset-top' },
        h('span', { class: 'cmp-preset-name' }, meta.title),
        h('span', { class: 'cmp-preset-pct' }, `%${preset.quality}`),
      ),
      h('div', { class: 'cmp-preset-desc' }, meta.desc));
      presetCards.push({ preset, el: card });
      stdGroup.append(card);
    }

    slider.addEventListener('input', () => {
      if (running) return;
      if (mode === 'max') dpi = clampMaxDpi(slider.value);
      else quality = clampQuality(slider.value);
      syncUi();
    });

    const sliderCard = h('div', { class: 'cmp-slider-card' },
      h('div', { class: 'cmp-slider-head' }, sliderLab, valBadge),
      slider,
      h('div', { class: 'cmp-slider-scale' }, scaleMin, dimHint, scaleMax),
    );

    const progLabel = h('div', { class: 'cmp-prog-label' }, '');
    const progFill = h('div', { class: 'cmp-prog-fill' });
    const progWrap = h('div', { class: 'cmp-prog-wrap', hidden: true },
      progLabel,
      h('div', { class: 'cmp-prog-track' }, progFill),
    );

    const metaRow = estimatedOrigBytes > 0
      ? h('div', { class: 'cmp-orig-meta' }, `${t('compressOrigSize')}: `, h('strong', {}, formatBytes(estimatedOrigBytes)))
      : null;

    const body = h('div', { class: 'modal-body cmp-body' },
      presetRow,
      sliderCard,
      safeNote,
      metaRow,
      progWrap,
    );

    const cancelBtn = h('button', { type: 'button', class: 'btn', onclick: () => { if (!running) m.close(null); } }, t('cancel'));
    const runBtn = h('button', {
      type: 'button',
      class: 'btn primary cmp-run-btn',
      'data-testid': 'cmp-run',
      html: icon('compress', 'icon icon-sm') + `<span>${t('compressAndSave')}</span>`,
    });

    const foot = h('div', { class: 'modal-foot cmp-foot' }, h('div', { class: 'grow' }), cancelBtn, runBtn);

    const m = openModal({
      title: t('compressModalTitle'),
      body,
      foot,
      cls: 'cmp-modal' + (allowMax ? '' : ' no-max'),
      closeOnBackdrop: false,
      onEscape: (e) => { if (running) e.preventDefault(); },
      onClose: () => { if (!finished) resolve(null); },
    });
    modalEl = body.closest('.modal');
    syncUi();

    const setProgress = ({ phase = '', done = 0, total = 0 } = {}) => {
      progWrap.hidden = false;
      if (phase === 'build') {
        progLabel.textContent = t('compressPhaseBuild');
        progFill.style.width = '10%';
      } else if (phase === 'save') {
        progLabel.textContent = t('compressPhaseSave');
        progFill.style.width = '95%';
      } else if (phase === 'pages' && total > 0) {
        const pct = Math.round(12 + (done / total) * 82);
        progLabel.textContent = t('compressPhasePages').replace('{done}', String(done)).replace('{total}', String(total));
        progFill.style.width = `${Math.min(93, pct)}%`;
      } else if (total > 0) {
        const pct = Math.round(16 + (done / total) * 76);
        progLabel.textContent = t('compressPhaseImages').replace('{done}', String(done)).replace('{total}', String(total));
        progFill.style.width = `${Math.min(92, pct)}%`;
      } else {
        progLabel.textContent = t('compressPhaseOptimize');
        progFill.style.width = '68%';
      }
    };

    const setDisabled = (v) => {
      cancelBtn.disabled = v;
      runBtn.disabled = v;
      slider.disabled = v;
      maxCard.disabled = v;
      for (const { el } of presetCards) el.disabled = v;
    };

    runBtn.onclick = async () => {
      if (running) return;
      const opts = { mode, quality, maxDim: maxDimForQuality(quality), dpi };
      if (!onRun) { finished = true; m.close(); resolve(opts); return; }
      running = true;
      setDisabled(true);
      setProgress({ phase: 'build' });
      try {
        const result = await onRun({ ...opts, setProgress });
        finished = true;
        running = false;
        m.close();
        resolve(result);
      } catch (err) {
        running = false;
        setDisabled(false);
        progWrap.hidden = true;
        throw err;
      }
    };
  });
}
