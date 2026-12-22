# 2026-12-14 22:33 — fix94: Maksimum Sıkıştırma Adobe Acrobat "Bu sayfada hata var" ve Sayfa 6–7 Eksik Metin Düzeltmesi

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** `2026-12-14 22:33` (Yerel, `UTC+3`)
- **Ajan / Oturum:** Antigravity (`fix94`)
- **Çalışma Dizini:** `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`

## (b) Kullanıcının Hedefi ve Çözülen Problem
- `F:\İndirilenler\6af96ff2c0ddd811936690_ortaokulkasim2026.pdf` belgesi **"Maksimum Sıkıştırma"** ile dışa aktarıldığında Chrome görüntülerken Adobe Acrobat Reader *"Bu sayfada hata var. Acrobat sayfayı doğru görüntüleyemeyebilir"* uyarısı veriyor ve çıktıdaki (`_ssikistirilmis.pdf`) **6. ve 7. sayfalardaki metinler görünmüyordu**.

## (c) Tespit Edilen Kök Sebepler
`6af96ff2c0ddd811936690_ortaokulkasim2026_ssikistirilmis.pdf` belgesinin tüm 48 sayfası PDF operatör & kaynak düzeyinde denetlendiğinde **8 sayfada (4, 5, 6, 7, 17, 23, 28, 47) kırık/eksik kaynak referansları** bulundu:
- **12 eksik `Do` (`XObject`) operatörü** (örn. Sayfa 6'da `/Im4 Do`), **1 eksik `sh` (`Shading`) operatörü** (Sayfa 7'de `/Sh0 sh`) ve **8 eksik `Pattern` operatörü** (Sayfa 6–7'de `/P0 SCN`, Sayfa 28'de `/P0..P5`).
- **Sebep 1:** `src/engines/pdf/filter.js` (`filterStream`), kırpma alanı dışında veya `bbox: null` olan resim (`Do`), gölgeleme (`sh`) ve metinsiz form öğelerini `!info.bbox` gerekçesiyle içerik akışında bırakıyordu; oysa `pdfCompressMax.js` metin üst katmanından tüm resim/gölgeleme XObject'lerini temizlediği için bu komutlar boşta kalıyordu.
- **Sebep 2:** `src/engines/export/pdfCompressMax.js` (`buildTextOnlyResources`) içerik akışında kalan `/P0 SCN` gibi desen referansları için `/Pattern` sözlüğünü hiç kopyalamıyordu. Chrome (PDFium) eksik kaynakta devam ederken Adobe Acrobat ilk kırık komutta (`/P0 SCN` / `/Im4 Do` / `/Sh0 sh`) sayfanın geri kalan metnini çizmeyi kesiyordu.

## (d) Değiştirilen Dosyalar ve Yapılan Değişiklikler
- `src/engines/pdf/filter.js`: `filterStream` içine opsiyonel `pred.dropUnbounded` bayrağı eklendi; `true` olduğunda `bbox: null` olan kırpılmış/sınır-dışı `path`, `image`, `shading`, `form` öğelerini ve artık kalan `sh` / form-dışı `Do` operatörlerini akıştan kesin olarak temizler (normal dışa aktarma yolu değişmez).
- `src/engines/export/pdfCompressMax.js`:
  - `buildTextOverlay`: `filterStream`'e `dropUnbounded: true` geçer.
  - `collectReferencedPatterns`: akışta gerçekten kullanılan `/Name scn/SCN` desen adlarını toplar ve `buildTextOnlyResources` yalnızca kullanılan `/Pattern` girdilerini (ve iç içe `PFx*` formlarındaki kullanılan desenleri) kopyalar.
- `tests/fix90SmaskBubbleAndMaxCompress.test.mjs`: `fix94.1` birim testi eklendi (`filterStream` `dropUnbounded: true` ve seçici `/Pattern` kopyalama).

## (e) Çalıştırılan Testler ve Sonuçlar
- Gerçek `6af96ff2c0ddd811936690_ortaokulkasim2026.pdf` (48 sayfa) üzerinde `compressPdfMaximum` denetimi: **48 / 48 sayfada eksik kaynak sayısı `0`** (`Do: 0, sh: 0, pat: 0, gs: 0, tf: 0, cs: 0`).
- Hedefli sıkıştırma testleri (`fix87`, `fix90`, `fix93`, `fix94`): **17/17 geçti (0 hata)**.
- Tam test paketi (`node --test tests/*.test.mjs`): **605 test: 598 geçti, 0 hata, 7 skip**.
- `OVER700: []`, `I18N_SYNC: true (712 / 712)`.

## (f) Kalan Bilinen Durumlar / Sonraki Adım
- Kullanıcı `Ctrl+F5` ile uygulamayı yenileyip **"Maksimum Sıkıştırma"** çıktısını Adobe Acrobat Reader'da tekrar açarak 6. ve 7. sayfalardaki metinlerin hatasız görüntülendiğini doğrulayabilir.
