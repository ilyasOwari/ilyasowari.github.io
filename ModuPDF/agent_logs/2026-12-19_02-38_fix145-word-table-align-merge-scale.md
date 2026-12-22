# fix145 — Word Tablo Yanlış Story Modu, Tek Satırlı Kutu İçi Sola Hiza ve Düzenle `Tek hücre yap` Ölçek Düzeltmesi

- **Tarih:** 2026-12-19 02:38 (Europe/Istanbul, UTC+3)
- **Kapsam:** `F:\İndirilenler\ModuPDF\ModuPDF by Owari (v 1.0)`
- **Durum:** Tamam; ilgili tüm testler 73/73 geçti, 0 hata.

## Kök Nedenler
1. **Word tablolarının Story Mode'a düşmesi (`src/engines/story/pageModes.js`):** Microsoft Word tablo kenarlıklarını `0.5 pt` kalınlığında renkli dikdörtgen dolgular (`op: 'f*'`) olarak yazar. `isBodyColoredFill` kalınlık kontrolü yapmadığı için bu ince şeritler `bodyColoredFills` sayacını 83'e çıkarıp temiz Word sayfalarını yanlışlıkla `richBodyDesign` (`flatBg`) koridoruna gönderiyordu.
2. **Kutu içi tek satırlı metnin ortalanması (`src/engines/story/storyTextEntries.js`):** `enc` içindeki tek satırlı metinlerde `raw.length < 2` olduğu için `clearlyLeft` kontrolü çalışmıyor ve sol kenara yapışık etiketler (`Kurum / Kuruluş` vb.) doğrudan `align: 'center'` alıyordu.
3. **Düzenle içinde `Tek hücre yap` sonrası metnin büyümesi (`src/ui/modals/ae/aeAdjacentMerge.js`):** `fix136` birleşen hücreyi genişletirken `po._base.w = unionW` yazıp `po._base.dw` değerini güncellemiyordu. Ardından çalışan `syncTextObj`, `sc0 = base.w / base.dw` oranını `unionW / ilkSatirW` (ör. ~1.42×) hesaplayıp tüm metni devasa büyütüyordu.

## Yapılan Değişiklikler
- `src/engines/story/pageModes.js`: `isBodyColoredFill` içinde `Math.min(bw, bh) <= 3.5` olan ince şerit/çizgi dolguları hariç tutuldu (gerçek Word raporunda sayfa 1 `bodyColoredFills: 83 → 17`, `flatBg → modular`).
- `src/engines/story/storyTextEntries.js`: Kutu (`enc`) içindeki tek satırlı metinlerde `leftPad` ve `rightPad` karşılaştırılır; `leftPad >= -2 && rightPad >= leftPad * 2.2 + 12` ise `align: 'left'` korunur, gerçekten ortalı metinler `center` kalır.
- `src/ui/modals/ae/aeAdjacentMerge.js`: `po._base` genişletilirken `bSc = po._base.w / po._base.dw` ölçek oranı korunarak `dw: unionW / bSc` ve `src.w: Math.max(..., unionW / bSc)` birlikte güncellendi.
- `tests/fix145WordTableAlignAndMergeScale.test.mjs` *(yeni)*: 3 regresyon testi.

## Doğrulama
- Gerçek Word raporu (Sayfa 1): `tier: modular, reason: clean, bodyColoredFills: 17`.
- `fix132`, `fix136`, `fix137`, `fix138`, `fix144`, `fix145`, `storyConvert`, `storyAndCropFixes` → **73/73 geçti, 0 hata**.
- Satır sayıları: `pageModes.js` (547), `storyTextEntries.js` (213), `aeAdjacentMerge.js` (654) — tümü `≤ 700`.
