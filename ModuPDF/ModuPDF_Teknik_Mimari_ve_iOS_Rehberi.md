# ModuPDF (PDF Flow by Owari) — Teknik Mimari, Yetenekler ve iOS / iPhone Dönüşüm Rehberi

> **Belge Amacı:** Bu rehber, ModuPDF (PDF Flow by Owari) masaüstü/web uygulamasının motor yapısını, tüm özelliklerini ve uygulamanın **iOS / iPhone** platformuna taşınması için gereken teknik + arayüz (UI/UX) adımlarını özetler. Bir yapay zekâ tasarım/geliştirme asistanına (ör. Gemini) doğrudan bağlam olarak verilebilir.

---

## 1. Genel Bakış ve Mimari Kimlik

- **Uygulama Adı:** ModuPDF (PDF Flow by Owari)
- **Çalışma Modeli:** **%100 İstemci Taraflı (Client-Side) ve Çevrimdışı (Offline-First).** Tüm PDF çözümleme, sayfa segmentasyonu, Story Mod ayrıştırma, OCR, metin/tablo düzenleme ve PDF/Word dışa aktarma işlemleri doğrudan kullanıcının cihazında çalışır; dosyalar hiçbir harici sunucuya yüklenmez.
- **Teknoloji Yığını:**
  - **UI ve Uygulama Katmanı:** Sıfır dış UI framework (React/Vue/Angular yok). Saf **ES2022 JavaScript Modülleri**, HTML5 **Canvas 2D**, **SVG**, `contenteditable` zengin metin editörü ve saf **CSS** (`base.css`, `ribbon.css`, `workspace.css`, `blocks.css`, `modals.css`).
  - **Özel İçerik Motorları:** `src/` altında **210** modüler kaynak dosya (toplam **~43.307** satır kod). Her kaynak dosya `<= 700` satır kuralıyla ayrı sorumluluklara bölünmüştür.
  - **Çoklu Dil:** Türkçe (`tr.js`) ve İngilizce (`en.js`) 1:1 eşleşen **582** arayüz anahtarı.
  - **Kalite Güvencesi:** Node.js `node:test` ile çalışan **292** otomatik birim ve entegrasyon testi.

### Klasör Mimarisi

| Klasör | Görevi |
| :--- | :--- |
| `src/app/` | Uygulama yaşam döngüsü, dosya içe aktarma (`fileImport.js`), komut yönlendirme, OCR tarama akışı, `StoryQueue` arka plan kuyruğu |
| `src/core/` | Durum ve tarihçe (`Controller`, `history.js`), oturum (`Session`), mıknatıs akışı (`magnetFlow.js`), sayfalar arası sığdırma (`crossPageFit.js`), `ImageStore`, `IndexedDB` otomatik kayıt (`autosave.js`) |
| `src/model/` | Blok/parça veri modeli, hizalama (`alignOps.js`), kırpma (`cropOps.js`), şekil şablonları (`boxShapes.js`), sayfa numaralandırma |
| `src/engines/pdf/` | Sıfırdan yazılmış PDF tokenizer/lexer (`lexer.js`), içerik akışı yorumlayıcısı (`interpreter.js`), seçici akış filtresi (`filter.js`), bozuk Unicode kurtarma (`glyphRecover.js`), sayfa boyutu eşitleme (`normalizePageSize.js`) |
| `src/engines/segmentation/` | Sayfa öğelerini atomlara ayırıp (`atoms.js`) satır, paragraf, sütun, liste, tablo, filigran ve rozetli fotoğraf ızgarası bloklarına kümeleyen motor (`segment.js`, `cluster.js`) |
| `src/engines/story/` | Canva / InDesign / resimli çalışma kağıdı ve karikatür PDF'lerini 4 aşamalı hibrit piksel+vektör boru hattıyla dönüştüren **Story Mod** motoru |
| `src/engines/text/` | Zengin metin mizanpajı (`applyEdit.js`), akıllı kutu büyütme/punto uydurma, 32 yerel font eşleştirme (`fontMatch.js`), ızgara ve şıklı tablo çıkarımı (`textModelTables.js`), onay kutuları |
| `src/engines/ocr/` | Çevrimdışı çift motorlu OCR (**PaddleOCR v5 ONNX** + **Tesseract.js**) ve taranmış sayfayı düzenlenebilir bloklara dönüştürme (`pageDigitize.js`) |
| `src/engines/import/` & `export/` | `.docx` Word içe/dışa aktarma (`docxImport.js`, `docxExport.js`), çoklu görsel içe aktarma, vektörel PDF derleme (`exporter.js`, `pageComposer.js`, `partBuilder.js`) |
| `src/ui/` | Şerit menü (`ribbon`), sol sayfa paneli (`sidebar`), sürekli kaydırmalı çalışma alanı (`workspace`), yüzer araç çubuğu (`floating`), sağ tık menüsü ve birleşik **"Düzenle" (`areaEditor`)** |
| `vendor/` & `assets/` | `pdf.js`, `pdf-lib`, `fontkit`, `onnxruntime-web`, `tesseract.js`, PaddleOCR ONNX modelleri (`det_v5_mobile.onnx`, `rec_latin_v5.onnx`), 32 adet `.ttf` açık kaynak font ve TR/EN frekans sözlükleri |

