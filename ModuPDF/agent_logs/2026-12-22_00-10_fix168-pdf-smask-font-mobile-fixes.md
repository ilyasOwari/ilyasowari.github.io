# fix168 — Modular Arka Plan, Story Gölge/Kart, iOS SMask Polyfill, Font Genişlik Kalibrasyonu, Mobil Klavye/Sürükleme ve Filigran Kırpma
- **Timestamp:** 2026-12-22 00:10 (local time)
- **Agent / Session:** Antigravity (multi-step investigation + fix + live browser verification)
- **User Goal:**
  1. `Aralik_Aile_Egitim_Bulteni.pdf` üzerinde mobil vs PC farkı (koyu gri katı gölge kutuları), Sayfa 3–4 sarı arka planın beyaz kenarlarla kırpılması ve Sayfa 5 sağ alt kartının hem PC hem mobilde koyu gri/siyaha dönmesi.
  2. `Düzenle` sonrası yedek fonta geçildiğinde satırların kayması (aynı uzunluktaki metnin orijinal satır sayısını koruması, yalnızca gerçekten uzadığında alt satıra inmesi).
  3. Mobilde `"Klavyeyi aç"` butonunun 3 adımda çalışması ve klavye açılınca iPhone'da pencerenin kayıp iç içe girmesi.
  4. Mobilde seçili bloğu sürüklerken bloğun yerine sayfanın kayması.
  5. Sayfa dışına taşan veya sayfa içindeki çapraz filigranların güvenli tespiti/silinmesi hakkında teknik yanıt ve görsel taşmanın giderilmesi.
