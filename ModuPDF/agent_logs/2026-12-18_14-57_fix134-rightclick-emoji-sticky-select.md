# fix134 — Sağ Tık Temizliği & Import Düzeltmesi, Düzenle İçi Fluent Emoji, Sabit Tek Paragraf Yap ve Yapışkan Seçim Modu

- **Tarih:** 2026-12-18 14:57 (Europe/Istanbul, UTC+3)
- **Kapsam:** ModuPDF v1.0 (`/workspace/modupdf-v1/app`)
- **Durum:** Tamamlandı ve doğrulandı (783 birim testi, 0 hata + headless Chromium uçtan uca ve 200 DPI PDF doğrulaması)

## Yapılan Değişiklikler

1. **Ana Sayfa Sağ Tık Düzeltmesi ve Temizliği**
   - `src/main.js`: Eksik `import { mergeTextCellsOnMainPage } from './app/mergeTextCellCommand.js';` satırı eklendi; sağ tıktan `Tek hücre yap (N metin)` tıklandığında `ReferenceError` vermeden çalışır.
   - `src/ui/workspace/contextMenu.js`: Ana sayfa sağ tık menüsünden **"Blokları birleştir"** (`merge`) ve **"Çöz"** (`ungroup`) kaldırıldı (Ribbon üst şeridinde aynen korundu).

2. **Düzenle Metin Kutusunda Modern Fluent Emoji**
   - `src/ui/modals/richText.js`, `src/ui/modals/sectionEditor.js`, `src/ui/modals/ae/aeToolbar.js`, `src/styles/workspace.css`: Düzenle'deki `contenteditable` paragraflarında Fluent emojileri önbellekli 128×128 PNG bitmap kullanan satır içi `<img class="te-emoji-inline" data-emoji="...">` olarak çizilir; `readPara`, `offsetIn` ve `pointAt` çok-kod-noktalı emojiler dahil %100 Unicode gidiş-dönüş uyumuyla çalışır.

3. **Sabit "Tek paragraf yap" Düğmesi**
   - `src/ui/modals/ae/aeAdjacentMerge.js`: Üst araç çubuğundaki `Tek paragraf yap` düğmesinin etiketi, `¶` ikonu ve stili artık hiçbir zaman değiştirilmez.

4. **Tek `Ctrl + tık` Yapışkan Seçim Modu ve Yatay Yüzen Çubuk**
   - `src/ui/modals/ae/aeAdjacentMerge.js`, `src/styles/workspace.css`, `src/i18n/tr.js`, `src/i18n/en.js`:
     - İlk `Ctrl + sol tık` yapışkan seçim modunu açar, istenmeyen tarayıcı kelime vurgusunu (`getSelection`) anında temizler.
     - Mod açıkken sonraki hücreler normal sol tıkla aç/kapa seçilir.
     - İlk seçili hücrenin hemen altında tek satırda yatay `[ Tek hücre yap (N) | İptal ]` çubuğu görünür (1 hücrede pasif, 2+ hücrede mor aktif).
     - Akıllı `Esc` (window capture): İlk `Esc` yalnızca yapışkan seçim modunu kapatır ve Düzenle'yi açık tutar; ikinci `Esc` Düzenle'yi kapatır. Boş beyaz alana veya `İptal`e tıklamak da modu anında kapatır.

## Doğrulama
- Birim testleri: `node --test tests/*.test.mjs` -> **783 test, 772 geçti, 0 hata** (11 atlandı).
- Headless Chromium uçtan uca doğrulama: `/workspace/modupdf-v1/verify-fix134/verify.mjs` -> `ALL_E2E_CHECKS_PASSED`, 4 ekran görüntüsü + 200 DPI PDF görsel doğrulandı.
- Tüm değiştirilen dosyalar <= 750 satır ve `tr.js`/`en.js` 1:1 eşleşiyor.
