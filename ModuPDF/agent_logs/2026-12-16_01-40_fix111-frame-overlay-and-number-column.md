# fix111 — Ornamented frames stay artwork; strict question-number column stays separate
- **Time:** 2026-12-16 01:40
- **Changes:**
  - `src/engines/story/storyShapes.js`: (a) whole-interior flatness check limited to text-row band; (b) frame returns null when a painted item drawn AFTER the frame lies inside it (>=8% area, >=50% height) — fixes MEB p.1 card losing its left panel/dashed border.
  - `src/engines/segmentation/cluster.js`: number-only atoms in a left-aligned column counting 1,2,3.. (>=3 consecutive) no longer glue to the text beside them (`numSeq`).
  - (fix109 follow-up) tried a hidden-card guard in diagramIslands.js for the p.13 tree showing in Düzenle; reverted, cause unconfirmed.
- **Tests:** `node --test tests/*.test.mjs` → 643 tests, 636 pass, 0 fail, 7 skipped.
- **Open:** p.13 poster: Düzenle preview shows a tree hidden under the white panel in the original (areaEditor preview render, not investigated). Number-column rule only covers numbers that are already separate text atoms.
