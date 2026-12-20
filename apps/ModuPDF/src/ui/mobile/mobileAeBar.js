// Mobile "Düzenle" Bottom Bar (Phase 1 — In-Place Row 1 Drawer Swap + Enlarged Touch Controls).
// Only mounted when app.isMobileUi() is true and editable text sections exist; desktop Düzenle is untouched.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import {
  SYMBOL_CATEGORIES, EMOJI_CATEGORIES, symbolTooltip,
  loadRecentSymbols, recordRecentSymbol,
  loadRecentEmojis, recordRecentEmoji,
} from '../modals/ae/aeSymbolEmojiPop.js';
import { EMOJI_FONT_STACK, fluentEmojiSpritePos } from '../../engines/text/emojiGlyphs.js';

const SVG_BACK = '<svg class="icon icon-sm" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 4.2 6.5 9l5 4.8"/></svg>';
const SVG_SYM = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19h5v-2a6.5 6.5 0 1 1 4 0v2h5"/></svg>';
const SVG_LINK = '<svg class="icon icon-sm" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 10.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M10.5 7.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5l1-1"/></svg>';

const MOBILE_COLOR_PALETTE = [
  '#111827', '#475569', '#ffffff',
  '#dc2626', '#ea580c', '#eab308',
  '#16a34a', '#0d9488', '#2563eb',
  '#1e3a8a', '#7c3aed', '#db2777', '#78350f',
];

function makeEmojiSprite(emoji, px, cls) {
  const pos = fluentEmojiSpritePos(emoji);
  if (!pos) return null;
  const sp = h('span', { class: cls, 'aria-hidden': 'true' });
  sp.style.width = px + 'px';
  sp.style.height = px + 'px';
  sp.style.backgroundImage = `url("${pos.url}")`;
  sp.style.backgroundSize = `${pos.cols * px}px ${pos.rows * px}px`;
  sp.style.backgroundPosition = `-${pos.col * px}px -${pos.row * px}px`;
  return sp;
}

