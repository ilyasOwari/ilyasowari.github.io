# fix149 — Paket 1: 9 Evrensel Düzenle, Font, Renk ve Görsel Modu Düzeltmesi

- **Timestamp:** 2026-12-20 16:23 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** `20.12.2026.txt` ve 11 sorun ekran görüntüsündeki 9 net, sıfır-riskli evrensel hatayı (Paket 1) kural şişirmeden ve belgeye özel hiçbir istisna eklemeden çözmek.
- **Root Causes Identified:**
  1. `5.2 Worksheets.pdf` boş görsel + Düzenle görsellerinin yavaş yüklenmesi: `atoms.js` büyük görselleri `bgItems`'e ayırdığı için `areaObjects.js` `splitPart` boş `G` dönüyor, `partBuilder.js` de `bgItemSet` görsellerini düşürüyordu; ayrıca `areaEditorObjects.js` satır 655'teki Frame-0 ön-boyama `T.app.view.pageView` (olmayan metot) yüzünden ölü koddu ve her tekil `photo` nesnesi `renderPartPreview` ile sıfırdan PDF+`pdf.js` turuna giriyordu.
  2. `Tek hücre yap` yüzen çubuğu: `aeAdjacentMerge.js` çubuğu hep `selList[0]` konumuna sabitlediği için kaydırınca pencere dışına/yukarıya yapışıyordu ve yatay seçimde sınır yoktu.
  3. Sarı tabloda yeni satırın Düzenle'de beyaz kalması: `aeTableStruct.js` `insertRowAt` / `insertColumnAt` yeni hücrelere şablon hücrenin `_rawBoxBgHex` rengini aktarmıyordu.
  4. `Sub-themes` satır sonunda yazınca alt satıra düşme: `contenteditable` satır sonuna tıklandığında imleci `<span class="te-lb"> </span>` içindeki boşluğun sonuna (CSS `::after` satır kırıcısından hemen önceye) koyuyordu; yazılan harf kırıcının ötesinde kalıp alt satıra itiliyordu.
  5. `6th Grade Theme 2` S15 üst kutu dar / alt kutu tam genişlik: `aeOcr.js` `lineCnt <= 3` kuralı aynı tek-sütunlu modaldaki kutulara farklı genişlik veriyordu.
  6. `Eğitimde Büyük Yanılgı` Türkçe `ğ/ş/İ` ve italik metnin kalın görünmesi: `fonts.js` içinde `stemV >= 185 || inkDensity >= 0.50` yedeği, PDF `FontDescriptor /FontWeight 400` olarak açıkça normal belirtilen alt-küme fontları (`F51`, `F52`, `F53`) yanlışlıkla `weight = 700` yapıyordu.
  7. `MEB S1` `"Selam"` yazınca sadece `"S"` kalın: `cellFontFallback.js` `c.st.b` / `c.st.i` taşıyan tüm karakterleri atladığı için doğal olarak kalın alt-küme fontlarda (`Aptos-Black` gibi, `'S'` eksik) eksik harf Carlito-Bold'a düşerken diğer harfler orijinal fontta kalıyordu.
  8. `Kerem's Blog` renk kayması + `"My name is"` satır başı kaybı: `vecRules.js` uzayan vektör kutuları `item.fillOp` (`0.5 1 0 0 k` CMYK) yerine kaba RGB dönüşümüyle (`rg`) çiziyordu; `textModel.js` de kısa biten hitap satırından sonra gelen girintili satırı `!prevEnded` nedeniyle önceki paragrafa birleştiriyordu.
  9. Otomatik `safePatch` / düz tarama sayfalarında "Görsel Modu" ikonu: `pageModeCommands.js` yalnız `getEffectivePageMode === 'safePatch'` kontrol edip `isFlatScanPage` durumunu saymıyordu; `pageModes.js` arka plan sınıflandırması sonrası `ribbon.update()` çağırmıyordu.
  10. Ek ön-mevcut hata: `diagramIslands.js` satır 486'da tanımsız `vOv` çağrısı 3 gerçek-PDF testini düşürüyordu.

