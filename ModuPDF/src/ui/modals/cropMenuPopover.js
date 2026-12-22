// Ribbon "Kırp" dropdown menu: Classic Crop, Freehand Lasso Crop, and Shape-Based Crop
// (8 shapes + live opacity, border color/width, and outer glow presets).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { CROP_SHAPES, cropShapeToSvgPath } from '../../engines/image/maskCrop.js';

const SHAPE_KEYS = {
  circle: 'scCircle', roundRect: 'scRoundRect', hexagon: 'scHexagon',
  star: 'scStar', cloud: 'scCloud', heart: 'scHeart', badge: 'scBadge', speech: 'scSpeech',
};

export function openCropRibbonMenu(app, anchor) {
  document.querySelectorAll('.crop-pop').forEach((n) => n.remove());
  const preset = app.shapeCropPreset || (app.shapeCropPreset = {
    shape: 'circle', opacity: 1, borderWidth: 0, borderColor: '#ffffff', glowSize: 0, glowColor: '#3b82f6',
  });

  const pop = h('div', { class: 'crop-pop', 'data-testid': 'crop-menu-pop' });
  const close = () => { pop.remove(); document.removeEventListener('pointerdown', onOut, true); document.removeEventListener('keydown', onKey, true); };
  const onOut = (e) => { if (!pop.contains(e.target) && (!anchor || !anchor.contains(e.target))) close(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };

  const mkRow = (ic, label, cmdName) => h('button', {
    type: 'button',
    class: 'it-menu-btn' + (app.session.tool === cmdName ? ' on' : ''),
    onclick: () => { close(); app.setTool(app.session.tool === cmdName ? 'select' : cmdName); },
    html: icon(ic, 'icon icon-sm') + `<span>${label}</span>`,
  });

  const shapeGrid = h('div', { class: 'crop-shape-grid' });
  for (const sh of CROP_SHAPES) {
    const btn = h('button', {
      type: 'button',
      class: 'crop-shape-btn' + (preset.shape === sh ? ' on' : ''),
      title: t(SHAPE_KEYS[sh]),
      'data-testid': `crop-shape-${sh}`,
      html: `<svg viewBox="0 0 28 28" width="22" height="22"><path d="${cropShapeToSvgPath(sh, { x: 3, y: 3, w: 22, h: 22 })}" fill="currentColor" opacity="0.2" stroke="currentColor" stroke-width="1.8"/></svg><span>${t(SHAPE_KEYS[sh])}</span>`,
      onclick: () => {
        preset.shape = sh;
        close();
        app.setTool('shapeCrop');
      },
    });
    shapeGrid.append(btn);
  }

  const opVal = h('span', { class: 'fsc-val' }, `${Math.round(preset.opacity * 100)}%`);
  const opInp = h('input', {
    type: 'range', min: 20, max: 100, step: 5, value: Math.round(preset.opacity * 100),
    oninput: () => { preset.opacity = Number(opInp.value) / 100; opVal.textContent = `${opInp.value}%`; },
  });
  const bcInp = h('input', {
    type: 'color', class: 'fsc-color', value: preset.borderColor,
    oninput: () => { preset.borderColor = bcInp.value; if (!preset.borderWidth) { preset.borderWidth = 3; bwSel.value = '3'; } },
  });
  const bwSel = h('select', { class: 'fsc-sel', onchange: () => { preset.borderWidth = Number(bwSel.value) || 0; } },
    h('option', { value: '0', selected: preset.borderWidth === 0 }, t('scNone')),
    h('option', { value: '1.5', selected: preset.borderWidth === 1.5 }, t('scThin')),
    h('option', { value: '3', selected: preset.borderWidth === 3 }, t('scMed')),
    h('option', { value: '5', selected: preset.borderWidth === 5 }, t('scThick')));
  const gcInp = h('input', {
    type: 'color', class: 'fsc-color', value: preset.glowColor,
    oninput: () => { preset.glowColor = gcInp.value; if (!preset.glowSize) { preset.glowSize = 7; gwSel.value = '7'; } },
  });
  const gwSel = h('select', { class: 'fsc-sel', onchange: () => { preset.glowSize = Number(gwSel.value) || 0; } },
    h('option', { value: '0', selected: preset.glowSize === 0 }, t('scNone')),
    h('option', { value: '4', selected: preset.glowSize === 4 }, t('scSoft')),
    h('option', { value: '7', selected: preset.glowSize === 7 }, t('scMed')),
    h('option', { value: '11', selected: preset.glowSize === 11 }, t('scStrong')));

  const styleCard = h('div', { class: 'crop-style-card' },
    h('div', { class: 'crop-style-row' }, h('span', {}, t('scOpacity')), opInp, opVal),
    h('div', { class: 'crop-style-row' }, h('span', {}, t('scBorder')), bcInp, bwSel),
    h('div', { class: 'crop-style-row' }, h('span', {}, t('scGlow')), gcInp, gwSel));

  pop.append(
    mkRow('crop', t('cropClassic'), 'crop'),
    mkRow('split', t('cropFreehand'), 'lassoCrop'),
    h('div', { class: 'it-pop-sep' }),
    h('div', { class: 'it-quick-head' }, t('cropByShape')),
    shapeGrid,
    styleCard,
  );

  document.body.append(pop);
  const r = anchor ? anchor.getBoundingClientRect() : { left: 220, bottom: 72 };
  pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left)) + 'px';
  pop.style.top = Math.min(r.bottom + 6, Math.max(8, window.innerHeight - pop.offsetHeight - 8)) + 'px';
  document.addEventListener('pointerdown', onOut, true);
  document.addEventListener('keydown', onKey, true);
}
