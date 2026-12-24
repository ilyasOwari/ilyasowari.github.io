// fix210: mobile text "Düzenle" — while the keyboard is open (ae-kb-open) the bottom dock is hidden and a
// single compact strip sits right under the header (İptal | Düzenle | ✓ Uygula):
//   Level 1: [⌨️] [Metin] [Paragraf] [Aralık] [Biçim] [Renk] [Köprü] [Sembol] [Emoji]   (pills scroll horizontally)
//   Level 2: [⌨️] [←] [that category's REAL controls, moved here, scroll horizontally]
// The real bottom-dock controls (and their handlers / selection / undo logic) are MOVED into the strip and
// moved back to their exact original places when the keyboard closes, so nothing is duplicated.
// Taps inside the strip never take focus away from the text (keyboard stays open), except real inputs.

const SVG_BACK = '<svg class="icon icon-sm" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 4.2 6.5 9l5 4.8"/></svg>';
const FOCUSABLE = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

export function setupMobileAeKbTopBar({
  modalEl, h, t, row1Main, kbCloseBtn, drawers, tabBtns, getActiveTab, setTab, onCloseKeyboard, cleanups,
  textLabelKey = 'rbInsertText',
}) {
  if (!modalEl || !row1Main) return null;
  const keep = (e) => {
    const tg = e.target;
    if (tg && tg.closest && tg.closest(FOCUSABLE)) return; // size / spacing / link inputs need focus
    e.preventDefault();
  };

  // Pinned left buttons
  const kbBtn = h('button', {
    type: 'button', class: 'm-ae-kb-top-kb', 'data-testid': 'm-ae-kb-top-kb',
    'aria-label': t('mAeCloseKb'), title: t('mAeCloseKb'), html: kbCloseBtn ? kbCloseBtn.innerHTML : '⌨',
    onclick: (e) => { e.stopPropagation(); if (onCloseKeyboard) onCloseKeyboard(); },
  });
  const backBtn = h('button', {
    type: 'button', class: 'm-ae-kb-top-back', 'data-testid': 'm-ae-kb-top-back',
    'aria-label': t('mAeTopBack'), title: t('mAeTopBack'), html: SVG_BACK, hidden: true,
    onclick: (e) => { e.stopPropagation(); goLevel1(); },
  });
  const cats = h('div', { class: 'm-ae-kb-top-cats', 'data-testid': 'm-ae-kb-top-cats' });
  const tools = h('div', { class: 'm-ae-kb-top-tools', 'data-testid': 'm-ae-kb-top-tools', hidden: true });
  const scroll = h('div', { class: 'm-ae-kb-top-scroll' }, cats, tools);
  const bar = h('div', { class: 'm-ae-kb-top', 'data-testid': 'm-ae-kb-top', hidden: true }, kbBtn, backBtn, scroll);
  bar.addEventListener('pointerdown', keep);
  bar.addEventListener('mousedown', keep);
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  const head = modalEl.querySelector('.modal-head');
  if (head && head.parentNode) head.parentNode.insertBefore(bar, head.nextSibling);
  else modalEl.prepend(bar);

  // Level 1 categories: "Metin" = the default Row 1 tools, then Row 1 Color / Link, then the Row 2 tabs.
  const catDefs = [
    { key: 'text', label: t(textLabelKey) },
    { key: 'color', label: t('colorLabel') },
    { key: 'link', label: t('mAeLink') },
    { key: 'para', label: t('mAePara') },
    { key: 'space', label: t('mAeSpace') },
    { key: 'format', label: t('mAeFormat') },
    { key: 'symbol', label: t('mAeSymbol') },
    { key: 'emoji', label: t('mAeEmoji') },
  ].filter((c) => c.key === 'text' || (drawers && drawers[c.key] && (!tabBtns || tabBtns[c.key] !== undefined || c.key === 'color' || c.key === 'link')));
  const pills = {};
  for (const c of catDefs) {
    const p = h('button', {
      type: 'button', class: 'm-ae-kb-top-pill', 'data-testid': 'm-ae-kb-top-' + c.key, 'data-cat': c.key,
      onclick: (e) => { e.stopPropagation(); drill(c.key); },
    }, c.label);
    pills[c.key] = p;
    cats.append(p);
  }

  let active = false;      // strip in use (keyboard open)
  let level2 = null;       // category currently drilled into
  const moved = [];        // { node, ph } — placeholder marks the original position
  const moveNode = (node) => {
    if (!node || !node.parentNode) return;
    const ph = document.createComment('fix210');
    node.parentNode.insertBefore(ph, node);
    moved.push({ node, ph });
    tools.appendChild(node);
  };
  const restoreMoved = () => {
    for (let i = moved.length - 1; i >= 0; i--) {
      const { node, ph } = moved[i];
      if (ph.parentNode) ph.parentNode.insertBefore(node, ph);
      ph.remove();
    }
    moved.length = 0;
  };

  const fillTools = (cat) => {
    restoreMoved();
    tools.classList.toggle('is-fonts', cat === 'fonts');
    if (cat === 'text') {
      moveNode(row1Main); // keeps .m-ae-row1 styling; its own keyboard-close button is hidden by CSS
    } else if (cat === 'fonts') {
      const list = document.querySelector('body > .rt-font-list:not([hidden])');
      if (!list) return false;
      for (const ch of [...list.children]) moveNode(ch);
      list.hidden = true;
    } else {
      const d = drawers[cat];
      if (!d) return false;
      moveNode(d); // keeps .m-ae-drawer styling; its own back arrow is hidden by CSS
    }
    tools.scrollLeft = 0;
    return true;
  };

  const render = () => {
    const inL2 = !!level2;
    cats.hidden = inL2;
    tools.hidden = !inL2;
    backBtn.hidden = !inL2;
    bar.classList.toggle('is-level2', inL2);
    bar.dataset.level = inL2 ? '2' : '1';
    if (inL2) bar.dataset.cat = level2; else delete bar.dataset.cat;
  };

  function drill(cat) {
    if (!active) return;
    if (cat !== 'text' && cat !== 'fonts') {
      if (getActiveTab() !== cat) setTab(cat); // runs the real drawer setup (recents, link prep, spacing…)
    } else if (getActiveTab()) setTab(null);
    level2 = cat;
    if (!fillTools(cat)) { level2 = cat === 'fonts' ? 'text' : null; if (level2) fillTools(level2); }
    render();
  }
  function goLevel1() {
    if (getActiveTab()) setTab(null);
    level2 = null;
    restoreMoved();
    render();
    cats.scrollLeft = 0;
  }

  // Font list: instead of the floating overlay, show the fonts inline inside the strip.
  const onToolsClick = (e) => {
    if (!active) return;
    const fb = e.target && e.target.closest ? e.target.closest('.rt-font') : null;
    if (fb && tools.contains(fb)) {
      setTimeout(() => { if (active && level2 === 'text') drill('fonts'); }, 0);
      return;
    }
    const fi = e.target && e.target.closest ? e.target.closest('.rt-font-item') : null;
    if (fi && level2 === 'fonts') setTimeout(() => { if (active) drill('text'); }, 0);
  };
  tools.addEventListener('click', onToolsClick);

  // Drawers that close themselves (format option, link apply/remove, color reset) -> back to Level 1.
  const onTabChange = () => {
    if (!active || !level2) return;
    const at = getActiveTab();
    if (level2 !== 'text' && level2 !== 'fonts' && at !== level2) {
      if (at) { level2 = at; fillTools(at); render(); } else goLevel1();
    } else if ((level2 === 'text') && at && at !== 'text') {
      level2 = at; fillTools(at); render(); // e.g. Color / Köprü button inside Metin
    }
  };

  const sync = () => {
    const open = modalEl.classList.contains('ae-kb-open') && !modalEl.classList.contains('m-ae-img-mode');
    if (open && !active) {
      active = true;
      bar.hidden = false;
      modalEl.classList.add('m-ae-kb-top-on');
      const at = getActiveTab();
      if (at && drawers[at]) { level2 = at; fillTools(at); } else level2 = null;
      render();
    } else if (!open && active) {
      active = false;
      level2 = null;
      restoreMoved();
      render();
      bar.hidden = true;
      modalEl.classList.remove('m-ae-kb-top-on');
      // a font list left open on body would float over the page
      document.querySelectorAll('body > .rt-font-list').forEach((n) => { n.hidden = true; });
    }
  };
  let mo = null;
  if (typeof MutationObserver === 'function') {
    mo = new MutationObserver(sync);
    mo.observe(modalEl, { attributes: true, attributeFilter: ['class'] });
  }
  sync();
  if (cleanups) cleanups.push(() => {
    if (mo) mo.disconnect();
    active = false;
    restoreMoved();
    bar.remove();
    modalEl.classList.remove('m-ae-kb-top-on');
  });
  return { sync, onTabChange, bar, isActive: () => active };
}
