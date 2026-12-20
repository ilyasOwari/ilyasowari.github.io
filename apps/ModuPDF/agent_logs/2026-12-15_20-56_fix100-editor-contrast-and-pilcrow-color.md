# fix100 — Edit Modal Dominant Box Color Sampling, Hue-Preserving HSL Contrast Guard, and Matching Pilcrow Color

## Changes
1. **Distributed O(1) Dominant Background Sampling (`src/ui/modals/ae/aeBgPick.js`, `src/ui/modals/ae/aeOcr.js`, `src/ui/modals/areaEditor.js`):**
   - Added `sampleTextPoints(mLines, fallbackBox, maxPts = 28)`: distributes 6..28 sample points evenly across lines/words (constant O(1) time < 0.4ms regardless of paragraph length).
   - Updated `pickBgShape` to score covering vector shapes across all distributed sample points.
   - Added `sampleDominantBgFromCanvas` fallback when no vector shape matches (e.g. raster/gradient/Story boxes), ignoring pixels close to text ink and returning the mode background color.
2. **Hue-Preserving HSL Contrast Adjustment (`src/ui/modals/ae/aeBgPick.js`, `src/ui/modals/ae/aeOcr.js`):**
   - Added `adjustBoxBgForContrast(bgRgb, inkRgb, minRatio = 4.5)`: keeps the text color 100% honest and preserves the colored box's own Hue/Saturation while smoothly lightening or darkening ONLY Lightness until WCAG contrast reaches `>= 4.5`.
   - Re-evaluates automatically (`ed._onStyleRefresh`) whenever the user changes text color inside `"Düzenle"`.
   - Plain text on white pages stays white (unaffected).
3. **Pilcrow (`¶`) Matches Paragraph Text Color (`src/ui/modals/sectionEditorOps.js`, `src/ui/modals/ae/aeBgPick.js`, `src/styles/modals.css`):**
   - `placeMarks()` reads the computed color of each paragraph's leading text (`firstTextCssColor`) and applies it to the `¶` marker (`opacity: 0.68`, `1` on hover).

## Verification
- Added `tests/fix100EditorContrastAndPilcrow.test.mjs` (`3/3` pass; `14/14` combined suite pass).
- `OVER700: []`, `I18N_SYNC: true (719/719)`.
