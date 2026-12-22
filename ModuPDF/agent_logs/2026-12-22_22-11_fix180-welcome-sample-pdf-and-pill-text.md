# fix180 — Add `Örnek PDF` (`Deneme.pdf`) to Welcome Screen & Change Feature Pill to `Hızlı ve Pratik`

- **Timestamp:** 2026-12-22 22:11 (local time)
- **Agent / Session:** Execution agent (`fix180`)
- **User Goal:**
  1. Add `C:\Users\Grandmaster\Desktop\Deneme.pdf` (uncompressed, ~13.0 MB) as an **`Örnek PDF`** section directly beneath **`Hızlı Başlat`** on the ModuPDF welcome screen so visitors can test the editor in one click.
  2. Replace the middle welcome feature pill (`Akıllı OCR` / `Smart OCR`) with **`Hızlı ve Pratik`** / **`Fast & Practical`**.
- **Root Cause / Rationale:**
  - First-time visitors had no instant sample PDF to try before uploading their own file.
  - Experimental OCR is off by default, so advertising `Akıllı OCR` on the welcome screen was misleading.
- **Changes Made:**
  - `assets/samples/Deneme.pdf` — copied verbatim from `C:\Users\Grandmaster\Desktop\Deneme.pdf` (13,582,504 bytes; lazy-fetched only when clicked, zero boot overhead).
  - `src/i18n/tr.js` & `src/i18n/en.js` — `featOcr` updated to `'Hızlı ve Pratik'` / `'Fast & Practical'`; added `samplePdf` and `sampleOpenHint` (1:1 key-synced).
  - `src/app/fileImport.js` — added `openSamplePdf(url, name)` fetching `./assets/samples/Deneme.pdf` and opening it via `this.openBytes(...)` with loading/error handling.
  - `src/main.js` (line 166, still `<= 750` lines) — passed `onSample: () => this.openSamplePdf()` to `renderWelcome(...)`.
  - `src/ui/welcome.js` — rendered `sampleBlock` (`data-testid="sample-pdf"`) directly below `resumeBlock` inside `.welcome-shell`.
  - `tests/moduBrandStep1.test.mjs` — added `fix180` test verifying valid `%PDF-` sample asset, i18n text, `welcome.js` ordering, `fileImport.js` loader, and `src/main.js <= 750` lines.
- **Verification & Results:**
  - `node --test tests/moduBrandStep1.test.mjs tests/fix178MobilePolishAndSnap.test.mjs` — `9/9` PASS (0 fail, 0 skipped, 174.9 ms).
  - TR/EN keys 1:1 synced.
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) to verify the `Örnek PDF` card below `Hızlı Başlat` and the updated `Hızlı ve Pratik` pill.
