# fix112 — Bold question numbers split from their line
- **Time:** 2026-12-16 01:50
- **Problem:** question numbers ("1.", "2." ...) lived in the same text atom as the question, so they sat in the same box.
- **Change:** `src/engines/segmentation/atoms.js`: line starting with bold `N.`/`N)` (1-2 digits) + gap >= 0.6*size is cut into a number atom (`qNum`) and the rest, only when >= 2 such lines on the page. `cluster.js`: `qNum` atoms never glue back to neighbours (`numSeq`).
- **Tests:** 643 tests, 636 pass, 0 fail, 7 skipped. MEB p.2 checked: number becomes its own block.
- **Open:** non-bold or tight-gap numbers are not split; not visually checked on every page.
