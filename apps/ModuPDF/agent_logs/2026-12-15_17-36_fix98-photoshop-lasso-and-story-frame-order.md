# fix98 — Photoshop-Style Freehand Lasso (Crop + Paint Mode) & Universal Story Frame-Absorption Fix

## Changes
1. **Universal Story Mode Frame-Absorption Fix (`src/engines/story/storyPieces.js`):**
   - When assigning objects to Canva `hitBoxes`, text frames (`frameOf[k] >= 0`) always resolve to their smallest enclosing hitBox instead of inheriting a larger earlier scene hitBox.
   - In `unite(ks)`, if a single frame is grouped with any strictly earlier (`op < fOp`) and much larger (`area > fArea * 2.5`) non-frame scene object, delegate to `uniteAcross(ks, fr)` so background illustrations stay in Pass A (`BASE`) in exact PDF paint order.
2. **Photoshop-Style Freehand Lasso in `Serbest Kırp` (`src/engines/image/maskCrop.js`, `src/ui/workspace/freeShapeCropTool.js`):**
   - Replaced 2-pass Chaikin corner-cutting (which rounded freehand shapes into blobby circles) with faithful Ramer-Douglas-Peucker simplification (`eps = 0.85 pt`) that preserves exact curves and sharp corners.
   - Added live translucent fill, start-point anchor dot, and dashed hypothetical auto-closing line from the cursor back to the start point while dragging; auto-closes cleanly on release even when the user does not touch the start point.
3. **Photoshop-Style Freehand Lasso in Visual Paint Mode (`src/ui/workspace/paintSelToolbar.js`, `src/ui/workspace/interactions.js`, `src/engines/image/scanRegionOps.js`, `src/ui/workspace/pageView.js`, `src/ui/workspace/pageViewHelpers.js`, `src/engines/export/coverOps.js`, `src/engines/export/pageComposer.js`, `src/main.js`, `src/styles/workspace.css`, `src/i18n/tr.js`, `src/i18n/en.js`):**
   - Added a compact top pill (`Dikdörtgen Seç` | `Serbest Seç`) shown on Paint-mode pages when `select` tool is active.
   - Freehand Lasso mode extracts an exact transparent-exterior PNG cutout (`destination-in`) and punches an exact polygon hole (`e.poly`) on both live canvas (`pageView.js`, `pageViewHelpers.js`, `scanRegionOps.js`) and PDF export (`coverOps.js`, `pageComposer.js`).

## Verification
- `tests/fix98LassoAndFrameOrder.test.mjs` + Story/Paint/Mask suite: **34/34 pass**.
- `OVER700: []`, `I18N_SYNC: true (717/717)`.
