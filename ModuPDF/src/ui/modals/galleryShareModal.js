// Mobile multi-page image export confirmation modal.
// iOS Safari expires user-gesture activation during async PDF->canvas rendering,
// so we present a clean one-tap button whose direct click synchronously invokes
// navigator.share({ files, title }), with an instant ZIP/download fallback.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';

export const MAX_GALLERY_SHARE_PAGES = 15;

export function buildImageFiles(imgs, base, type) {
  const mime = type === 'png' ? 'image/png' : 'image/jpeg';
  if (typeof File === 'undefined') return [];
  const safeBase = String(base || 'ModuPDF').replace(/[\\/:*?"<>|]+/g, '_');
  const single = imgs.length === 1;
  return imgs.map((f, idx) => {
    const fileName = single ? `${safeBase}.${type}` : (f.name || `Sayfa ${String(idx + 1).padStart(2, '0')}.${type}`);
    return new File([f.blob], fileName, { type: (f.blob && f.blob.type) || mime });
  });
}

export function canShareImageFiles(files, nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_GALLERY_SHARE_PAGES) return false;
  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return !!nav.canShare({ files });
  } catch {
    return false;
  }
}

export function openGalleryShareModal({ files, title, onZipFallback, nav = typeof navigator !== 'undefined' ? navigator : null }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (status) => {
      if (settled) return;
      settled = true;
      try { m.close(); } catch { /* ignore */ }
      resolve(status);
    };

    const count = files.length;
    const readyText = count === 1
      ? t('galleryShareReadyOne')
      : t('galleryShareReady').replace('{n}', String(count));
    const fallbackLabel = count > 1 ? t('galleryShareZipBtn') : t('galleryShareDlBtn');

    const shareBtn = h('button', {
      type: 'button',
      class: 'btn primary',
      'data-testid': 'gallery-share-go',
    }, t('galleryShareBtn'));

    const zipBtn = h('button', {
      type: 'button',
      class: 'btn',
      'data-testid': 'gallery-share-zip',
    }, fallbackLabel);

    shareBtn.onclick = () => {
      shareBtn.disabled = true;
      // CRITICAL: call nav.share synchronously inside the click handler for iOS Safari gesture activation.
      let sharePromise;
      try {
        sharePromise = nav.share({ files, title });
      } catch (err) {
        shareBtn.disabled = false;
        if (err && err.name === 'AbortError') { finish('cancelled'); return; }
        Promise.resolve(onZipFallback && onZipFallback()).then(() => finish('fallback'));
        return;
      }
      Promise.resolve(sharePromise).then(
        () => finish('shared'),
        (err) => {
          shareBtn.disabled = false;
          if (err && err.name === 'AbortError') { finish('cancelled'); return; }
          Promise.resolve(onZipFallback && onZipFallback()).then(() => finish('fallback'));
        },
      );
    };

    zipBtn.onclick = async () => {
      zipBtn.disabled = true;
      shareBtn.disabled = true;
      try {
        if (onZipFallback) await onZipFallback();
      } finally {
        finish('fallback');
      }
    };

    const body = h('div', { class: 'modal-body gallery-share-body' },
      h('p', { class: 'gallery-share-lead' }, readyText),
      h('p', { class: 'gallery-share-hint' }, t('galleryShareHint')),
      h('div', { class: 'gallery-share-actions' }, shareBtn, zipBtn));

    const foot = h('div', { class: 'modal-foot' },
      h('div', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: () => finish('cancelled') }, t('cancel')));

    const m = openModal({
      title: t('galleryShareTitle'),
      body,
      foot,
      closeOnBackdrop: true,
      onClose: () => finish('cancelled'),
    });
  });
}
