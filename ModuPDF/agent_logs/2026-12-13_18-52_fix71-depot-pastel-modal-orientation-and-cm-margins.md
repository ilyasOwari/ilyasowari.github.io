# fix71: DEPO Otomatik Yerleştirme Pastel Kartlı Yeniden Tasarım, Dikey/Yatay Sayfa Yapısı ve cm Kenar Boşlukları
- **Timestamp:** 2026-12-13 18:52 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. DEPO "Blokları Boş Sayfalara Otomatik Yerleştir" penceresini ana şerit (Daylight Frosted Glass + pastel kartlar) tasarım diline uygun, şık ve kaydırmasız kompakt görünüme kavuşturmak.
  2. **Sayfa Yapısı** (`Dikey` / `Yatay`) özelliği eklemek.
  3. **Kenar Boşlukları** (`Dar (1 cm)`, `Normal (2 cm)` varsayılan, `Elle` ile ayrı `Üst / Alt / Sol / Sağ` cm girişi — varsayılan `2.0 cm`) özelliği eklemek.
- **Changes Made:**
  - `src/core/depotPacker.js` — `PT_PER_CM`, `DEPOT_MARGIN_PRESETS` ve `resolveDepotPageGeom()` eklendi; `orientation` (`portrait`/`landscape`) ile asimetrik `marginLeft/Right/Top/Bottom` (cm → pt) hesaplaması ve sütun ayırıcı çizgisinin gerçek sol/sağ kenar boşluklarına göre ortalanması eklendi.
  - `src/app/depotCommands.js` — `autoPackDepot` yeni sayfaları `plan.pageW × plan.pageH` (Dikey veya Yatay) boyutlarıyla oluşturur ve başlığı gerçek `marginLeft`/`marginRight` aralığına ortalar.
  - `src/ui/modals/depotPackModal.js`, `src/styles/depot.css` — Üst gökkuşağı vurgu çizgisi, alt başlıklı header, 4 pastel kart (**Lavanta:** Sayfa Yapısı & Kenar Boşlukları + açılır `Elle` 4-yön cm kutusu; **Gül:** Sayfa İşlemleri & Ekleme Konumu + tek tık geçişli `Mevcut sayfaları sil` butonu; **Nane:** Sütun & Blok Düzeni; **Kehribar:** Sayfa Üst Düzeni, Başlık & Otomatik Soru Numarası) ve alt bilgi rozeti (`9 blok → 4 sayfa (2 sütun, %100, Dikey)`) ile tek ekrana sığan yeni tasarım uygulandı.
  - `src/i18n/tr.js`, `src/i18n/en.js` — Yeni anahtarlar 1:1 senkronize eklendi (`514/514`).
  - `fix71b` (`depotPackModal.js`, `depot.css`, `depotPanel.js`, `main.js`): Gereksiz `Başlangıç: 1` alanı kaldırıldı; DEPO'dan sürükle-bırak sırasında Chromium'un kart içi önizleme `<img>`'ini ikinci bir PNG dosyası olarak `main.js` `ws drop` dinleyicisine düşürmesi 3 katmanlı olarak engellendi (`clearData()`, `pointer-events: none`, capture + `stopImmediatePropagation()`, `main.js` DEPO MIME koruması).
  - `tests/fix71DepotPastelModalOrientationMargins.test.mjs`, `tests/fix68GlyphBakeMoveAndDepotUx.test.mjs` — Yön, cm kenar boşluğu, asimetrik ayırıcı, pastel modal ve çift görsel düşürme koruması doğrulama testleri eklendi.
- **Verification & Results:**
  - `node --test tests/fix71... tests/fix68... tests/fix67... tests/fix66... tests/fix69...` — `17/17` passed.
  - `OVER700: []`, `I18N_SYNC: true 515 515`.
- **Next / Open Items:** Kullanıcıdan yeni pencere tasarımı ve Dikey/Yatay + cm kenar boşluğu deneyimi geri bildirimi bekleniyor.
