# 2026-12-20 20:15 — `fix160`: "Sonraki Sayfaya Taşı" Asimetri Hataları ve `b.free` Bloklarının Sıkıştırmaya Dahil Edilmesi

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** 2026-12-20 20:15
- **Ajan / Oturum:** Antigravity (`fix160`)

## (b) Kullanıcı Hedefi ve Çözülen Sorun
Kullanıcı, "Önceki sayfaya gönder" çalışırken "Sonraki sayfaya taşı"nın arada boşluklar varken bile blokları aşağı doğru sıkıştırıp en üste yerleştirmek yerine başarısız olup boş sayfa açtığını ve iki yön arasındaki farkın kök nedenini sordu.

## (c) Kök Nedenler ("Önceki"nde Olup "Sonraki"nde Olmayan 5 Asimetri)
1. **Alt sınır asimetrisi (`m.bot` = `43–48 pt` vs üst `24 pt`) ve dar köşe altbilgisinin tüm sayfayı kilitlemesi:** `marginsOf` üstte `24 pt` boşluğa izin verirken altta `page.h * 0.055` (`43–48 pt`) kesiyor ve `Revision 1 | 17` gibi `58 pt` genişlikli köşe sayfa numaralarını tüm sayfa genişliği için `ftrTop` sınırı sayarak alt boşluğun `35–55 pt`'lik kısmını kullanılmaz yapıyordu. "Önceki sayfaya gönder" yukarı ittiği için buna takılmıyordu.
2. **`b.free = true` bloklarının yoksayılması:** `isBgChrome`, `ops.isPinned(page, b)` çağırıyordu; `ops.isPinned` ise `if (b.free) return true` döndürdüğü için `Serbest Akış`'ta taşınan, sonradan eklenen (`Metin/Görsel ekle`), `Story Mode` veya `_extractedOverlay` (`MEB P1` pembe şerit, `MEB P3` parti görselleri) bloklarını tamamen dışlıyordu. Ardışık iki gönderimde ilk gönderilen blok bile yoksayılıp üstüne biniyordu.
3. **Hareket etmeyen alt satırın `effBot` yüzünden sayfayı reddetmesi:** `tryPlaceNext:291` `if (valid && prevNewBot <= effBot + 0.5)` kontrolü, hiç hareket etmemiş (`sdy === 0`) ama doğal konumu `h - 14`'ün altında olan alt satırlarda üstte dev boşluk varken bile tüm işlemi reddediyordu.
4. **Slight-overlap satırlarda `+1 pt` şişme:** `Math.max(0, row.y0 - rows[i - 1].y1)` negatif (`-0.2..-0.9 pt`) komşu satır aralıklarını `0`'a çekip her satırda `+1 pt` (yoğun sayfalarda `8–10 pt`) fazladan aşağı itme yaratıyordu.
5. **İnce dikey ayraçlar:** `isTallThinRule` eşiği `w <= 6` iken `7–12 pt` genişliğindeki dikey şeritler tüm sayfayı tek satır bandında birleştiriyordu.

## (d) Değiştirilen Dosyalar
- `src/core/pageOps.js`:
  - `isHeaderFooterPin` eklendi (yalnız gerçek geometrik üst/alt bilgi sabitlenir; normal `b.free` içerik blokları sıkıştırmaya dahil edilir).
  - Üst ve alt marjlar simetrik `24 pt` yapıldı (`topLim = Math.max(24, wideHdrBot)`, `bot = Math.min(wideFtrTop, page.h - 24)`). Yalnız geniş (`> %45`) üst/alt bilgiler tam sayfa bandını sınırlar; dar köşe sayfa numaraları `hitsPinAt` / `groupHitsPinAt` ile yalnızca yatayda çakışan bloklara uygulanır.
  - `tryPlaceNext` döngü sonundaki gereksiz `prevNewBot <= effBot + 0.5` (hareket etmeyen alt satır reddi) kaldırıldı ve `effTop` adayı eklendi.
  - Hem `tryPlaceNext` hem `tryPlacePrev` içinde işaretli `origGap` (şişmesiz) kullanıldı; `isTallThinRule` `<= 12 pt` yapıldı.
- `tests/fix157.test.mjs`: Case B gelen blok yüksekliği yeni simetrik `818` alt sınırına göre `100 → 120` güncellendi (`topLim=24` fallback'ini gerçekten test etmesi için).
- `tests/fix160.test.mjs`: Simetrik alt sınır + dar köşe altbilgisi, `b.free` bloklarının sıkıştırılması + ardışık iki gönderim, hareket etmeyen alt satır + negatif gap koruması ve gerçek `MEB P1` doğrulaması eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix160.test.mjs tests/fix157.test.mjs tests/fix151.test.mjs tests/pageOps.test.mjs tests/fix150.test.mjs` → **19/19 geçti, 0 hata**
- `src/core/pageOps.js` satır sayısı: `442 <= 750`.

## (f) Kalan Bilinen Konular / Sonraki Adım
- Yok.
