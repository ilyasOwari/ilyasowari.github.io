# fix72: DEPO İlk-Uygun (First-Fit) Üstten Doldurma ve Okuma Sıralı Soru Numaralandırma
- **Timestamp:** 2026-12-13 19:06 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Üst sayfalarda hâlâ yeterli boş alan varken sonraki blokların alt sayfaya atılmaması; üst sayfaların sonuna kadar doldurulup yalnızca artan blok(lar)ın en son sayfada kalması.
- **Root Cause:** `src/core/depotPacker.js` içindeki eski yerleştirme döngüsü:
  1. Tek yönlü `activeCol` kilidi (`0 → 1`) nedeniyle sağ sütuna geçtikten sonra sol sütundaki kalan boşluğa hiç bakmıyordu.
  2. Uzun veya geniş bir blok yeni sayfa açtığında yalnızca en son `pg` sayfasına ekleme yapıyor, önceki sayfalardaki geniş boşlukları bir daha hiç kontrol etmiyordu.
  3. `2 cm` kenar boşluğu + `22 pt` numara payıyla `maxColItemW * 1.08` eşiği normal 2 sütunluk soruları bile tam genişlikli blok sayıp erken sayfa atlatabiliyordu.
- **Changes Made:**
  - `src/core/depotPacker.js` — Greedy First-Fit üstten doldurma uygulandı (her yeni blok için ilk sayfadan başlayarak sol sütun → sağ sütun boşluğu aranır; üst sayfa dolmadan alt sayfaya taşınmaz); otomatik soru numaraları (`1. 2. 3.`) nihai görsel okuma sırasına göre atanır; 2 sütun genişlik toleransı `Normal (2 cm)` + numara payına uyumlu hâle getirildi.
  - `tests/fix71DepotPastelModalOrientationMargins.test.mjs` — Üst sayfa boşluk doldurma + tek taşan bloğun son sayfada kalması + ardışık numaralandırma testi eklendi.
- **Verification & Results:**
  - `node --test tests/fix71... tests/fix68... tests/fix67... tests/fix66...` — `20/20` passed, `OVER700: []`.
