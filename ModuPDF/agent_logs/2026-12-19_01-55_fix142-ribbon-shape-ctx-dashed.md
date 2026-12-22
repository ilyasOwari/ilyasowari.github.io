# fix142 — Ribbon Akış Dengesi, Şekil Çubuğu Konum & Seri Kalınlık, Sağ Tık Arka Planı Kaldır ve Kesik Çizgili Kutu Bütünlüğü

- **Tarih:** 2026-12-19 01:55 (Europe/Istanbul, UTC+3)
- **Kapsam:** `F:\İndirilenler\ModuPDF\ModuPDF by Owari (v 1.0)`
- **Durum:** Tamam; hedefli tüm testler 0 hata.

## Yapılan Değişiklikler
1. **Ribbon `Akış` grubu dengesi ve `freeObj` ikonu**
   - `assets/icons/icons.js`: `freeObj` ikonu kutu + ok oranı diğer ikonlarla uyumlu olacak şekilde büyütülüp dengelendi.
   - `src/styles/ribbon.css`: `.rb-group[data-group=flow] .rb-items { gap: 4px; }` ve `freeFlow` / `bgLock` için eşit `min-width` değerleri eklendi (`60px`, sıkışık kiplerde `54/46/42/38px`), böylece `Mıknatıs` grubun ortasında dengelendi.
2. **Şekil özellik çubuğu konumlandırma & basılı tutarak kalınlık**
   - `src/ui/workspace/floatingToolbar.js`: Tekil şekil seçiminde tıklama noktası (`useAnchor`) ve köşe içine çeken `cornerOverlapArea` devreden çıkarıldı; çubuk şeklin üstü → altı → sağı → solundan ilk sığan yere `12px` boşlukla yerleştirilir.
   - `src/ui/workspace/shapePropsBar.js`: `Kalınlık` `−` / `+` düğmelerine `bindWidthStepper` eklendi (320 ms basılı tutma sonrası 75 ms aralıkla seri artırma/azaltma, bırakınca tek Ctrl+Z adımı; Enter/Space erişilebilirliği korundu).
3. **Sağ tık menüsünde kullanılamayan "Arka planı kaldır" gizleme**
   - `src/ui/workspace/contextMenu.js`: `st('bgMenu')` false olduğunda `ctxBg` satırı artık menüde gösterilmiyor.
4. **Story Mod'da kesik/noktalı çizgili kutuların dağılmasını önleme (evrensel)**
   - `src/engines/story/storySplit.js`: `splitObject` artık `dash` bilgisini taşır; `splitPieces` içinde `merge` aşamasında yalnızca çizgi/kontur olan parçalar (kesikli parçalar `gap <= 5.5`, küçük kontur parçaları `gap <= 4`) küçük iz temizliğinden önce birbirine zincirlenir ve final filtrede kesikli kenar parçaları korunur (`isDashedStroke`).

## Doğrulama
- `node --test tests/fix135ShapeToolbar.test.mjs tests/fix140FreeFlow.test.mjs tests/fix142UxAndDashedSplit.test.mjs tests/round10Polish.test.mjs tests/step1Ux.test.mjs tests/storyConvert.test.mjs tests/storyAndCropFixes.test.mjs` → **68/68 geçti, 0 hata**.
- `I18N_SYNC: true 813/813`. Değiştirilen tüm dosyalar `<= 420` satır.
