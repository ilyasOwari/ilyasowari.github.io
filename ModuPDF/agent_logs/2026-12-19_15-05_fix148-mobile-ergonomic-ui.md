# fix148 — Mobil / Dikey (≤ 2:3) Ergonomik Alt Dock Arayüzü

**Tarih:** 2026-12-19 15:05  
**Kapsam:** Dikey/mobil ekranlar (`width / height <= 2:3`) + Ayarlar & Görünüm üzerinden manuel `Otomatik / PC / Mobil` geçişi (masaüstü Ribbon 0 değişiklikle korunur)

## Uygulanan Değişiklikler
- **`src/ui/mobile/mobileMode.js`:** `<= 2:3` otomatik dikey görünüm tespiti, `pdfflow.uiMode` (`auto` | `pc` | `mobile`) ve `pdfflow.textOnly` (`false` varsayılan) tercih yönetimi.
- **`src/ui/mobile/mobileDefs.js`:** "Seç" düğmesi olmadan 6 renkli kategori sekmesi (`Blok Düzeni`, `Ekle`, `Akış`, `Sayfa & Zemin`, `Tara`, `Görünüm` — `Ayarlar` ve `PC Modu` `Görünüm` altında), tek seçim üst satırı (`Düzenle · Gelişmiş · Depola · Sil`) ve çoklu seçim üst satırı (`Blokları birleştir · Depola · Sil`).
- **`src/ui/mobile/mobileShell.js` & `src/ui/mobile/mobileSheets.js`:**
  - **Üst bar:** `Geri` · `İleri` (sadece ikon) · `Çoklu` · `Belge adı...` (dar, taşarsa `...`, dokununca tam ad + sayfa bilgisi) · `Metin` (Sadece Metin modu) · `Aç` · `Kaydet` (alttan açılan kaydetme menüsü).
  - **İki katmanlı alt dock:** Seçim varken bağlamsal üst satır; alttan kategori sekmesine dokununca seçimi bozmadan o kategorinin araçlarına geçiş; çizim araçlarında tek kullanımda otomatik Seç'e dönüş + basılı tutunca veya üstteki durum kapsülünden **`Sürekli`** çoklu mod / **`İptal`**.
  - **`Gelişmiş` alt menüsü (bottom sheet):** `Kes · Kopyala · Yapıştır` (yatay kapsül), `Döndür` (`-90° / +90° / 0° / Serbest`), `Katman` (`Öne / En öne / Arkaya / En arkaya`), `Arka planı kaldır` (yalnızca geçerliyse), `Arka planı sabitle / Kilidi aç`. (`Önceki/Sonraki sayfaya taşı`, `Düzene dahil et` yok.)
  - **Geçici `Yapıştır` kapsülü:** Panoda kopyalanmış blok varken dock üstünde görünür, dokununca aktif sayfanın görünür ortasına yapıştırır (`pasteAtVisibleCenter`).
- **`src/styles/mobile.css` & `index.html`:** Tüm mobil kurallar `body.mobile-ui` altına izole edildi; sol sayfalar paneli dar (`96 px`) overlay çekmece olarak açılır, ince sol kenar tutamacından tekrar açılır, sayfa seçince veya tuvale dokununca otomatik kapanır.
- **`src/ui/workspace/pageView.js`, `interactions.js`, `workspace.js`, `floatingToolbar.js`, `sidebar.js`, `depotPanel.js`, `simpleModals.js`, `insertShapePopover.js`, `insertTableModal.js`, `pasteOps.js`, `main.js`:**
  - **Sadece Metin modu (`body.text-only-mode`):** Metin dışı tüm görsel/şekil/çerçeveler tıklama geçirmez (`pointer-events: none` + hit-test filtresi).
  - **Çoklu seçim modu (`mobileMultiSelect`):** Dokunulan her blok seçime eklenip çıkarılır; dokunmatikte boş alanda parmakla kaydırma marquee'ye takılmaz.
  - Şekil/tablo açılır pencereleri alt dock'tan açıldığında otomatik yukarı doğru konumlanır.
  - `Ayarlar` penceresine `Arayüz görünümü (Otomatik / PC / Mobil)` eklendi.
