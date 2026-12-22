# fix106 — Prevent Blank PDF Pages from Triggering Stuck Paint-Mode Selection Toolbar

- **Timestamp:** 2026-12-16 00:13 (+03:00)
- **Session / Fix ID:** `fix106`

## 1. User Goal & Problem Solved
- Viewing a completely blank PDF page (0 glyphs, 0 images/graphics) showed the Paint-mode floating selection pill (`Dikdörtgen Seç | Serbest Seç`) even though **Görsel Modu** was not active in the Ribbon, and toggling **Görsel Modu** off could not dismiss it.

## 2. Root Cause Identified
- `isFlatScanPage()` (`src/engines/image/scanRegionOps.js`) returned `visibleGlyphCount(session, page) < 25` whenever `blocks` had no active blocks and `page.srcIndex !== null`, without checking whether the page actually contained any visual graphics/images (`an.interp.items` / `an.atoms.gfx`) or whether `page._pageMode` was explicitly set to a non-`safePatch` mode (`modular` / `story` / `flatBg`).

## 3. Exact Files Modified
- `src/engines/image/scanRegionOps.js` — Added `hasPdfVisualContent(session, page)` and explicit non-`safePatch` mode check (`if (page._pageMode && page._pageMode !== 'safePatch') return false`) in `isFlatScanPage()` so completely blank PDF pages never trigger Paint-mode controls and turning **Görsel Modu** off always hides the pill immediately.
- `tests/fix106BlankPagePaintToolbar.test.mjs` — Added regression test covering blank PDF pages, explicit `safePatch` ↔ `modular` toggling, and real scanned image pages.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **635 tests — 628 passed, 0 failed, 7 skipped** (exit code `0`).
- `src/engines/image/scanRegionOps.js`: 468 lines.

## 5. Remaining Known Limitations
- None for this change.
