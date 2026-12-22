# fix135 — "Şekiller" Özellik Çubuğu Yeniden Tasarımı (Öneri 4: 3 Ana Renk + Palet)

- **Tarih:** 2026-12-18 15:08 (Europe/Istanbul, UTC+3)
- **Kapsam:** ModuPDF v1.0 (`/workspace/modupdf-v1/app`)
- **Durum:** Tamamlandı ve doğrulandı (791 birim testi, 0 hata + headless Chromium uçtan uca ve 200 DPI PDF doğrulaması)

## Yapılan Değişiklikler

1. **Yeni kompakt beyaz hap (pill) çubuk** — `src/ui/workspace/shapePropsBar.js`, `src/styles/blocks.css`
   - 15px köşe yarıçapı, `1px #d7dde8` kenarlık, yumuşak gölge; bölümler `#e2e8f0` dikey ayraçlarla ayrılır, her bölümün üstünde küçük gri etiket (11.5px).
2. **Kenarlık:** 3 hızlı yuvarlak renk (Siyah `#000000`, Mavi `#2563eb`, Kırmızı `#dc2626`) + gökkuşağı özel renk tekerleği (yerel renk seçiciyi açar). Aktif renk beyaz boşluk + indigo halka ile gösterilir; hızlı renklerden farklı bir renk seçiliyse tekerlek halkalı görünür. Eski "kenarlıksız" ve kare renk örnekleri kaldırıldı.
3. **Kalınlık:** `− N px +` açık gri hap sayaç; üst sınır 6 → **10 px** (`clampStrokeWidth`, sahne SVG ve PDF vektör dışa aktarımında ortak). Değer alanı sabit 44px, `10 px` taşmadan sığar.
4. **Dolgu:** Yalnızca kapalı şekillerde "Dolgusuz" (Ø) + boya kovası (seçili dolgu rengini damlasında gösterir, renk seçiciyi açar). Çizgi/ok/çift ok/kavisli okta bölüm ve ayracı tamamen gizli.
5. **Opaklık:** Damla ikonu + `%` değeri, açılır ok yok. `ew-resize` imleci; yatay sürükleme ile canlı değişim (2 px = %1, 10–100%), bırakınca tek geri alma adımı. Tıklayınca satır içi sayı girişi: Enter/odak kaybı uygular, Esc geri alır, aralık dışını kırpar.
6. **Sil düğmesi yok** (kullanıcı isteği). Kavisli okta `+ Büküm` aynı hap stilinde, ayraçla korunur.
7. **i18n:** `tr.js`/`en.js` yeni anahtarlar (`shapeStrokeBlack/Blue/Red`, `shapeCustomColor`, `shapeWidthDec/Inc`, `shapeOpacityScrubTip`); EN `Border`→`Stroke`, `Width`→`Thickness`. 1:1 (802/802).

## Doğrulama
- Birim testleri: `node --test tests/*.test.mjs` → **791 test, 780 geçti, 0 hata** (11 atlandı); yeni `tests/fix135ShapeToolbar.test.mjs` 8/8.
- Headless Chromium E2E (`8.2 Worksheet.pdf`): `/workspace/modupdf-v1/verify-fix135/verify.mjs` → `ALL_OK`.
  - Dikdörtgen: etiketler Kenarlık/Kalınlık/Dolgu/Opaklık, 3 nokta + gökkuşağı, kırmızı nokta seçimi, `+` ile 10 px (sayaç genişliği sabit, taşma yok, sahne stroke-width=10), kova ile dolgu, sola sürükleme 100%→50% (tek Ctrl+Z ile 100%), tıklayıp `75`+Enter → 75%, Esc yazmayı iptal eder, `250` → 100% kırpma.
  - Çizgi: Dolgu ve ayracı gizli, sil yok. Kavisli ok: Dolgu gizli, `+ Büküm` var ve büküm ekliyor, sil yok.
  - PDF dışa aktarma: içerik akışında `/PFA75_75 gs ... 10 w` (10 px kalınlık + %75 opaklık), 200 DPI `04-shape-10px-pdf.png`.
- Ekran görüntüleri: `01-shape-bar-rectangle-10px.png`, `02-shape-bar-line-no-fill.png`, `03-shape-bar-curved-arrow.png`, `04-shape-10px-pdf.png`.
- Değişen dosyalar ≤ 750 satır.