export function setupMobileAeBar({
  modalEl, body, toolbarShell, rt, leadBtn, joinParaBtn,
  clearStyleMenu, onInsertSymOrEmoji, onCancel, onApply,
}) {
  if (!modalEl || !body) return () => {};
  modalEl.classList.add('m-ae-mobile');

  const m = (rt && rt.mobile) || {};
  const keepDown = (e) => e.preventDefault();
  const cleanups = [];
  let activeTab = null;

  // ---------- Default Row 1: Single swipeable strip (B I U x² x₂ · − 32 + · Color · Font · 🔗 Köprü) ----------
  const colorRow1Btn = h('button', {
    type: 'button',
    class: 'm-ae-row1-color',
    'data-testid': 'm-ae-color',
    'aria-label': t('clCustom'),
    title: t('clCustom'),
    onpointerdown: keepDown,
    onclick: (e) => {
      e.stopPropagation();
      setTab(activeTab === 'color' ? null : 'color');
    },
  });
  const linkRow1Btn = h('button', {
    type: 'button',
    class: 'm-ae-row1-link',
    'data-testid': 'm-ae-link',
    'aria-label': t('mAeLink'),
    title: t('mAeLink'),
    onpointerdown: keepDown,
    onclick: (e) => {
      e.stopPropagation();
      setTab(activeTab === 'link' ? null : 'link');
    },
    html: SVG_LINK + `<span>${t('mAeLink')}</span>`,
  });
  const row1Main = h('div', { class: 'm-ae-row1', 'data-testid': 'm-ae-row1' });
  row1Main.addEventListener('pointerdown', (e) => e.stopPropagation());
  if (rt && rt.styleGroup) row1Main.append(rt.styleGroup);
  if (rt && rt.sizeEl) row1Main.append(rt.sizeEl);
  row1Main.append(colorRow1Btn);
  if (rt && rt.fontEl) row1Main.append(rt.fontEl);
  row1Main.append(linkRow1Btn);

  const makeBackBtn = () => h('button', {
    type: 'button',
    class: 'm-ae-back',
    'data-testid': 'm-ae-drawer-back',
    'aria-label': t('cancel'),
    onpointerdown: keepDown,
    onclick: () => setTab(null),
    html: SVG_BACK,
  });
  const vSep = () => h('span', { class: 'm-ae-vsep', 'aria-hidden': 'true' });

  // ---------- Drawer 1: Paragraf (Align H + Satır başı + Tek paragraf + Align V) ----------
  const paraDrawer = h('div', { class: 'm-ae-drawer', 'data-testid': 'm-ae-drawer-para', hidden: true },
    makeBackBtn(),
    h('div', { class: 'm-ae-seg' }, ...(m.alignHBtns || [])),
    vSep(),
    leadBtn || null,
    joinParaBtn || null,
    ...(m.alignVBtns && m.alignVBtns.length ? [vSep(), h('div', { class: 'm-ae-seg' }, ...m.alignVBtns)] : []),
  );
  paraDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- Drawer 2: Aralık (Inline Satır aralığı − 0 + · Harf aralığı Dar/Normal/Geniş) ----------
  const spaceDrawer = h('div', { class: 'm-ae-drawer', 'data-testid': 'm-ae-drawer-space', hidden: true },
    makeBackBtn(),
    h('div', { class: 'm-ae-inline-grp' },
      h('span', { class: 'm-ae-inline-lbl' }, t('rtSpacing')),
      h('div', { class: 'm-ae-step-grp' }, m.spDec || null, m.spInput || null, m.spInc || null),
    ),
    vSep(),
    h('div', { class: 'm-ae-inline-grp' },
      h('span', { class: 'm-ae-inline-lbl' }, t('rtCharSpace')),
      h('div', { class: 'm-ae-seg' }, ...(m.csBtns || [])),
    ),
  );
  spaceDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- Drawer 3: Biçim (Tüm biçimi sıfırla · Yazı tipini ve aralıkları eşitle) ----------
  const formatOpts = clearStyleMenu && clearStyleMenu.pop
    ? [...clearStyleMenu.pop.querySelectorAll('.rt-cs-menu-opt')]
    : [];
  for (const opt of formatOpts) {
    opt.classList.add('m-ae-pill-opt');
    opt.addEventListener('click', () => setTab(null));
  }
  const formatDrawer = h('div', { class: 'm-ae-drawer', 'data-testid': 'm-ae-drawer-format', hidden: true },
    makeBackBtn(),
    ...formatOpts,
  );
  formatDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- Drawer 4: Sembol (Horizontal swipeable touch strip + Son kullanılanlar) ----------
  const symRecentsSlot = h('div', { class: 'm-ae-strip-seg' });
  const symStaticSlot = h('div', { class: 'm-ae-strip-seg' });
  let symBuilt = false;

  const makeSymCell = (item) => {
    const tip = symbolTooltip(item);
    return h('button', {
      type: 'button',
      class: 'm-ae-glyph-cell',
      title: tip,
      'aria-label': tip,
      onpointerdown: keepDown,
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        recordRecentSymbol(item);
        if (onInsertSymOrEmoji) onInsertSymOrEmoji(item, 'symbols');
        refreshSymRecents();
      },
    }, item);
  };

  const refreshSymRecents = () => {
    symRecentsSlot.textContent = '';
    const recents = loadRecentSymbols();
    if (!recents.length) return;
    symRecentsSlot.append(h('span', { class: 'm-ae-cat-chip' }, t('aeSymRecent')));
    for (const item of recents) symRecentsSlot.append(makeSymCell(item));
    symRecentsSlot.append(vSep());
  };

  const ensureSymbolsBuilt = () => {
    refreshSymRecents();
    if (symBuilt) return;
    symBuilt = true;
    for (const cat of SYMBOL_CATEGORIES) {
      symStaticSlot.append(h('span', { class: 'm-ae-cat-chip' }, t(cat.key)));
      for (const item of cat.items) symStaticSlot.append(makeSymCell(item));
    }
  };

  const symDrawer = h('div', { class: 'm-ae-drawer m-ae-strip-drawer', 'data-testid': 'm-ae-drawer-symbol', hidden: true },
    makeBackBtn(),
    h('div', { class: 'm-ae-scroll-strip' }, symRecentsSlot, symStaticSlot),
  );
  symDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- Drawer 5: Emoji (Lazy-built horizontal swipeable touch strip + Son kullanılanlar) ----------
  const emojiRecentsSlot = h('div', { class: 'm-ae-strip-seg' });
  const emojiStaticSlot = h('div', { class: 'm-ae-strip-seg' });
  const emojiTrack = h('div', { class: 'm-ae-scroll-strip' }, emojiRecentsSlot, emojiStaticSlot);
  let emojiBuilt = false;

  const makeEmojiCell = (item) => {
    const spr = makeEmojiSprite(item, 26, 'ae-emoji-spr');
    const btn = h('button', {
      type: 'button',
      class: 'm-ae-glyph-cell is-emoji',
      title: item,
      'aria-label': item,
      onpointerdown: keepDown,
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        recordRecentEmoji(item);
        if (onInsertSymOrEmoji) onInsertSymOrEmoji(item, 'emoji');
        refreshEmojiRecents();
      },
    }, spr || item);
    if (!spr) btn.style.fontFamily = EMOJI_FONT_STACK;
    return btn;
  };

  const refreshEmojiRecents = () => {
    emojiRecentsSlot.textContent = '';
    const recents = loadRecentEmojis();
    if (!recents.length) return;
    emojiRecentsSlot.append(h('span', { class: 'm-ae-cat-chip' }, t('aeSymRecent')));
    for (const item of recents) emojiRecentsSlot.append(makeEmojiCell(item));
    emojiRecentsSlot.append(vSep());
  };

  const ensureEmojiBuilt = () => {
    refreshEmojiRecents();
    if (emojiBuilt) return;
    emojiBuilt = true;
    for (const cat of EMOJI_CATEGORIES) {
      emojiStaticSlot.append(h('span', { class: 'm-ae-cat-chip' }, t(cat.key)));
      for (const item of cat.items) emojiStaticSlot.append(makeEmojiCell(item));
    }
  };

  const emojiDrawer = h('div', { class: 'm-ae-drawer m-ae-strip-drawer', 'data-testid': 'm-ae-drawer-emoji', hidden: true },
    makeBackBtn(),
    emojiTrack,
  );
  emojiDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- Drawer 6: Köprü (Inline URL & Text bar right in Row 1) ----------
  const onLinkKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (m.applyLinkInline) m.applyLinkInline();
      setTab(null);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setTab(null);
    }
  };
  if (m.linkInText) {
    m.linkInText.classList.add('m-ae-link-inp', 'is-text');
    m.linkInText.addEventListener('keydown', onLinkKey);
    cleanups.push(() => m.linkInText.removeEventListener('keydown', onLinkKey));
  }
  if (m.linkInUrl) {
    m.linkInUrl.classList.add('m-ae-link-inp', 'is-url');
    m.linkInUrl.addEventListener('keydown', onLinkKey);
    cleanups.push(() => m.linkInUrl.removeEventListener('keydown', onLinkKey));
  }
  const linkOkBtn = h('button', {
    type: 'button',
    class: 'm-ae-link-btn primary',
    'data-testid': 'm-ae-link-ok',
    'aria-label': t('rtLinkApply'),
    onpointerdown: keepDown,
    onclick: () => { if (m.applyLinkInline) m.applyLinkInline(); setTab(null); },
    html: icon('check', 'icon icon-sm'),
  });
  const linkRmBtn = h('button', {
    type: 'button',
    class: 'm-ae-link-btn danger',
    'data-testid': 'm-ae-link-rm',
    'aria-label': t('rtLinkRemove'),
    onpointerdown: keepDown,
    onclick: () => { if (m.removeLinkInline) m.removeLinkInline(); setTab(null); },
    html: icon('close', 'icon icon-sm'),
  });
  const linkDrawer = h('div', { class: 'm-ae-drawer m-ae-link-drawer', 'data-testid': 'm-ae-drawer-link', hidden: true },
    makeBackBtn(),
    m.linkInText || null,
    m.linkInUrl || null,
    linkOkBtn,
    linkRmBtn,
  );
  linkDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- Drawer 0: Mobile Touch Color Palette Strip (× Reset · 13 One-Tap Colors · Custom) ----------
  const colorResetBtn = h('button', {
    type: 'button',
    class: 'm-ae-color-dot is-reset',
    'data-testid': 'm-ae-color-none',
    'aria-label': t('rtOrigColor'),
    title: t('rtOrigColor'),
    onpointerdown: keepDown,
    onclick: (e) => {
      e.stopPropagation();
      if (m.applyColor) m.applyColor(null);
      setTab(null);
    },
  });
  const colorTrack = h('div', { class: 'm-ae-scroll-strip' },
    colorResetBtn,
    ...MOBILE_COLOR_PALETTE.map((hex) => h('button', {
      type: 'button',
      class: 'm-ae-color-dot' + (hex === '#ffffff' ? ' is-white' : ''),
      'data-testid': 'm-ae-color-dot',
      'data-color': hex,
      'aria-label': hex,
      style: { background: hex },
      onpointerdown: keepDown,
      onclick: (e) => {
        e.stopPropagation();
        if (m.applyColor) m.applyColor(hex);
      },
    })),
    m.customSwatchEl || null,
  );
  const colorDrawer = h('div', { class: 'm-ae-drawer m-ae-strip-drawer', 'data-testid': 'm-ae-drawer-color', hidden: true },
    makeBackBtn(),
    colorTrack,
  );
  colorDrawer.addEventListener('pointerdown', (e) => e.stopPropagation());

  const drawers = {
    color: colorDrawer,
    para: paraDrawer,
    space: spaceDrawer,
    format: formatDrawer,
    symbol: symDrawer,
    emoji: emojiDrawer,
    link: linkDrawer,
  };

  // ---------- Row 2: 5 roomy tabs (Paragraf · Aralık · Biçim · Sembol · Emoji; Color & Köprü in Row 1) ----------
  const tabBtns = { color: colorRow1Btn, link: linkRow1Btn };
  const makeTabBtn = (key, labelKey, icoNode) => {
    const btn = h('button', {
      type: 'button',
      class: 'm-ae-btn',
      'data-testid': 'm-ae-' + key,
      onpointerdown: keepDown,
      onclick: (e) => {
        e.stopPropagation();
        setTab(activeTab === key ? null : key);
      },
    }, icoNode, h('span', { class: 'm-ae-lbl' }, t(labelKey)));
    tabBtns[key] = btn;
    return btn;
  };

  const icoSpan = (svgHtml) => h('span', { class: 'm-ae-ico', html: svgHtml });
  const emojiSprBtn = makeEmojiSprite('😀', 17, 'ae-emoji-btn-spr');
  const emojiTabIco = h('span', { class: 'm-ae-ico', 'aria-hidden': 'true' }, emojiSprBtn || '😀');
  if (!emojiSprBtn) emojiTabIco.style.fontFamily = EMOJI_FONT_STACK;

  const row2 = h('div', { class: 'm-ae-row2', 'data-testid': 'm-ae-row2' },
    makeTabBtn('para', 'mAePara', icoSpan(icon('alignLeft', 'icon icon-sm'))),
    makeTabBtn('space', 'mAeSpace', icoSpan(icon('lineSpacing', 'icon icon-sm'))),
    makeTabBtn('format', 'mAeFormat', icoSpan(icon('erase', 'icon icon-sm'))),
    makeTabBtn('symbol', 'mAeSymbol', icoSpan(SVG_SYM)),
    makeTabBtn('emoji', 'mAeEmoji', emojiTabIco),
  );
  row2.addEventListener('pointerdown', (e) => e.stopPropagation());

  function setTab(next) {
    if (activeTab === 'space' && next !== 'space' && m.closeSpacingInline) {
      m.closeSpacingInline();
    }
    activeTab = next && drawers[next] ? next : null;
    row1Main.hidden = !!activeTab;
    for (const [k, d] of Object.entries(drawers)) {
      d.hidden = k !== activeTab;
      if (tabBtns[k]) tabBtns[k].classList.toggle('active', k === activeTab);
    }
    if (activeTab === 'para' && m.syncAlignPop) m.syncAlignPop();
    else if (activeTab === 'space') {
      if (m.openSpacingInline) m.openSpacingInline();
      if (m.syncCsPop) m.syncCsPop();
    } else if (activeTab === 'symbol') ensureSymbolsBuilt();
    else if (activeTab === 'emoji') ensureEmojiBuilt();
    else if (activeTab === 'link' && m.prepareLinkInline) m.prepareLinkInline();
  }

  // Row 1 slot holds default formatting OR whichever drawer is active
  const row1Slot = h('div', { class: 'm-ae-slot', 'data-testid': 'm-ae-slot' },
    row1Main, colorDrawer, paraDrawer, spaceDrawer, formatDrawer, symDrawer, emojiDrawer, linkDrawer,
  );

  // Hide original desktop top toolbar & mount new 2-row bottom dock inside ae-body
  if (toolbarShell) toolbarShell.hidden = true;
  const dock = h('div', { class: 'm-ae-dock', 'data-testid': 'm-ae-dock' }, row1Slot, row2);
  body.append(dock);

  // Header keyboard-mode action buttons (hidden when keyboard is closed, visible ONLY while typing)
  const head = modalEl.querySelector('.modal-head');
  if (head) {
    const kbCancel = h('button', {
      type: 'button', class: 'm-ae-kb-btn m-ae-kb-cancel', 'data-testid': 'm-ae-kb-cancel',
      onclick: () => onCancel && onCancel(),
    }, t('cancel'));
    const kbApply = h('button', {
      type: 'button', class: 'm-ae-kb-btn m-ae-kb-apply', 'data-testid': 'm-ae-kb-apply',
      onclick: () => onApply && onApply(),
      html: icon('check', 'icon icon-xs') + `<span>${t('apply')}</span>`,
    });
    head.prepend(kbCancel);
    head.append(kbApply);
    cleanups.push(() => { kbCancel.remove(); kbApply.remove(); });
  }

  // Virtual keyboard detection via visualViewport: hides Row 2 + 50/50 footer so Row 1 hugs the keyboard
  const baseH = Math.max(window.innerHeight || 0, (window.visualViewport && window.visualViewport.height) || 0);
  const syncKb = () => {
    const vv = window.visualViewport;
    if (!vv || !baseH) return;
    const kbOpen = vv.height < baseH * 0.75 && (baseH - vv.height) > 130;
    modalEl.classList.toggle('ae-kb-open', kbOpen);
    if (kbOpen) {
      if (activeTab === 'para' || activeTab === 'space' || activeTab === 'format') setTab(null);
      modalEl.style.height = Math.round(vv.height) + 'px';
      modalEl.style.maxHeight = Math.round(vv.height) + 'px';
    } else {
      modalEl.style.height = '';
      modalEl.style.maxHeight = '';
    }
  };
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncKb);
    cleanups.push(() => {
      window.visualViewport.removeEventListener('resize', syncKb);
      modalEl.style.height = '';
      modalEl.style.maxHeight = '';
    });
  }

  return () => {
    setTab(null);
    for (const fn of cleanups) { try { fn(); } catch { /* ignore */ } }
  };
}
