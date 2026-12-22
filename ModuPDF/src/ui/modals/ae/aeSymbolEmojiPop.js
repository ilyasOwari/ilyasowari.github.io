// Curated Symbols (~87) & Color Emoji (186, single PNG sprite) popovers for Düzenle.
// Zero external dependencies; DOM-cached (hide instead of destroy) for instant reopening.
import { h } from '../../common/dom.js';
import { t, getLang } from '../../../i18n/i18n.js';
import { EMOJI_FONT_STACK, fluentEmojiSpritePos } from '../../../engines/text/emojiGlyphs.js';
import {
  SYMBOL_CATEGORIES, symbolTooltip,
  loadRecentSymbols, recordRecentSymbol,
  loadRecentEmojis, recordRecentEmoji,
} from './aeSymbolCatalog.js';

export {
  SYMBOL_CATEGORIES, symbolTooltip,
  loadRecentSymbols, recordRecentSymbol,
  loadRecentEmojis, recordRecentEmoji,
};

export const EMOJI_CATEGORIES = [
  { key: 'emojiCatFaces', items: [
    '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩',
    '😘','😗','😚','😋','😛','😜','🤪','😝','🤗','🤭','🤫','🤔','😎','🤓','🧐','🥳',
    '🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','😌','😔','😪','🤤','😴','😷','🤒',
    '🤕','🤢','🤮','🤧','🥵','🥶','😵','🤯','🙁','😟','😕','😮','😯','😲','😳','🥺',
    '😨','😰','😥','😓','😢','😭','😱','😖','😤','😠','😡','🤬','🤠','🤡','👻','🤖',
  ] },
  { key: 'emojiCatHands', items: ['👍','👎','👏','🙌','🤝','🙏','👋','✌️','🤞','🤟','🤘','👌','🤏','👉','👈','👆','👇','☝️','💪','✍️'] },
  { key: 'emojiCatSchool', items: [
    '📚','📖','📝','✏️','🖊️','🖍️','📏','📐','📎','📌','✂️','🗂️','📅','🏫','🎓','🔬',
    '🔭','🧪','🧬','🌍','🧭','💡','🧠','🧮','🏆','🥇','🥈','🥉','🏅','🎖️',
  ] },
  { key: 'emojiCatAwards', items: ['⭐','🌟','✨','💫','🎉','🎊','🎈','🎁','🎀','👑','💎','🔥','💯','🎯'] },
  { key: 'emojiCatHearts', items: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','💕','💖','💗','💓','💘','💝','🔴','🟠','🟡','🟢','🔵','🟣'] },
  { key: 'emojiCatNature', items: ['☀️','🌤️','⛅','🌧️','⛈️','🌈','❄️','🌸','🌻','🌹','🍀','🌳','🍎','🍕','☕','⚽','🏀','🎵','🎨','🚀'] },
];

const symIconSvg = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19h5v-2a6.5 6.5 0 1 1 4 0v2h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function makeEmojiSpriteSpan(emoji, px = 22, cls = 'ae-emoji-spr') {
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

export function createSymbolEmojiMenus({ onInsert }) {
  return createSymbolEmojiPopovers(onInsert);
}

export function createSymbolEmojiPopovers(onInsert) {
  let openPop = null;
  let openBtn = null;
  let detach = null;
  const cachedPops = { symbols: null, emoji: null };
  let cachedLang = getLang();

  const keepDown = (e) => { e.preventDefault(); e.stopPropagation(); };

  function closeAll() {
    if (detach) { detach(); detach = null; }
    if (openPop) { openPop.hidden = true; openPop = null; }
    if (openBtn) { openBtn.classList.remove('on'); openBtn = null; }
  }

  function destroyCached() {
    closeAll();
    for (const k of Object.keys(cachedPops)) {
      if (cachedPops[k]) { cachedPops[k].remove(); cachedPops[k] = null; }
    }
  }

  function makeSymbolCell(item) {
    const tip = symbolTooltip(item);
    return h('button', {
      type: 'button',
      class: 'ae-sym-cell',
      title: tip,
      'aria-label': tip,
      onpointerdown: keepDown,
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        recordRecentSymbol(item);
        if (cachedPops.symbols) refreshRecentsSection(cachedPops.symbols);
        closeAll();
        onInsert(item, 'symbols');
      },
    }, item);
  }

  function refreshRecentsSection(pop) {
    const prev = pop.querySelector('.ae-sym-recents');
    if (prev) prev.remove();
    const recents = loadRecentSymbols();
    if (!recents.length) return;
    const sec = h('div', { class: 'ae-sym-sec ae-sym-recents', 'data-testid': 'ae-sym-recents' },
      h('div', { class: 'ae-sym-cat' }, t('aeSymRecent')),
      h('div', { class: 'ae-sym-grid' }, recents.map((item) => makeSymbolCell(item))),
    );
    pop.prepend(sec);
  }

  function makeEmojiCell(item) {
    const sp = makeEmojiSpriteSpan(item, 22, 'ae-emoji-spr');
    const b = h('button', {
      type: 'button',
      class: 'ae-sym-cell is-emoji',
      title: item,
      'aria-label': item,
      onpointerdown: keepDown,
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        recordRecentEmoji(item);
        if (cachedPops.emoji) refreshRecentEmojisSection(cachedPops.emoji);
        closeAll();
        onInsert(item, 'emoji');
      },
    }, sp || item);
    if (!sp) b.style.fontFamily = EMOJI_FONT_STACK;
    return b;
  }

  function refreshRecentEmojisSection(pop) {
    const prev = pop.querySelector('.ae-emoji-recents');
    if (prev) prev.remove();
    const recents = loadRecentEmojis();
    if (!recents.length) return;
    const sec = h('div', { class: 'ae-sym-sec ae-emoji-recents', 'data-testid': 'ae-emoji-recents' },
      h('div', { class: 'ae-sym-cat' }, t('aeSymRecent')),
      h('div', { class: 'ae-sym-grid is-emoji' }, recents.map((item) => makeEmojiCell(item))),
    );
    pop.prepend(sec);
  }

  function buildPopover(kind, cats) {
    const isEmoji = kind === 'emoji';
    const pop = h('div', {
      class: 'ae-sym-pop' + (isEmoji ? ' is-emoji' : ''),
      'data-testid': isEmoji ? 'ae-emoji-pop' : 'ae-symbols-pop',
      onpointerdown: (e) => e.stopPropagation(),
    });
    for (const cat of cats) {
      const sec = h('div', { class: 'ae-sym-sec' },
        h('div', { class: 'ae-sym-cat' }, t(cat.key)),
        h('div', { class: 'ae-sym-grid' + (isEmoji ? ' is-emoji' : '') },
          cat.items.map((item) => (isEmoji ? makeEmojiCell(item) : makeSymbolCell(item))),
        ),
      );
      pop.append(sec);
    }
    if (isEmoji) refreshRecentEmojisSection(pop);
    else refreshRecentsSection(pop);
    pop.hidden = true;
    document.body.append(pop);
    return pop;
  }

  function openMenu(btn, kind, cats) {
    const wasSame = openBtn === btn;
    closeAll();
    if (wasSame) return;
    if (cachedLang !== getLang()) {
      destroyCached();
      cachedLang = getLang();
    }
    const isEmoji = kind === 'emoji';
    let pop = cachedPops[kind];
    if (!pop || !pop.isConnected) {
      pop = buildPopover(kind, cats);
      cachedPops[kind] = pop;
    } else if (isEmoji) {
      refreshRecentEmojisSection(pop);
    } else {
      refreshRecentsSection(pop);
    }
    pop.hidden = false;
    const r = btn.getBoundingClientRect();
    const popW = pop.offsetWidth || (isEmoji ? 356 : 332);
    const popH = pop.offsetHeight || 340;
    const left = Math.max(10, Math.min(r.left, window.innerWidth - popW - 10));
    const belowTop = r.bottom + 6;
    const top = (belowTop + popH <= window.innerHeight - 10)
      ? belowTop
      : Math.max(10, r.top - popH - 6);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
    btn.classList.add('on');
    openPop = pop;
    openBtn = btn;
    const onDocDown = (e) => {
      if (pop.contains(e.target) || btn.contains(e.target)) return;
      closeAll();
    };
    const onKey = (e) => { if (e.key === 'Escape') closeAll(); };
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onKey, true);
    detach = () => {
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }

  const symBtn = h('button', {
    type: 'button',
    class: 'btn',
    'data-testid': 'ae-symbols',
    'data-tip': t('aeSymbols'),
    onpointerdown: keepDown,
    onclick: () => openMenu(symBtn, 'symbols', SYMBOL_CATEGORIES),
    html: symIconSvg + `<span>${t('aeSymbols')}</span>`,
  });

  const btnSpr = makeEmojiSpriteSpan('😀', 15, 'ae-emoji-btn-spr');
  const emojiIco = h('span', { class: 'ae-emoji-ico', 'aria-hidden': 'true' }, btnSpr || '😀');
  if (!btnSpr) emojiIco.style.fontFamily = EMOJI_FONT_STACK;
  const emojiBtn = h('button', {
    type: 'button',
    class: 'btn',
    'data-testid': 'ae-emoji',
    'data-tip': t('aeEmoji'),
    onpointerdown: keepDown,
    onclick: () => openMenu(emojiBtn, 'emoji', EMOJI_CATEGORIES),
  }, emojiIco, h('span', {}, t('aeEmoji')));

  return { symBtn, emojiBtn, closeAll, destroy: destroyCached };
}