---

## 2. Programın Motoru Ne İle Kodlandı?

### A. Özel PDF Akış Yorumlayıcı ve Vektör Düzenleme Motoru (`src/engines/pdf/`)
- Piyasadaki çoğu web PDF aracı yalnızca PDF'in üzerine yeni çizim/not yapıştırır (`overlay`). ModuPDF ise **gerçek içerik akışı (Content Stream) seviyesinde** çalışır:
  - `lexer.js` ve `interpreter.js`, sayfanın ham PDF operatörlerini (`BT/ET`, `Tj/TJ`, `m/l/c/re/f/S`, `Do`, `cm`, `q/Q`, `W/W*`, `Form XObject` rekürsiyonu) tarar ve her glif ile vektör yolun tam UI koordinatını (`M` matrisi), rengini, fontunu ve çizim sırasını çıkarır.
  - `filter.js`, düzenlenen veya silinen metin/grafiklerin **yalnızca ilgili PDF operatörlerini** kaynak akıştan temizleyip gerideki arka planı, gradyanı ve illüstrasyonu bozulmadan korur.
  - Dışa aktarmada (`pdf-lib` + `fontkit`), düzenlenen metinleri orijinal veya gömülü TTF fontlarıyla yeniden vektörel olarak yazar; yer imlerini (outline), iç/dış bağlantıları (`/Link`) ve sayfa numaralarını korur.

### B. Akıllı Sayfa Segmentasyon Motoru (`src/engines/segmentation/`)
- Ham PDF gliflerini ve şekillerini mantıksal bloklara böler:
  - Sütunları yatayda birbirine karıştırmadan ayırır (`mergeTextRuns.js`).
  - Başlık + gövde paragraflarını, numaralı/madde işaretli listeleri, çoktan seçmeli (`a) b) c)`) soru tablolarını ve kenarlıklı ızgara tablolarını otomatik tanır.
  - Rozet + fotoğraf kartı dizilimlerini (`1-2-3`, `a-b-c`) tek bir düzenlenebilir fotoğraf ızgarası şablonu olarak algılar.

