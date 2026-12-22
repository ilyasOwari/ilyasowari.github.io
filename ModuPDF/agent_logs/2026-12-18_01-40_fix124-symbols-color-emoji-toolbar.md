# 2026-12-18 01:40 — fix124: Düzenle üst araç çubuğunda Semboller ve renkli Emoji menüleri (Değiştir kaldırıldı)

## Özet
- Görsellerin üzerinde zaten yüzen **"Görseli değiştir"** düğmesi bulunduğundan, Düzenle üst araç çubuğundaki tekrar eden **"Değiştir"** düğmesi kaldırıldı (`aeToolbar.js`, `tr.js`, `en.js`).
- Düzenle üst araç çubuğuna **Semboller** (5 kategori, 70 benzersiz sembol) ve tam renkli **Emoji** (6 kategori, 134 emoji) açılır menüleri eklendi (`aeSymbolEmojiPop.js`, `aeToolbar.js`, `modals.css`). Tıklanan sembol/emoji aktif metin hücresindeki imleç konumuna odağı kaybetmeden eklenir (hem görsel+metin hem salt metin Düzenle pencerelerinde çalışır).
- `vectorGlyphs.js` eksik geometri/fen/küme/TL sembolleriyle (`∠ ⊥ ∥ ≅ ∼ ∈ ∉ ∪ ∩ ⊂ ₺`) genişletildi; `insertedLayout.js` ve `insertedText.js` de tüm yerleşik font + vektör glif yedeklerini kullanır.
- Renkli emojiler sıfır dış bağımlılıkla çevrimdışı olarak `emojiGlyphs.js` üzerinden yüksek DPI şeffaf PNG XObject (`/PE1`, ...) biçiminde PDF'e gömülür (`layout.js`, `cellFontFallback.js`, `applyEdit.js`, `partBuilder.js`, `insertedLayout.js`, `inserted.js`, `insertedText.js`, `insertedPaint.js`, `insertedSvg.js`).

## Değişen / Eklenen Dosyalar
- Yeni: `src/engines/text/emojiGlyphs.js`, `src/ui/modals/ae/aeSymbolEmojiPop.js`, `tests/fix124SymbolsEmoji.test.mjs`
- Güncellenen: `src/engines/text/vectorGlyphs.js`, `src/engines/text/layout.js`, `src/engines/text/cellFontFallback.js`, `src/engines/text/applyEdit.js`, `src/engines/text/insertedLayout.js`, `src/engines/export/partBuilder.js`, `src/engines/export/inserted.js`, `src/engines/export/insertedText.js`, `src/ui/workspace/insertedPaint.js`, `src/ui/workspace/insertedSvg.js`, `src/ui/modals/ae/aeToolbar.js`, `src/styles/modals.css`, `src/i18n/tr.js`, `src/i18n/en.js`

## Doğrulama
- Birim testleri: `node --test tests/*.test.mjs` → **714 test (703 geçti, 0 hata, 11 skip)**.
- Headless Chromium görsel doğrulama (`/workspace/modupdf-v1/verify-fix124/`):
  - `01-toolbar-symbols.png`: Üst sırada "Değiştir" yok, "Semboller" açık (5 kategori), görsel üstü "Görseli değiştir" korunuyor.
  - `02-emoji-and-inserted.png`: Renkli "Emoji" menüsü açık, metin hücresine eklenen semboller ve renkli emojiler canlı görünüyor.
  - `03-exported-pdf-p4-4.png` (`pdftoppm -png -r 200`): Dışa aktarılan PDF'te tüm semboller (`✓ ∠ ⊥ ≅ ₺ √ π`) ve renkli emojiler (`😀 ❤️ 🏆 📚 🎉`) eksiksiz ve tam renkli çıktı.
