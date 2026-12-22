# fix176 — Mobile Native Share Sheet ("Dosyalara Kaydet / Paylaş"), Safe Octet-Stream Download & GitHub Pages 404 Redirect

- **Timestamp:** 2026-12-22 18:10 (+03:00)
- **Agent / Session:** Antigravity (Execution Model)
- **User Goal:** Prevent iOS Safari `blob:` UUID `404 File not found` redirects after saving a PDF by using native iOS/Android Share Sheet / "Dosyalara Kaydet" with a non-navigating download fallback, and add a root `404.html` redirect for GitHub Pages.
- **Root Cause:** `appActions.js` downloaded PDFs via `<a href="blob:..." download>` with `type: 'application/pdf'`. iOS Safari can navigate the active editor tab directly into a temporary `blob:` PDF viewer; refreshing/reopening later drops the `blob:` scheme and requests `https://<host>/<uuid>`, returning GitHub Pages `404`.
- **Changes Made:**
  - `src/app/appActions.js` — Added exported `deliverDownloadBlob(blob, name, { preferShare })`: on coarse-pointer/mobile devices prefers `navigator.share({ files: [file], title: name })` (returns `'shared'`, or `'cancelled'` on `AbortError`), falls back to `application/octet-stream` Blob with `rel="noopener"` (prevents iOS tab navigation); desktop preserves original MIME type and standard `<a download>`. Unified `save`, `saveImages`, and `saveCompressedPdf` through `await this.download(...)` and skipped saved toast when user cancels Share Sheet.
  - `404.html` — New zero-dependency GitHub Pages fallback that immediately redirects stale UUID paths (e.g. `/99c9e338-...`) to `/` (or `/<repo>/` for subpath deployments).
  - `tests/fix176MobileShareAnd404.test.mjs` — Added 5 unit tests covering Web Share success, `AbortError` cancel, `NotAllowedError` `application/octet-stream` fallback, desktop MIME preservation, `404.html` redirect, and `<= 750` line limit.
- **Verification & Results:**
  - `node --test tests/fix176MobileShareAnd404.test.mjs tests/fix175Wave2UxAndStory.test.mjs tests/fix174Wave1P0.test.mjs` — **`15/15 PASS`**.
  - Live browser test: NOT run (per user instruction).
- **Next / Open Items:**
  - Answer user's question #2 about adding a "Return to site / home" icon (awaiting user decision on target URL: separate landing site vs Welcome screen).
