// fix197: mobile double-tap edit must open the on-screen keyboard right away.
// iOS/Android only raise the keyboard when focus happens synchronously inside the user
// gesture. openInlineTextEdit awaits fonts/normalization first, so a tiny focus proxy
// (opacity 0, kept rendered) is focused immediately and the
// focus is handed to the real editor paper once it is revealed, keeping the keyboard up.
export function primeMobileKeyboard(app) {
  try {
    if (!app || !app.isMobileUi || !app.isMobileUi() || typeof document === 'undefined' || !document.body) return null;
    const ta = document.createElement('textarea');
    ta.className = 'ite-kb-prime';
    ta.setAttribute('aria-hidden', 'true');
    ta.setAttribute('inputmode', 'text');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.tabIndex = -1;
    ta.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;border:0;padding:0;margin:0;font-size:16px;z-index:1;pointer-events:none;resize:none;';
    document.body.appendChild(ta);
    try { ta.focus({ preventScroll: true }); } catch { try { ta.focus(); } catch { /* ignore */ } }
    let done = false;
    const drop = () => { if (done) return; done = true; try { ta.remove(); } catch { /* ignore */ } };
    return {
      drop,
      transfer(paper) {
        if (!paper || done) { drop(); return; }
        try {
          if (paper.getAttribute('contenteditable') !== 'true') paper.setAttribute('contenteditable', 'true');
          if (paper.getAttribute('inputmode') === 'none') paper.setAttribute('inputmode', 'text');
          try { paper.focus({ preventScroll: true }); } catch { paper.focus(); }
        } catch { /* ignore */ }
        drop();
      },
    };
  } catch { return null; }
}
