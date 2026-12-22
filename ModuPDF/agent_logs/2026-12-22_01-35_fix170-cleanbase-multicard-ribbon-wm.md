# fix170 — Clean-Base Flat Patch Fix, 3-Lock Multi-Card Story Routing, Watermark Overflow Clip & Ribbon Cleanup

- **Timestamp:** 2026-12-22 01:35 (+03:00)
- **Session Summary:** Universal fixes for (1) flat solid-color patches under moved/edited blocks on gradient/tinted clean-base pages, (2) 3-lock universal routing of fused multi-card mega-blocks to Story Mode (`fusedMultiCard`), (3) watermark DOM overflow causing a phantom horizontal scrollbar, and (4) Ribbon cleanup + unified PC/Mobile **Sadece Metin** mode with sticky workspace banner + balanced Ribbon spacing. No live browser test was run per explicit user instruction (*"Bana canlı test yapma, testi ben yaparım"*).

## User's Goal & Problems Solved
1. Moving an image or editing transparent text on a gradient/tinted Modular page painted a flat solid rectangle underneath it.
2. Multi-layer overlapping card pages (e.g. `Aralik_Aile_Egitim_Bulteni.pdf` p11, p12, p16) were misclassified as `modular`, fusing 3+ colored text-bearing cards into one giant block.
3. Diagonal Story watermarks (`bw: 996pt, rot: -55°`) were visually clipped via SVG `<clipPath>`, but their DOM boxes still inflated `#workspace.scrollWidth`, producing an ugly horizontal scrollbar even when half the page was open gray space.
4. Ribbon cleanup & consistency:
   - Remove redundant `Sil` from `Blok düzeni` and `Boş sayfa` from `Ekle`.
   - Remove `Zemini kaldır` (`bgMenu`) from Ribbon `Sayfa & Zemin` (kept on right-click context menu); keep `Beyaz sayfa` (`whiteAll`).
   - Replace `Arka planı sabitle` (`bgLock`) in Ribbon `Akış` with **`Sadece Metin`** (`textOnly`, unified across PC and Mobile; `bgPin`/`bgUnpin` remain on right-click and `bgLock` stays on mobile sheet/main).
   - Add a sticky single-line top banner inside `#workspace` when `Sadece Metin` is active on PC or Mobile with a right-aligned **`Kapat`** button.
   - Equalize Ribbon button widths and inter-button gaps across all groups.

## Root Causes Identified
1. **`pdfPageView.js` (`drawBase`):** Even when `clean === true` (`useCleanBase`), `movedHoles` still painted flat `page.natural` rectangles over `renderCleanPage`'s already-seamless gradient background; `paintBlock` could also copy opaque `orig` pixels as a placeholder for edited transparent parts. **`blockState.js` (`partTransparent`):** rotated blocks were not marked transparent.
2. **`pageModes.js` (`classifyPageTier`):** `isExamOrMultiCol` / `isWordOrArrowList` suppressed Story scoring on dense overlapping card layouts (`p11`, `p12`, `p16`), letting Modular segmentation fuse them into a single giant block.
3. **`pdfPageView.js` + `workspace.css`:** Watermark `.block` elements sat directly inside unclipped `.page .blocks`.
4. **`ribbonDefs.js` + `ribbon.css` + `mobileShell.js` + `mobile.css`:** `flow` had a hardcoded `width: 66px; gap: 4px;` override while short 1-word groups sat at `42px` vs long 2-word groups at `58–68px`; `textOnlyMode` was gated behind `body.mobile-ui`.

