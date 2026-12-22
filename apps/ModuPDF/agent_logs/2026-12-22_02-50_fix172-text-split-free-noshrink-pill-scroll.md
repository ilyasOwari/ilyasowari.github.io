# fix172 — Free-Text Zero Auto-Shrink, Editable Story/Inserted Text Split, Centered Red Text-Only Pill, Watermark Selection Overflow & Concentric Card Guard

- **Timestamp:** 2026-12-22 02:50 (+03:00)
- **Session Summary:** Implemented 4 universal fixes requested by the user + diagnosed the Page 16 gray star fill honestly (upstream `vendor/pdf.js` CMYK transparency group + `/Overlay` blend limitation; raw PDF vector stays gold in exports). No live browser test run (per user instruction).

## User's Goal & Problems Solved
1. Remove auto-shrink from unlinked free text blocks so editing never shrinks the user's font size (wrap downward only; auto-shrink reserved for linked bubbles/frames).
2. Splitting a Story/inserted text block (`Böl`) rasterized both halves into PNG images instead of keeping them as real editable text blocks, and could confuse users with grazed partial words (`0.5` whole-word threshold).
3. The `Sadece Metin` banner spanned the full workspace width with `Kapat` pushed far right.
4. Drag-selecting on watermarked pages could still select diagonal watermarks and inflate horizontal scrolling (`multi-bounds` / marquee).
5. **Diagnostic (Page 16 gray star):** `Fm25`–`Fm29` inside `Xf16` declare a `/Group << /S /Transparency /CS /DeviceCMYK >>` containing `/Sh0 CS=/DeviceRGB` composited with `/GS3 /BM /Overlay`. That exact gray region appears even in the untouched sidebar thumbnail rendered directly by `vendor/pdf.js`; per repo rules (`vendor/` untouched), exported PDFs preserve the original gold vector shading.

## Exact Files Modified / Added
- `src/core/insertedBlocks.js` (479 lines) — `fitToOrigArea` now returns immediately after setting `maxW` when `!isLinked` (zero auto-shrink on free text; linked bubbles still shrink).
- `src/core/splitInsertedText.js` (275 lines, new) — pure word-level splitter for `inserted: { type: 'text' }` blocks across rect, horizontal/vertical line, 4-way cross, and lasso cuts, obeying `SPLIT_WORD_THRESHOLD` (`0.5`) and producing real editable `inserted: { type: 'text' }` blocks with sliced rich styles `st`.
- `src/engines/image/maskCrop.js` (626 lines) — wired `splitInsertedTextBlock` into both `splitNonNativeArea` (incl. `blockId` and `mode: 'cross'`) and `applyMaskCropToBlock` (`actionMode === 'split'`) so text blocks never rasterize to PNG on split.
- `src/app/appMisc.js` (95 lines) & `src/styles/workspace.css` — wrapped `Sadece Metin` banner in a centered compact `.tob-pill` (`fit-content`, `max-width: min(92%, 520px)`) inside a zero-height sticky flex-center wrapper with red border/tint and solid red `#dc2626` **`Kapat`** button.
- `src/engines/image/scanRegionOps.js` (476 lines) — skipped `b.watermark || b._safeWatermark` in `selectBlocksOrCutout` and `canExtractGhostRegion`.
- `src/ui/workspace/interactions.js` (749 lines) — marked `b.watermark || b._safeWatermark` click-through in `isGhostBlock`.
- `src/ui/workspace/pdfPageView.js` (744 lines) — excluded hidden watermarks and clamped `multiBoundsEl` coordinates to `[0, page.w] × [0, page.h]`.
- `src/engines/story/pageModes.js` (650 lines) — added concentric/nested-ring deduplication (`interArea > 0.55 * Math.min(cArea, gArea)`) in `hasFusedMultiCardMegaBlock` so multi-ring single illustrations (Page 16 star) do not falsely trigger `fusedMultiCard`.
- `tests/fix172SplitTextFreeNoShrinkPillScroll.test.mjs` (new) — covers all 4 fixes.

## Commands / Tests Run & Exact Results
- Targeted tests (`node --test tests/fix172SplitTextFreeNoShrinkPillScroll.test.mjs tests/fix171CenteredFitShrink.test.mjs tests/fix170CleanBaseCardsRibbonWm.test.mjs tests/fix65PhaseBSplitAndPaintClamp.test.mjs tests/fix46.test.mjs tests/fix49.test.mjs tests/fix168-pdf-font-mobile-fixes.test.mjs`): **`31/31` passed, `0` failed**.
- `Aralik_Aile_Egitim_Bulteni.pdf` routing check: `P11`, `P12` → `flatBg (fusedMultiCard)`; `P16`, `P3`, `P4`, `P7`, `P13`, `P17` → `modular (clean)`.
- All modified JS files `<= 750` lines.
