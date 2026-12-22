# fix154b — Bölme Sonrası Sıfır Kayma ve Sayfa Başına Zıplama Düzeltmesi

- **Tarih / Saat:** 2026-12-20 18:06
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Sorunlar
1. `Serbest böl` ile bir görseli ortadan bölünce sağda kalan parça `+6 pt` sağa (yandaki ögenin üstüne) kayıyordu.
2. `Serbest böl` / `Serbest Kırp` çizimi bırakıldığında veya onaylandığında sayfa görünümü bir anda sayfanın en üstüne (`top: 0`) zıplıyordu.

## 2. Kök Nedenler
1. `src/engines/image/maskCrop.js`: `applyMaskCropToBlock` bölme sonrası kalan parçaya `+6 pt` (kapalı bölmede `+8 pt`) kaydırma uyguluyordu.
2. `src/ui/workspace/freeShapeCropTool.js` & `src/ui/workspace/cropTool.js`: `ensureCropBarVisible(this.app, this.bar, this.svg)` çağrısına sayfanın tamamını (`top: 0..ph`) kaplayan `this.svg` elemanı veriliyordu; kullanıcı aşağı kaydırdığında `this.svg.getBoundingClientRect().top < wr.top` koşulu tetiklenip `ws.scrollBy` ile ekranı doğrudan sayfa başına geri kaydırıyordu.

## 3. Değişiklikler
- **[src/engines/image/maskCrop.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/engines/image/maskCrop.js)**: Bölme işleminde hem kesilen hem kalan parça tam olarak kendi orijinal piksel koordinatında (`remRect.x/y`, `cut.rect.x/y`) bırakılır (sıfır kayma).
- **[src/ui/workspace/cropTool.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/workspace/cropTool.js)**: `ensureCropBarVisible` yalnızca eylem çubuğunun (`barEl`) kendisi ekran dışına taşarsa kaydırır; üstteki büyük blok veya tam sayfa SVG tepesini takip edip sayfa başına zıplamaz.
- **[src/ui/workspace/freeShapeCropTool.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/workspace/freeShapeCropTool.js)**: `ensureCropBarVisible` çağrılarından tam sayfa `this.svg` kaldırıldı.
- **[tests/fix154.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix154.test.mjs)**: Sıfır kayma ve `this.svg` scroll-jump regresyon doğrulamaları eklendi.

## 4. Test Sonuçları
- `node --test tests/fix154.test.mjs tests/fix136UxAndErase.test.mjs tests/fix63SplitFixedToolbarAndBoxLock.test.mjs tests/fix69CropToolbarAndSpeechShape.test.mjs tests/fix98*.test.mjs`: **24/24 geçti, 0 hata**.
