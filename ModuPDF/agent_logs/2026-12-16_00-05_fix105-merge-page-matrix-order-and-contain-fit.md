# fix105 — Fix Backwards Transform Matrix & Centered Aspect-Fit (`contain`) on Merged PDF Pages

- **Timestamp:** 2026-12-16 00:05 (+03:00)
- **Session / Fix ID:** `fix105`

## 1. User Goal & Problem Solved
- When appending a PDF of a different page size (e.g. A4 MEB exam `595×842` merged into a larger portrait Canva document `816×1056`) via **Sayfa ekle → Başka PDF'ten ekle**, merged pages appeared shifted far down with a huge blank white strip across the top and cropped content at the bottom.
- User requested uniform aspect-ratio fitting without distortion or clipping: landscape pages stay landscape, wider portrait pages get equal top/bottom margins, taller/narrower portrait pages get equal left/right margins.

## 2. Root Cause Identified
- In `src/engines/pdf/normalizePageSize.js`, `mul(m1, m2)` from `src/core/geometry.js` applies **`m1` first, then `m2`** (left-to-right).
- Line 37 previously wrote `mul([1, 0, 0, -1, 0, finalH], mul([kX, 0, 0, kY, 0, 0], geo.M))` in **backwards** order (right-to-left). Whenever `k !== 1`, this injected a vertical translation error `f = (1 - k^2) * H_src` (for example `-741.64 pt` when scaling `595×842` up to `816×1056`), shoving page content downward off the bottom edge and creating a huge blank white band at the top.

## 3. Exact Files Modified
- `src/engines/pdf/normalizePageSize.js` — Fixed matrix composition order to `mul(mul(geo.M, [k, 0, 0, k, tx, ty]), [1, 0, 0, -1, 0, targetH])` using uniform `k = Math.min(targetW / geo.width, targetH / geo.height)` and centered offsets `tx = (targetW - scaledW) / 2`, `ty = (targetH - scaledH) / 2`, setting `MediaBox` to `[0, 0, targetW, targetH]` while leaving landscape pages (`geo.width > geo.height * 1.02`) untouched.
- `tests/feedback5Fixes.test.mjs` — Updated `Fix 3` expectation from stretched height to centered `targetW × targetH` contain fit.
- `tests/fix105NormalizePageFit.test.mjs` — Added 3 real-PDF glyph-coordinate tests (`TOPHEAD` / `BOTFOOT` parsed via `analyzePage`) verifying taller portrait (`595×842 → 816×1056`), wider portrait (`500×620 → 595.28×841.89`), and landscape (`842×595`) behavior with zero clipping or top-gap drift.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **634 tests — 627 passed, 0 failed, 7 skipped** (exit code `0`).
- `src/engines/pdf/normalizePageSize.js`: 91 lines.

## 5. Remaining Known Limitations
- None for this change.