- **`assets/icons/icons.js`, `src/i18n/tr.js`, `src/i18n/en.js`:** Yeni ikonlar ve 1:1 senkron TR/EN anahtarları eklendi.

## Doğrulama
- `node --test tests/fix148MobileErgonomicUi.test.mjs tests/fix147LayerBringFrontOverText.test.mjs tests/fix146MergeCellTightBottom.test.mjs tests/fix144FreeFlowMutexAndMergeLs.test.mjs tests/fix142UxAndDashedSplit.test.mjs tests/fix140FreeFlow.test.mjs tests/moduRibbonStep2.test.mjs tests/fix130BackgroundLockGhostLayer.test.mjs` → **35/35 geçti**.

## Ek Düzeltmeler (15:26)
- `mobileSheets.js`: `isBgLocked` importu, `icon()` HTML render düzeltmesi ve tüm çeviri anahtarları (`ctxCut`, `ctxCopy`, `ctxPasteAction`, `ctxBringBack`, `saveAsCompressedPdf`) doğrulandı.
- **Sadece Metin modu genişletildi (`blockContainsText` — `mobileMode.js`):** Tablolar, çerçeveli başlıklar/paragraflar, karışık metin kartları ve eklenen tüm metinler artık seçilip açılabiliyor; yalnızca saf görseller/şekiller/arka planlar kilitli kalıyor.
- **Mobil `Düzenle` sadeleştirmesi (`aeToolbar.js`, `mobile.css`):** Mobilde içinde metin bulunan hiçbir blokta görsel sahnesi açılmıyor (yalnızca tekil saf görsel açıldığında sahne açılır); `Düzenle` tam ekran, 2 ince yatay kaydırmalı araç şeridi (`Metin ekle / Görsel ekle / Metin tara` gizli) ve 16 px dokunmatik metin kutularıyla açılıyor. 21/21 test geçti.

## Mobil Düzenle Alt Dock Tasarımı (15:52)
- **`src/ui/mobile/mobileAeBar.js`:** Yaklaşım 2 alt araç çubuğu uygulandı:
  - En üstte yalnızca ortalı **`Düzenle`** başlığı (sanal klavye açıldığında `visualViewport` ile `.ae-kb-open` aktif olur, 2. satır + 50/50 alt bar gizlenir ve klavye üstünde yalnızca 1. satır + üstte geçici `İptal` / `✓ Uygula` görünür).
  - **1. Satır:** `B I U x² x₂ · Renkler · Yazı tipi · − 14 pt +`.
  - **2. Satır:** `Paragraf (Hizalama / Satır başı / Tek paragraf)` · `Aralık (Satır / Harf aralığı)` · `Biçim` · `Sembol` · `Emoji` · `Kutu` · `Köprü` (`İşaret kutusu` ve `Tek hücre yap` mobilde gizli).
  - **En altta 50/50 çubuk:** Sol `İptal` (değişiklik varsa onay ister) | Sağ `✓ Uygula` (tek tıkla uygular, Geri ile geri alınabilir).
- **`boxControl.js`, `charSpacePopover.js`, `richToolbar.js`, `rtLinks.js`:** Alt bar açılır pencereleri artık yer kalmadığında otomatik **yukarı doğru** açılır. 21/21 test geçti.

