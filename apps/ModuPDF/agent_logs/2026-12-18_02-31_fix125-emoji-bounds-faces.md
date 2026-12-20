# fix125 — Emoji/Kısa Metin Kutusu Sıkı Sınırları & Genişletilmiş Yüz Emojileri

- **Tarih:** 2026-12-18 02:31 (Europe/Istanbul, UTC+3)
- **Özet:**
  1. **Sıkı seçim kutusu (`areaEditorShared.js`, `areaEditorSync.js`):** Yeni eklenen kısa metin/sembol/emoji kutularında (`addedText && !cell`) `dw` değerini gereksiz yere `24 pt` tabanına ve `+4 pt` sağ boşluğa zorlayan sınır kaldırıldı; `computeEditedTextBox` yardımcı fonksiyonu eklendi. Artık tek bir emoji veya kısa metin/sembol bloğunun seçim çerçevesi içeriği dört yandan dengeli küçük payla sıkıca sarıyor (12 pt `😀` için `24.0×15.9 pt` [oran 1.51] yerine `15.16×14.04 pt` [oran 1.08]; 72 pt `😀` için `79.96×75.24 pt` [oran 1.06]). Tablo hücreleri (`cell`) `>= 24 pt` tabanını, mevcut PDF metinleri ise orijinal genişliklerini koruyor.
  2. **Genişletilmiş Yüzler kategorisi (`aeSymbolEmojiPop.js`):** `emojiCatFaces` kategorisi 28 emojiden **80** renkli yüz emojisine (10 tam 8'li satır; mutlu, kahkaha, sevgi, şakacı, havalı, düşünceli, şaşkın, üzgün, ağlayan, kızgın, kovboy, palyaço, hayalet, robot vb.) çıkarıldı. Tamamı `isColorEmoji` tarafından tanınıyor ve PDF'e renkli PNG XObject olarak dışa aktarılıyor.
- **Değişen / Eklenen Dosyalar:**
  - `src/ui/modals/areaEditorShared.js` (66 satır)
  - `src/ui/modals/areaEditorSync.js` (460 satır)
  - `src/ui/modals/ae/aeSymbolEmojiPop.js` (146 satır)
  - `tests/fix125EmojiBoundsFaces.test.mjs` (yeni — 3 davranış testi)
- **Doğrulama:**
  - Headless Chromium görsel doğrulama (`/workspace/modupdf-v1/verify-fix125/01-emoji-box-tight.png`, `02-faces-menu.png`, `03-exported-pdf-faces.png` 200 DPI `pdftoppm`).
  - Kutu tam test paketi: `717` test (`706` geçti, `0` hata, `11` skip).