### C. Story Mod — Tasarım, Çalışma Kağıdı ve Karikatür Motoru (`src/engines/story/`)
Canva, InDesign ve yoğun grafikli eğitim/karikatür PDF'leri için geliştirilmiş 4 aşamalı hibrit motordur:
1. **Tablo & Kart Koruma (`storyVisuals.js`):** Gerçek veri tablolarını (ör. ders programı) ve çerçeveli soru kartlarını yerel modüler blok olarak korur; karikatür panelleriyle karıştırmaz.
2. **Vektörel Konuşma Baloncuğu Klonlama (`storyShapes.js`, `boxShapes.js`):** Eğrili, kuyruklu, çift konturlu veya yıldız patlaması (starburst/dikenli) baloncukların PDF yollarını normalize SVG yollarına çevirir; dikenli baloncuklarda yazılabilir iç çekirdeği daraltarak metnin kenar çizgilerine taşmasını önler.
3. **Kayıpsız PNG + 8-Bağlantılı Ada Ayrıştırma (`storyPixels.js`):** Metinler ve baloncuklar ayrıldıktan sonra kalan görseller tek geçişte şeffaf PNG olarak render edilir; dış kağıt rengi temizlenir; çok panelli karikatürler panellere ayrılır; sahneye hafifçe değen başlık şeritleri ve bağımsız karakter/ikonlar sahneden ayrıştırılarak ayrı taşınabilir katmanlar (`_storyVisual`) üretilir. Büyük belgeler arka planda `StoryQueue` ile kademeli dönüştürülür.
4. **Boyama Sırası (`_zOp`) ve İkon Gruplama:** Etiket/ikon çiftleri gruplanır; küçük rozet/etiketler ve konuşma baloncukları PDF boyama sırasına göre doğru katman düzeninde yerleştirilir.

### D. Çevrimdışı Çift Katmanlı OCR Motoru (`src/engines/ocr/`)
- **PaddleOCR v5 (`onnxruntime-web` WASM SIMD):** `det_v5_mobile.onnx` (~4.8 MB) ile metin tespiti, `rec_latin_v5.onnx` (~7.8 MB) ile satır okuma.
- **Tesseract.js (LSTM WASM SIMD):** İkinci doğrulama katmanı ve TR/EN frekans sözlükleriyle hibrit kelime füzyonu (`en-freq.txt.gz`, `tr-freq.txt.gz`).
- Taranmış düz görsel PDF'lerin tamamını düzenlenebilir metin, başlık ve tablo bloklarına çevirebilir (`pageDigitize.js`).

### E. İçeri ve Dışarı Aktarım (`src/engines/import/` & `export/`)
- **PDF Açma / Birleştirme:** `pdf.js` + `pdf-lib` ile şifre korumalı PDF desteği, çok sayfalı PDF'lerden seçmeli sayfa/aralık ekleme (hızlı JPEG küçük önizlemeli seçici pencere) ve dikey sayfa genişliği eşitleme.
- **Word (`.docx`) İçe ve Dışa Aktarma:** Harici kütüphane olmadan kendi ZIP/XML ayrıştırıcımız (`docxZip.js`) ile `.docx` belgelerini çok sütunlu ve tablolu sayfalara dönüştürür; tersine, PDF sayfalarını gerçek `<w:p>` ve `<w:tbl>` içeren düzenlenebilir `.docx` dosyalarına aktarır.

---

## 3. Programla Neler Yapabiliyoruz? (Özellik Özeti)

1. **Belge ve Sayfa Yönetimi:**
   - PDF, `.docx` (Word) ve resim (`PNG`, `JPG`, `WebP`, `SVG`, `GIF`, `BMP`, `AVIF`) dosyalarını açma veya mevcut belgeye sürükle-bırak ile ekleme.
   - Çok sayfalı PDF'lerde görsel önizlemeli **sayfa/aralık seçici** ile yalnızca istenen sayfaları başa, sona veya sürüklenen araya (mavi cam çizgi göstergesiyle) ekleme.
   - Sayfaları yeniden sıralama, döndürme, boş sayfa ekleme, toplu sayfa silme, sayfa yapısı/boyutu ayarlama, otomatik sayfa numaralandırma.
   - **Beyaz Sayfa / Zemini Kaldır**, **Öncesi / Sonrası** anlık karşılaştırma ve **Sayfayı Sıfırla**.

