# fix127 — Ribbon Ekle Grubu Sadeleştirme, 8 Vektör Şekil Aracı ve Emoji Hover Akıcılığı

- **Tarih:** 2026-12-18 03:07 (UTC+3)
- **Kapsam:**
  1. **Ribbon Ekle grubu sadeleştirildi (`ribbonDefs.js`, `icons.js`, `tr.js`, `en.js`, `editCommands.js`, `pasteOps.js`, `insertGuide.js`, `main.js`):**
     - `Akışa dahil` (`insertFlow`) düğmesi Ribbon'dan kaldırıldı; tüm yeni eklemeler varsayılan olarak serbest hareket ettirilebilir katman (`free: true`, `useFlow: false`) olarak ekleniyor. İsteyen kullanıcı sağ tık menüsündeki **Akışa dahil et** (`ctxIncludeLayout` -> `unfree`) ile bloğu akışa alabiliyor.
     - Ekle grubundaki düğmeler **Metin – Görsel – Şekil – Tablo – Boş sayfa** (EN: **Text – Image – Shape – Table – Blank page**) sırasına ve sade etiketlere geçirildi.
  2. **8 Vektör Şekil Aracı (`shapeGeom.js`, `shapePdf.js`, `shapeSvg.js`, `insertShapePopover.js`, `shapePropsBar.js`, `shapeInteractions.js`, `pageView.js`, `pageViewHelpers.js`, `floatingToolbar.js`, `interactions.js`, `export/inserted.js`, `blocks.css`):**
     - Kompakt 2×4 açılır menüde 8 vektör şekil: **Çizgi**, **Düz Ok**, **Kavisli Ok**, **Çift Yönlü Ok**, **Dikdörtgen**, **Yuvarlatılmış**, **Daire / Elips**, **Üçgen**.
     - Çizgi/oklarda uç noktalar doğrudan sürüklenebilir; **Kavisli Ok** Quadratic Bézier (`M x1 y1 Q cx cy x2 y2`) ve ortadaki 3. kontrol noktası (`.shape-pt-handle.is-cp`) ile sağa-sola bükülebilir, ok ucu bitiş teğetine (`atan2(y2 - cy, x2 - cx)`) göre otomatik döner. Kapalı şekiller köşelerden serbestçe boyutlandırılabilir.
     - Seçili şekil için yalnızca 4 temel ayar barı: **Kenarlık rengi**, **Kalınlık (1–6 px)**, **Dolgu rengi / Dolgusuz** (kapalı şekillerde) ve **Opaklık (%10–%100)**.
     - **Saf vektör PDF dışa aktarımı:** PNG rasterlaştırma yapılmadan doğrudan PDF vektör çizim operatörleri (`m`, `l`, `c`, `re`, `h`, `S`, `f`, `B`, `RG`, `rg`) ve saydamlık için `ExtGState` (`/ca`, `/CA`) ile gömülür (Quadratic Bézier -> matematiksel olarak eşdeğer Cubic Bézier).
  3. **Emoji Açılır Menü Hover Akıcılığı (`modals.css`, `aeSymbolEmojiPop.js`):**
     - `.ae-sym-cell.is-emoji` üzerinde `transition: none; transform: none; contain: layout style paint;` ve `.ae-sym-sec` üzerinde `content-visibility: auto; contain-intrinsic-size: auto 180px;` eklendi.
     - `.ae-emoji-img` (`22×22`) ve `.ae-emoji-btn-img` (`15×15`) için açık `width`/`height` öznitelikleri tanımlandı.
- **Doğrulama:**
  - Headless Chromium görsel doğrulaması (`verify-fix127/01-ribbon-shapes-menu.png`, `02-shapes-canvas-props.png`, `02b-rect-props.png`) + 200 DPI `pdftoppm` dışa aktarılan PDF doğrulaması (`03-shapes-exported-pdf.png`); `pdfimages -list` ile şekiller için `0` yeni raster görsel üretildiği kanıtlandı.
  - Birim testleri: `tests/fix127RibbonShapes.test.mjs` (`5/5`), tam paket `727` test (`716` geçti, `0` hata, `11` skip).
