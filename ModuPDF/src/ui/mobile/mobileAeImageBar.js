// Mobile "Düzenle" Image Editing Shell:
// Moves İptal / Uygula to the top bar, removes Metin Ekle & Görsel Ekle,
// hides floating Rötuş / Görseli Değiştir pills on top of the image,
// and mounts a clean bottom bar: Değiştir · Kırp · Rötuş · Sil · Katman · Metin Tara · Köprü.
import { fitMobileAeViewport } from './mobileAeViewport.js';
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { isExperimentalOcrEnabled } from '../../engines/ocr/paddle.js';

const SVG_LINK = '<svg class="icon icon-sm" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 10.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M10.5 7.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5l1-1"/></svg>';

export function setupMobileAeImageBar({
  modalEl, body, st, rt, onCancel, onApply, onCrop, onDelete, onZorder, onOcr,
}) {
  if (!modalEl || !body) return () => {};
  modalEl.classList.add('m-ae-mobile', 'm-ae-img-mode');
  const cleanups = [];
  cleanups.push(fitMobileAeViewport(modalEl)); // fix202

  // Move İptal / Uygula into modal header
  const head = modalEl.querySelector('.modal-head');
  if (head) {
    const btnCancel = h('button', {
      type: 'button', class: 'm-ae-kb-btn m-ae-kb-cancel', 'data-testid': 'm-ae-img-cancel',
      onclick: () => onCancel && onCancel(),
    }, t('cancel'));
    const btnApply = h('button', {
      type: 'button', class: 'm-ae-kb-btn m-ae-kb-apply', 'data-testid': 'm-ae-img-apply',
      onclick: () => onApply && onApply(),
      html: icon('check', 'icon icon-xs') + `<span>${t('apply')}</span>`,
    });
    head.prepend(btnCancel);
    head.append(btnApply);
    cleanups.push(() => { btnCancel.remove(); btnApply.remove(); });
  }

  const live = (o) => !!o && !o.deleted;
  const isImgObj = (o) => live(o) && (o.type === 'img' || o.type === 'photo') && !o.ocrPatch;
  const images = () => (st.objs || []).filter(isImgObj);
  // fix207: open with the (single) picture selected, so handles + Değiştir / Rötuş are ready at once
  if (!(st.sel && live(st.sel)) && images().length === 1 && st.select) st.select(images()[0]);
  const pickTargetObj = () => {
    const cur = st.sel && live(st.sel) ? st.sel : null;
    if (cur && (isImgObj(cur) || cur.placeholder)) return cur;
    const imgs = images();
    if (cur && imgs.length !== 1) return cur;
    if (imgs.length) return imgs.find((o) => !o.placeholder) || imgs[0];
    return cur || (st.objs || []).find(live) || null;
  };
  // Editable picture for Değiştir / Rötuş (a PDF photo is type 'photo', an inserted picture 'img')
  const pickImageObj = () => {
    const o = pickTargetObj();
    return o && isImgObj(o) && !o.placeholder ? o : null;
  };
  const ensureTarget = () => {
    const o = pickTargetObj();
    if (o && st.sel !== o && st.select) st.select(o);
    return o;
  };
  const ensureImage = () => {
    const o = pickImageObj();
    if (o && st.sel !== o && st.select) st.select(o);
    return o;
  };

  // Compact Katman popover (Öne Getir / Arkaya Gönder)
  let layerPop = null;
  const closeLayerPop = () => { if (layerPop) { layerPop.remove(); layerPop = null; } bLayer.classList.remove('active'); };
  const onDocDown = (e) => { if (layerPop && !layerPop.contains(e.target)) closeLayerPop(); };
  document.addEventListener('pointerdown', onDocDown, true);
  cleanups.push(() => { closeLayerPop(); document.removeEventListener('pointerdown', onDocDown, true); });

  const mkBtn = (key, icHtml, label, onClick, cls = '') => h('button', {
    type: 'button',
    class: 'm-ae-img-btn ' + cls,
    'data-testid': 'm-ae-img-' + key,
    onclick: (e) => { e.stopPropagation(); closeLayerPop(); onClick(e.currentTarget); },
    html: icHtml + `<span>${label}</span>`,
  });

  const bReplace = mkBtn('replace', icon('image', 'icon icon-sm'), t('mImgReplace'), () => {
    const o = ensureImage();
    if (o && st.pickImageFor) st.pickImageFor(o);
  });
  const bCrop = mkBtn('crop', icon('crop', 'icon icon-sm'), t('crop'), () => {
    ensureTarget();
    onCrop && onCrop();
  });
  const bRetouch = mkBtn('retouch', icon('sliders', 'icon icon-sm'), t('mImgRetouch'), () => {
    const o = ensureImage();
    if (!o || !st.toggleRetouchPanel) return;
    st.toggleRetouchPanel(o);
    // fix207: on phones the slider panel is docked above the bottom bar (CSS); make sure it is shown
    const panel = modalEl.querySelector('.ae-retouch-panel');
    if (panel && !panel.hidden) modalEl.classList.add('m-ae-retouch-open');
    else modalEl.classList.remove('m-ae-retouch-open');
  });
  const bDel = mkBtn('del', icon('trash', 'icon icon-sm'), t('del'), () => {
    ensureTarget();
    onDelete && onDelete();
  }, 'danger');
  const bLayer = mkBtn('layer', icon('layers', 'icon icon-sm'), t('mImgLayer'), (btn) => {
    ensureTarget();
    // fix207: mounted on the modal (fixed), not inside the bar: the bar scrolls horizontally and
    // therefore clips anything drawn above it.
    layerPop = h('div', { class: 'm-ae-subpop m-ae-layer-pop m-ae-layer-pop-fixed', 'data-testid': 'm-ae-layer-pop' },
      h('button', { type: 'button', class: 'm-sheet-row', onclick: () => { closeLayerPop(); onZorder && onZorder(1); }, html: icon('up', 'icon icon-sm') + `<span>${t('aeFront')}</span>` }),
      h('button', { type: 'button', class: 'm-sheet-row', onclick: () => { closeLayerPop(); onZorder && onZorder(-1); }, html: icon('down', 'icon icon-sm') + `<span>${t('aeBack')}</span>` }),
    );
    modalEl.append(layerPop);
    const r = btn.getBoundingClientRect();
    const pw = layerPop.offsetWidth || 190, ph = layerPop.offsetHeight || 110;
    const vw = window.innerWidth || 390;
    const left = Math.max(8, Math.min(vw - pw - 8, r.left + r.width / 2 - pw / 2));
    const barTop = bar.getBoundingClientRect().top;
    layerPop.style.left = Math.round(left) + 'px';
    layerPop.style.top = Math.round(Math.max(8, (barTop || r.top) - ph - 8)) + 'px';
    bLayer.classList.add('active');
    void ph;
  });
  const items = [bReplace, bCrop, bRetouch, bDel, bLayer];
  if (isExperimentalOcrEnabled() && onOcr) {
    items.push(mkBtn('ocr', icon('scanText', 'icon icon-sm'), t('ocrScan'), () => onOcr()));
  }
  const bLink = mkBtn('link', SVG_LINK, t('rtLink'), (btn) => {
    ensureTarget();
    if (rt && rt.openLinkPop) rt.openLinkPop(btn);
  });
  items.push(bLink);

  const bar = h('div', { class: 'm-ae-img-bar', 'data-testid': 'm-ae-img-bar' }, ...items);
  body.append(bar);
  cleanups.push(() => {
    bar.remove();
    modalEl.classList.remove('m-ae-mobile', 'm-ae-img-mode', 'm-ae-retouch-open');
  });

  const sync = () => {
    const o = pickTargetObj();
    const hasImg = !!pickImageObj();
    bReplace.disabled = !hasImg;
    bRetouch.disabled = !hasImg;
    const panel = modalEl.querySelector('.ae-retouch-panel');
    bRetouch.classList.toggle('active', !!panel && !panel.hidden);
    bCrop.disabled = !o || !(st.cropable && st.cropable(o));
    bCrop.classList.toggle('active', st.mode === 'crop');
    bDel.disabled = !o && !(st.multiSel && st.multiSel.size > 0);
    bLayer.disabled = !o;
  };
  sync();

  return {
    sync,
    destroy: () => {
      for (const fn of cleanups) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