## Alt Sekme & Tablet İyileştirmeleri (16:08)
- `mobileMode.js`: Dikey dokunmatik tabletler (`pointer: coarse` / `maxTouchPoints > 0`, `w < h && w <= 1024`) varsayılan olarak Mobil Dock'ta açılır; `w >= 540` geniş ekranlarda 6. sekme olarak **`PC Modu`** otomatik açılır.
- `mobileDefs.js` & `mobileShell.js`: `Akış` ve `Tara` ana sekmelerden kaldırıldı; `Arka Planı Sabitle` + deneysel OCR (yalnızca açıkken) `Sayfa & Zemin` içine taşındı; **`Depo`** canlı sayı rozetiyle `Görünüm`'ün soluna alındı (telefonda 5 ferah sekme, tablette 6 sekme); `Gelişmiş` ikonu **`sliders`** yapıldı.
- `main.js` & `mobile.css`: PC Modu sağ alt durum çubuğuna (`#statusbar`) tek tık **`Mobil Mod`** geçiş kapsülü eklendi. 22/22 test geçti.

## Mobil Depo Şeridi & İki Parmak Pinch-Zoom (16:20)
- **`src/ui/mobile/mobileDepotTray.js` & `mobileShell.js` & `mobile.css`:**
  - Mobilde sağ üstteki masaüstü yüzen `.depot-panel` / `#right-float-dock` tamamen gizlendi.
  - Alttaki **`Depo`** sekmesine dokununca üst satır yatay kaydırılabilir **`1, 2, 3…`** numaralı Depo şeridine dönüşür (boyut/metin kalabalığı yok), herhangi bir numaraya dokununca hemen üstte büyük önizleme + **`Sayfaya yerleştir`** / **`Sil`** açılır; en sağda sabit **`Boş sayfalara yerleştir`** düğmesi durur.
- **`src/ui/workspace/pinchZoom.js` & `workspace.js` & `interactions.js`:**
  - 2 parmakla yakınlaştırma (pinch-to-zoom) eklendi: 2. parmak ekrana değdiği anda 1. parmağın başlattığı olası sürükleme iptal edilir, <260 ms önceki seçim geri alınır (öge seçilmez/kaymaz), hareket boyunca 60fps CSS ölçek önizlemesi uygulanır ve parmaklar kalkınca `workspace.setZoom` ile net vektörel yakınlaştırma işlenir. 12/12 test geçti.
- **Eşik güncellendi (16:26):** `MOBILE_ASPECT_THRESHOLD` `2:3`'ten **`3:4`** (`0.75 + 0.005`) değerine çıkarıldı; böylece tüm `≤ 3:4` dikey tabletler ve dikey pencereler dokunmatik raporlamasına bakılmaksızın otomatik Mobil Dock'ta açılıyor (yatay tabletler ve PC masaüstünde kalıyor). 5/5 test geçti.
- **Tüm tabletler (dikey + yatay) varsayılan Mobil Mod (16:29):** `isCoarsePointerDevice()` yalnızca CSS `(pointer: coarse)` kontrolü yapar; böylece telefonlar ile dikey/yatay tüm iPad & Android tabletler otomatik Mobil Mod'da açılır (sağ altta `PC Modu` sekmesiyle), fareli/touchpadli PC ve dokunmatik laptoplar ise `(pointer: fine)` olduğu için `≤ 3:4` daraltılmadıkça PC Modu'nda kalır. 5/5 test geçti.

## Mobil Pencereler & Anında Ekleme Akışı (16:50)
- **`src/app/editCommands.js`:**
  - Mobil modda (`isMobileUi()`) konum sorma (`insertSpot` + `(Esc: iptal)`) tamamen kaldırıldı: **Metin** dokununca anında görünür sayfa ortasında **`Düzenle`** açılır; **Görsel**, **Şekil** ve **Tablo** doğrudan görünür sayfa ortasına yerleşir.
  - Mobilde **Tablo** 7×6 fare-hover ızgarasını atlayıp doğrudan dokunmatik **Tablo Ekle** penceresini açar.