## Exact Files Modified
- `src/model/blockState.js` — `partTransparent` now includes `Math.abs(block.rot || 0) > 0.01`.
- `src/ui/workspace/pdfPageView.js` — removed flat `movedHoles` for normal PDF blocks when `clean === true` (kept `orphanHoles` only for raster `b._orphanInk` blocks); enforced `tp` on clean-base moved/edited/scaled parts while preserving `tp => needsPrev`; skipped opaque placeholder crop when `tp && useCleanBase && part.edit`; added clipped `this.wmBlocksEl` (`.blocks.wm-blocks`) container for watermark blocks (`b.watermark || b._safeWatermark`).
- `src/engines/story/pageModes.js` — exposed `isRuledTable` in `detectSafePatchSignals` metrics; added 3-lock universal `hasFusedMultiCardMegaBlock` (`!isRuledTable && bodyColoredFills >= 6 && megaBlock >= 35% && cardsWithText >= 3`) returning `{ tier: 'flatBg', reason: 'fusedMultiCard' }`.
- `src/styles/workspace.css` — added `.page .wm-blocks { z-index: 4; overflow: hidden; pointer-events: none; }` and sticky `.text-only-banner` / `.tob-msg` / `.tob-close` styling.
- `src/ui/ribbon/ribbonDefs.js` — removed `delete`, `blankPage`, `bgMenu`; replaced `bgLock` with `textOnly` in `flow`.
- `src/styles/ribbon.css` — balanced button widths & spacing across groups (`min-width: 48px`, `max-width: 58px`, `gap: 2px`), removed `flow` `66px`/`4px` overrides, updated `c2`–`c7` compaction rules proportionally.
- `src/i18n/tr.js`, `src/i18n/en.js` — added synced `textOnlyBtn`, `tipTextOnly`, `textOnlyBanner`, `textOnlyClose`.
- `src/main.js` — wired `textOnly` in `cmdState` and `cmd` (kept at 749 lines / 750 `split('\n')`).
- `src/app/appMisc.js` — made `isTextOnlyActive()` universal (PC + Mobile), updated `setTextOnlyMode`, added `syncTextOnlyBanner()`, and invoked it from `updateStatus()`.
- `src/ui/mobile/mobileShell.js` — removed `&& this.active` gate on `text-only-mode` class and selection filtering; synced Ribbon + sticky banner on toggle.
- `src/ui/workspace/workspace.js` — excluded `.text-only-banner` from empty-space marquee pointer handling.
- `src/styles/mobile.css` — changed `body.mobile-ui.text-only-mode` rule to `body.text-only-mode` so PC also locks non-text blocks.
- Tests updated: `tests/fix127RibbonShapes.test.mjs`, `tests/fix130BackgroundLockGhostLayer.test.mjs`, `tests/fix140FreeFlow.test.mjs`, `tests/fix142UxAndDashedSplit.test.mjs`, `tests/fix149Phase1InteractionAndEdit.test.mjs`, `tests/moduRibbonStep2.test.mjs`, `tests/round10Polish.test.mjs`.
- Test added: `tests/fix170CleanBaseCardsRibbonWm.test.mjs`.

## Commands / Tests Run & Exact Results
- `Session.open` verification on `Aralik_Aile_Egitim_Bulteni.pdf`:
  - `P11`, `P12`, `P16` -> `flatBg fusedMultiCard`
  - `P3`, `P4`, `P7`, `P13`, `P17` -> stayed `modular clean`
- Line counts (all `<= 750`): `src/main.js`: 749, `src/ui/workspace/pdfPageView.js`: 744, `src/engines/story/pageModes.js`: 640, `src/app/appMisc.js`: 95, `src/ui/mobile/mobileShell.js`: 526, `src/ui/ribbon/ribbonDefs.js`: 43, `src/model/blockState.js`: 43, `src/ui/workspace/workspace.js`: 352.
- Full suite run (`node --test tests/*.test.mjs`): `967` tests — `952` passed, `5` failed (`fix142.1`, `fix142.3` load flake, `fix68` `tp => needsPrev` order, `moduRibbonStep2`, `round10Polish`), `10` skipped.
- Fixed `pdfPageView.js` `tp => needsPrev` order + updated the 3 Ribbon assertions, then re-ran `node --test tests/fix142UxAndDashedSplit.test.mjs tests/fix68GlyphBakeMoveAndDepotUx.test.mjs tests/moduRibbonStep2.test.mjs tests/round10Polish.test.mjs tests/fix170CleanBaseCardsRibbonWm.test.mjs`: **`25/25` passed, `0` failed**.

## Remaining Notes / Next Milestone
- User will manually verify visually in browser (gradient move/edit without flat patch, p11/p12/p16 Story Mode card separation, no phantom horizontal scrollbar, Ribbon spacing, PC+Mobile `Sadece Metin` sticky banner).
- Optional future cleanup: prune/consolidate redundant historical `fixXX` CSS-string tests in a separate step if desired.
