# fix136 — Kilit rozeti, silme izleri, sayfa seçimi, birleştirme genişliği, Kenarlıksız, Serbest böl, mor vurgu

- **Tarih:** 2026-12-18 16:08 (Europe/Istanbul, UTC+3)
- **Kapsam:** ModuPDF v1.0 (`/workspace/modupdf-v1/app`)
- **Durum:** Kod tamam; birim testleri 0 hata. Görsel Chromium kontrolü yalnızca kısmen yapıldı (kullanıcı isteğiyle kısa testlerle kapatıldı).

## Yapılan Değişiklikler

1. **Arka plan kilidi rozeti** — yeni `src/ui/workspace/bgLockBadge.js`, `pageView.js`, `src/styles/blocks.css`, i18n. CSS `::before` yerine 28 px tıklanabilir `<button class="bg-lock-badge">`; varsayılan olarak bloğun sol üstünün dışında, büyük veya üst kenara yakın bloklarda içeride. Tıklama özel onay penceresi açar; onay `toggleBlocksBgLock(..., false)` ile tek Ctrl+Z adımı. `.block.bg-locked` tıklama geçirgenliği korundu. Rozet yalnızca çalışma alanında, dışa aktarılmaz.
2. **Silinen blokların soluk izleri** — yeni `src/model/deletedFootprints.js`, `blockOps.js`, `pageView.js`, `src/engines/export/inserted.js`, `maskCrop.js`. Story sayfalarında silinen blokların ayak izi kaydedilir; altta kalan story görselleri bu alanı (2 pt taşma ile) ekranda ve PDF dışa aktarımında temizler, üstte kalan komşu parçalar korunur. Uzun ince düz çizgiler (sayfa çerçevesi) temizlenmez.
3. **Sol SAYFALAR listesi** — `sidebar.js`: tek seçili sayfa varsa kaydırmayla aktif sayfa değişince seçim yeni aktif sayfaya taşınır; çoklu seçim (2+) korunur.
4. **Düzenle "Tek hücre yap"** — `aeAdjacentMerge.js`: birleşen hücre hemen birleşim genişliğine açılır (kompakt kutu sınıfı kaldırılır, taban genişlik birleşim genişliğine çıkar).
5. **Kenarlıksız (Ø)** — `shapePropsBar.js`: Kenarlık grubunda hızlı renklerin solunda; yalnızca kapalı şekillerde. `shapeSvg.js` ve `shapePdf.js` `stroke: 'none'` değerini kenarlıksız sayar. `tests/fix135ShapeToolbar.test.mjs` güncellendi.
6. **Serbest böl** — `splitToolbar.js` Böl çubuğuna "Serbest böl" eklendi; `freeShapeCropTool.js` yalnızca-bölme kipinde Şeffaflık/Kontur/Parlama/Kırp gizlenir, yalnızca "Böl" ve "İptal" kalır; Böl, Kes ve Ayır ile aynı `applyMaskCropToBlock(..., 'split')` işlemini yapar. Uygulama sonrası çalışma alanı kaydırma konumu geri yüklenir.
7. **Mor yeni-öge vurgusu** — `maskCrop.js`: bölme sonrası `app.freshBlocks` ataması kaldırıldı. Ekleme komutları (`editCommands.js`) vurguyu vermeye devam eder.

## Doğrulama
- `node --test tests/*.test.mjs` → 800 test, 789 geçti, 0 hata, 11 atlandı. Yeni `tests/fix136UxAndErase.test.mjs` 9/9 (çoğu kaynak denetimi; ayak izi ve çizgi koruma için davranış testi var).
- Chromium: ELT_ARENA sayfa 3'te en büyük arka plan parçası dışındaki bloklar silindi; iç alandaki soluk izler 10191 → 0 koyu piksel, çerçeve çizgileri korundu (`verify-fix136/erase-after2-keepbg.png`). PDF dışa aktarımı, kilit rozeti, kenar çubuğu, birleştirme genişliği, Serbest böl çubuğu ve mor vurgu Chromium'da görsel olarak doğrulanmadı.
- tr/en 638/638 anahtar, 1:1. Dokunulan dosyaların tümü ≤ 750 satır.
