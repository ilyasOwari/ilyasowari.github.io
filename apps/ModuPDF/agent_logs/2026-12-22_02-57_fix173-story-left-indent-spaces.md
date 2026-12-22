# fix173 — Universal Left-Aligned Story Paragraph First-Line Indent Spaces

- **Timestamp:** 2026-12-22 02:57 (+03:00)
- **User Goal:** Preserve first-line indentation on left-aligned Story Mode text blocks when opening and editing in `Düzenle`, using proportional leading spaces (like the existing `Tab` key behavior).
- **Root Cause:** `storyTextEntries.js` stored `group.paras` without inspecting `group.rawLines[i].b.x0`, so indented first lines collapsed flush-left when switching from original glyph outlines (`ins.orig`) to editable live text.
- **Files Modified / Added:**
  - `src/engines/story/storyTextEntries.js` (281 lines) — added pure helper `applyLeftIndentSpaces(paras, rawLines, align, rot, size, origW, spaceW)`:
    - Strictly scoped to `align === 'left'`, unrotated (`|rot| < 1`), multi-line (`>= 2`) blocks with at least one flush-left reference line.
    - Prepends `Math.round(dx / spaceW)` spaces (clamped 1..24) where `dx` lies in `[0.55 * size, max(6 * size, 0.45 * origW)]` and shifts `p.st` style ranges accordingly.
    - Runs before `ins` / `groupOrig` creation (preserving no-op `Uygula`) and adds `extraIndentW` to `origTotalW` so font calibration stays accurate.
  - `tests/fix173StoryLeftIndentSpaces.test.mjs` (new) — covers left-indent space insertion + `p.st` shifting, center/right exclusion, and edit round-trip preservation.
- **Verification:**
  - Real PDF Page 2 (`Aralik_Aile_Egitim_Bulteni.pdf`): lines `0` and `5` received `4` leading spaces both before and after editing `"veriyoruz." → "veriyoruz.asd"`; lines `1–4` and `6–9` stayed flush-left; centered poem stayed untouched (`0` leading spaces).
  - `node --test tests/fix173StoryLeftIndentSpaces.test.mjs tests/fix172SplitTextFreeNoShrinkPillScroll.test.mjs tests/fix171CenteredFitShrink.test.mjs tests/fix168-pdf-font-mobile-fixes.test.mjs tests/fix46.test.mjs tests/fix49.test.mjs` — **`26/26` passed, `0` failed**.
  - No live browser test run (per user preference).
