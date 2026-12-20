# fix87 — Sıfır Riskli "Sıkıştırılmış PDF" Dışa Aktarma ve Ribbon Uyumlu Modern Arayüz

**Tarih:** 2026-12-14 17:17  
**Kapsam:** Tamamen evrensel PDF sıkıştırma motoru + Daylight Frosted Glass ribbon uyumlu modal arayüzü.

## Yapılan Değişiklikler

1. **Sıfır Riskli Akışkan PDF Sıkıştırma Motoru (`src/engines/export/pdfCompress.js`)**
   - Metin, fontlar, vektör çizimler, tablolar, bağlantılar ve sayfa yerleşimine `%0` dokunulur.
   - Yalnızca opak, maskesiz (`/SMask`, `/Mask`, `/ImageMask`, `/Decode` olmayan ve herhangi bir `/SMask`/`/Mask` hedefi olmayan), 8-bit `DeviceRGB` / `DeviceGray` / 1- veya 3-kanallı `ICCBased`, `>= 12 KB` ve `>= 96 px` raster görseller tek tek sırayla işlenir (her görselden sonra `ImageBitmap.close()` ve canvas sıfırlama ile düşük RAM).
   - Yeni JPEG yalnızca orijinalden en az `%10` daha küçükse (`< 0.90`) değiştirilir; değilse orijinal görsel korunur.
   - Gereksiz tekrarlanan XObject/nesne XML `/Metadata` akışları temizlenir ve `doc.save({ useObjectStreams: true })` ile PDF 1.5 nesne akışı sıkıştırması açılır; çıktı orijinalden küçük değilse orijinal baytlar döndürülür.
   - Kalite sürgüsü (`%50–%92`) çözünürlük üst sınırını otomatik orantılar (`maxDimForQuality`: `%60 → 1150 px`, `%75 → 1600 px`, `%88 → 2100 px`).

2. **Ribbon Uyumlu Modern Arayüz (`src/ui/modals/compressPdfModal.js`, `src/styles/modals.css`, `assets/icons/icons.js`)**
   - 3 tek-tık kart (`Küçük Boyut · %60`, `Dengeli · %75`, `Yüksek Kalite · %88`), altında canlı yüzde rozetli ve otomatik çözünürlük göstergeli kalite sürgüsü (`%50–%92`).
   - "Metinler, fontlar ve vektör çizimler hiç sıkıştırılmaz — netliği %100 korunur." güvence bandı, mevcut belge boyutu ve işlem sırasında canlı ilerleme çubuğu (`Görseller sıkıştırılıyor… 12 / 48`).

3. **Kaydet Menüsü, Komut ve Çoklu Dil (`src/app/appActions.js`, `src/main.js`, `src/i18n/tr.js`, `src/i18n/en.js`)**
   - Kaydet menüsünde **PDF olarak kaydet** seçeneğinin hemen altına **Sıkıştırılmış PDF** (`saveCompressedPdf`) eklendi; işlem sonunda `42,6 MB → 8,9 MB (%79 küçüldü)` biçiminde sonuç bildirimi gösterilir.
   - `tr.js` ve `en.js` 1:1 senkron (`704/704`).

## Doğrulama
- Yeni testler: `tests/fix87CompressedPdfExport.test.mjs` (`4/4` geçti — opak görsel sıkıştırma, `/SMask` + hedef maske atlama, XML metadata temizliği, büyüyen JPEG'i reddetme, vektör metin bütünlüğü).
- Güncellenen + ilgili testler (`fix87`, `wordParked`, `fix86`, `fix85`, `fix84`, `fix83`): **23/23 geçti, 0 hata**.
- `OVER700: []`, `I18N_SYNC: true (704/704)`.
