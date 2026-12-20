// Hyperlink popover controller for richToolbar: manages both text-run links and visual/image (QR) links.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';

export function createLinkPopover({ editors, keep, current, remember, restore, refresh, getSaved, clearSaved, beforeOpen, objectLinks = null }) {
  const linkIco = `<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 10.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M10.5 7.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5l1-1"/></svg>`;
  const linkBtn = h('button', { type: 'button', class: 'rt-btn rt-link', 'data-testid': 'rt-link', 'data-tip': t('rtLink'), 'aria-label': t('rtLink'), onpointerdown: keep, onclick: () => openLinkPop() }, h('span', { class: 'rt-link-ico', html: linkIco }), h('span', {}, t('rtLink')));
  const linkExisting = h('div', { class: 'rt-link-list' });
  const linkInText = h('input', { type: 'text', class: 'rt-link-inp', placeholder: t('rtLinkText'), 'data-testid': 'rt-link-text' });
  const linkInUrl = h('input', { type: 'url', class: 'rt-link-inp', placeholder: 'https://...', 'data-testid': 'rt-link-url' });

  const renderLinkList = () => {
    linkExisting.textContent = '';
    const textItems = editors.flatMap((e) => (e.listLinks ? e.listLinks() : []));
    const objItems = objectLinks && objectLinks.list ? objectLinks.list() : [];
    if (!textItems.length && !objItems.length) {
      linkExisting.append(h('div', { class: 'rt-link-none' }, t('rtLinkEmpty')));
      return;
    }
    for (const item of objItems) {
      const itLbl = h('input', { type: 'text', class: 'rt-link-inp', value: item.label || t('rtLinkImage'), readOnly: true });
      const itUrl = h('input', { type: 'url', class: 'rt-link-inp', value: item.link });
      const bSave = h('button', { type: 'button', class: 'btn', onclick: () => { objectLinks.update(item.obj, itUrl.value.trim()); renderLinkList(); refresh(); } }, t('rtLinkSave'));
      const bDel = h('button', { type: 'button', class: 'btn danger', onclick: () => { objectLinks.update(item.obj, ''); renderLinkList(); refresh(); } }, '×');
      linkExisting.append(h('div', { class: 'rt-link-item' }, itLbl, itUrl, bSave, bDel));
    }
    for (const item of textItems) {
      const itTxt = h('input', { type: 'text', class: 'rt-link-inp', value: item.text });
      const itUrl = h('input', { type: 'url', class: 'rt-link-inp', value: item.link });
      const bSave = h('button', { type: 'button', class: 'btn', onclick: () => { item.ed.updateLinkAt(item.pi, item.a, item.b, itTxt.value, itUrl.value); renderLinkList(); refresh(); } }, t('rtLinkSave'));
      const bDel = h('button', { type: 'button', class: 'btn danger', onclick: () => { item.ed.updateLinkAt(item.pi, item.a, item.b, itTxt.value, ''); renderLinkList(); refresh(); } }, '×');
      linkExisting.append(h('div', { class: 'rt-link-item' }, itTxt, itUrl, bSave, bDel));
    }
  };

  const removeInline = () => {
    linkPop.hidden = true;
    const saved = getSaved();
    if (saved) { restore(); saved.ed.applyStyle({ link: null }); refresh(); return; }
    const objTarget = objectLinks && objectLinks.target ? objectLinks.target() : null;
    if (objTarget) { objectLinks.update(objTarget, ''); refresh(); }
  };

  const applyInline = () => {
    const saved = getSaved();
    const objTarget = !saved && objectLinks && objectLinks.target ? objectLinks.target() : null;
    if (objTarget && (!saved || !editors.length)) {
      linkPop.hidden = true;
      objectLinks.update(objTarget, linkInUrl.value.trim());
      refresh();
      return;
    }
    const tgt = (saved && saved.ed) || editors.find((e) => !e.badge) || editors[0];
    if (!tgt) {
      if (objTarget) { linkPop.hidden = true; objectLinks.update(objTarget, linkInUrl.value.trim()); refresh(); }
      return;
    }
    linkPop.hidden = true;
    if (saved) restore(); else tgt.focusEnd && tgt.focusEnd();
    tgt.applyLinkEdit(linkInText.value, linkInUrl.value);
    refresh();
  };

  const prepareInline = () => {
    const ed = current();
    if (ed) remember(); else clearSaved();
    renderLinkList();
    const info = ed && ed.selectedInfo ? ed.selectedInfo() : null;
    const objTarget = !info && objectLinks && objectLinks.target ? objectLinks.target() : null;
    linkInText.value = info ? info.text : (objTarget ? t('rtLinkImage') : '');
    linkInText.readOnly = !!objTarget && !info;
    linkInUrl.value = (info && info.link) || (objTarget && objTarget.linkUri) || '';
  };

  const linkPop = h('div', { class: 'bx-pop rt-link-pop', hidden: true, 'data-testid': 'rt-link-pop' },
    h('div', { class: 'rt-link-sec' }, t('rtLinkExisting')),
    linkExisting,
    h('div', { class: 'rt-link-sep' }),
    h('div', { class: 'rt-link-sec' }, t('rtLinkNew')),
    h('div', { class: 'rt-link-row' },
      h('label', { class: 'rt-link-col' }, h('span', {}, t('rtLinkText')), linkInText),
      h('label', { class: 'rt-link-col' }, h('span', {}, t('rtLinkUrl')), linkInUrl)),
    h('div', { class: 'rt-link-acts' },
      h('button', { type: 'button', class: 'btn', 'data-testid': 'rt-link-rm', onclick: removeInline }, t('rtLinkRemove')),
      h('div', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn primary', 'data-testid': 'rt-link-ok', onclick: applyInline }, t('rtLinkApply'))));

  const openLinkPop = (anchor = linkBtn) => {
    if (!linkPop.hidden) { linkPop.hidden = true; return; }
    if (beforeOpen) beforeOpen();
    prepareInline();
    if (linkPop.parentNode !== document.body) {
      document.querySelectorAll('body > .rt-link-pop').forEach((n) => { if (n !== linkPop) n.remove(); });
      document.body.appendChild(linkPop);
    }
    linkPop.hidden = false;
    const r = anchor.getBoundingClientRect(), w = Math.min(520, window.innerWidth - 16);
    linkPop.style.width = w + 'px';
    linkPop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px';
    const hPx = linkPop.offsetHeight || 160;
    linkPop.style.top = (r.bottom + 6 + hPx <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - hPx - 8)) + 'px';
  };

  return { linkBtn, linkPop, openLinkPop, linkInText, linkInUrl, prepareInline, applyInline, removeInline };
}
