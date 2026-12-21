# fix157b — Sonraki Sayfaya Gönder Altbilgi (`ftrTop`) Sınır Hatası Düzeltmesi

- **Tarih / Saat:** 2026-12-20 19:22
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Sorun ve Kök Neden
- `6th Grade Student's Book Revision` Sayfa 2 gibi sağ altta sabit altbilgi/sayfa numarası (`Revision 1 | 17`, `y = 727.4`, `ftrTop = 721.4`) bulunan ve en alttaki içerik bloğunun (`y1 = 727.6`) bu altbilginin hemen sol yanında doğal olarak durduğu sayfalarda `tryPlaceNext` içindeki `effBot = Math.min(m.ftrTop, ..., lastRow.y1)` satırı `effBot`'u `721.4`'e sıkıştırıyordu.
- Bu yüzden sayfanın ortasında 105 pt boşluk olsa ve alt satır hiç hareket etmese (`sdy = 0`) bile `prevNewBot (727.6) > effBot (721.4)` nedeniyle `tryPlaceNext` her seferinde `null` dönüp boş sayfa açıyordu.

## 2. Düzeltme
- **[src/core/pageOps.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/core/pageOps.js)** (403 satır):
  - `effBot` artık mevcut hareketsiz alt satırın (`lastRow.y1`) yukarısına kırpılmaz (`Math.max(m.bot, Math.min(target.h - 14, lastRow.y1))`).
  - Sabit üst/altbilgi çarpışma kontrolü (`hitsPinAt`) yalnızca gerçekten hareket eden (`sdy > 0.01` / `sdy < -0.01`) satırlara uygulanır.
- **[tests/fix157.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix157.test.mjs)**: Altbilgi yanındaki hareketsiz alt satır + orta boşluk regresyon testi (Case D) eklendi.

## 3. Doğrulama
- Gerçek `6th Grade Student's Book Revision - Kopya.pdf` Sayfa 1 → Sayfa 2 (Kate kutusu altında boşluk varken `a. weekend routines` gönderimi): `{ compacted: true }`, Sayfa 2 en üst (`y = 51.4`) yerleşimi doğrulandı.
- `node --test tests/fix157.test.mjs tests/fix151.test.mjs`: tüm testler geçti.
