// fix211: mobile text "Düzenle" — while the keyboard is open (ae-kb-open), the bottom dock is hidden
// and a SINGLE horizontal scrollable strip appears directly below .modal-head:
//   Far left (pinned outside horizontal scroll):
//     [⌨️] (Klavyeyi Kapat) + [←] (visible whenever any category is expanded, 1-tap collapse)
//   Horizontal track:
//     Same icon-above-label category boxes as bottom dock:
//       [Metin] [Paragraf] [Aralık] [Biçim] [Sembol] [Emoji]
//     Tapping any category expands ONLY that category inline directly to its right:
//       [⌨️] [←] ... [Metin (active) | B I U x² x₂ · − 18,5 + · Renk · Font · Köprü] [Paragraf] ...
//     Tapping another category closes the previous one and opens the new one inline to its right.
//     Real controls (row1Main, drawers, font list) are MOVED (never duplicated) and restored when closed.

const SVG_BACK = '<svg class="icon icon-sm" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 4.2 6.5 9l5 4.8"/></svg>';
const FOCUSABLE = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

export function setupMobileAeKbTopBar({
  modalEl, h, t, row1Main, kbCloseBtn, drawers, tabBtns, getActiveTab, setTab, onCloseKeyboard, cleanups,
}) {
  if (!modalEl || !row1Main) return null;
  const keep = (e) => {
    const tg = e.target;
    if (tg && tg.closest && tg.closest(FOCUSABLE)) return;
    e.preventDefault();
  };

  // Pinned left controls (outside horizontal scroll)
  const kbBtn = h('button', {
    type: 'button', class: 'm-ae-kb-top-kb', 'data-testid': 'm-ae-kb-top-kb',
    'aria-label': t('mAeCloseKb'), title: t('mAeCloseKb'), html: kbCloseBtn ? kbCloseBtn.innerHTML : '⌨',
    onclick: (e) => { e.stopPropagation(); if (onCloseKeyboard) onCloseKeyboard(); },
  });
  const backBtn = h('button', {
    type: 'button', class: 'm-ae-kb-top-back', 'data-testid': 'm-ae-kb-top-back',
    'aria-label': t('mAeTopBack'), title: t('mAeTopBack'), html: SVG_BACK, hidden: true,
    onclick: (e) => { e.stopPropagation(); collapse(); },
  });
  const track = h('div', { class: 'm-ae-kb-top-track', 'data-testid': 'm-ae-kb-top-track' });
  const bar = h('div', { class: 'm-ae-kb-top', 'data-testid': 'm-ae-kb-top', hidden: true }, kbBtn, backBtn, track);
  bar.addEventListener('pointerdown', keep);
  bar.addEventListener('mousedown', keep);
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  const head = modalEl.querySelector('.modal-head');
  if (head && head.parentNode) head.parentNode.insertBefore(bar, head.nextSibling);
  else modalEl.prepend(bar);

  // Category boxes matching the exact icon-above-label bottom dock tabs
  const catOrder = [
    { key: 'text', label: t('mAeText') },
    { key: 'para', label: t('mAePara') },
    { key: 'space', label: t('mAeSpace') },
    { key: 'format', label: t('mAeFormat') },
    { key: 'symbol', label: t('mAeSymbol') },
    { key: 'emoji', label: t('mAeEmoji') },
  ].filter((c) => c.key === 'text' || (drawers && drawers[c.key]));

  const groups = {};
  const catBtns = {};
  const slots = {};

  for (const c of catOrder) {
    const srcBtn = tabBtns && tabBtns[c.key];
    const icoClone = srcBtn && srcBtn.querySelector('.m-ae-ico')
      ? srcBtn.querySelector('.m-ae-ico').cloneNode(true)
      : null;
    const btn = h('button', {
      type: 'button',
      class: 'm-ae-kb-top-tab',
      'data-testid': 'm-ae-kb-top-' + c.key,
      'data-cat': c.key,
      onclick: (e) => { e.stopPropagation(); toggleCat(c.key); },
    }, icoClone, h('span', { class: 'm-ae-lbl' }, c.label));
    const slot = h('div', {
      class: 'm-ae-kb-top-expand',
      'data-testid': 'm-ae-kb-top-expand-' + c.key,
      hidden: true,
    });
    const grp = h('div', { class: 'm-ae-kb-top-group', 'data-cat': c.key }, btn, slot);
    groups[c.key] = grp;
    catBtns[c.key] = btn;
    slots[c.key] = slot;
    track.append(grp);
  }

  let active = false;      // strip active (keyboard open)
  let expanded = null;     // 'text' | 'para' | 'space' | 'format' | 'symbol' | 'emoji' | null
  let textSub = null;      // 'color' | 'link' | 'fonts' | null (sub-panel inside expanded 'text')
  const moved = [];        // { node, ph }

  const moveNode = (node, targetSlot) => {
    if (!node || !node.parentNode || !targetSlot) return;
    const ph = document.createComment('fix211');
    node.parentNode.insertBefore(ph, node);
    moved.push({ node, ph });
    targetSlot.appendChild(node);
  };
  const restoreMoved = () => {
    for (let i = moved.length - 1; i >= 0; i--) {
      const { node, ph } = moved[i];
      if (ph.parentNode) ph.parentNode.insertBefore(node, ph);
      ph.remove();
    }
    moved.length = 0;
  };

  const fillSlot = (cat, sub = null) => {
    restoreMoved();
    const slot = slots[cat];
    if (!slot) return false;
    slot.classList.toggle('is-fonts', cat === 'text' && sub === 'fonts');
    if (cat === 'text') {
      if (sub === 'fonts') {
        const list = document.querySelector('body > .rt-font-list:not([hidden])');
        if (!list) return false;
        for (const ch of [...list.children]) moveNode(ch, slot);
        list.hidden = true;
      } else if ((sub === 'color' || sub === 'link') && drawers[sub]) {
        moveNode(drawers[sub], slot);
      } else {
        moveNode(row1Main, slot);
      }
    } else {
      const d = drawers[cat];
      if (!d) return false;
      moveNode(d, slot);
    }
    return true;
  };

  const render = () => {
    const hasOpen = !!expanded;
    backBtn.hidden = !hasOpen;
    bar.classList.toggle('has-expanded', hasOpen);
    if (hasOpen) bar.dataset.cat = expanded; else delete bar.dataset.cat;
    for (const c of catOrder) {
      const isOpen = expanded === c.key;
      catBtns[c.key].classList.toggle('active', isOpen);
      catBtns[c.key].setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      groups[c.key].classList.toggle('is-open', isOpen);
      slots[c.key].hidden = !isOpen;
    }
  };

  const scrollGroupIntoView = (cat) => {
    const grp = groups[cat];
    if (!grp) return;
    try {
      const targetLeft = Math.max(0, grp.offsetLeft - 4);
      if (typeof track.scrollTo === 'function') track.scrollTo({ left: targetLeft, behavior: 'smooth' });
      else track.scrollLeft = targetLeft;
    } catch { track.scrollLeft = Math.max(0, grp.offsetLeft - 4); }
  };

  function expandCat(cat, sub = null) {
    if (!active || !groups[cat]) return;
    if (cat === 'text') {
      if (sub === 'color' || sub === 'link') {
        if (getActiveTab() !== sub) setTab(sub);
      } else if (getActiveTab() !== 'text') {
        setTab('text');
      }
      textSub = sub;
    } else {
      textSub = null;
      if (getActiveTab() !== cat) setTab(cat);
    }
    expanded = cat;
    if (!fillSlot(cat, textSub)) {
      if (cat === 'text' && textSub === 'fonts') {
        textSub = null;
        fillSlot('text', null);
      } else {
        expanded = null;
      }
    }
    render();
    if (expanded) scrollGroupIntoView(expanded);
  }

  function collapse() {
    expanded = null;
    textSub = null;
    restoreMoved();
    if (getActiveTab() !== 'text') setTab('text');
    render();
  }

  function toggleCat(cat) {
    if (!active) return;
    if (expanded === cat) collapse();
    else expandCat(cat);
  }

  // Inline font picker inside expanded Metin slot (no floating overlay over text)
  const onTrackClick = (e) => {
    if (!active) return;
    const fb = e.target && e.target.closest ? e.target.closest('.rt-font') : null;
    if (fb && slots.text && slots.text.contains(fb)) {
      setTimeout(() => { if (active && expanded === 'text') expandCat('text', 'fonts'); }, 0);
      return;
    }
    const fi = e.target && e.target.closest ? e.target.closest('.rt-font-item') : null;
    if (fi && expanded === 'text' && textSub === 'fonts') {
      setTimeout(() => { if (active && expanded === 'text') expandCat('text', null); }, 0);
    }
  };
  track.addEventListener('click', onTrackClick);

  const onTabChange = () => {
    if (!active || !expanded) return;
    const at = getActiveTab();
    if (expanded === 'text') {
      if (at === 'color' || at === 'link') {
        if (textSub !== at) { textSub = at; fillSlot('text', at); render(); }
      } else if (at === 'text' && (textSub === 'color' || textSub === 'link')) {
        textSub = null; fillSlot('text', null); render();
      }
    } else if (at !== expanded) {
      if (at && groups[at]) { expanded = at; textSub = null; fillSlot(at); render(); scrollGroupIntoView(at); }
      else collapse();
    }
  };

  const sync = () => {
    const open = modalEl.classList.contains('ae-kb-open') && !modalEl.classList.contains('m-ae-img-mode');
    if (open && !active) {
      active = true;
      bar.hidden = false;
      modalEl.classList.add('m-ae-kb-top-on');
      const at = getActiveTab();
      if (at && at !== 'text' && groups[at]) {
        expanded = at; textSub = null; fillSlot(at);
      } else if (at === 'color' || at === 'link') {
        expanded = 'text'; textSub = at; fillSlot('text', at);
      } else {
        expanded = null; textSub = null;
      }
      render();
    } else if (!open && active) {
      active = false;
      expanded = null;
      textSub = null;
      restoreMoved();
      bar.hidden = true;
      modalEl.classList.remove('m-ae-kb-top-on');
      render();
    }
  };

  const mo = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
  if (mo) mo.observe(modalEl, { attributes: true, attributeFilter: ['class'] });
  sync();

  if (cleanups) {
    cleanups.push(() => {
      if (mo) mo.disconnect();
      track.removeEventListener('click', onTrackClick);
      restoreMoved();
      bar.remove();
      modalEl.classList.remove('m-ae-kb-top-on');
    });
  }
  return { bar, sync, onTabChange, expandCat, collapse };
}
