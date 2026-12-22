# fix126 — MIT Lisanslı Microsoft Fluent Emoji Color (SVG) Entegrasyonu

- **Tarih:** 2026-12-18 02:39 (Europe/Istanbul, UTC+3)
- **Kapsam:** Tüm 186 seçili emojinin sistem fontundan (Windows 10 Segoe UI Emoji) bağımsız, her işletim sisteminde tutarlı ve telif riski sıfır **MIT lisanslı Microsoft Fluent Emoji `Color` (SVG)** (`microsoft/fluentui-emoji`) setine geçirilmesi, lazy-loading ve 256×256 yüksek DPI PNG XObject PDF dışa aktarımı.

## Yapılan Değişiklikler
- **`assets/emojis/` (`186` SVG + `LICENSE`, toplam `2.44 MB` / `2.561.466` bayt):** `microsoft/fluentui-emoji` reposundan tüm 186 seçili emojinin resmi `Color` (SVG) dosyaları normalize edilmiş küçük harfli kod noktası adlarıyla (`1f600.svg`, `2764.svg` vb., `fe0f` varyasyon seçicisi ayıklanarak) ve resmi Microsoft MIT `LICENSE` dosyasıyla eklendi.
- **`src/engines/text/emojiGlyphs.js` (226 satır):** `FLUENT_EMOJI_KEYS`, `emojiCodeKey`, `fluentEmojiUrl`, `loadFluentEmojiImage`, `getLoadedFluentEmojiImage`, `preloadFluentEmojis` ve `rasterizeEmojiPngAsync` (varsayılan `256×256` px) eklendi. `embedEmojiXObject` yalnızca belgede kullanılan emojilerin Fluent SVG'sini isteğe bağlı yükleyip yüksek çözünürlüklü PNG XObject (`/PE1`, ...) olarak gömüyor; menü dışı yapıştırılan Unicode emojiler için mevcut sistem-font canvas yedeği korunuyor.
- **`src/ui/modals/ae/aeSymbolEmojiPop.js` (163 satır) & `src/styles/modals.css` (698 satır):** Emoji menüsü hücreleri ve üst araç çubuğu Emoji düğme ikonu `<img src="assets/emojis/<key>.svg" loading="lazy" decoding="async">` ile çiziliyor; uygulama açılışında 0 emoji SVG indiriliyor.
- **`src/ui/workspace/insertedSvg.js` (110 satır) & `src/ui/workspace/insertedPaint.js` (109 satır):** Sayfa önizlemesindeki eklenen metin katmanı (SVG `<image href="assets/emojis/...">`) ve 2B canvas çizimleri (küçük resimler/büyüteç) Fluent Emoji Color SVG kullanıyor. Düzenle içindeki `<div contenteditable>` yazma alanı, imleç/silme/seçim/kopyala-yapıştır kararlılığı için standart Unicode metin olarak kalıyor; Uygula sonrası sayfa önizlemesi ve PDF çıktısı birebir Fluent Color görünüyor.
- **`LICENSES.txt`:** Microsoft Fluent Emoji (MIT) bildirimi eklendi.
- **`tests/fix126FluentEmoji.test.mjs`:** 5 yeni davranış testi (186/186 SVG ve `LICENSE` varlığı, `FE0F` normalizasyonu + liste dışı yedek, lazy-loading doğrulaması, 256px async rasterizer + PDF XObject gömme, 1:1 `tr`/`en` i18n ve ≤750 satır kontrolü).

## Doğrulama
- **Kutu test paketi:** `722` test (`711` geçti, `0` hata, `11` atlandı).
- **Başsız Chromium görsel doğrulama (`/workspace/modupdf-v1/verify-fix126/`):**
  - Açılışta `assets/emojis/` isteği: `0` (tam lazy-loading).
  - `01-fluent-emoji-menu.png`: Emoji menüsünde 186/186 Fluent Color SVG yüklü ve modern gradyanlı.
  - `02-fluent-canvas-preview.png`: 72pt Fluent `😀` sıkı seçim çerçevesiyle (`ratio: 1.063`) + 16 farklı Fluent Color emoji satırı sayfa ve küçük resimde net.
  - `03-fluent-exported-pdf.png`: 200 DPI `pdftoppm` dışa aktarılan PDF çıktısında tüm Fluent Color emojiler jilet gibi keskin ve tam renkli.