2. **Çalışma Alanı Blok ve Katman İşlemleri:**
   - **Mıknatıs Akışı (Magnet Flow)** ve **Sayfalar Arası Geçiş:** Bir blok büyüdüğünde veya silindiğinde alttaki blokları otomatik itme/yukarı çekme ya da **Serbest Mod** ile piksel hassasiyetinde konumlandırma.
   - **4 Kademeli Katman Sıralama:** Bir öne getir, bir arkaya gönder, en öne getir, en arkaya gönder.
   - **Hizalama ve Düzen:** Ortala, sola/sağa/üste/alta hizala, eşit aralıkla dağıt, kart boyutlarını eşitle, blokları birleştir / çöz.
   - **Makasla Bölme (`tool:split`), Kırpma (`crop` / serbest kement `lassoCrop` / şekilli kırpma `shapeCrop`), Silgi (`erase`) ve Alanı Eskiye Döndür (`restoreArea`).**
   - Sağ tık menüsü + fare imleci konumuna yapıştırma + harici pano (`Ctrl+V`) görsel/metin yapıştırma.

3. **"Düzenle" Birleşik Sahne ve Metin Editörü (`areaEditor`):**
   - **Görsel Sahnesi:** Blok içindeki görselleri, desenleri ve metin kutularını ayrı ayrı seçme, taşıma, boyutlandırma, **Görseli Değiştir**, **Rötuş** (parlaklık/kontrast/doygunluk), kırpma ve katman sıralama.
   - **Zengin Metin Editörü:** Orijinal font veya 32 yerel font, punto, kalın/italik/altı çizili/üst-alt simge, metin ve arka plan rengi, satır/harf aralığı, hizalama, onay kutusu (kare/daire/kutu ekleme), bağlantı (link) ekleme, **Stili Temizle** (*Tüm biçimi sıfırla* veya renk/kalınlık/satır başını koruyarak *Yazı tipini ve aralıkları eşitle*).
   - **Özel Şablonlar:**
     - **Rozetli Fotoğraf Izgarası (%80 Sahne / %20 Metin):** Sağa/sola/araya/alta yeni şablon kartı ekleme ve tek tıkla akıllı `1-2-3` / `a-b-c` sıralama.
     - **Tablo Editörü:** Satır/sütun ekleme-silme, hücre hizalama (9 yön), hazır tablo renk ve şerit temaları.
     - **Doğru/Yanlış (TRUE/FALSE) Satır Takibi:** Soru metni 2+ satıra uzadığında karşısındaki seçenek kutularının hizalı kayması.

4. **OCR ve Dışa Aktarma:**
   - Seçili alanı OCR ile tarama veya taranmış sayfayı tamamen dijitalleştirme.
   - Belgeyi **Word uyumlu fontlara** dönüştürme, **PDF olarak kaydetme** ve **Word (`.docx`) olarak dışa aktarma**.

---

## 4. iOS ve iPhone'a Uygun Hale Getirmek İçin Neler Yapmak Gerekiyor?

### Mimari Karar: Neden Hibrit Native (`Capacitor` / `WKWebView` + Swift Köprüsü)?
- ModuPDF'in gerçek değeri `src/engines/` ve `src/core/` içindeki **~30.000 satırlık saf JavaScript PDF/Story/Segmentasyon/Word motorudur**.
- Apple'ın kendi `PDFKit` kütüphanesi operatör bazlı içerik akışı düzenleme, Story Mod piksel ada ayrıştırma ve `.docx` dönüştürme yapamaz; motoru Swift'e baştan yazmak aylarca sürer ve aynı doğruluğu vermez.
- **En doğru mimari:**
  1. Motor katmanı (`src/engines/`, `src/model/`, `src/core/`) **%95 oranında değişmeden** korunur.
  2. Uygulama **Capacitor** (veya özel Swift `WKWebView` + `WKURLSchemeHandler`) içine paketlenir.
  3. **UI katmanı (`src/ui/` + CSS)** iPhone ekranına özel dokunmatik ve tek el kullanımına uygun yeni bir mobil kabukla değiştirilir.
  4. Dosya seçimi, kamera tarama, paylaşma ve OCR hızlandırma için **Swift Native Köprüleri** eklenir.

