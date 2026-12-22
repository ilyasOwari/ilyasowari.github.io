# fix69: Sabit Üst Kırpma Çubuğu, Tek Tıkla Klasik Kırp, Daire/Elips Birleşimi ve Konuşma Balonu Şekli
- **Timestamp:** 2026-12-13 17:58 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Kırpma özelliğinin hem üst şeritten hem sağ tıktan alt menüsüz tek tıkla **Klasik Kırp** olarak başlaması ve "Böl" özelliğindeki gibi üstte sabit bir çubukla **Klasik Kırp / Serbest Kırp / Şekle Göre Kırp** arasında aynı blok üzerinde anında geçiş yapılabilmesi.
  2. `Elips` şeklinin kaldırılması; `Daire`nin başlangıçta 1:1 tam daire açılıp kenar tutamaçlarıyla elips/oval esneyebilmesi (köşe veya `Shift` ile 1:1 daire kalması).
  3. 8'li şekil düzenini korumak için `Elips` yerine **Konuşma Balonu** (`speech`) eklenmesi.
- **Changes Made:**
  - `src/engines/image/maskCrop.js` — `CROP_SHAPES` listesinden `'ellipse'` çıkarılıp `'speech'` eklendi (`8` şekil); `'circle'` (ve geriye dönük uyumluluk için `'ellipse'` takma adı) `rx = w/2, ry = h/2` ile esneyebilir yapıldı; `'speech'` konuşma balonu vektör yolu eklendi.
  - `src/ui/workspace/freeShapeCropTool.js`, `src/ui/modals/cropMenuPopover.js` — `SHAPE_KEYS` `speech: 'scSpeech'` olarak güncellendi; `circle` köşe/Shift sürüklemede 1:1 oran korur, kenar sürüklemede oval esner; şekil seçimi `shapeCropPreset` olarak saklanır.
  - `src/ui/workspace/cropToolbar.js` — Sabit üst Kırpma çubuğu (`Klasik Kırp | Serbest Kırp | Şekle Göre Kırp | ✕ Çık`) ve aktif blok hedefini koruyan `captureCropTarget` / `isCropTool` eklendi.
  - `src/main.js`, `src/ui/ribbon/ribbonDefs.js`, `src/ui/workspace/contextMenu.js`, `src/ui/workspace/interactions.js`, `src/app/appActions.js` — Şerit ve sağ tık `"Kırp"` alt menüleri kaldırılarak tek tıkla doğrudan Klasik Kırp + üst sabit çubuk akışına bağlandı; mod değişimlerinde aynı hedef blok korunur (`_cropTarget`); şeritte sağ tıkla çoklu yapışkan kırpma menüsü korundu.
  - `src/i18n/tr.js`, `src/i18n/en.js` — `scEllipse` yerine `scSpeech` (`Konuşma Balonu` / `Speech Bubble`) eklendi.
  - `tests/fix69CropToolbarAndSpeechShape.test.mjs` — Yeni doğrulama testleri eklendi.
- **Verification & Results:**
  - `node --test tests/fix69... tests/storyAndCropFixes... tests/step1Ux... tests/uxFixesBatch... tests/fix63... tests/fix68...` — `55/55` passed.
  - `OVER700: []`, `I18N_SYNC: true 497 497`.
- **Next / Open Items:** Kullanıcıdan gerçek kullanım geri bildirimi bekleniyor.
