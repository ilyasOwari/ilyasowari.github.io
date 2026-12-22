# Fix90: Universal SMask/Blend-Mode Bubble Guard, Preview Uncompressed Temp Save & Maximum PDF Compression (150–250 DPI)
- **Timestamp:** 2026-12-14 19:44 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Fix Story Mode turning drop-shadowed circular page-number badges (e.g., Page 5 `"5"`) into solid dark grey squares + squashed ovals via a 100% universal rule.
  2. Remove the ineffective `"Hızlı mod (Yüksek RAM)"` Story bar checkbox and apply real zero-risk preview speedup (`useObjectStreams: false` on disposable in-memory preview PDFs).
  3. Add a red/coral `"Maksimum Sıkıştırma"` card (`150–250 DPI` single-layer JPEG background + original untouched vector text layer + `/Link` preservation) alongside a unified blue 3-card standard compression group in the Compressed PDF modal.
- **Root Cause:**
  1. `isPureBubbleShape` (`storyHelpers.js`) and `buildShapeMatch` (`storyShapes.js`) ignored `item.hasSmask` and `item.nonNormalBm` (e.g., `/BM /Multiply` InDesign drop shadows), causing soft shadows to be dropped and redrawn as solid grey rectangles.
  2. `preview.js` (`renderDoc`) compressed every throwaway 1-page preview PDF with `useObjectStreams: true` only for `pdf.js` to immediately decompress and discard it.
- **Changes Made:**
  - `src/engines/story/storyHelpers.js` & `src/engines/story/storyShapes.js` — Universal guard rejecting any bubble candidate or sibling carrying `hasSmask || nonNormalBm` so shadowed/masked badges stay original artwork with live editable text on top.
  - `src/engines/render/preview.js` — Switched throwaway preview `renderDoc` save to `useObjectStreams: false`.
  - `src/ui/modals/storyConvertBar.js`, `src/styles/workspace.css`, `src/i18n/tr.js`, `src/i18n/en.js` — Removed `"Hızlı mod (Yüksek RAM)"` checkbox and styles.
  - `src/engines/export/pdfCompressMax.js` — New Maximum Compression engine: flattens non-text artwork per page at `150–250 DPI` into a single `/PFBG` JPEG, keeps original PDF vector text layer with shared deduplicated fonts, strips heavy image/SMask XObjects from page and nested text-form resources, preserves `/Link` annotations, skips lightweight pure-vector pages (`isLightweightVectorPage`), never outputs a file larger than the original, gates UI visibility via `shouldShowMaxCompression` (Story/Paint always, Normal mode only when `>= 10 MB` & `>= 400 KB/page`), and falls back silently to untouched page copy on any unparseable stream.
  - `src/ui/modals/compressPdfModal.js`, `src/app/appActions.js`, `src/styles/modals.css`, `src/i18n/tr.js`, `src/i18n/en.js` — 4-card layout (separate red/coral `Maksimum Sıkıştırma` card + unified blue 3-card standard group), DPI-only slider (`150–250 DPI`) and concise red/coral info note in Max mode, standard `%50–%92` slider and blue note in Standard mode.
  - `tests/fix90SmaskBubbleAndMaxCompress.test.mjs` — 6 tests covering synthetic + real Page 5 drop-shadow badge preservation, DPI clamping, vector text + `/Link` + single-JPEG flattening, silent fallback, and UI/preview checks.
- **Verification & Results:**
  - `fix90`, `fix87`, `fix88` + full Story test suite passed (`0` failures), `OVER700: []`, `I18N_SYNC: true (712/712)`.
- **Next / Open Items:** Ready for user verification on Page 5 badge and Maximum Compression export on heavy PDFs.
