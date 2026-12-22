# fix169 — Tam Sayfa Koordinatlı Mobil Zoom & Güvenli Evrensel "Filigranı kaldır"
- **Timestamp:** 2026-12-22 00:41 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Belgeden/kelimeden bağımsız %100 evrensel kurallar kullanıldığının doğrulanması (dosyaya özel hack olmadığının netleştirilmesi).
  2. Mobilde parmakla sol tarafa zoom yapıldığında sayfanın hep sağ tarafa fırlaması hatasının çözülmesi.
  3. `%95+` doğrulukla ve hiçbir gerçek metin/grafik silmeden, `Ctrl+Z` ile geri alınabilen **"Bu sayfadan kaldır / Tüm sayfalardan kaldır"** özellikli `"Filigranı kaldır"` butonunun eklenmesi.
- **Root Causes:**
  - **Zoom'un sağa fırlaması:** `workspace.js` `setZoom` içinde `fx = (scrollLeft + ax) / scrollWidth` orantısı, ölçeklenmeyen `#workspace`/`.pages` kenar boşlukları ile ölçeklenen PDF genişliğini birbirine karıştırıyordu; `pinchZoom.js` ise `transformOrigin` hesabında `pagesEl.getBoundingClientRect()` yerine `scrollLeft + (m0.x - wr.left)` kullanıyordu.
  - **Filigran kaldırmada güvenlik riski (Sayfa 1 denetimi):** Eski `wmItemSet` grafikleri Sayfa 1'deki opak turkuaz şerit çizgilerini (`srgb: [120, 255, 250], ca: 1`) de içeriyordu. Bu nedenle yeni `"Filigranı kaldır"` özelliği `wmItemSet` grafiklerine **hiç dokunmayacak** şekilde sıfırdan saf metin/geometri/saydamlık dedektörü olarak yazıldı (`safeWatermarks.js`).
  - **Story Mod artık filigran rakamları (`5`, `4`, `77`):** `storyGlyphs.js` `liftGroupGlyphs` sırasında başka metin kutularının içine düşen çapraz filigran rakamları o metinlerin `ins.orig.runs` SVG'lerine sızıyordu.
  - **Toast yer tutucusu:** `t('wmRemovedAll', { n })` yerine bu depodaki `.replace('{n}', ...)` kalıbı gerekiyordu.
- **Changes Made:**
  - `src/ui/workspace/workspace.js` — `zoomPreview` ve `setZoom` artık PDF sayfası koordinatlarına (`ptX`, `ptY`, `toX`, `toY`) birebir çıpalanır (sol kenara zoom yapınca sol kenar yerinde kalır).
  - `src/ui/workspace/pinchZoom.js` — `transformOrigin` `pagesEl.getBoundingClientRect()` bazlı yapıldı; canlı `translate(dx, dy) scale(ratio)` ve 2-parmak pan/anchor aktarımı eklendi.
  - `src/engines/segmentation/safeWatermarks.js` (yeni) — 100% evrensel yüksek kesinlikli metin filigranı dedektörü (Gate 1: `ca < 0.60` veya soluk nötr gri; Gate 2A: `12°–78°` çapraz + sayfa yayılımı/taşma/tekrar/gövde örtüşmesi; Gate 2B: sayfalar arası aynı filigran imzası). Opak renkli metinlere, grafiklere, başlıklara ve dikey tablo etiketlerine asla dokunmaz.
  - `src/core/history.js`, `src/core/autosave.js`, `src/core/pageOps.js`, `src/engines/render/preview.js`, `src/ui/workspace/rasterCache.js`, `src/ui/workspace/glyphLayer.js`, `src/ui/workspace/pageViewHelpers.js`, `src/ui/workspace/pdfPageView.js`, `src/engines/export/exporter.js`, `src/engines/export/pageComposer.js`, `src/engines/export/partBuilder.js`, `src/engines/export/inserted.js` — `page.hideWatermark` durumunun tam geri alma, autosave, ekran render ve PDF export akışına bağlanması.
  - `src/engines/story/storyConvert.js`, `src/engines/story/storyGlyphs.js` — Story metin gruplamasında `_safeWatermark` işaretlemesi ve `liftGroupGlyphs` içinde filigran gliflerinin diğer metin kutularına sızmasının engellenmesi (`buildWmOriginTest`).
  - `src/app/watermarkCommands.js` (yeni), `src/main.js` (750 satır, `import` satırları `moduleBundler.js` uyumlu ayrı satırlarda), `src/ui/ribbon/ribbonDefs.js`, `src/ui/mobile/mobileDefs.js`, `src/i18n/tr.js`, `src/i18n/en.js` — **`Filigranı kaldır`** (`Bu sayfadan kaldır` / `Tüm sayfalardan kaldır` / geri getir, `Ctrl+Z` destekli, TR/EN 1:1).
  - `tests/fix169-pinch-zoom-and-safe-watermark.test.mjs` (yeni, 5 test) + `tests/fix152Phase4MagnetAndAutoPad.test.mjs` regex uyarlaması.
- **Verification & Results:**
  - `node --test tests/*.test.mjs`: 963 testte 950 geçti, 10 atlandı, 3 küçük hata (`main.js` çift import + `fix152.4` regex) düzeltildi.
  - `node --test tests/fix152Phase4MagnetAndAutoPad.test.mjs tests/fix162DualLaneAndObfuscatedDist.test.mjs tests/phase5Saas.test.mjs tests/fix169-pinch-zoom-and-safe-watermark.test.mjs` → **17/17 PASS** (`bulten.pdf` 18/18 sayfada tam **205/205** filigran glifi bulundu, gövde/banner eşleşmesi **0**).
  - Canlı tarayıcı doğrulaması (`http://127.0.0.1:4173/`, `bulten.pdf` 18 sayfa):
    - Modüler Sayfa 3 `"Bu sayfadan kaldır"` → filigran %100 silindi, sarı gradyan/metin/foto/alt bilgi sağlam; `Ctrl+Z` ile geri geldi.
    - `"Tüm sayfalardan kaldır"` → toast **`"18 sayfadan filigran kaldırıldı (Ctrl+Z ile geri alınabilir)."`**, **Sayfa 1** ve **Sayfa 5**'te (Story Mod) **tek bir artık rakam yok**, turkuaz/sarı/mor kartlar, MEB logosu, fotoğraflar ve tüm metinler %100 sağlam.
    - Konsol hatası: **0**.
  - Dosya satır limitleri: `src/main.js` = `750`, `src/ui/workspace/pdfPageView.js` = `748`, `src/engines/story/storyConvert.js` = `746`.
- **Next / Open Items:**
  - Gerçek iPhone Safari'de iki parmak sol-kenar pinch-zoom testi kullanıcı geri bildirimi bekliyor (`webview_browser` pinch jestini desteklemiyor; matematik `fix169` birim testiyle doğrulandı).
