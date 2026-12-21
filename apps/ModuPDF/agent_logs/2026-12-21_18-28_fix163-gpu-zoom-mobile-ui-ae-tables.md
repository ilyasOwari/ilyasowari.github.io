# fix163 — 60 FPS GPU Zoom, Mobil Arayüz & Gezinme/Düzenleme UX, Düzenle Tablo & Girintili Satır Düzeltmeleri

## (a) Zaman Damgası & Oturum Özeti
- **Tarih / Saat:** 2026-12-21 18:28
- **Kapsam:** `fix163` — 3 aşamalı evrensel performans, mobil ergonomi ve `Düzenle` (Area Editor) düzenleme paketi. Önceki `fix162` (çift şerit Story/ön plan render motoru) bağımsız olarak incelenip doğrulandı (`24/24` hedefli test geçti; silinen `dist/` klasörü yeniden üretilmedi).

## (b) Kullanıcının Hedefi & Çözülen Problemler
1. **Aşama 1 — PC & Mobil 60 FPS GPU Zoom ve Havada Kalan Yazıların Bitirilmesi:**
   - Hem masaüstü hem mobilde yakınlaştırma/uzaklaştırma (`Ctrl+Tekerlek`, şerit `+/-`, mobil pinch) sırasında sayfa ağırlaşıyor, kasıyor ve `pdf.js` yeniden çizene kadar metin/blok katmanları eski ölçekte havada kalıyordu.