- **`src/styles/mobileModals.css` & `index.html`:** Yalnızca `body.mobile-ui` altında tüm pencereler mobile uyarlandı:
  - **Sıkıştırılmış PDF** (hem normal 3 önayar hem Story modu **`Maksimum Sıkıştırma`** kartı: üstte tam genişlik Maksimum Sıkıştırma + altta telefonda dikey tek sütun, tablette 3 sütun önayarlar + 50/50 alt butonlar).
  - **Boş Sayfalara Yerleştir (`depotPackModal`):** Tek sütun dikey kaydırılabilir düzen + sabit özet ve alt butonlar.
  - **Ara / Bul ve Değiştir (`.pf-find-bar`):** Mobil üst barın hemen altında tam ekran genişliğinde, 36 px dokunmatik düğmelerle.
  - **Ayarlar, Sayfa Numarası, Sayfa Yapısı, Tablo Ekle:** Alt alta tam genişlik onay kutuları, 40 px dokunmatik alanlar, 16 px girdi fontu (iOS yakınlaştırma koruması), 50/50 Dikey/Yatay anahtarı. 30/30 test geçti.
- **Mobil tuval sağ tık kapatıldı (16:58):** `interactions.js` `contextmenu` işleyicisinde `app.isMobileUi()` iken `e.preventDefault()` yapılıp masaüstü bağlam menüsü engellendi (metin girdilerindeki kopyala/yapıştır korundu). 5/5 test geçti.
- **Mobil Story "Hazırlanıyor" kapsülü & sabit toplam sayfa sayısı (18:28):**
  - `src/styles/mobile.css`: Masaüstü `.depot-panel` gizli kalırken `#right-float-dock` içindeki `.story-bar` ("Hazırlanıyor") mobil üst barın hemen altına (`top: 56px`) geri getirildi; **"Hızlı mod (Yüksek RAM)"** (`.sb-bar-turbo`) bellek/çökme riski nedeniyle yalnızca PC'de görünür (`body.mobile-ui .sb-bar-turbo { display: none !important; }`).
  - `src/app/storyQueue.js` & `src/ui/modals/storyConvertBar.js`: `StoryQueue.getState()` artık `srcTotal` (kaynak PDF sayfa sayısı) döndürüyor; çok sayfalı Story belgelerinde payda belge boyunca sabit kalıyor (`1/13 → 5/13 → 13/13`), normal/modüler sayfalar ayrıştıkça paydanın `13 → 10` diye düşmesi giderildi. 57/57 test geçti.
- **Faz 1 — Mobil `Düzenle` Yeniden Tasarımı (19:08):**
  - `src/ui/mobile/mobileAeBar.js`, `src/styles/mobileAe.css`, `index.html`, `src/ui/modals/richToolbar.js`, `charSpacePopover.js`, `rtLinks.js`, `ae/aeToolbar.js`:
    - `Düzenle` başlığı `.modal-head > .grow` ile tam ortalandı.
    - Yüzen alt açılır pencereler tamamen kaldırıldı; 2. satırdaki **`Paragraf` · `Aralık` · `Biçim` · `Sembol` · `Emoji` · `Köprü`** sekmelerine dokununca üstteki 1. satır **yerinde** ilgili büyük dokunmatik şeritle değişiyor (sol baştaki `←` veya aktif sekmeye tekrar dokununca biçimlendirme satırı geri geliyor).
    - **1. Satır büyütüldü & sadeleştirildi:** `B I U x² x₂` büyütüldü (`40×36 px`), 3 gereksiz renk noktası gizlendi (yalnızca `×` sıfırla + gökkuşağı renk seçici), `21 pt` yanındaki tarayıcı yukarı-aşağı okları kaldırıldı ve geniş `−` / `+` (`42×40 px`) eklendi.
    - **`Sembol` ve `Emoji`:** 1. satırda soldan sağa kaydırılabilir büyük (`40–42 px`) dokunmatik şerit olarak açılıyor (Son Kullanılanlar başta); `Emoji / Emoji` çift yazı hatası giderildi.
    - **`Kutu`** mobilden kaldırıldı (alt 2. satırda 6 eşit aralıklı sekme). 32/32 test + tüm ESM importları doğrulandı.