---

### Çözülmesi Gereken 6 Kritik iOS / WebKit Teknik Kısıtı

1. **Canvas Bellek ve Piksel Sınırı (Çok Kritik — Jetsam Çökmesini Önleme):**
   - **Sorun:** Masaüstünde `PageView` (`src/ui/workspace/pageView.js`) sayfa başına `36 MP` (`~144 MB`) tavan kullanıyor ve görünür tüm sayfaları canvas'ta tutuyor. iOS WebKit'te tek bir `<canvas>` için pratik güvenli sınır **16.7 MP**'dir (4096×4096 civarı) ve tüm sekme için RAM limiti aşıldığında iOS uygulamayı sessizce kapatır (*Jetsam kill*).
   - **Çözüm:**
     - iOS ortamında `PageView.scale` tavanını `12 MP` (veya `maxDim <= 2800px`) ile sınırla.
     - `StoryConvert` içinde `effScale` tavanını iOS'ta `1.6x` (`maxSide = 1600px`) yap.
     - Görünüm alanından (`viewport`) çıkan sayfaların `<canvas>` genişlik/yüksekliğini `0` yapıp GPU belleğini serbest bırak (`unloadOffscreenPages`), ekrana geri gelince `RasterCache`'ten hızlıca yeniden çiz.

2. **OCR ve WASM Multi-Threading (`COOP/COEP` ve Apple Vision Fırsatı):**
   - **Sorun:** `onnxruntime-web` ve `tesseract.js` çoklu iş parçacığı (`SharedArrayBuffer`) için COOP/COEP başlıkları ister (`coi-serviceworker.js`), ayrıca 13 MB ONNX modeli + WASM mobil RAM'i zorlar.
   - **Çözüm (2 Aşamalı):**
     - *Hızlı çözüm:* `WKURLSchemeHandler` üzerinden yerel dosyaları `Cross-Origin-Opener-Policy: same-origin` ve `Cross-Origin-Embedder-Policy: require-corp` başlıklarıyla sunmak veya iOS'ta `ort` tek-iş-parçacıklı (`numThreads = 1`) moda geçmek.
     - *En iyi iOS çözümü:* iOS 16+ cihazlarda yerleşik **Apple Vision Framework (`VNRecognizeTextRequest`)** için küçük bir Swift eklentisi yazmak. Böylece OCR **0 MB ek model boyutuyla**, internet gerektirmeden ve iPhone Neural Engine üzerinde 10 kat hızlı çalışır; çıkan kelime koordinatları doğrudan mevcut `pageDigitize.js` / `ocrRegion.js` hattına beslenir.

3. **Dokunmatik Etkileşim (Mouse / Hover / Sağ Tık Dönüşümü):**
   - **Hover Bağımlılığı:** Şu an `ae-img-actions` (*Görseli değiştir / Rötuş*), sayfa kenarı `+` butonları ve tutamaçlar `:hover` ile veya küçük fare hedefleriyle çalışıyor. iPhone'da hover yoktur — bu butonlar **blok seçili olduğunda** görünür olmalıdır.
   - **Sağ Tık Menüsü:** Masaüstü sağ tık (`contextmenu`) yerine **Uzun Basma (Long-Press, 400ms) + Haptic Titreşim** ile alttan açılan **iOS Action Sheet / Bottom Sheet** menüsüne geçilmeli.
   - **Tutamaç Boyutları:** `8px` köşe tutamaçları parmakla tutulamaz; görsel boyut küçük kalıp dokunma alanı (`::after` veya şeffaf hit-area) en az **44×44 pt** yapılmalı.
   - **Kaydırma vs. Sürükleme Çatışması:** Tek parmakla boş alanda kaydırma (scroll), iki parmakla yakınlaştırma (**Pinch-to-Zoom** — `workspace` yakınlaştırmasını `app.zoom` ile bağlayarak veya CSS transform önizleme + yeniden render ile), seçili bloğun üzerine basılı tutup sürükleyince blok taşıma davranışı ayrılmalıdır (`touch-action: none` yalnızca aktif tutamaç/seçili blok üzerindeyken).

