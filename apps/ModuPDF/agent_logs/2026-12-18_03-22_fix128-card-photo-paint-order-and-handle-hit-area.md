# fix128 — Kart Görsel-Arka Plan Katman Sırası Düzeltmesi ve Şekil Tutamaç Tıklama Alanı

- **Tarih:** 2026-12-18 03:22 (Europe/Istanbul, UTC+3)
- **Kapsam:** Evrensel katman sırası düzeltmesi (`src/core/areaObjects.js`), şekil tutamaç görünmez tıklama alanı genişletmesi (`src/styles/blocks.css`), yeni davranışsal testler (`tests/fix128LayerPaintOrder.test.mjs`).

## Kök Neden
- `splitPart` (`src/core/areaObjects.js`) içindeki metin kutusu bağlama mantığı, tek bir metin kümesini çevreleyen ve alanı `< 22000 pt²` olan kart arka planlarını (ör. hem fotoğraf hem alt metin içeren kartlarda) o metin nesnesine (`c._keepGfx`) bağlıyordu.
- `decomposeBlocks` sıralamasında `type === 'text'` (`textTier = 1`), `type === 'photo'` (`textTier = 0`) üstüne konduğu için arka plan şekli fotoğrafın üstüne çiziliyor; fotoğraf hem **Düzenle** içinde hem de **Uygula / PDF Kaydet** sonrasında arka planın altında gizli kalıyordu.

## Yapılan Değişiklikler
1. **`src/core/areaObjects.js`** (735 satır ≤ 750):
   - `overlapsExtractedPhoto(cand, allGfx)` ve `hasLaterUnboundGraphic(cand, allGfx, textBox)` evrensel korumaları eklendi.
   - Bir arka plan şekli çıkarılmış bir fotoğrafla çakışıyorsa veya kendisinden sonra çizilen ve metin kutusunu çevrelemeyen bir görsel/dolguyla örtüşüyorsa artık metin nesnesine bağlanmıyor; kendi `bg`/`deco` katmanında kalarak orijinal PDF çizim sırasını (`bg -> photo -> text`) Düzenle, Uygula ve PDF dışa aktarımda koruyor.
   - Yalnızca metni çevreleyen bağımsız konuşma balonları / hap kutuları yine metne bağlı kalmaya devam ediyor.
2. **`src/styles/blocks.css`** (169 satır ≤ 750):
   - `.shape-pt-handle::after { content: ''; position: absolute; inset: -6px; border-radius: 50%; }` eklenerek çizgi/ok uç noktaları ve kavisli ok bükme tutamacının görünür `11px` boyutu değişmeden tıklama alanı her yönde `6px` genişletildi.
3. **`tests/fix128LayerPaintOrder.test.mjs`**:
   - 5 yeni davranışsal test eklendi (kart arka planı + fotoğraf, vektör illüstrasyon koruması, `decomposeBlocks` `bg -> photo -> text` sırası, bağımsız metin hapı kontrolü, `.shape-pt-handle::after` kontrolü).

## Doğrulama
- Headless Chromium + 200 DPI `pdftoppm` görsel doğrulaması:
  - `1.pdf` Sayfa 1 `get up / kalkmak` kartı **Düzenle** içinde (`bg -> photo -> text`, fotoğraf üstte görünür).
  - `kalkmak` → `kalkmakS` düzenlemesi sonrası **Uygula** sayfa önizlemesi (fotoğraf üstte görünür).
  - 200 DPI dışa aktarılan PDF çıktısı (fotoğraf ve `kalkmakS` net).
  - `8.2 Worksheet.pdf` Sayfa 4 kart `(A)` regresyon kontrolü (temiz).
- Test paketi: **732 test (721 geçti, 0 hata, 11 skip)**.