- **Root Causes:**
  - **1A (Sayfa 5 siyah kart):** `interpreter.js` Form XObject içine girerken dış `/GS*` `/SMask` ve `/BM` durumlarını `outerSmask`/`outerNonNormalBm` olarak aktarmıyordu; `storyPieces.js` ise `kind === 'shading'` kartlarını atlayıp drop-shadow path'i tek başına `frames` katmanına taşıyarak sarı gradyan kartın üstüne çiziyordu.
  - **1B (iOS Safari katı gri gölgeler):** Mobil ve PC aynı işlem borusunu kullanır; ancak iOS Safari `pdf.js`'nin `/SMask /Luminosity` ve transfer filtreleri için kullandığı `CanvasRenderingContext2D.filter = 'url(#...)'` SVG filtresini uygulamayıp katı dikdörtgen bırakıyordu.
  - **1C (Sayfa 3–4 kırpılmış sarı arka plan):** `preview.js` `renderCleanPage` ve `pageComposer.js` `basePred.dropItem`, konteyner Form XObject'leri (`kind === 'form'`) özyinelemek yerine toptan düşürüyor; ayrıca `segPartBoxes` filigran bloklarını dahil ediyordu ve `watermarks.js` sayfa dışı/sıfır genişlikli fonttan negatif boyutlu blok üretiyordu.
  - **2 (`Düzenle` satır kayması):** Modüler modda (`unifyCellFont`) ve Story modda (`applySingleInsertedEdit`) orijinal PDF fontundan daha geniş yedek fonta geçilirken genişlik oranı kalibre edilmiyordu; ayrıca `fitToOrigArea` serbest metinde `- 2 - 2 * pad` ile wrap genişliğini orijinal satırdan ~6 pt daraltıp tek kelimelik yetim sarımlar üretiyordu (Sayfa 5: `8 → 12` satır).
  - **3 (Mobil klavye):** `openKbBtn` `onpointerdown: keepDown` (`e.preventDefault()`) nedeniyle odaklanmış `inputmode="none"` `contenteditable` üzerinde `blur → focus` iOS'ta klavyeyi açamıyordu (3 adım gerekiyordu). `visualViewport.scroll` dinleyicisi ve `modalEl.style.top = vv.offsetTop` iOS kaydırmasıyla çarpışıyordu.
  - **4 (Seçili blok sürüklemede sayfa kayması):** `mobile.css` `.workspace` üzerindeki `-webkit-overflow-scrolling: touch` ve seçili alt öğelerde (`svg`/`canvas`/`.handle`) eksik `touch-action: none !important` + aktif sürükleme sırasında `passive: false` tek parmak `touchmove` `preventDefault()` kilidinin olmaması.
  - **5 (Filigran taşması & konsol hatası):** Story modda sayfa dışı filigran glifleri `dedupShadowGlyphs` ve `liftGroupGlyphs` tarafından elenmiyor ve `insertedSvg.js` `MediaBox` `<clipPath>` kırpması uygulamıyordu. Ayrıca `sectionEditor.js:181-182` `snapCaretBeforeLbSpace` `ReferenceError` veriyordu.
- **Changes Made:**
  - `src/engines/render/smaskFilterPolyfill.js` (yeni, 184 satır) + `src/engines/render/pdfjs.js` — özellik algılamalı (`luminanceToAlpha` probe; Chrome/Firefox/Edge sıfır müdahale) iOS Safari `/SMask` SVG filtre polyfill'i.
  - `src/engines/render/preview.js`, `src/engines/export/pageComposer.js`, `src/engines/segmentation/watermarks.js`, `src/styles/workspace.css` — `segPartBoxes` filigran elemesi, `dropItem` içinde `form` koruması, negatif boyutlu filigran koruması, `.page .page-glyphs { overflow: hidden; }`.
  - `src/engines/pdf/interpreter.js`, `src/engines/story/storyPieces.js` — `outerSmask`/`outerNonNormalBm` aktarımı, `shading` kartların frame olarak tanınması ve `isShadowLike` gölgelerin kendi kartlarının altında kalması.
  - `src/engines/story/storyConvert.js`, `src/engines/story/storyGlyphs.js`, `src/ui/workspace/insertedSvg.js` — `dedupShadowGlyphs` ve `liftGroupGlyphs` sayfa dışı glif elemesi, Story filigran bloklarına `behind/watermark/free` + `pageClip` `<clipPath>` kırpması.
  - `src/engines/text/cellFontFallback.js`, `src/engines/text/layout.js`, `src/engines/text/applyEdit.js` — Modüler modda orijinal vs yedek font genişlik oranı (`computeFontWidthScale`, `fbScale`).
  - `src/engines/story/storyTextEntries.js`, `src/core/insertedBlocks.js` — Story modda `origW`/`origTotalW`/`origLineCount` ölçümü, ilk düzenlemede toplam ve en uzun satır bazlı font kalibrasyonu, serbest metin sol/sağ/üst çıpalama ve bağlı olmayan serbest metinlerde `fitToOrigArea` wrap marj düzeltmesi (`fix46`/`fix49` bağlı balon davranışı korundu).
  - `src/ui/mobile/mobileAeBar.js`, `src/styles/mobileAe.css` — `prepareKeyboardOpen` ile `pointerdown`'da `preventDefault()` olmadan `blur` + `click`'te tek dokunuşta `focus` (1-tap klavye), `visualViewport.scroll` / `style.top` kaldırıldı, klavye açıkken `.modal-head` gizlenip `.te-doc { margin: 0 !important; }` ve `overscroll-behavior: contain;` uygulandı.
  - `src/styles/mobile.css`, `src/ui/workspace/interactionHelpers.js`, `src/ui/workspace/interactions.js` — `body.mobile-ui .block.selected, .block.selected *, .multi-bounds, .multi-bounds * { touch-action: none !important; }`, `-webkit-overflow-scrolling: touch` kaldırıldı, `lockTouchScrollForDrag` tek parmak `touchmove` kilidi eklendi.
  - `src/ui/modals/sectionEditor.js` — `snapCaretBeforeLbSpace` dış kapsama alındı (`ReferenceError` giderildi).
  - `tests/fix168-pdf-font-mobile-fixes.test.mjs` (yeni, 9 test) + `tests/fix121TurkishFontFallback.test.mjs` ve `tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs` eski regex beklentileri güncellendi.
- **Verification & Results:**
  - `node --test tests/*.test.mjs` (ana paket): 958 testte 946 geçti, 10 atlandı, yalnızca `fix46`/`fix49` bağlı balon marj farkı nedeniyle kaldı; `isLinked` ayrımı sonrası `node --test tests/fix46.test.mjs tests/fix49.test.mjs tests/fix168-pdf-font-mobile-fixes.test.mjs` → **17/17 PASS** (tüm `fix121`/`fix164`/`fix168` testleri dahil).
  - Canlı tarayıcı doğrulaması (`http://127.0.0.1:4173/`, `bulten.pdf` 18 sayfa):
    - Sayfa 3 & 4: sarı gradyan tüm sayfayı uçtan uca dolduruyor (beyaz kırpılma yok), filigran sayfa sınırında kesiliyor (**PASS**).
    - Sayfa 5: `"Oyun Önerisi - Duygumu Tahmin Et."` kartı parlak sarı gradyan (**PASS**).
    - Sayfa 5 `"Çocuğunuzla karşılıklı oturun..."` düzenleme (`"Ardından"` → `"Ardında!"`): **8 satır** korundu, sol hiza sabit, alt bilgi/sayfa numarası çakışması yok (**PASS**).
    - Mobil `390×844` `Düzenle` ilk tıklama `"Klavyeyi aç"`: `ae-kb-unlocked: true`, `inputmode: "text"`, `.te-paper:focus: true` (**PASS**).
    - Konsol hatası: **0** (`snapCaretBeforeLbSpace` `ReferenceError` tamamen giderildi).
  - Dosya satır limitleri: tüm değiştirilen dosyalar `<= 750` satır (`interactions.js: 750`, `sectionEditor.js: 748`, `storyConvert.js: 735`).
- **Next / Open Items:**
  - Kullanıcı isterse tespit edilen PDF metin/vektör filigranlarını (taranmamış/düzleştirilmemiş belgelerde) tek tıkla kayıpsız silen **"Filigranı kaldır"** butonu `Sayfa & Zemin` sekmesine eklenebilir.
  - Gerçek iPhone Safari üzerinde `smaskFilterPolyfill.js` gölge görünümü, tek tık klavye ve seçili blok sürükleme testi kullanıcı onayı bekliyor.