- **Faz 2 — Mobil Tuval Araç Çubukları & Dokunmatik Tutamaçlar (19:15):**
  - `src/styles/mobileModals.css` & `src/ui/workspace/tiltOverlay.js` (yalnızca `body.mobile-ui` altında):
    - `Böl` / `Kırp` / `Görsel Modu` üst çubukları (`.sc-fixed-wrap`) mobil üst barın hemen altına (`top: 56px`) çekildi, yatay kaydırılabilir yapıldı, butonlar `34 px` dokunmatik boyuta büyütüldü ve ipucu metni ekrana sığacak şekilde sarıldı.
    - Blok boyutlandırma tutamaçları (`.block .handle`, `.multi-bounds .handle`), şekil kontrol noktaları (`.shape-pt-handle`) ve klasik kırpma kolları (`.crop-h`) için görünmez **`37–38 px`** parmak tutma alanı (`::after { inset: -12px }`) + `touch-action: none` eklendi.
    - `Serbest Döndür` (`.tilt-bar`) kolu `38×38 px` yapıldı ve blok ekranın altındaysa mobil alt dock'un arkasında kalmaması için otomatik bloğun üstüne açılacak şekilde güncellendi.
    - Serbest/Şekle Göre Kırp (`.fsc-bar`), Görsel Modu dolgu barı (`.scan-fill-bar`) ve Ört renk seçici (`.cover-color-pop`) alt dock'un hemen üstüne ortalanarak dokunmatik boyuta çıkarıldı; Şekil seçici (`.is-pop`) ve Şekil Özellikleri çubuğu (`.spb`) büyütüldü.
- **Faz 3 — Kalan Ekranlar, Tekil Görsel `Düzenle` & `Köprü` İkonu (19:22):**
  - `src/ui/mobile/mobileAeBar.js` & `src/styles/mobileAe.css`: `Köprü` 2. satırdan 1. satırın en sağına tek `🔗` ikonu olarak taşındı; 2. satır 5 ferah sekmeye indi (`Paragraf · Aralık · Biçim · Sembol · Emoji`). Tekil görsel `Düzenle` (`sections.length === 0`) dokunmatik araç çubuğu ve 50/50 alt barla uyarlandı.
  - `src/styles/mobileModals.css`: Açılış ekranı (`.welcome`), `PDF Ekle — Sayfa Seçici` (`.pp-modal`), `Büyük PDF` (`.huge-modal`), `Çıktı Boyutu` (`.exp-size-modal`), deneysel OCR doğrulama paneli (`.ocr-vpanel`), parola/silme/onay pencereleri, yükleme kutusu ve bildirim toasts mobil/tablet için uyarlandı.
- **Mobil Kesme / Bölme / Görsel Modu Dokunmatik Uyumluluk Denetimi (19:27):**
  - `src/ui/workspace/splitToolbar.js` & `scissors.js`: Fare hover + büyüteç gerektiren **`Detaylı: Yatay`**, **`Dikey`** ve **`4'e Böl`** modları mobilde tamamen iptal edildi; mobilde yalnızca parmakla çalışan **`Seçerek Böl`** (kutu veya kenar sürükleme) ve **`Serbest böl`** kaldı (PC 5 modla aynen korunur).
  - `src/ui/workspace/paintSelToolbar.js` & `interactions.js`: Görsel Modu (Paint) sayfalarında mobilde varsayılan **`Seç`** (sayfayı rahat kaydırma / blok taşıma) modu eklendi; **`Dikdörtgen`** veya **`Serbest`** seçilince `paint-draw-touch` (`touch-action: none`) ile tek parmakla kesim yapılıp otomatik tekrar `Seç`e dönülüyor.
  - `src/main.js` & `src/styles/mobileModals.css`: Tüm parmakla çizim/kesim araçlarına (`.tool-split`, `.tool-lassoCrop`, `.tool-cover`, `.tool-erase`, `.paint-draw-touch`, `.crop-frame`, `.fsc-frame`) `touch-action: none` eklendi (çizim sırasında tarayıcı sayfayı kaydırmıyor).
