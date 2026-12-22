# fix53 — Phase 1: UI Selection, Outer-Frame Enclosure & Passthrough, Zoom Cache, Align Reflow, Ungroup Consistency
- **Timestamp:** 2026-12-12 13:31 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Execute Phase 1 of the 4-phase plan addressing UI text selection on floating menus, giant fake `_outerFrame` blocks & hollow interior click blocking, zoom live-text staleness, `rowAlign`/`colAlign` cross-axis reflow, and `"Çöz"` (`ungroup`) contradiction on single-part `_diagram` blocks.
- **Root Cause:**
  1. `.ftb` and `.ctx` lacked `user-select: none`.
  2. `extractOuterFrames` 4-bar check (`watermarks.js`) didn't verify horizontal/vertical separation or corner alignment, turning duplicate center dividers + header/footer rules into a giant `_outerFrame`; genuine `_outerFrame` interiors also captured clicks and got `zIndex: 15` on selection.
  3. `pageView.js` `rec.key` omitted `this.z` while `scale` was capped at `PAGE_RASTER_MAX_PX`.
  4. `alignOps.js` `rowAlign` / `colAlign` returned `false` when no side-by-side / stacked pair existed instead of reflowing blocks when page bounds allow.
  5. `main.js` `cmd('ungroup')` rejected `b.parts.length < 2` even though `cmdState('ungroup')` and `blockOps.ungroupBlock` support single-part `_diagram` blocks.
- **Changes Made:**
  - `src/styles/blocks.css` — added `user-select: none; -webkit-user-select: none;` to `.ftb`, `.ctx`, and `.ftb *, .ctx *`.
  - `src/engines/segmentation/watermarks.js` — tightened 4-bar `extractOuterFrames` with distinct stroke, `>= 30%` width / `>= 35%` height separation, and `<= 24pt` corner proximity checks.
  - `src/model/blockOps.js` — added `isHollowFrameInterior` (`8pt` border margin) and skipped hollow interior hits in `topBlockAt`.
  - `src/ui/workspace/interactions.js` — used `isHollowFrameInterior` in `blockOfEl`, `pointerdown`, `blockAt`, and `contextmenu` so clicks inside hollow frames fall through to interior blocks or empty space.
  - `src/ui/workspace/pageView.js` — added `this.z` to `rec.key` and `!b._outerFrame` guard to selected `zIndex: 15`.
  - `src/model/alignOps.js` — extended `rowAlign` to arrange stacked blocks side-by-side and `colAlign` to arrange side-by-side blocks vertically when they fit on page.
  - `src/main.js` — updated `cmd('ungroup')` guard to `if (!b || (b.parts.length < 2 && !b._diagram))`.
  - `tests/step1Ux.test.mjs` — updated `canAlignBlocksOnPage` assertions for `rowAlign`/`colAlign` reflow + page-bound overflow.
  - `tests/fix53Phase1UiZoomAlignUngroup.test.mjs` — added 7 tests covering all 5 Phase 1 fixes.
- **Verification & Results:**
  - `node --test tests/fix53Phase1UiZoomAlignUngroup.test.mjs tests/step1Ux.test.mjs tests/outerFrameOwn.test.mjs tests/fix40Consistency.test.mjs` — `15` passed, `0` failed, `1` skipped (missing optional local PDF fixture).
  - `node --test tests/*.test.mjs` — `446` total: `441` passed, `0` failed, `5` skipped.
  - `OVER700: []` (all `.js/.mjs/.css/.html` files `<= 700` lines).
  - `I18N_SYNC: true 592 592` (`tr.js` and `en.js` 1:1 key-synced).
- **Next / Open Items:** Ready for Phase 2 (segmentation, 2/3-column detection + column-centered `Ortala`, table & diagram island isolation) when user confirms.
