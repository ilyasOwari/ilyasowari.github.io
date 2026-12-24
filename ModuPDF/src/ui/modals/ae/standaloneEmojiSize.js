// fix129: a standalone emoji inserted into an EMPTY text box starts at 36 pt;
// an emoji inserted beside existing text keeps the surrounding font size.
export const STANDALONE_EMOJI_PT = 36;
export const MOBILE_STANDALONE_EMOJI_PT = 52;

export function isBlankEditorText(text) {
  return !String(text || '').replace(/[\s\u00a0\u200b]/g, '').length;
}

export function shouldStartStandaloneEmoji(kind, textBefore) {
  return kind === 'emoji' && isBlankEditorText(textBefore);
}
