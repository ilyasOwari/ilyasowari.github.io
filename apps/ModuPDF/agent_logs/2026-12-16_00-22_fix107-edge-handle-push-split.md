# fix107 — 4-Edge Handle Push-to-Split in "Seçerek Böl" Mode

- **Timestamp:** 2026-12-16 00:22 (+03:00)
- **Session / Fix ID:** `fix107`

## 1. User Goal & Problem Solved
- In `"Seçerek Böl"` (`tool: 'split'`, `mode: 'box'`), drawing a tiny box to separate a narrow prefix such as `"1."` from a question line was fiddly.
- User requested pushing any of the 4 side handles (`w`, `e`, `n`, `s`) inward to slice the block directly, using the exact same percentage-based word ownership rule so words stay intact on whichever side owns the larger share.

## 2. Root Cause / Implementation
- `Scissors.down(e)` previously started a free marquee box drag regardless of whether the pointer started on a side handle (`.handle[data-handle="w|e|n|s"]`).
- Added `buildEdgeHandleSplitRect(R, dir, pt, blockId)` and `Scissors.startEdgeHandleSplit(e, blk, dir)` in `src/ui/workspace/scissors.js`:
  - Dragging `w` (left), `e` (right), `n` (top), or `s` (bottom) inward shows a live cut line + highlighted slice preview (`.sc-box-clip` + `.sc-line`).
  - Releasing submits `{ x, y, w, h, boxSeparate: true, blockId }` to `splitArea()`, routing through the exact same `splitBoxArea` percentage-based word-ownership engine.
  - Added directional `ew-resize` / `ns-resize` cursors on `.page.tool-split.split-box-mode .block .handle.{w,e,n,s}` in `src/styles/workspace.css`.

## 3. Exact Files Modified
- `src/ui/workspace/scissors.js` — Exported `buildEdgeHandleSplitRect` (axis-specific minimum-slice guard so thin single-line text blocks split cleanly), added `startEdgeHandleSplit()`, and wired `.handle[data-handle="w|e|n|s"]` detection in `down(e)`.
- `src/core/boxSplitText.js` — Fixed `groupLineGlyphsIntoWords()` / `extractPartWords()` to respect explicit PDF space glyphs (`g.space`) in addition to a `Math.max(1.6, avgH * 0.16)` geometric gap threshold so bold headings with tight word spacing never collapse into one giant "word" and snap cuts back to the start of the line.
- `src/styles/workspace.css` — Added `ew-resize` / `ns-resize` cursors for the 4 side handles in `split-box-mode`.
- `tests/fix107EdgeHandleSplit.test.mjs` — Added 3 regression tests covering all 4 edge handle directions, thin-slice cancellation, end-to-end `"1."` separation via `splitArea`, and bold tight-space heading word extraction.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **637 tests — 630 passed, 0 failed, 7 skipped** (exit code `0`).
- `src/ui/workspace/scissors.js`: 531 lines.

## 5. Remaining Known Limitations
- None for this change.
