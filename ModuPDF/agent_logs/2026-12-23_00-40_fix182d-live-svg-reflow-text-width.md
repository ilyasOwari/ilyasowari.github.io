# fix182d — Live real-time SVG text reflow during Canva `|` drag & preserve visual font size (`b.s !== 1`)

- **Timestamp:** 2026-12-23 00:40 (local time)
- **Agent / Session:** Execution agent (`fix182d`)
- **User Goal:** Make words visibly wrap onto the next line **live while dragging** the Canva-style side `|` text-width handle (instead of staying frozen until mouse release).
- **Root Cause:**
  1. `startTextWidthResize()` in `src/ui/workspace/textWidthResize.js` only updated `rec.el.style.width` / `height` during `onMove` and never repainted the inner `<svg class="live-text">` via `view.paintInserted(...)`.
  2. When a block had previously been scaled (`b.s !== 1`), normalizing `blk.s = 1` on reflow without multiplying `ins.size` / `lineStep` / run `z` by `origS` could alter the visual font size.
- **Changes Made:**
  - `src/ui/workspace/textWidthResize.js` — exported `makeReflowClone(ins, newW, origS)` scaling font/lineStep/paraGap/box border/run sizes when `origS !== 1` and using exact `insPadding(next)`; added `repaintPreviewText()` clearing old `svg.live-text,.box-deco,canvas` and calling `view.paintInserted(...)` live inside `onMove` (throttled every 40ms); restores original visual via `view.render()` on cancel or no-op release.
  - `tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` — added `fix182d` unit test verifying `origS` font-size preservation and live `view.paintInserted(...)` repaint.
- **Verification & Results:**
  - `node --test tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` — `7/7` PASS (0 fail, 0 skipped, 296.8 ms).
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) and drag the side `|` handle on a multi-word line (e.g. a sentence/paragraph) to see words wrap live in real time. Note: single-word-per-line blocks like `IT / (Information / Technology)` already have one word per line, so they hit the hard-stop at the widest word immediately.
