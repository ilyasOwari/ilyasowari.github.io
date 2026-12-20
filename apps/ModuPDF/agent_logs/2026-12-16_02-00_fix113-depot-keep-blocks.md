# fix113 — DEPO multi-selection keeps block structure
- **Time:** 2026-12-16 02:00
- **Problem:** `addSelectionToDepot` merged multi-selected blocks into one group block (`mergeBlocks`), changing their structure.
- **Change:** `src/app/depotCommands.js`: removed the merge; one DEPO item holds the selected blocks unmerged (relative positions kept); place / Auto-Pack add them to the new page as separate blocks. Test `fix68GlyphBakeMoveAndDepotUx` updated to the new behaviour (2 blocks kept; autoPack places 2 question blocks + number block).
- **Tests:** fix68 file 7/7 pass; the full suite had only that one stale assertion failing (635/643 before the test update).
- **Note:** existing merged DEPO items stay merged; blocks placed from DEPO are not linked.
