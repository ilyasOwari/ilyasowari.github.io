# fix56 — Phase 4: Vector Cutouts & 3.5K High-DPI Region Rendering in `Görsel Modu` (`safePatch`)
- **Timestamp:** 2026-12-12 14:18 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Execute Phase 4 (`Ek Madde 1`): eliminate blurry cutouts in `"Görsel Modu"` (`safePatch`) by creating native vector `part.clip` blocks on vector PDFs and rendering clipped ~3.5K (~300 DPI) PNG cutouts with low RAM on scanned PDFs.
- **Root Cause:**
  1. `scanRegionOps.js` (`extractScanRegion`) always rasterized cutouts at `Math.min(2.6, 1800 / maxDim)` (~1800px full page), even on vector PDFs (outlined curves, broken ToUnicode, or manual `"Görsel Modu"`), and allocated a full-page raster in `RasterCache` for each cutout.
  2. `controller.js` `blockSig` ignored part size/edit changes on vector cutouts, and `pageComposer.js` did not skip transient unpunched `_scanOrigin` cutouts during export.
- **Changes Made:**
  - `src/engines/render/pdfjs.js` — added `renderPageRegion(pdfPage, rect, scale, canvas, transparent)` using viewport transform offset + `16 MP` area cap so only the selected region is rasterized at high DPI without allocating a full-page canvas.
  - `src/engines/image/scanRegionOps.js` — added `SCAN_CUTOUT_TARGET_PX = 3500`, `SCAN_CUTOUT_MAX_SCALE = 4.2`, `computeCutoutScale`, `canUseVectorCutout`, and `applyHolesToRegionCanvas`; `extractScanRegion` now creates a native vector `kind: 'box'` + `part.clip` block (`_vectorCutout: true`) on clean vector PDF regions and uses 3.5K clipped `renderPageRegion` (or 3.5K `composeRegion` fallback) on scanned/ghost/patched regions.
  - `src/core/controller.js` — extended `blockSig` with part dimensions/edit state so in-place edits/crops on vector cutouts punch `_scanOrigin`.
  - `src/engines/export/pageComposer.js` — skipped transient `_scanOrigin.unpunched` cutouts so exporting before moving never punches holes or duplicates content.
  - `tests/fix56Phase4VectorAndHiDpiCutouts.test.mjs` — added 5 tests (`fix56.1`–`fix56.5`) covering 3.5K scale, `canUseVectorCutout`, native vector cutout + move punch + `composePage` export, 3.5K scanned cutout scale, and post-Phase-4 audit fixes (`fix56b`).
- **Post-Phase-4 Audit Fixes (`fix56b`):**
  - `src/ui/workspace/pageView.js` (`refreshSelection`) — added `&& !(b && b._outerFrame)` guard so selected `_outerFrame` blocks never jump to `zIndex: 15` over content blocks.
  - `src/engines/image/scanRegionOps.js` (`isFlatScanPage`) — ignored `_scanCutout` blocks so creating a `_vectorCutout` (`kind: 'box'`) on an auto-detected flat vector-curve page does not flip `isFlatScanPage` to `false`.
  - `src/engines/image/scanRegionOps.js`, `src/model/blockState.js`, `src/engines/export/partBuilder.js` — added `opaqueCut: true` to `_vectorCutout` parts, excluded `part.opaqueCut` from `partTransparent`, and emitted opaque background fill over `part.clip || src` in `assemblePart` (plus `naturalFill.gs` resource) so moved vector cutouts stay opaque in preview and PDF export.
- **Verification & Results:**
  - `node --test tests/fix53Phase1UiZoomAlignUngroup.test.mjs tests/fix54Phase2ColumnsSegmentationTables.test.mjs tests/fix55Phase3EditRoomTableLayout.test.mjs tests/fix56Phase4VectorAndHiDpiCutouts.test.mjs` — `28/28` passed.
  - `node --test tests/*.test.mjs` — `467` total: `463` passed, `0` failed, `4` skipped.
  - `OVER700: []` (all `.js/.mjs/.css/.html` files `<= 700` lines).
  - `I18N_SYNC: true 593 593`.
- **Next / Open Items:** All 4 phases (`fix53`–`fix56`) and post-Phase-4 audit fixes (`fix56b`) are complete and verified.
