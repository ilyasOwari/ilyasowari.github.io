# fix165 — Mobilde Bağlı Balon+Metin (`_link`) Seçiminde Düzenle + Çöz Sırası

## (a) Zaman Damgası & Oturum Özeti
- **Tarih / Saat:** 2026-12-21 18:53
- **Kapsam:** `fix165` — Mobil alt bağlamsal çubukta (`MobileShell`) `_link` ile bağlı balon+metin çiftlerinin çoklu seçim (`Blokları birleştir`) yerine tek öge (`Düzenle · Çöz · Gelişmiş · Depola · Sil`) olarak tanınması.

## (b) Kullanıcının Hedefi & Çözülen Problem
- Mobilde konuşma balonu/kutuyla `_link` ile bağlı bir metne dokunulduğunda alt çubukta `Düzenle` yerine yalnızca `Blokları birleştir` çıkıyordu; kullanıcı bağlı metni doğrudan düzenleyemiyor veya tek dokunuşla çözemiyordu.

## (c) Tespit Edilen Kök Neden
- `_link` bağlantılı bir çift tıklandığında `expandLinked()` her iki bloğu birden seçer (`selIds.length === 2`).
- Masaüstü [floatingToolbar.js](../src/ui/workspace/floatingToolbar.js) `isLinkSelection(page, bs)` kontrolüyle bu çifti tek blok sayarken, mobil [mobileShell.js](../src/ui/mobile/mobileShell.js) yalnızca `selIds.length === 1` / `>= 2` kontrolü yaptığı için `multi` (`Blokları birleştir`) moduna düşüyordu.

## (d) Değiştirilen Dosyalar & Yapılan Değişiklikler
- `src/ui/mobile/mobileShell.js`:
  - `isLinkSelection` (`src/model/blockLinks.js`) içe aktarıldı.
  - `sync()` içinde `isLink = isLinkSelection(selPage, selBlocks)` hesaplanıp `selIds.length === 1 || isLink` durumu `rowMode = 'single'` olarak sınıflandırıldı.
  - `renderToolsRow(mode, { canUngroup })` içinde `mode === 'single' && canUngroup` durumunda `Düzenle` hemen yanına `Çöz` (`ungroup`) düğmesi eklenerek hem bağlı çiftlerde hem gruplu bloklarda tek dokunuşla `Düzenle` veya `Çöz` erişimi sağlandı (`MOBILE_SINGLE_ACTIONS` dizisi sabit korundu).
- `tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs`: `fix164.4` regresyon testi eklendi (`mobileShell.js` `isLinkSelection`, `single` modu ve `ungroup` erişimi + `<= 750` satır denetimi).

## (e) Çalıştırılan Komutlar & Test Sonuçları
- `node --test tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix148MobileErgonomicUi.test.mjs` → **19 geçti, 0 hata**
- `node --test tests/*.test.mjs` (tam paket) → **943 test: 933 geçti, 0 hata, 10 skip**, süre `159.6s`.

## (f) Bilinen Kalan Konular / Sonraki Adım
- Yok; `Düzenle` komutu `editTargets(page, ids)` ile bağlı metni doğrudan açar, `Çöz` komutu `unlinkBlocks` ile balonu ve metni ayırır.