2. **Aşama 2 — Mobil Üst/Alt Arayüz Yenilemesi & Yanlışlıkla Sürükleme Koruması:**
   - Üst çubukta kesik dosya adı yerine `[ ✋ Gezinme | ✏️ Düzenleme ]` hap anahtarı, üstte `Ara` düğmesi, sağda yeşil `Kaydet` düğmesi; alt dock'ta beyaz kartlı yatay kaydırmalı araç sırası ve pastel kartlı 5 kategori sekmesi.
   - Dokunmatikte ("Önce Seç, Sonra Sürükle") seçili olmayan bloğa dokunup sürükleyince bloğu yanlışlıkla kaydırmadan sayfayı akıcı gezme/zoom yapma + `Gezinme` modunda salt-okunur güvenli gezinme (çift dokunuşla `Düzenleme`'ye geçiş).
3. **Aşama 3 — `Düzenle` Penceresi 3 Evrensel Düzeltme:**
   - **Mobil en fazla 2 sütun:** Mobilde `Düzenle` içinde yan yana en fazla 2 hücre açılıp 3. ve sonraki hücrelerin aşağı satırlara akması.
   - **PC + Mobil tablo hücrelerinin daralması / iç içe girmesi:** Çok sütunlu tablolarda hücrelerin `minmax(0, ...)` / `32px` gibi okunmaz genişliklere çöküp üst üste binmesi veya `×` silme düğmesinin metni kapatmasının giderilmesi.
   - **Girintili (satır başı olan) metinlerde düzenleme sırasında satır sırası bozulması / iç içe girme:** İlk satırı girintili, ikinci satırı sola yaslı paragrafların yatay bant birleştirme yüzünden X koordinatına göre ters sıralanması ve düzenleme esnasında eski zorunlu satır kırılımlarının (`<span class="te-lb">`) metni birbirine bindirmesinin önlenmesi.

## (c) Tespit Edilen Kök Nedenler
1. **Zoom gecikmesi ve havada kalan yazılar:**
   - `workspace.setZoom` her zoom adımında doğrudan `pdf.js` tam sayfa yeniden rasterizasyonunu tetikliyor ve blok/SVG/canvas CSS pikselleri ancak asenkron `render()` bittiğinde güncelleniyordu.
   - `pageView.scale` kesintisiz küsurlu ölçek üretiyor, ufak zoom adımlarında bile raster önbelleği boşa düşüyordu.
   - Saf vektör/görsel adalarından oluşan temizlenmiş Story sayfalarında bile gereksiz tam arka plan repaint yapılıyordu.
2. **Mobilde yanlışlıkla sürükleme:**
   - `interactions.js` üzerinde dokunmatik `pointerdown` anında seçili olmayan blok hemen seçilip sürükleme moduna geçiyordu (`touch-action: none` nedeniyle tarayıcı pan/zoom engelleniyordu).
3. **`Düzenle` tablo ve girintili satır hataları:**
   - `areaEditor.js` `gridTemplateForCols` `minmax(0, ...)` kullanıyor ve `modals.css` `.te-cells` yatay kaydırma yerine kutuyu sıkıştırarak hücreleri daraltıyordu.
   - `areaEditorObjects.js` `sortSectionsByRowBand` / `sortBandSlice` içinde yalnızca Y yakınlığına bakıldığı için, dikeyde yakın ama yatay X aralığı çakışan girintili 1. satır + sola yaslı 2. satır aynı yatay banta düşüp X'e göre ters sıralanıyordu.
   - `sectionEditor.js` / `lineBreaks.js` içinde paragraf düzenlenirken orijinal girintili satırın önceden hesaplanmış `<span class="te-lb">` kırılımları silinmediğinden metin düzenlenirken satırlar iç içe giriyordu.

## (d) Değiştirilen Dosyalar & Yapılan Değişiklikler
### Aşama 1 — GPU Zoom Motoru
- `src/ui/workspace/pageViewHelpers.js`: `rescalePageVisuals(view, oldZ)` (zoom anında `<1ms` içinde `.block`, `.ins-part`, canvas ve SVG katmanlarını senkron yeniden ölçekler — havada kalan yazı biter) ve `canSkipZoomRepaint(view)` (temizlenmiş Story sayfalarında gereksiz arka plan repaint atlaması) eklendi.
- `src/ui/workspace/pageView.js`: `rescaleVisuals(oldZ)` ve `_canSkipZoomRepaint()` bağlandı; `get scale()` `0.25` kademelerine kuantalize edildi (`min 0.5`); `this.rendered` nesnesine `z` takibi eklendi.
- `src/ui/workspace/workspace.js`: `zoomPreview(targetZ, anchor)` ve `commitGpuZoom()` (`pagesEl` üzerinde `transform: scale()` ile 60 FPS GPU önizleme + `150 ms` duraksama sonrası tek net commit) eklendi; `setZoom` senkron `rescaleVisuals` ve kademe/Story atlaması ile güncellendi.
- `src/main.js`: `Ctrl+Wheel` ve `zoomIn` / `zoomOut` komutları `this.workspace.zoomPreview(...)` üzerinden yönlendirildi.

### Aşama 2 — Mobil Arayüz & Gezinme/Düzenleme UX
- `src/i18n/tr.js`, `src/i18n/en.js`: `mBrowseMode`, `mEditMode`, `mBrowseTip`, `mEditTip` anahtarları birebir senkron eklendi.
- `src/ui/mobile/mobileShell.js`: `setBrowseMode(on)` eklendi; üst çubukta kesik başlık yerine ortalanmış `[ ✋ Gezinme | ✏️ Düzenleme ]` segmented pill (`m-mode-pill`), `Ara` (`find`) düğmesi ve yeşil `Kaydet` (`m-top-save`) konumlandırıldı; `body.m-browse-mode` senkronlandı.
- `src/styles/mobile.css`: Üst bar kart butonları (`m-top-box`), yeşil gradient `m-top-save`, pastel `m-mode-pill` / `m-mode-seg`, beyaz kartlı yatay kaydırmalı `.m-tools` / `.m-tool`, pastel tinted `.m-tabs` / `.m-tab` (aktif sekme canlı gradient) ve dokunmatik pan kuralları (`body.mobile-ui .page/.block { touch-action: pan-x pan-y; }`, `.block.selected { touch-action: none; }`) tanımlandı.
- `src/ui/workspace/interactionHelpers.js`, `src/ui/workspace/interactions.js`: `handleTouchTapToSelect`, `interceptMobileTouchSelect` ve `handleBrowseDblClick` eklendi — dokunmatikte seçili olmayan blok `<10px` sabit dokunuşla seçilir, hareket ederse sayfa kayar/zoom yapar; `Gezinme` modunda bloklar dokunuşa kilitli kalır, çift dokunuş/çift tık `Düzenleme` moduna geçip bloğu seçer.

### Aşama 3 — `Düzenle` Tablo, Mobil 2 Sütun ve Girintili Satır Düzeltmeleri
- `src/ui/modals/areaEditorObjects.js`: `xSpanOf` / `sharesHorizontalSpan` yatay örtüşme koruması `sortBandSlice` ve `sortSectionsByRowBand` içindeki her iki bant döngüsüne eklendi; dikey istifli satırların yatay banta birleşip X'e göre ters sıralanması engellendi.
- `src/ui/modals/areaEditor.js`: `gridTemplateForCols` alt sınırı `minmax(68px, ...)` yapıldı; `sideBySideRow` için gerçek yatay ayrım (`left >= prev.right + 6`) zorunlu kılındı; tablo hücrelerine `minWidth >= 68px` uygulandı.
- `src/ui/modals/ae/aeTableGrid.js`: `syncCellWidths` tablo hücre alt genişlik tabanı `68px` (en fazla `120px`/`170px`) olarak güncellendi.
- `src/ui/modals/lineBreaks.js`, `src/ui/modals/sectionEditor.js`: `clearEditedIndentBreaks(rawBreaks, items, baseParas)` eklendi; aktif olarak düzenlenen girintili paragrafta bayat `<span class="te-lb">` zorunlu satır kırılımları temizlenir, dokunulmayan paragraflar aynen korunur (no-op `Uygula` bozulmaz).
- `src/styles/modals.css`: `.te-cells` / `.te-cells.te-grid-span` için `min-width: 100%; width: max-content;` + `.te-cell { min-width: 68px; overflow: hidden; }` + ferah `.te-paper` padding ve `overflow-wrap: anywhere` + hover/focus görünür `.te-cell-del` eklendi.
- `src/styles/mobileAe.css`: `body.mobile-ui .modal.ae .te-row.te-cells` ve `.te-grid-span` kuralları `grid-template-columns: repeat(2, minmax(0, 1fr)) !important;` ile mobilde en fazla 2 sütun yan yana, fazlası aşağı akacak biçimde sabitlendi.

### Regresyon Testi
- `tests/fix163ZoomMobileUiAndAeTable.test.mjs`: 3 aşamanın tamamını, `<= 750` satır kuralını ve TR/EN i18n birebir eşliğini doğrulayan yeni test dosyası eklendi.

## (e) Çalıştırılan Komutlar & Test Sonuçları
- `node --test tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix148MobileErgonomicUi.test.mjs` → **15 geçti, 0 hata**
- `node --test tests/*.test.mjs` (tam paket) → **939 test: 929 geçti, 0 hata, 10 skip** (eksik yerel PDF fixture'ları), süre `156.5s`.
- Satır sayısı denetimi: Değiştirilen tüm kaynak dosyalar `<= 750` satır (`pageView.js`: 748, `interactions.js`: 749, `sectionEditor.js`: 745, `main.js`: 749).
- i18n denetimi: `tr.js` ve `en.js` anahtarları 1:1 eşit.

## (f) Bilinen Kalan Konular / Sonraki Adım
- Yayına çıkmadan önce dağıtım paketi oluşturmak için agresif obfuscation yerine güvenli bundling + minification (veya `obfuscate: false`) + Cloudflare Pages/R2 25 MB altı parçalama önerilir.
- Kullanıcıdan gerçek mobil cihazda ve çok sütunlu tablo + girintili paragraf içeren PDF'lerde canlı görsel doğrulama alınması önerilir.
