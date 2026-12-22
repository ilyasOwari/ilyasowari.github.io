# fix131 — Dev PDF A3 Hafif Açılış & Bağımsız Orijinal / A4 / A3 PDF Dışa Aktarma + Görsel Küçültme

- **Tarih:** 2026-12-18 04:51 (UTC+3 / Europe/Istanbul)
- **Kapsam:** ModuPDF v1.0 — Adım 3.2 (iki bağımsız özellik)
- **Değiştirilen / Eklenen Dosyalar:**
  - `src/engines/pdf/hugePdf.js` (yeni, 161 satır): >2×A3 dev sayfa algılama (`isHugePageSize`, `detectHugePages`), en-boy oranını koruyan A3 hafif ölçek hesabı (`computeA3LightweightSize`) ve saf vektör `cm` ölçekleme (`scalePdfPageToExactSize`, `scaleHugePdfDocToA3`, `scaleHugePdfBytesToA3`).
  - `src/engines/export/exportPageSize.js` (yeni, 322 satır): Bağımsız `original` / `a4` / `a3` dışa aktarma ölçekleyici (`computeExportTargetSize`, `computeExportImageMaxDim`, `computeImageDownsampleTarget`, `applyExportPageSize`) + A4/A3 baskı DPI (~190 DPI) üzerindeki gömülü raster görselleri (`DCTDecode` / `FlateDecode` / raw; `/SMask` ve `/Mask` dokunulmaz) orantılı küçültme.
  - `src/ui/modals/hugePdfModal.js` (yeni, 85 satır): Dev PDF açılış seçim penceresi (**Hafif modda aç (A3)** / **Orijinal boyutta aç**).
  - `src/ui/modals/exportSizeModal.js` (yeni, 114 satır): PDF olarak kaydet çıktı sayfa boyutu seçim penceresi (**Orijinal** / **A4** / **A3**).
  - `src/core/session.js` (267 satır): `Session.open(..., { onHugePdf })` kancası; normal A4/A3/Letter PDF'lere sıfır müdahale.
  - `src/main.js` (723 satır): `openBytes` içinde `openHugePdfModal` bağlantısı (autosave geri yüklemede ve programatik çağrılarda engel oluşturmaz).
  - `src/app/appActions.js` (283 satır): `save(true)` / `savePdfAs` akışında `openExportSizeModal` ve `applyExportPageSize` entegrasyonu.
  - `src/i18n/tr.js` & `src/i18n/en.js` (626 / 626 satır, 1:1 anahtar eşleşmesi).
  - `src/styles/modals.css` (729 satır): `.huge-modal` ve `.exp-size-modal` stilleri.
  - `tests/fix131HugePdfAndExportSize.test.mjs` (yeni, 7 davranış testi).

## Özet & Kararlar
1. **Dev PDF (>2×A3) Hafif Açılış:** Herhangi bir sayfası 2×A3 boyutunu aşan (`max(w,h) > 2381.1 pt` veya alan `> 2×A3`) PDF'lerde kullanıcıya **Hafif modda aç (A3)** (önerilen) ve **Orijinal boyutta aç** seçenekleri sunulur. A3 hafif mod seçildiğinde sayfalar en-boy oranı korunarak saf vektör dönüşümüyle A3 içine sığdırılır (ör. `DEVLET Hastanesi.pdf`: `6665.47 × 7023.62 pt` → `841.89 × 887.13 pt`, ~62× daha az canvas pikseli). Normal A4/A3/Letter dosyalarda hiçbir pencere çıkmaz.
2. **Bağımsız Orijinal / A4 / A3 Dışa Aktarma + Görsel Küçültme:** Belge nasıl açılırsa açılsın `Farklı Kaydet → PDF olarak kaydet` adımında **Orijinal** (varsayılan, sıfır değişiklik), **A4** (`595.28 × 841.89 pt`) veya **A3** (`841.89 × 1190.55 pt`) seçilebilir. A4/A3 seçildiğinde tüm sayfalar dikey/yatay yönü korunarak orantılı sığdırılır ve hedef baskı çözünürlüğünü (~190 DPI) aşan gömülü raster görseller otomatik küçültülür; zaten küçük görsellere dokunulmaz.

## Doğrulama
- **Birim & Davranış Testleri:** `tests/fix131HugePdfAndExportSize.test.mjs` `7/7` geçti; tam test paketi `759` test (`748` geçti, `0` hata, `11` skip).
- **Görsel & Tarayıcı Doğrulama (Headless Chromium + 200 DPI `pdftoppm`):**
  - `01-huge-pdf-open-prompt.png`: `DEVLET Hastanesi.pdf` (`235 × 248 cm` / `6665 × 7024 pt`) açılışında A3 hafif mod penceresi doğrulandı.
  - `02-export-size-dialog.png`: `PDF Olarak Kaydet` penceresinde Orijinal / A4 / A3 seçici doğrulandı.
  - `03-exported-a4-pdf.png`: A4 olarak dışa aktarılan PDF `pdfinfo` ile `595.28 x 841.89 pts (A4)` ve 200 DPI renderda net/kırpıksız doğrulandı.
  - Gerçek tarayıcı canvas görsel küçültme testi: `3600 × 2400` JPEG gömülü PDF A4 dışa aktarmada `8.32 MB → 1.75 MB` (%79 küçülme).
- **Kural Kontrolleri:** Tüm kaynak dosyalar ≤ 750 satır, `vendor/` dokunulmadı, harici bağımlılık yok, `tr`/`en` 1:1.
