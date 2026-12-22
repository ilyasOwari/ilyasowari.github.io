# fix40: audit findings (Antigravity review) fixed
- **Timestamp:** 2026-12-09 21:13 (Istanbul) — Grok Bot
- **User Goal:** fix the 4 issues an external review found; verify honestly (skips reported separately).
- **Root Causes:**
  1. The 2 real-PDF tests in `storyAndCropFixes` never passed, not even at the 2 Dec import (1874038, checked by re-running them on every commit since). They skip wherever the PDFs are missing. They asserted vector boxes for a hand-drawn sketch outline (89/136 curve segments; "I have music", "P.E. 9.45") and a tilted starburst with ? badges. The agreed rule keeps uncertain shapes in the image, and Story already drops tilted text from vector bubbles. They also counted clusters where the editor uses model paragraphs, and their check-box assertions failed in the real editor too: the TRUE column section ("TRUE TRUE …") was not treated as choices, and `line.bold` is never set on editor model lines.
  2. Hint/menu i18n strings still offered Word (.docx).
  3. `_diagramLocked` could outlive `_diagram` (ungroup removed only `_diagram`; Düzenle rebuild dropped the lock), and the checks were mixed.
  4. `splitOversizedTextBlocks` cut at an absolute 10 pt gap, so 14 pt text with 1.5 line spacing was cut at every line (synthetic test: 22 → 22 blocks).
- **Changes Made:**
  - `tests/storyAndCropFixes.test.mjs`: PDFs from the PC path, `PDFFLOW_TEST_PDFS`, or `/workspace/fix40-work`. Asserts the agreed behaviour: no vector box, one live upright text group with lines and size kept, 10 numbered paragraphs, and targets = statements only.
  - `src/ui/modals/ae/aeCheckBox.js`: a section made only of option words is a choice; heading bold is read from the glyphs.
  - `src/i18n/tr.js`, `en.js`: Word removed from addPdf, dropHint, mergePdf, tipMergePdf, tipOpen, tipEdit and sbAddFromFileSub (`errLegacyDoc` kept). `mergeTextRuns.js`: stale comment.
  - `diagramIslands.js`: flag semantics documented, plus `isLockedDiagram()`. It is used in `storyVisuals.js`, `watermarks.js` and `blockMerges.js`; redundant checks were removed in `mergeTextRuns.js` and `pageView.js`. `blockOps.ungroupBlock` clears both flags, and `areaObjects` keeps the lock after Düzenle.
  - `mergeTextRuns.splitBandVertically`: breaks at a gap ≥ max(0.9×size, median line gap + 0.5×size), and at a style jump ≥ 0.45×size. This equals the old 10/5 pt at 11 pt.
  - `tests/fix40Consistency.test.mjs` (new, 4 tests). `AGENTS.md`: test count and skip notes.
- **Verification & Results:**
  - Box: `node --test tests/*.test.mjs`: 379 tests, 376 pass, 0 fail, 3 skip (signboard/worksheet fixtures absent). With the fixtures restored from git 9328f87 the 3 pass too (10/10 in those files).
  - PC (deployed folder, node v26.13.0): before 375/370 pass/2 fail/3 skip. After: 379/376 pass/0 fail/3 skip (same fixtures).
  - Segmentation snapshot of 40 real pages (belge1/2, 6th Grade, Elif Nur, oturma, replica, canva, c1–c5): identical before and after.
  - Screens `/workspace/fix40-shots/{before,after}-{b1,b2,g6,elif}`: pixel-identical, except a progress toast and 214 px text anti-aliasing on b1 p3 (notext identical).
- **Next / Open Items:** in the editor, the FALSE column of belge2 p2 is still one paragraph ("FALSE FALSE …", 5 letters exceed the ≤4-glyph short-line rule); fixtures folder is not in the tree.
