# fix85 — Parça-Farkındalıklı Tıklama (L-Şekilli Gruplar), Mıknatıs Varsayılan Kapalı, Taşma Uyarısının Sayfalar Arası Geçişe Bağlanması ve Toplu Rijit İtme

**Tarih:** 2026-12-14 00:58  
**Kapsam:** Evrensel kurallar — belge/sayfa/kelimeye özel hiçbir kural yok.

## Yapılan Değişiklikler

1. **Parça-Farkındalıklı Tıklama (Part-Aware Hit-Test)**
   - `src/model/blockOps.js`: `blockHasPartAt(b, pt)` eklendi; `topBlockAt()` artık gerçek bir parçasına (`partRect`) doğrudan isabet edilen bloğu (`D)` gibi), yalnızca çok parçalı grubun boş L-köşesine denk gelen üst bloğa (`A-B-C`) göre öncelikli seçiyor. Boşlukta altta başka blok yoksa grup yine seçiliyor; kendi kutusu olan (`b.box`) bloklar dolu kabul ediliyor.
   - `src/ui/workspace/interactions.js`: `blockAt()` ve `pointerdown` non-handle tıklamaları `elementsFromPoint` üzerinden `blockHasPartAt` önceliğiyle yönlendirildi.

2. **Mıknatıs Varsayılan Kapalı**
   - `src/core/session.js`: `this.magnet = false;` yapıldı.

3. **Taşma Uyarısının "Sayfalar arası geçiş" (`lockPage`) ile Kapılanması**
   - `src/ui/workspace/interactions.js`: `askMagnetOverflow` yalnızca `useMagnet(endEv) && app.session.lockPage === true` iken açılıyor; "Sayfalar arası geçiş" kapalıysa sayfa sonunda sessizce duruyor.

4. **Mıknatıs Modunda 3–5+ Bloğun Boşlukları Koruyarak Toplu Rijit İtilmesi**
   - `src/model/clamp.js` (`planMagnetMove` → `tryPush`):
     - Aşağı/yukarı itmede tüm yatay bant ve ardındaki bloklar aynı `rigidDy` ile birlikte kaydırılıyor; aralarındaki boşluklar sıkıştırılmadan aynen korunuyor (yukarı sürüklerken alttakiler yine çekilmiyor).
     - Sağa/sola itmede aynı satır bandındaki ardışık blok zinciri aynı `rigidDx` ile boşlukları korunarak topluca itiliyor.

## Doğrulama
- Yeni testler: `tests/fix85PartAwareHitTestAndRigidMagnet.test.mjs` (`3/3` geçti).
- İlgili tüm testler (`fix85`, `fix81`, `fix57`, `fix58Polish`, `fix58TurkishFontsAltGlideSpill`, `storyConvert`, `pageDigitize`): **61/61 geçti, 0 hata**.
- `OVER700: []`, `I18N_SYNC: true (684/684)`.