4. **iPhone Sanal Klavye ve `contenteditable` Yönetimi:**
   - **Oto-Zoom Engelleme:** iOS Safari, `font-size < 16px` olan odaklanmış `contenteditable` alanlarında ekranı otomatik yakınlaştırır ve düzeni bozar. Mobil editörde metin giriş katmanı mantıksal ölçeklemeyle `>= 16px` veya `visualViewport` kilidiyle yönetilmelidir.
   - **Klavye Üstü Araç Şeridi (Keyboard Accessory Bar):** Klavye açıldığında ekranın yarısı kapanır; `window.visualViewport` olayını dinleyerek kalın/italik/renk/punto/hizalama/tamam düğmelerini **doğrudan klavyenin hemen üstüne** sabitlemek gerekir.

5. **iOS Dosya Sistemi, Paylaşım ve Kamera Entegrasyonu:**
   - Gizli `<input type="file">` yerine native **`UIDocumentPickerViewController`** (iCloud Drive / Dosyalarım).
   - `Info.plist` içinde `CFBundleDocumentTypes` tanımlayarak WhatsApp, Mail veya Safari'deki PDF/DOCX dosyalarında **"ModuPDF ile Aç"** desteği.
   - Dışa aktarma (`PDF` / `.docx`) için `<a download>` yerine **`UIActivityViewController`** (AirDrop, WhatsApp, Dosyalara Kaydet, Yazdır).
   - **Kamera ile Tarama:** iPhone'un yerleşik **`VNDocumentCameraViewController`** modülünü bağlayıp çekilen ders notu/kitap sayfasını otomatik perspektif düzeltmeli PDF/görsele ve ardından OCR ile düzenlenebilir bloğa dönüştürme.

6. **Kalıcı Depolama (IndexedDB Riski):**
   - iOS Safari/WKWebView, cihaz depolaması azaldığında `IndexedDB` verilerini temizleyebilir. Aktif belgeler (`autosave.js`) iOS'ta native **`Application Support` / `Documents`** dizinine binary olarak yazılmalıdır.

---

### iPhone İçin Arayüz (UI/UX) Dönüşüm Taslağı

Masaüstündeki **Üst Ribbon + Sol Sidebar + Çok Pencere Modal** düzeni 375–430px genişliğindeki iPhone ekranına sığmaz. Önerilen mobil yerleşim:

1. **Üst İnce Çubuk (`Safe Area Top` uyumlu, ~48px):**
   - Sol: Dosya / Geri, Sayfa Sayısı rozeti (dokununca alttan Sayfa Çekmecesi açılır).
   - Sağ: Geri Al (`Undo`), İleri Al (`Redo`), Ara (`Find`), Paylaş/Dışa Aktar.
2. **Tam Ekran Çalışma Alanı (Canvas / Bloklar):**
   - Ekranın %80–85'ini kaplar; Pinch-to-Zoom ve dikey sayfa kaydırma destekler.
   - Blok seçildiğinde bloğun hemen üstünde kompakt yüzer kapsül (`Düzenle | Sil | Kırp | ...`) ve iOS Haptic geri bildirim.
3. **Alt Bağlamsal Araç Çubuğu (`Bottom Bar` + `Safe Area Bottom`):**
   - Hiçbir şey seçili değilken: `Ekle (+)` · `Sayfalar` · `Zemin/Akış` · `OCR/Tara` · `Dışa Aktar`.
   - Blok seçiliyken: `Düzenle` · `Kırp` · `Katman` · `Hizala` · `Sil`.