- **Mobil Paint Ön-Ayar (8 Tutamaçlı Dikdörtgen + Kıvrımlı Spline Serbest) (19:38):**
  - `src/ui/workspace/mobilePaintAdjust.js` (yeni modül), `interactions.js`, `paintSelToolbar.js`, `src/styles/mobileModals.css`:
    - Yalnızca Mobil Mod'da (`isMobileUi()`), Görsel Modu'nda **`Dikdörtgen`** çizilip bırakıldığında hemen kesmek yerine 8 büyük (`38 px`) kenar/köşe tutamaçlı + ortadan kaydırılabilir çerçeve ve **`İptal | ✓ Kes`** barı açılıyor.
    - **`Serbest`** çizilip bırakıldığında çevre uzunluğuna göre otomatik **6–12 adet** seyrek nokta (`38 px` dokunma alanlı) yerleşiyor ve kapalı **Catmull-Rom eğrisi** ile birbirine bağlanıyor; herhangi bir noktayı içeri/dışarı çekince seçili alan pürüzsüz kıvrımla esniyor, ortasından tutup kaydırılabiliyor ve **`✓ Kes`** ile doğrudan o eğri kesiliyor (PC'de tek hamle hızlı kesim aynen korunur).
- **Mobil `Düzenle` 1. Satır Tek Şerit + Dokunmatik Renk Paleti (19:50):**
  - `src/ui/mobile/mobileAeBar.js`, `src/styles/mobileAe.css`, `src/ui/modals/richToolbar.js`:
    - 1. satır her zaman tek ince kaydırmalı şerit (`58 px`, 2 satıra bölünmez) ve yeni sırayla: **`B I U x² x₂` · `− 32 +` (`pt` kaldırıldı) · `🌈 Renk` · `Yazı tipi` · `🔗 Köprü` (ikon + yazı)**.
    - Renk düğmesine basınca masaüstü R/G/B kutusu yerine 1. satır **yerinde** soldan sağa kaydırılabilir dokunmatik renk şeridine dönüşüyor: **`←` · `×` (orijinal renk) · 13 büyük (`36 px`) tek-tık renk dairesi · `🌈` (isteğe bağlı özel renk)**. 36/36 test geçti.
- **Mobil `Düzenle` Dikey Ortalama + `18–28 px` Görsel Ölçekleme (19:55):**
  - `src/ui/modals/areaEditor.js` & `src/styles/mobileAe.css`: Yalnızca Mobil Mod'da `.ae-text-area` flex + `.te-doc { margin: auto 0 }` ile kısa metinler dikeyde tam ortadan başlayıp iki yana büyürken uzun metinler kesilmeden yukarı-aşağı kaydırılır; `zoomPlainText()` tüm bölümler için ortak orantılı görsel ölçekle yazıyı **`18 px – 28 px`** aralığında ekrana göre büyütür (PDF'teki gerçek punto ve satır düzeni %100 korunur). 36/36 test geçti.
- **Mobil `Sayfalar` Çekmecesi Yenilendi (20:06):**
  - `src/ui/sidebar/sidebar.js`, `src/ui/mobile/mobileSheets.js`, `src/styles/mobile.css`:
    - Sol kenar açma kulpu **`24×72 px`** görsel + **`44×100 px`** görünmez dokunma tamponuna büyütüldü.
    - Açık çekmece **`148 px`** genişliğe çıkarıldı (`SAYFALAR <` kesilmez, kaydırma çubuğu gizli, liste `touch-action: pan-y` ile parmakla akıcı kayar).
    - Üstte mobil **`Seç / Bitti`** toplu seçim modu (açınca dokunulan sayfalar seçilir, `Tümünü seç` + kırmızı `Topluca sil (N)` çıkar).
    - Her sayfa kartına **`⋯`** düğmesi eklendi → alttan açılan **Sayfa İşlemleri** (`Üste taşı · Alta taşı · Boş sayfa ekle · PDF / Görsel ekle · Sayfayı sıfırla · Sayfayı sil`); **`+ Sayfa Ekle`** de mobil alt menü açıyor. 36/36 test geçti.
