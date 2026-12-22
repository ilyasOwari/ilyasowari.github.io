# fix82 — 5 Görsel Düzeltmeleri: Seyrek Tablo Sütun Hizalama, Canlı `cellRows.length`, Sol Etiket `A)`, Ders Programı 2-Satırlı Hücreler ve 48 pt Başlık Önizlemesi
- **Timestamp:** 2026-12-13 22:57 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Kullanıcının paylaştığı 5 görseldeki sorunları objektif inceleyip güvenle düzeltilebilenleri düzeltmek ve mimari sınır gerektirenler için öneriler sunmak.
- **Root Cause:**
  1. **Görsel 1 (`Activities` mor tablo):** Boş hücre içeren satırlar `repeat(4, 1fr)` eşit grid alırken dolu başlık satırı `colW` oranlı `flex` alıyordu; bu yüzden sütunlar üst üste hizalanmıyordu.
  2. **Görsel 2 (`ALEX | CLARA`):** Canlı satır sayısı yerine `T.rowCount` okunan yerler vardı ve satır kaydırılırken `s.o._unscaledY` güncellenmiyordu.
  3. **Görsel 3 (`A) Friends | Reasons`):** `aeTableSlots.js` `aboveTableObjs` filtresinde `tableLeftUi0 - 20` toleransı olduğu için tablonun solundaki `A)` etiketi üst başlık sanılıp tabloyu aşağı itiyordu.
  4. **Görsel 4 (Story ders programı):** `areaEditor.js` 4+ hücreli satırda 2 satırlı tek bir hücre (`10:20-\n11:00`, `Social\nStudies`) görünce tüm satırı alt alta patlatıyordu.
  5. **Görsel 5 (`Classroom / LifeA`):** `editSession.js` (`buildAddedTextModel`) `part.fontSize`'ı `16 pt` ile kırpıyordu; `48 pt` başlıkta `z / baseSz = 3.0` olduğu için `Düzenle` önizlemesinde satır aralığı 3 kat açılıyordu.
- **Changes Made:**
  - `src/ui/modals/areaEditor.js` — Boş hücreli tablolarda tüm satırlar ortak `gridTemplateForCols(maxNCols)` (`colW` oranlı) şablonunu paylaşır; 4+ hücreli birleşik satırlarda kısa 1–2 satırlı (`<= 24` karakter) hücreler yan yana kalır.
  - `src/ui/modals/ae/aeTableOps.js`, `aeTableGrid.js`, `aeTableSlots.js`, `aeTableStruct.js` — Normal tablolarda doğrudan canlı `cellRows.length` kullanılır, satır kaydırmada `_unscaledY` eşitlenir, `aboveTableObjs` gerçek yatay örtüşme ve `+4 pt` üst sınır ister.
  - `src/engines/text/editSession.js` — `part.fontSize > 0 && !part.cell` için `144 pt`'ye kadar gerçek başlık boyutu korunur.
  - `tests/fix82FiveScreenshotsFixes.test.mjs` — 4 yeni doğrulama testi.
- **Verification & Results:**
  - Hedefli testler geçti, `OVER700: []`, `I18N_SYNC: true (684/684)`.
- **Next / Open Items:** Kullanıcıya boş tablo hücrelerinin otomatik tıklanabilir oluşturulması, Wingdings `✓` PUA eşlemesi ve çok satırlı metinlerde sarmalama genişliği için objektif öneriler sunulacak.