4. **"Düzenle" Mobil Tam Ekran Editörü (`Sheet`):**
   - Masaüstündeki geniş yan yana/üst-alt bölünme yerine iPhone'da **iki modlu veya katlanabilir** tam ekran sayfa:
     - **Görsel ağırlıklı bloklar / Rozetli ızgara:** Üstte tam genişlik sahne önizlemesi + alttan sürüklenebilir çekmece (`Sheet`) içinde metin/rozet listesi.
     - **Metin düzenleme aktifken:** Klavye açıkken üstte küçük canlı önizleme şeridi + ortada rahat metin alanı + klavyenin hemen üstünde yatay kaydırılabilir biçimlendirme şeridi (`B I U | Renk | Punto | Aralık | Onay Kutusu | Stili Temizle`).
5. **Sağ Tık ve Ayar Pencereleri -> iOS Bottom Sheet:**
   - Tüm alt menüler (`Stili Temizle`, `Sayfa Ekle`, `Katman`, `Tablo Özellikleri`) parmak başparmak erişimine uygun alttan kayarak açılan yuvarlatılmış paneller (`border-radius: 18px 18px 0 0`) olmalıdır.

---

### Aşamalı Uygulama Yol Haritası

- **Faz 1 — Çekirdek Adaptasyon & Capacitor İskeleti:**
  - Capacitor projesi oluşturma, `src/engines/`, `src/model/` ve `src/core/` modüllerini olduğu gibi bağlama.
  - iOS canvas RAM sınırı (`12 MP` cap + görünmeyen sayfa canvas temizliği) ve tek-iş-parçacıklı WASM/OCR ayarı.
- **Faz 2 — Native iOS Köprüleri:**
  - `UIDocumentPicker` (Dosya Aç/Birleştir), `UIActivityViewController` (PDF/DOCX Paylaş), `Application Support` kalıcı kayıt, `VNDocumentCameraViewController` (Kamera Tarama) ve opsiyonel `VNRecognizeTextRequest` (Apple Vision OCR).
- **Faz 3 — iPhone Dokunmatik & Mobil UI Katmanı:**
  - Responsive CSS (`@media (max-width: 768px)` + `env(safe-area-inset-*)`), Bottom Bar, Sayfa Çekmecesi, Long-Press Action Sheet, Pinch-to-Zoom ve 44×44pt dokunma hedefleri.
  - Mobil Tam Ekran "Düzenle" Editörü ve `visualViewport` klavye üstü araç şeridi.
- **Faz 4 — Testflight & Performans Optimizasyonu:**
  - iPhone SE / iPhone 15 Pro / iPad ekran boyutlarında gerçek cihaz bellek (Instruments Jetsam) ve Story Mod hız testi, App Store yönerge kontrolü.

---

## 5. Gemini ile iPhone Arayüzü Tasarlarken Kullanabileceğin Hazır Prompt

Aşağıdaki metni bu belgeyle birlikte Gemini'ya gönderebilirsin:

> *"Ekteki `ModuPDF_Teknik_Mimari_ve_iOS_Rehberi.md` belgesindeki mevcut motoru (`src/engines/*`, `src/core/*`, `src/model/*`) hiç bozmadan, bu uygulamayı iPhone (iOS) için Capacitor tabanlı bir mobil uygulamaya dönüştürmek istiyorum. Bana saf HTML/CSS/ES2022 JS ile uyumlu: (1) iPhone Safe Area uyumlu tam ekran Workspace + Bottom Bar + Sayfa Çekmecesi yerleşimini, (2) Uzun basma Bottom Sheet menülerini, (3) `visualViewport` ile klavye üstüne yapışan mobil 'Düzenle' (Area Editor) arayüzünü ekran ekran tasarla ve CSS/bileşen yapısını çıkar."*
