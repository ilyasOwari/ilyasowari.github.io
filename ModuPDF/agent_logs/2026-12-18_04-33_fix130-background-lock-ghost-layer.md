# fix130: Arka planı sabitle / hayalet katman (Adım 3.1)

**Tarih:** 2026-12-18 04:33 (Europe/Istanbul, UTC+3)
**Uygulama:** ModuPDF by Owari (v 1.0)

## Amaç
Sayfa arka planını sabitleyip üstündeki bloklarla çalışırken zeminin yanlışlıkla seçilmesini, taşınmasını veya silinmesini engellemek.

## Yapılanlar
- **Yeni `src/model/bgLock.js`:** Kilitli bloklar düz veri bayrağı `bgLocked: true` taşır (geri al/yinele anlık görüntüleri ve `pdfflow` IndexedDB otomatik kaydı bunu korur). `backgroundBlocksOf(page)` her sayfa türünde arka plan bloklarını bulur: hayalet/temiz zemin (`_ghostBg`/`_cleanBg`), `behind`, filigran, dış çerçeve, sayfanın ≥ %60'ını kaplayan bloklar ve üstüne sonradan daha küçük bloklar çizilmiş büyük zeminler.
- **Yeni `src/app/bgLockCommands.js`:** Şerit anahtarı tüm sayfalardaki arka planları tek geri-al adımıyla (`commitMulti`) kilitler; açıksa tüm kilitleri açar. Sağ tık komutları `bgPin` / `bgUnpin` tek bloğu veya seçimi sabitler/açar.
- **Şerit `Sayfa & Zemin`:** Yeni **Arka planı sabitle** düğmesi (`bgLock`), kilit etkinken vurgulu (active).
- **Sağ tık menüsü:** Blok menüsüne **Arka plan olarak sabitle / Kilidi aç** eklendi. Kilitli zemin tıklamayı geçirdiği için boş alan menüsünde imlecin altındaki kilitli blok bulunup **Kilidi aç** sunulur.
- **Etkileşim:** `interactions.js` kilitli bloğu hayalet gibi ele alır (tıklama, çift tık, sağ tık, seçim çerçevesi üstteki bloğa veya seçim çerçevesine geçer). `main.js` `select()` ve Tümünü seç kilitli kimlikleri eler.
- **Taşıma / boyut / silme / Mıknatıs:** `collides` kilitli zemini engel saymaz; `planMove`, `planMagnetMove`, `planResize`, `planMultiResize` ve uygulama işlevleri kilitli bloğu taşımaz/itmez; `deleteBlocks` kilitli bloğu silmez; sıkıştırma ve boşluk kapatma kilitli bloğu çekmez; `resolvePostEditCollisions` kilitli bloğu dışarıda bırakır.
- **Görünüm:** `pageView.js` kilitli bloğa `bg-locked` sınıfı verir; `blocks.css` tıklamayı geçirir, tutamaçları gizler ve köşede soluk bir kilit rozeti gösterir (yalnızca çalışma alanı; dışa aktarma kodu `bgLocked` bayrağını hiç okumaz).
- **i18n:** 9 yeni anahtar tr/en 1:1 (764/764).

## Doğrulama
- `tests/fix130BackgroundLockGhostLayer.test.mjs`: 9/9 geçti. Tam paket: 752 test, 741 geçti, 0 hata, 11 skip. `tests/step1Ux.test.mjs` blok menüsü beklentisine yeni `bgPin` öğesi eklendi.
- Görsel (`verify-fix130/`): `1.pdf` üzerinde üç fotoğraf kartı arka plan olarak sabitlendi; şeritte **Arka planı sabitle** etkin, kilitli kartın boş noktasına tıklayınca seçim boş kaldı, alttaki ön plan bloğu seçilip serbestçe taşındı, kilitli kartlar yerinde kaldı (`01-bg-locked-workspace.png`). 200 DPI `pdftoppm` çıktısı tam kalitede, kilit rozeti veya solukluk yok (`02-bg-locked-exported-pdf.png`).
- Not: `1.pdf` ve `Akademik.pdf` gibi düz sayfalarda otomatik algılanan arka plan bloğu yok; bu durumda şerit düğmesi pasif kalır, tek tek bloklar sağ tıkla sabitlenebilir.
- Tüm değiştirilen/yeni kaynak dosyalar ≤ 750 satır (en büyük `main.js` 714). `vendor/` dokunulmadı, yeni bağımlılık yok.
