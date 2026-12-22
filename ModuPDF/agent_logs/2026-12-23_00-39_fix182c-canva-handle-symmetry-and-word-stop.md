# fix182c — Fix Canva `|` handle symmetry/centering + short-box height & hard-stop at widest unbreakable word

- **Timestamp:** 2026-12-23 00:39 (local time)
- **Agent / Session:** Execution agent (`fix182c`)
- **User Goal:**
  1. Hard-stop dragging the side `|` text-width bar at the widest unbreakable word so the user cannot drag past it and watch it snap back.
  2. Fix the ugly asymmetric/uncentered `|` handle geometry (left bar sticking outside, right bar tucked inside, vertically off-center, colliding with corner handles on short 1-line boxes like `Maths`).
- **Root Cause:**
  - `blocks.css` used `margin: -11px 0 0 -3px` for both `.handle.w` and `.handle.e`, pushing the left bar 3px further left (outside) and pulling the right bar 3px further left (inside!), while leaving `top` inherited from `calc(50% - 5px)` (vertically off-center!) and a fixed `22px` height that touched corner handles on short blocks.
  - `textWidthResize.js` clamped live width only to `1.4 * size`, ignoring the actual width of the widest unbreakable word.
- **Changes Made:**
  - `src/styles/blocks.css` — centered `.canva-text-w > .handle.w / .e` with `top: 50%; margin: 0; transform: translateY(-50%); box-sizing: border-box; height: clamp(12px, 50%, 20px);` and symmetric `left: -4px` / `right: -4px`.
  - `src/styles/mobile.css` — matching mobile symmetry (`height: clamp(14px, 50%, 24px); left: -4.5px; right: -4.5px;`).
  - `src/ui/workspace/textWidthResize.js` — added `estimateMinWordWidth(ins)` (synchronous lower bound) plus exact async `layoutInserted({ maxW: 1 })` widest-word probe locking `minW` so dragging physically stops at the unbreakable word edge.
  - `tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` — added `fix182c` unit test.
- **Verification & Results:**
  - `node --test tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` — `6/6` PASS (0 fail, 0 skipped, 289.3 ms).
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) to confirm symmetric centered `|` bars and hard-stop behavior on `IT (Information Technology)` and `Maths`.