- **Changes Made:**
  - `src/core/areaObjects.js` — `splitPart`, `fromObjPart`, `objToPart` içinde `bgItems` görselleri için `opaqueCut: true` korunması (`749` satır).
  - `src/engines/export/partBuilder.js` — `opaqueCut && !part.keep.length` durumunda `keepItems` boş küme yapılmadan `bgItems` görseli kırpılarak çizilir.
  - `src/ui/modals/areaEditorObjects.js` — `partOf` içine `opaqueCut` eklendi; Frame-0 `workspace.view(page.id)` düzeltildi; düzenlenmemiş tekil `photo` parçaları hazır sayfa rasterından `<1 ms` kırpılır.
  - `src/ui/modals/ae/aeTableStruct.js` — `insertRowAt` ve `insertColumnAt` yeni hücrelere şablon hücrenin `_rawBoxBgHex` / `boxFillHex` rengini `applyBoxBgWithContrast` ile aktarır.
  - `src/ui/modals/ae/aeAdjacentMerge.js`, `src/ui/modals/ae/aeToolbar.js`, `src/styles/workspace.css`, `src/i18n/tr.js`, `src/i18n/en.js` — `Tek hücre yap` çubuğu Düzenle alt çubuğuna (`.modal-foot`, `.is-docked`) sabitlendi; `exceedsHorizontalMergeLimit` ile dikey sınırsız, yatay en fazla mevcut + 1 hücre sınırı ve `mergeCellHorizLimit` i18n anahtarı eklendi (`866/866`).
  - `src/ui/modals/sectionEditor.js` — `snapCaretBeforeLbSpace` ile `.te-lb` satır-sonu boşluğu sonundaki imleç boşluğun önüne hizalanır (yazı üst satırda kalır).
  - `src/ui/modals/areaEditor.js` — tek sütunlu yığılı kutularda herhangi bir kutu tam genişlikse kardeş kutulardan `te-compact-box` kaldırılarak tek hiza sağlanır.
  - `src/engines/pdf/fonts.js` — açık `FontDescriptor /FontWeight >= 100` (örn. `400`) değeri `stemV`/`inkDensity` tahmininden önce değerlendirilir (`MinniePlay-Normal` gibi `fontWeight=0, stemV=219` korunur).
  - `src/engines/text/cellFontFallback.js` — `isNativeFace` ile yalnızca açık kullanıcı stil farkı atlanır; doğal kalın/italik alt-küme fontlar eksik harf girildiğinde tek fontta birleşir (`fix157.1` ile tam uyumlu).
  - `src/engines/pdf/interpreter.js`, `src/engines/export/vecRules.js` — `strokeOp` saklandı; `vecRules` uzayan kutu/çizgilerde orijinal `k`/`g`/`rg` ve `K`/`G`/`RG` operatörlerini korur.
  - `src/engines/text/textModel.js` — sağ kenardan kısa biten satırın ardından gelen girintili ve büyük harfle başlayan satır yeni paragraf başlatır.
  - `src/app/pageModeCommands.js`, `src/engines/story/pageModes.js` — `pageModeState` ve `toggleImageMode` `isFlatScanPage` ile senkronize edildi, `syncPaintSelToolbar` ve `ribbon.update()` bağlandı.
  - `src/engines/segmentation/diagramIslands.js` — eksik `vOv` yardımcısı eklendi.
  - `tests/fix149.test.mjs` — 5 yeni birim testi eklendi.

- **Verification & Results:**
  - `node --test tests/fix149.test.mjs` — `5/5` geçti.
  - Tam paket (`node --test tests/*.test.mjs`) ilk çalıştırmada `879/890` geçti (`7` skip, `4` hata: `fix157.1` + `diagramIslands` `vOv` kaynaklı 3 test).
  - İki kök neden düzeltildikten sonra hedef doğrulama (`tests/fix149.test.mjs`, `tests/fix157Phase3MergeAndEditor.test.mjs`, `tests/fix52UniversalOwnership.test.mjs`, `tests/fix84FourRealPdfBugsAndLeftTableLabel.test.mjs`, `tests/storyAndCropFixes.test.mjs`) — **tüm 37/37 + 25/25 test `0` hatayla geçti.**
  - Gerçek PDF kontrolleri: `Eğitimde Büyük Yanılgı` P2 (`st: []`, italik yalnızca `{"i":1}`), `Revision` P4 (`Dear blog friends,` ve `My name is...` ayrı girintili paragraflar, mor başlık `0.5 1 0 0 k`).
  - Guardrails: `I18N_SYNC: true (866/866)`, `OVER750: []`.

- **Next / Open Items:** Kullanıcı onayıyla **Paket 2** (Modüler'de çift sahiplik `diag` ↔ `box` + `School_Rules` çift arka plan temizliği, `Revision` S4 fotoğraf ızgarası, Mıknatıs modu sadeleştirmesi).
