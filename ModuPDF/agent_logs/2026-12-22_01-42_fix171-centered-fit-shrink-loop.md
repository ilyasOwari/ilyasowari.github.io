# fix171 — Centered Text Runaway Font-Shrink Loop in `fitToOrigArea`

- **Timestamp:** 2026-12-22 01:42 (+03:00)
- **Session Summary:** Fixed the critical runaway font-shrink bug where editing any centered Story text block (e.g., `Aralik_Aile_Egitim_Bulteni.pdf` Page 2 poem) collapsed the entire block from `14pt` down to `5.5pt` (`bh: 275.6 → 110.7`).

## User's Goal & Problem Solved
Adding a few letters (`Aa`, `A`, `A`) to a centered Story text block in `Düzenle` shrank the whole block down to tiny illegible text on apply.

## Root Cause Identified
A direct collision between two universal helpers:
1. In `src/engines/text/insertedLayout.js` (lines 142–148), `layoutInserted` sets `maxW = Math.max(maxW, wrapW)` when `ins.align === 'center'` so lines center inside the wrap width.
2. In `src/core/insertedBlocks.js` (`fitToOrigArea`), `fix168` set `const mw = W + 2 * pad + (isLinked ? 0.5 : 1);` (making `wrapW = W + 1`), while `over(L)` checked `L.w > W + 0.5`.
3. For centered text, `L.w` stayed pinned at `wrapW = W + 1` on EVERY iteration regardless of font size — so `L.w > W + 0.5` was permanently `true` (`W + 1 > W + 0.5`), forcing the `while` loop to run 40 times and crush the font down to the `5.5pt` floor (`MIN_FIT`). The same `L0.w` trap existed in the `fixedBox` shrink loop.

## Exact Files Modified
- `src/core/insertedBlocks.js` (476 lines):
  - Added `actualLineW(L)` computing the true widest line width across `L.lines`.
  - Updated `fitToOrigArea` to check `actualLineW(L) > W + 0.5 || L.h > H + 0.5` and set exact `mw = W + 2 * pad`.
  - Updated the `fixedBox` shrink loop to check `actualLineW(L0) > maxInnerW * 1.02 || L0.h > maxInnerH * 1.02`.
- `tests/fix171CenteredFitShrink.test.mjs` — regression tests for centered unlinked Story text wrapping without runaway shrink and linked centered bubble text fitting cleanly.

## Commands / Tests Run & Exact Results
- Exact Node reproduction on `Aralik_Aile_Egitim_Bulteni.pdf` Page 2 poem (`Aa` / `A` / `A` appended):
  - Before: `{ bw: 164.68, bh: 110.7, size: 5.5, lineStep: 7.7 }`
  - After: `{ bw: 163.68, bh: 295.2, size: 14, maxW: 161.68, lineStep: 19.6, font: 'Nunito-Regular.ttf' }`
- Targeted tests (`node --test tests/fix171CenteredFitShrink.test.mjs tests/fix168-pdf-font-mobile-fixes.test.mjs tests/fix46.test.mjs tests/fix49.test.mjs`): **`19/19` passed, `0` failed**.
- No live browser test run (per explicit user instruction).

## Remaining Notes / Objective Assessment
- Recommend freezing auto-magic layout/shrink heuristics inside `Düzenle` so unlinked free text only wraps downward and never auto-shrinks, reserving auto-shrink strictly for fixed-area containers (linked bubbles / `fixedBox`).