- **Tarayıcı `confirm()` Kaldırıldı & Mobil Paint `Kes` Kalıcı Blok Yapıldı (20:15):**
  - `src/ui/modals/simpleModals.js` & `src/main.js`: Çirkin tarayıcı `confirm()` uyarısı (`Yeni PDF açılsın mı?`) hem PC hem mobilde uygulama içi modern **`askConfirmReplaceDoc`** penceresiyle değiştirildi.
  - `src/engines/image/scanRegionOps.js`, `mobilePaintAdjust.js`, `paintSelToolbar.js`, `interactions.js`, `main.js`:
    - `Görsel Modu` veya `Dikdörtgen`/`Serbest`/`✓ Kes` kullanıldığında aktifse **`Sadece Metin` (`textOnlyMode`) otomatik kapatılır** (kesilen görseller artık asla kilitli kalmaz, doğrudan taşınır).
    - Mobilde `✓ Kes` artık `keepCutout: true` ile kalıcı (`_scanOrigin.permanent = true`) blok üretip geri alma geçmişine işler — taşısan da taşımasan da, ardından 2. / 3. parçayı çizsen de kestiklerin kalıcı ve taşınabilir blok olarak sayfada durur (ilk taşındığında altındaki deliği açıp renk dolgu barını çıkarır). 37/37 test geçti.
- **`Biçim` Ortalama, Emoji Son Kullanılanlar & Depo Mobil Modal (20:20):**
  - `src/styles/mobileAe.css`: `Biçim` butonlarındaki `flex-direction: row !important; justify-content: center !important;` ile üst kenara yapışan metinler tam ortalandı.
  - `src/ui/modals/ae/aeSymbolCatalog.js`, `aeSymbolEmojiPop.js`, `src/ui/mobile/mobileAeBar.js`: Hem PC hem mobilde emojiler için **`Son Kullanılanlar`** (`pdfflow.recentEmojis`, 12 emoji) eklendi.
  - `src/styles/mobileModals.css`: `Boş Sayfalara Yerleştir` (`depotPackModal`) mobilde tamamen cilalandı; `.dp-margins-custom:not([hidden])` ile `Elle` seçilmeden gizli kalma hatası giderildi, `cm` kutuları ve tüm düğmeler `38–44 px` dokunmatik boyuta alındı, kaydırma çubuğu gizlendi. 37/37 test geçti.
- **Tüm Onay & Uyarı Pencereleri Modern Tasarım Sistemiyle Yenilendi (PC + Mobil, 20:52):**
  - `src/ui/common/modal.js`, `src/styles/modals.css`, `src/styles/mobileModals.css`, `ae/aeToolbar.js`, `simpleModals.js`, `storyConvertBar.js`, `bgLockBadge.js`:
    - `openModal` artık `tone: 'danger' | 'warn' | 'info'` destekliyor; tüm 8 onay/uyarı penceresine (`Değişiklikler kaydedilmedi`, `Yeni PDF açılsın mı?`, `Sayfaları Sil`, `Hızlı mod`, `Arka plan kilidi`, `Sonraki sayfa boşluğu`, `Yer kalmadı`, `Sayfa numarası`) üst renkli şerit, pastel dairesel uyarı ikonu, buzlu arka plan, net dolu kırmızı/mavi birincil butonlar ve yumuşak alt şerit eklendi. 50/50 test geçti.
