# fix152b — Yüzer Araç Çubuğu 2-1-2 Sıralaması (`Düzenle | Böl | Ortala/Çöz | Depola | Sil`)
- **Timestamp:** 2026-12-20 17:37 (local time)
- **Agent / Session:** Antigravity (`fix152b`)
- **User Goal:** Tekil blok yüzer araç çubuğunu `Düzenle | Böl | Ortala/Çöz | Depola | Sil` simetrik 2–1–2 düzenine almak.
- **Root Cause:** `Ortala / Çöz` mini grubu `Düzenle` ile `Böl` arasındaydı.
- **Changes Made:**
  - `src/ui/workspace/floatingToolbar.js` — `Böl` butonu `Düzenle` yanına, `Ortala / Çöz` grubu ortaya taşındı.
- **Verification & Results:**
  - `node --test tests/fix151.test.mjs tests/fix142UxAndDashedSplit.test.mjs` — geçti.
- **Next / Open Items:** Yok.
