# fix164 — Mobil Zoom Kilidi, Emoji/Simge Klavye Engelleyici ve Sabit Üst İptal/Uygula + Tek Tık Klavye Akışı

## (a) Zaman Damgası & Oturum Özeti
- **Tarih / Saat:** 2026-12-21 18:43
- **Kapsam:** `fix164` — Mobilde 4 hedefli ergonomi ve tarayıcı uyumluluk düzeltmesi (sıfır çekirdek regresyon riski).

## (b) Kullanıcının Hedefi & Çözülen Problemler
1. **Mobilde zoom yaparken üst ve alt barların da büyümesi:** 2 parmak yakınlaştırmada yalnızca PDF sayfaları yakınlaşmalı; en üst ve en alt araç çubukları her zaman 1× ölçekte sabit kalmalı.
2. **Emoji / simge eklerken mobil klavyenin otomatik açılması:** Uygulama içi Emoji veya Sembol sekmesinden karakter eklerken sanal klavye ekranı kaplamamalı.
3. **Mobil `Düzenle`'de `İptal` / `Uygula` sabit üst konumu + iOS klavye kayma düzeltmesi:** `İptal` (sol üst) ve yeşil `✓ Uygula` (sağ üst) klavye açık/kapalı fark etmeksizin her zaman üst başlıkta sabit kalmalı ve iOS Safari'de klavye açılınca `visualViewport.offsetTop` ile ekran dışına taşmamalı.
4. **Tek tıkla `[ ⌨️ Klavyeyi aç ]` / `⌨️↓` klavye kontrolü:** Metne dokununca klavye otomatik fırlamadan imleç yerleştirilebilmeli / seçim yapılabilmeli; kullanıcı yazmak istediğinde alttaki ince satırdaki `Klavyeyi aç` düğmesine tek dokunuşla imlecin bulunduğu yerde klavyeyi açabilmeli, işi bitince `⌨️↓` veya sistem klavye kapatma tuşuyla tekrar kilitli moda dönebilmeli.

## (c) Tespit Edilen Kök Nedenler
1. `index.html` viewport etiketinde `maximum-scale=1.0, user-scalable=no` bulunmadığından ve `pinchZoom.js` iOS `gesture*` + 2 parmak `touchstart/touchmove` tarayıcı zoom olaylarını engellemediğinden tarayıcı tüm sayfayı (üst/alt bar dahil) büyütüyordu.
2. `aeToolbar.js` `insertSymOrEmoji`, `ed.focusEnd()` ve `ed.insertPasted()` (`replaceSelectionWith`) üzerinden `ed.paper.focus()` çağırıyor; `inputmode="none"` olmadığı için mobil OS klavyeyi zorla açıyordu.
3. `mobileAeBar.js` / `mobileAe.css`, `İptal / Uygula` düğmelerini yalnızca `.ae-kb-open` sırasında üstte gösteriyor ve iOS Safari'nin klavye açıldığında oluşturduğu `visualViewport.offsetTop` kaymasını izlemiyordu.

## (d) Değiştirilen Dosyalar & Yapılan Değişiklikler
- `index.html`: `<meta name="viewport">` etiketine `maximum-scale=1.0, user-scalable=no` eklendi.
- `src/ui/workspace/pinchZoom.js`: Mobil modda (`isMob()`) belge düzeyinde `gesturestart/change/end` ve 2+ parmak `touchstart/touchmove` tarayıcı sayfa zoom'u engellendi (`cleanup` ile temizlenir); böylece yalnızca `#workspace` içindeki PDF sayfaları GPU ile yakınlaşır.
- `src/styles/mobile.css`: `.m-topbar, .m-dock, .m-tools, .m-tabs` üzerine `touch-action: manipulation` eklendi.
- `src/ui/modals/ae/aeToolbar.js`: `insertSymOrEmoji` içinde mobil klavye kapalıyken (`!ae-kb-open && !ae-kb-unlocked`) odaklanmadan önce `ed.paper.setAttribute('inputmode', 'none')` korunarak emoji/simge eklemede klavyenin açılması engellendi.
- `src/i18n/tr.js`, `src/i18n/en.js`: `mAeOpenKb` (`Klavyeyi aç` / `Open keyboard`) ve `mAeCloseKb` (`Klavyeyi kapat` / `Hide keyboard`) anahtarları birebir senkron eklendi.
- `src/ui/mobile/mobileAeBar.js`:
  - Manuel klavye denetleyicisi eklendi: `.te-paper` kutuları varsayılan `inputmode="none"` ile açılır; tek tık `openKbBtn` (`m-ae-open-kb`) aktif/son kutuyu `inputmode="text"` yapıp mevcut `Selection` aralığını koruyarak (iOS Safari `blur -> focus` uyumlu) klavyeyi tam imleç konumunda açar.
  - Sıra 1 soluna `kbCloseBtn` (`m-ae-close-kb`, `⌨️↓`) eklendi; klavye kapatıldığında veya OS klavyesi indirildiğinde otomatik tekrar `inputmode="none"` moduna döner.
  - `syncKb` hem `visualViewport.resize` hem `visualViewport.scroll` olaylarını dinler ve `modalEl.style.top = vv.offsetTop` ile iOS Safari başlık kaymasını engeller.
- `src/styles/mobileAe.css`:
  - Mobil metin `Düzenle` (`.m-ae-mobile`) içinde `.m-ae-kb-btn` (sol üst `İptal`, sağ üst yeşil `✓ Uygula`) her zaman görünür, `.modal-foot` her zaman gizli yapıldı.
  - `.modal.ae.ae-kb-open` `position: fixed; left: 0; right: 0; top: 0;` ile sabitlendi.
  - `.m-ae-kb-bar`, `.m-ae-open-kb` ve `.m-ae-close-kb` stilleri eklendi; `.m-ae-dock` ve `.modal-head` için `touch-action: manipulation` tanımlandı.
- `tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs`: Tüm `fix164` davranışlarını, TR/EN anahtar eşliğini ve `<= 750` satır kuralını doğrulayan 3 regresyon testi eklendi.

## (e) Çalıştırılan Komutlar & Test Sonuçları
- `node --test tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix148MobileErgonomicUi.test.mjs` → **18 geçti, 0 hata**
- `node --test tests/*.test.mjs` (tam paket) → **942 test: 932 geçti, 0 hata, 10 skip** (eksik yerel PDF fixture'ları), süre `157.9s`.
- Satır sayısı denetimi: Değiştirilen tüm JS dosyaları `<= 750` satır (`pinchZoom.js`: 140, `mobileAeBar.js`: 546, `aeToolbar.js`: 698).
- i18n denetimi: `tr.js` ve `en.js` 1:1 eşit.

## (f) Bilinen Kalan Konular / Sonraki Adım
- Gerçek iPhone Safari ve Android Chrome cihazlarda 2 parmak zoom (üst/alt bar sabitliği), emoji/simge ekleme ve `[ Klavyeyi aç ]` tek dokunuş akışı canlı doğrulama için hazırdır.
