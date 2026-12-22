# fix177b — Unboxed Independent Story Text Opens Full Width in Düzenle (Skip `te-compact-box`)

- **Timestamp:** 2026-12-22 19:18 (+03:00)
- **Agent / Session:** Antigravity (Execution Model)
- **User Goal:** Prevent unboxed, independent Story text blocks (`_freeInsText`) from opening inside a narrow `440px` `te-compact-box` cell in `Düzenle`, aligning editor wrapping with the page-width expansion introduced in `fix177`.
- **Root Cause:** `src/ui/modals/ae/aeOcr.js:212` applied `.te-compact-box` (`flex: 0 1 50%; max-width: 440px`) to every `o.addedText` section narrower than `290pt` with `<= 3` lines, without checking `!o._freeInsText`.
- **Changes Made:**
  - `src/ui/modals/ae/aeOcr.js` — Added `!o._freeInsText` guard before adding `te-compact-box` so unboxed free Story text opens full width (`te-doc-plain`), while genuinely bounded boxes/bubbles (`ins.box`/`fixedBox`, `_encBox`, `hasBorder`, `container`, OCR patches) keep `te-compact-box`.
  - `tests/fix177RuleConflictsAndCleanup.test.mjs` — Added `fix177b` test verifying `applySectionBoxStyle` skips `te-compact-box` for `_freeInsText` and retains it for boxed bubbles.
- **Verification & Results:**
  - `node --test tests/fix177RuleConflictsAndCleanup.test.mjs tests/fix148MobileErgonomicUi.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs` — **`20/20 PASS`**.
  - Live browser test: NOT run (per user instruction).
- **Next / Open Items:**
  - Clarified why hand-drawn/shadowed/multi-bubble comic speech bubbles remain PNG artwork with independent text (`m.enc = null`), whereas clean vector geometric bubbles keep `fixedBox` + `te-compact-box` + `×1.22` / `+1 line` / shrink-to-fit.
