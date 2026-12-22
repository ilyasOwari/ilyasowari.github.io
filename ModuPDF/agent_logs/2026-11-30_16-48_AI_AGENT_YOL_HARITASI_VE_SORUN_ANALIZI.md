# ModuPDF (PDF Flow by Owari) — Kapsamlı Hata Analizi, Mimari Teşhis ve 5 Fazlı Çözüm Yol Haritası

> **Hedef Kitle:** Bu belge, projeyi devralacak yapay zekâ kodlama ajanına (AI Agent) doğrudan verilmek üzere hazırlanmış tekil teknik spesifikasyondur. Tüm teşhisler `D:\Kullanıcı\Desktop\PDF Sorunlar` klasöründeki **23 ekran görüntüsü**, kullanıcının bildirdiği **6 kritik sorun** ve mevcut kaynak kodun doğrudan incelenmesine dayanmaktadır.

---

## 1. Proje Bağlamı, Mimari Harita ve Kesin Kurallar (Invariants)

- **Uygulama Nedir:** Tarayıcıda yerel (`http://127.0.0.1:4173/`), %100 çevrimdışı çalışan modüler PDF / `.docx` / görsel düzenleyici.
- **Teknoloji:** Saf ES2022 JS modülleri, derleme (build) adımı yok, UI framework yok (React/Vue yok). `src/` altında **210 dosya (~43.307 satır)**. Üçüncü parti kütüphaneler yalnızca `vendor/` altında (`pdf.js`, `pdf-lib`, `fontkit`, `onnxruntime-web`, `tesseract.js`); modeller/fontlar/sözlükler `assets/` altında.
- **Öncelik Sırası:** `1) Görsel doğruluk (çıktı orijinal gibi görünmeli) > 2) Düzenlenebilirlik > 3) Sadelik`.

### İhlal Edilmemesi Gereken Kurallar
1. **700 Satır Sınırı:** `src/` ve `assets/` altındaki her `.js`, `.mjs`, `.css`, `.html` dosyası **kesinlikle `<= 700` satır** olmalıdır.
   - *Dikkat — Sınıra yakın dosyalar:* `src/main.js` (698), `src/ui/modals/sectionEditorOps.js` (681), `src/ui/modals/sectionEditor.js` (659), `src/engines/text/applyEdit.js` (656), `src/engines/segmentation/segment.js` (651), `src/engines/ocr/pageDigitize.js` (644), `src/app/ocrScan.js` (644). Bu dosyalara yeni mantık eklerken yardımcı fonksiyonları yeni/ayrı alt modüllere çıkar.
2. **Sıfır Yeni Bağımlılık / Sıfır Ağ İsteği:** npm paketi, CDN veya harici API ekleme; `vendor/` içine dokunma.
3. **i18n Eşliği:** Kullanıcıya görünen her metin `t('key')` üzerinden gitmeli ve `src/i18n/tr.js` ile `src/i18n/en.js` anahtarları **1:1 aynı** olmalıdır (şu an 582 anahtar).
4. **No-op `"Uygula"` Kuralı:** `"Düzenle"` penceresini açıp hiçbir değişiklik yapmadan `"Uygula"`ya basmak sayfayı ve alttaki blokların konumunu piksel bazında değiştirmemelidir.
5. **Test Doğrulaması:** Her değişiklikten sonra proje kökünden `node --test tests/*.test.mjs` çalıştırılmalıdır (`node --test tests/` klasör formu kullanılmaz; şu an 292 test var, **0 hata** olmalı).

### Temel Modül Haritası
- **Uygulama Kabuğu:** `src/main.js`, `src/app/editCommands.js`, `src/app/fileImport.js`, `src/app/ocrScan.js`, `src/app/storyQueue.js`
- **Durum & Akış:** `src/core/session.js`, `src/core/controller.js`, `src/core/magnetFlow.js`, `src/core/cutSnap.js`, `src/core/imageStore.js`, `src/core/areaObjects.js`
- **Model:** `src/model/blockOps.js`, `src/model/areaOps.js`, `src/model/cropOps.js`, `src/model/boxShapes.js`
- **PDF & Segmentasyon:** `src/engines/pdf/interpreter.js`, `src/engines/pdf/detectStoryDoc.js`, `src/engines/segmentation/atoms.js`, `src/engines/segmentation/cluster.js`, `src/engines/segmentation/segment.js`, `src/engines/segmentation/mergeTextRuns.js`
- **Story Mod:** `src/engines/story/storyConvert.js`, `storyVisuals.js`, `storyPixels.js`, `storyShapes.js`, `storyHelpers.js`
- **Metin & Tablo & OCR:** `src/engines/text/textModel.js`, `textModelTables.js`, `applyEdit.js`, `fontAvail.js`, `src/engines/ocr/ocrRegion.js`, `pageStructure.js`
- **Arayüz:** `src/ui/ribbon/ribbon.js`, `src/styles/ribbon.css`, `src/ui/workspace/scissors.js`, `interactions.js`, `pageView.js`, `src/ui/modals/areaEditor.js`, `src/ui/modals/ae/*`, `src/ui/common/modal.js`

---

## 2. Objektif Mimari Teşhis (4 Ana Darboğaz)

Programda ufak kozmetik hatalardan ziyade **4 temel mimari darboğaz** birikmiştir:

1. **Story Mod'un Yanlış Belgelere Girmesi + RAM Patlaması (`22.jpg`: 9.8 GB RAM + Donma):**
   - `detectStoryDoc.js`, kenarda tek bir dikey öğretmen ismi (`rotatedTextAtoms >= 1`) ve 1 logo gören çok sütunlu testleri (`17.jpg`), kelime listelerini (`1.jpg`) ve çalışma kağıtlarını (`18.jpg`) Story Mod'a sokuyor.
   - Ardından `StoryQueue` (`src/app/storyQueue.js`) tüm sayfaları arka planda **UI iş parçacığında** peş peşe `2.2x` dev PNG'lere (`canvas.toDataURL('image/png')`) çevirip `ImageStore` ve `page.initial` snapshot'larında tutuyor. Çok sayfalı belgede RAM **9.8 GB**'a çıkıp tarayıcıyı kilitliyor.
2. **Dış Çerçevelerin Tüm Sayfayı Tek Bloğa Yutması (`11.jpg`, `16.jpg`, Madde 5):**
   - `clusterAtoms` (`src/engines/segmentation/cluster.js`) sayfa dış kenarlıklarını ve çapraz filigranları köşelerden birleştirip tüm sayfa boyutunda küme yapıyor; ardından `"intersectBox"` birleştirme döngüsü sayfadaki **bütün soruları, tabloları ve başlıkları tek bloğa yutuyor** (`11.jpg`) veya tüm blokların üstünde tıklamayı kapatan dev bir katman bırakıyor (`16.jpg`).
3. **"Düzenle"de Sahte Tablo/Şablon Algılama ve Eksik `rowspan`/`colspan` (`2.jpg`, `6.jpg`, `9.jpg`, `21.jpg`, `23.jpg`):**
   - `extractGridTable` geometri açılarını/çokgenlerini (`9.jpg`) ve yalnızca dikey çizgili sütun şemalarını (`6.jpg`) tablo sanıyor; `aePhotoGrid` normal bilgi kartlarını (`21.jpg`) rozetli fotoğraf ızgarası açıyor; buna karşılık gerçek birleşik hücreli MEB takvim tablosu (`23.jpg`) `rowspan`/`colspan` bilmediği için parçalanıyor.
4. **"Böl" (Makas) Aracının Çizimlere Takılıp İşlevsiz Kalması (Madde 6):**
   - `cutSnap.js` herhangi bir şekil veya görsele değen kesim çizgisini bloğun en dışına atıyor; `areaOps.splitArea` ise `p.src` dışındaki (`inserted`, Story Mod görseli, taranmış sayfa) blokları hiç bölemiyor.

---

## 3. Klasördeki 23 Görselin Tek Tek Kök Neden ve Çözüm Spesifikasyonu

| # | Görseldeki Sorun | Kök Neden (Dosya / Mantık) | Uygulanacak Kesin Çözüm |
| :--- | :--- | :--- | :--- |
| **1.jpg** | *Friendship / Vocabulary* listesi Story Mod'da ortalanmış ve satırlar üst üste binmiş | Kelime listesi Story Mod'a alınmış; `storyConvert.js` (188–195) benzer genişlikteki sol-hizalı satırları `isCentered` sanmış ve farklı renkli satırların (`pembe`/`siyah`) `F.oy` konumunu çakıştırmış. | (1) İki sütunlu düz kelime/test listelerini Story Mod'dan çıkar. (2) `storyConvert.js` içinde `isCentered` koşulunu daralt (sol `x0` hizalı satırları ortalama) ve dikey çakışan ardışık metin kutularını `y` yönünde koru. |
| **2.jpg** | Başlık kartında tablo yokken 5 sütunlu garip kutular ve dikey harfler (`N Ü R Ğ Ö K`) | Eğik `ÖĞRETMEN KONTROLÜ` yazısı `atoms.js` (48–57) içinde `Math.abs(by - cur.baseline)` farkından dolayı harf harf ayrı satırlara bölünmüş; `areaEditor.js` (318) yan yana duran parçaları tablo satırı gibi dizmiş. | (1) `atoms.js`'de açılı (`trm[1] != 0`) ardışık glifleri projeksiyon eksenine göre tek satırda topla (`storyHelpers.chainBaselineLines` yaklaşımı). (2) `areaEditor.js`'de `sideBySideRow` tablo olmayan başlık/logo şeritlerini 5 sütunlu ızgaraya çevirmesin. |
| **3.jpg** | Üst başlık çerçevesi taşınınca alttaki `"OKUYORUM ÖĞRENİYORUM"` yazısını örtüyor | Üst üste binen arka plan/çerçeve grafikleri ayrı ön-plan blokları olarak kalmış; metin katmanları grafik katmanlarının her zaman üstünde (`z-order`) tutulmuyor. | Üst üste binen metinsiz/çerçeve katmanlarını alt katmanda birleştir (`behind: true` veya metin bloklarının indeksini daima grafik bloklarından sonra tut). |
| **4.jpg** | Uzun görselli okuma metninde üst önizleme daracık, çift scrollbar var | `aeToolbar.js` (441) yan yana düzeni (`ae-side`) sadece kullanıcı yeni görsel/metin ekleyince (`insertSideMode`) açıyor. | Rozetli ızgara (`photoGridUi`) ve `lettering` hariç, görselli ve uzun metinli (`textArea` taşan veya yüksekliği > 320pt) bloklarda `"Düzenle"` otomatik olarak **Sol: Orijinal/Sahne Önizleme | Sağ: Metin Düzenleme** (`ae-side`) modunda açılmalı. |
| **5.jpg** | Ortalanmış/tireli soru paragrafında her satır ayrı paragraf (`➡`) olmuş | `cluster.js` (52–77) sol `x0` farkı (`> 6 * size`) ve satır sonu tire (`-`) / küçük harf devamını dikkate almadığı için ortalı veya daraltılmış satırları ayrı paragraf yapmış. | `buildParagraphs` içinde: satır sonu `-` ile bitiyorsa VEYA sonraki satır küçük harfle başlıyorsa VEYA ortak merkez eksenindeyse (araya görsel/büyük boşluk girmemişse) tek paragraf olarak birleştir; soru numarası (`1. `, `2- `) yeni paragraf başlatsın. |
| **6.jpg** | *Dil / Din / Tarih / Gelenek / Mimari* 5 sütunlu şema bozuk tabloya dönüşmüş | Yatay satır çizgisi olmayan 5'li dikey şerit/sütun yapısını `extractGridTable` (`textModelTables.js`) tablo sanıp metinleri parçalara bölmüş. | `extractGridTable`'da yatay kesintisiz iç satır çizgileri (`hGroups` içinde tablo eninin >= %70'ini kaplayan en az 3 iç/dış yatay çizgi) yoksa ızgara tablo olarak kabul etme; 5 sütunu bağımsız sütun kartları olarak işle. |
| **7.jpg** | `"Gelenek ve görenekler"` sağında `R G` filigran rozeti kalıntısı var | `extractWatermarks` (`segment.js` 588–611) `ARGE` filigranındaki dışta kalan küçük daireyi ayıklayamayıp metin kutusuna eklemiş. | `extractWatermarks` içinde filigran bileşeninin `18pt` yarıçapındaki aynı `Form XObject` (`sid`) veya düşük opaklık/soluk renkli küçük ikiz parçalarını da `wmGfx`'e dahil et. |
| **8.jpg** | Düzenle'de görünmez/silik `"TEMEL EĞİTİM GENEL MÜDÜRLÜĞÜ"` metni çıkıyor | Koyu metinle çakışmayan çok soluk arka plan filigran metni `extractWatermarks` filtresinden kaçmış. | `isPaleText` (`segment.js` 544) içinde koyu arka plan yoksa çok açık gri/yarı saydam (`lum > 185` veya `ca < 0.55`) tekrarlanan üst/alt/arka plan yazıları da filigran olarak ayıkla (veya beyaz kağıtta görünmeyenleri gizli/filigran say). |
| **9.jpg** | Geometri sorusundaki açı (`ABC`, `MKL`) ve altıgen (`120°`, `6 br`) lacivert tablo hücreleri olmuş | Çokgen/ışın çizgileri ve köşe harfleri `extractGridTable` / `sideBySideRow` tarafından tablo hücresi sanılmış; arka plan örneklemesi koyu rengi seçmiş. | (1) `extractGridTable` eğimli/diyagonal çizgilerin (`!axisBox && !isRect`) yoğun olduğu geometri şekillerini reddetsin. (2) Kısa tek-harf/derece etiketleri içeren diyagram bloklarında satırları ızgara hücresine zorlama ve `aeOcr` koyu çizgi rengini hücre arka planı yapmasın. |
| **10.jpg** | `MKL` üzerindeki açı şapkası (`^` / yay) Düzenle'de kayboluyor | Sembol PDF'te metin üstüne çizilen minik bir vektör yol (`path`) veya `ToUnicode` haritası eksik sembol glifi. | Vektörel açı şapkalarını (`w <= 32, h <= 10`) metin düzenleme sonrası koru veya kapsayan metnin üstünde konumlanmış sembol yollarını `glyphRecover` / Unicode birleştirici (`M̂KL` / korunan vektör ek) olarak sakla. |
| **11.jpg** | Bütün yazılı sınav kağıdı tek parça blok olmuş | Sayfayı saran dış çerçeve ve çapraz filigranlar `clusterAtoms` (`cluster.js` 118, 126–138) içinde her şeyi tek kümede toplamış. | Sayfa alanının >= %65'ini kaplayan kenarlık çerçevelerini kümelemeden önce ayır (`behind: true` arka plan bloğu yap); `clusterAtoms` bu dev çerçeveler üzerinden diğer blokları birleştirmesin. |
| **12.jpg** | Solda görseli olan blokta metin uzayınca görselin üstüne biniyor (`ERGTRES ERG`) | `applyEdit.js` blok içindeki görsellerin kapladığı yatay alanı "yasaklı bölge (exclusion rect)" olarak satır kırmaya vermiyor. | `applyEdit.js` / `layout.js` içinde, bloğun solunda/sağında `photo`/`img` parçası varsa, o görselin `y` aralığına denk gelen satırların kullanılabilir genişliğini (`availW`) görselin dış kenarına göre daralt (`L-wrap` metin akışı). |
| **13.jpg** | Taranmış sayfada `.........` boşlukları `"sere"`, `"mere"`, `"senenin"` diye okunmuş | OCR öncesi noktalı/çizgili dolgu satırları temizlenmediği için Tesseract/Paddle nokta dizilerini harfe benzetip sözlükten kelime uyduruyor. | `ocrPreprocess` / `ocrRegion.js`'de yatay nokta/alt-çizgi dizilerini (`>= 5` düzenli küçük nokta veya yatay çizgi) OCR öncesi maskele ve metne `......` / `______` olarak aktar; asla sözlük tahminine sokma. |
| **14.jpg** | Çerçeve içindeki ortalı `"THEME 2 - CLASSROOM LIFE"` Bold yapılınca sola kayıyor | `applyEdit.js` ortalı tek satır düzenlendiğinde kapsayıcı çerçeve merkezini (`container`) korumak yerine sol `x0` başlangıcını baz alıyor. | Kapsayıcılı/ortalı metinlerde (`model.align === 'center'` veya `container` içinde ortalı satır) düzenleme sonrası yatay konumu `container` merkezine göre yeniden ortala. |
| **15.jpg** | 20 satırlık eşleştirme tablosunda 4. ve 6. satırda sütunlar kaymış (`d` sola kaymış) | `extractGridTable` / `aeTableGrid` boş noktalı hücrelerde dikey sütun sınırlarını (`xs`) satır bazlı yanlış eşleştirmiş. | Tablo sütun sınırlarını (`xs`) tüm tablo dikey çizgilerinden sabit olarak al; bir hücre boş/noktalı olsa bile sütun indeksi `col` daima `xs[col] .. xs[col+1]` aralığına göre atanmalı (hücre kaydırma yasak). |
| **16.jpg** | Fen Bilimleri'nde dış çerçeve en üstte duruyor, iç sorular seçilemiyor | Sayfa/bölüm dış çerçevesi Normal Mod'da en üst `z-index` bloğu olarak eklenmiş. | Kapsayıcı boş dış çerçeveler (sayfa alanının >= %45'i veya içinde >= 2 bağımsız soru bloğu barındıran çerçeveler) daima `behind: true` ile blok listesinin en altına/arkasına yerleştirilmeli. |
| **17.jpg** | 2 sütunlu İnkılap Tarihi testi Story Mod'a girmiş, şıklar ve başlık üst üste binmiş | Kenardaki dikey isim (`rotatedTextAtoms >= 1`) + 1 logo `detectStoryDoc.js` eşiğini (`score >= 4`) geçirmiş. | `detectStoryDoc.js`'de çok sütunlu sınav/test kağıtlarını (`isExamOrMultiCol`: soru numaraları `1.`, `2.` + şıklar `A) B) C) D)` veya yüksek metin/düşük görsel oranı) kesin olarak Story Mod dışında tut. |
| **18.jpg** | *Mimar Sinan* ok işaretli maddeleri ortalanmış | `storyConvert.js` (188–195) satır merkezleri yakın diye sola hizalı maddeleri `isCentered = true` yapmış. | Ok/madde işaretli veya sol `x0` sapması `< 3pt` olan ardışık listelerde asla `align: 'center'` yapma; ok uçlarının sağındaki her maddeyi bağımsız sol-hizalı satır olarak tut. |
| **19.jpg** | 6'lı kavram kutularında `"Kapilülasyonla / rın / Kaldırılması"` ikiye bölünmüş ve pembe şerit rengi almış | Kutular arası kalın pembe bağlantı çizgisi arka plan sanılmış; aynı kutudaki kelimeler farklı satır gruplarına dağılmış. | Her yuvarlatılmış dikdörtgen kutuyu kendi iç metinleriyle izole konteyner olarak tut; kutu dışındaki kalın bağlantı çizgilerini kutu arka planı olarak örnekleme (`aeOcr.js` kutu alanı kontrolü). |
| **20.jpg** | 3×3 akış şemasında sağ üstteki 3 satırlı kutu 1. sırada çıkmış | `areaEditor.js` bölümleri saf `s.y` ile sıraladığı için 3 satırlı kutunun üst `y` koordinatı 2 satırlı sol kutudan 4pt yukarıda kalıp başa geçmiş. | Satır sıralamasında `Math.abs(a.cy - b.cy) < minH * 0.45` olan aynı yatay satır bandındaki kutuları (`row-band`) önce `y` bandına göre grupla, sonra her bant içinde soldan sağa (`a.x - b.x`) sırala. |
| **21.jpg** | *Toyberk Hoca* bilgi kartı yanlışlıkla "Rozetli Fotoğraf Şablonu" açmış | `areaEditor.js` (37–38) ve `aePhotoGrid.js` 2 görsel (logo + avatar) görünce şablon modunu tetiklemiş. | `aePhotoGrid` yalnızca gerçekten eşit/benzer boyutlu fotoğraf kartları + altında kısa rozet/etiket (`1, 2, 3` / `a, b, c`) bulunan tekrarlı ızgaralarda açılsın; içinde uzun gövde paragrafları (`textObjs` karakter toplamı > 120) olan bilgi kartlarında asla açılmasın. |
| **22.jpg** | **9.8 GB RAM + "Sayfadan çık" donması** VE altta harflerin düşmesi (`"l i ğ ft öb"`) | (1) `StoryQueue` tüm sayfaları arka planda durmadan yüksek çözünürlüklü PNG'ye çevirip belleği şişiriyor. (2) PDF alt-küme fontunda eksik glif olduğunda `avail.canDraw` düşüp karakterler görünmez oluyor. | (1) Otomatik arka plan kuyruğunu kapat; sayfa bazlı tembel (on-demand) dönüşüm + LRU bellek temizliği yap. (2) Eksik glif tespit edildiğinde (`canDraw === -1`) anında eşleşen yerel `.ttf` kütüphane fontuna (`guessLibraryFontId` / `Carlito`) düş, asla boşluk basma. |
| **23.jpg** | MEB İş Günü Takvimi tablosunda `I. Dönem` (dikey birleşik) ve tam genişlik başlıklar parçalanmış, siyah hücreler çıkmış | Tablo motoru `rowspan` ve `colspan` desteklemiyor; her satır-sütun kesişimini 1×1 zorluyor. | `extractGridTable` ve `aeTableGrid.js`'e gerçek `rowspan` / `colspan` (çizgi kesintisi kontrolü ile birleşik hücre sınırı) desteği ekle ve Düzenle'de CSS Grid (`grid-row: span N; grid-column: span M`) ile orijinal tabloyu birebir göster. |

---

## 4. Kullanıcının Ek 6 Maddesinin Mühendislik Spesifikasyonu

### Madde 1 — Story Mod Kasma / Donma / Arka Plan Kuyruğu Çözümü
- **Mevcut Hata:** `src/main.js` (194) belge açılır açılmaz `this.storyQueue.enqueuePages(tümSayfalar)` çağırıyor; kullanıcı 1. sayfada çalışırken arka planda 4., 5., ... sayfalar `2.2x` PNG olarak render edilip `ImageStore` ve `history`'yi dolduruyor (9.8 GB RAM).
- **Yeni Mimari (Tembel / On-Demand Dönüştürme):**
  1. Belge açıldığında **hiçbir sayfa arka planda otomatik PNG adalarına dönüştürülmez** (veya sadece 1. sayfa dönüştürülür). Diğer tüm sayfalar **anında orijinal PDF rasterıyla (`PageView`) sıfır gecikmeyle** görüntülenir.
  2. Kullanıcı başka bir sayfaya geçtiğinde veya o sayfaya tıkladığında yalnızca o tek sayfa dönüştürülür; dönüşüm sürerken sayfa üzerinde tıklamayı kilitleyen hafif `"Sayfa hazırlanıyor..."` katmanı gösterilir, fakat uygulama **asla donmaz**.
  3. Dönüşüm ölçeği (`scale`) makul bir piksel tavanıyla (`maxSide <= 1600px`) sınırlanır; görünüm dışı sayfaların büyük canvas/bitmap önbellekleri LRU ile boşaltılır.

### Madde 2 — `"ESC"` ile `"Düzenle"` Penceresinden Çıkış
- **Dosyalar:** `src/ui/common/modal.js`, `src/ui/modals/ae/aeToolbar.js`
- **Davranış:** `"Düzenle"` (`cls: 'ae'`) açıkken `Escape` tuşuna basıldığında:
  1. Aktif bir kırpma modu (`st.mode === 'crop'`), pan modu (`st.panMode`), OCR tarama modu veya açık sağ-tık/renk/link popover'ı varsa **önce sadece onu** kapat.
  2. Bunların hiçbiri açık değilse: değişiklik yapılmamışsa (`st.isDirty && !st.isDirty()`) `"Düzenle"`yi anında kapat; değişiklik yapılmışsa kısa bir onay penceresiyle sorup kapat.

### Madde 3 — Ribbon Taşma Sorunu (Yüksek DPI / Dar Pencere)
- **Dosyalar:** `src/ui/ribbon/ribbon.js`, `src/styles/ribbon.css`
- **Davranış:** `Ribbon.fit()` şu an `c1..c7` sınıflarını deniyor ama 1280px altı veya %125–%150 Windows ölçeklemelerinde `.rb-bar` yine de taşıp sağdaki ikonları (`Tara`, `Alanı eskiye döndür`) `overflow: hidden` yüzünden kesiyor.
- **Çözüm:** `c7` sonrasında da `barEl.scrollWidth > hostW` devam ediyorsa, `c8` sıkıştırma seviyesi (yalnızca ikon + daha kompakt grup boşlukları) ve son çare olarak `.rb-bar` üzerinde yatay kaydırma + sağ/sol kaydırma okları veya taşan sağ öğeler için `»` açılır menüsü ekle; hiçbir buton erişilemez hâle gelmesin.

### Madde 4 — Taranmış Sayfada (`flatScan`) `"Tara"` Demeden Seç / Kes / Kopyala / Yapıştır
- **Dosyalar:** `src/ui/workspace/interactions.js`, `src/app/editCommands.js`, `src/model/areaOps.js`
- **Davranış:** Sayfa taranmış görsel (`flatScan` veya tek büyük görsel blok) olduğunda kullanıcı `"Sayfayı tara"` (OCR) çalıştırmadan doğrudan fareyle dikdörtgen seçim (`marquee`) veya `"Böl"` aracıyla sayfa görüntüsünün istediği bölgesini seçebilmeli; seçilen bölgeyi **Kes (`Ctrl+X`), Kopyala (`Ctrl+C`), Yapıştır (`Ctrl+V`), Taşı veya Sil** yapabilmelidir.
- **Teknik Yol:** Seçilen alanın koordinatı sayfanın yüksek çözünürlüklü rasterından (`rasters.get` veya `page` görselinden) kırpılıp bağımsız `inserted: { type: 'image' }` bloğu olarak üretilir ve altındaki orijinal bölgeye doğal/beyaz silme yaması (`page.erase`) konur.

### Madde 5 — Tüm Sayfanın Tek Blokta Birleşmesini Engelleme
- **Dosyalar:** `src/engines/segmentation/cluster.js`, `src/engines/segmentation/segment.js`, `src/engines/segmentation/mergeTextRuns.js`
- **Kurallar:**
  1. Sayfa alanının >= %45'ini kaplayan dış kenarlık/çerçeve yollarını kümelemeye sokma (`behind: true` arka plan olarak ayır).
  2. `clusterAtoms` / `mergeColumnTextRuns` / `mergeAlignedBodyParagraphs` içinde **font ailesi, punto (> %15 fark), kalınlık, metin rengi veya arka plan kutusu rengi** değiştiğinde ve araya yatay çizgi / ayrı renkli şerit girdiğinde blokları **asla** tek blokta birleştirme.

### Madde 6 — Sonsuz Yetkili Yeni `"Böl"` (Makas) Aracı
- **Dosyalar:** `src/ui/workspace/scissors.js`, `src/core/cutSnap.js`, `src/model/areaOps.js`
- **Mevcut Sorun:** `snapCut` herhangi bir şekle/resme değen kesim çizgisini bloğun kenarına ittiği için kullanıcı istediği yerden bölemiyor; `splitArea` da `inserted` / Story Mod görsellerini kesmiyor.
- **Yeni Tasarım:**
  1. Grafiklere/çizgilere/kutulara takılan `snapCut(..., gfx)` engellemesi **tamamen kaldırılacak**.
  2. Yalnızca `textOnly: true` ile metin satırlarının dikey sınırları alınıp, imleç iki metin satırının arasından geçerken çizgi **iki satırın tam ortasına** yumuşakça hizalanacak (bir metin satırının tam üstünden geçiyorsa en yakın satır arasına snap edilecek, onun dışındaki her pikselde sonsuz özgürlük olacak).
  3. **Görsel ve Etkileşim Yenileme:** Sadece sağ-sol/yukarı-aşağı tam kesim veya L-kesim kolay, net bir makas kılavuzu (yatay/dikey tek çizgi + `Space`/`Tab` veya ikonla yön değiştirme + tek tıkla anında kesim) ile çalışacak; **hem normal PDF bloklarını, hem Story Mod görsellerini, hem `inserted` blokları, hem de taranmış sayfa arka planını** piksel bazlı olarak iki parçaya bölecek.

---

## 5. Uygulama Sırası (5 Fazlı İş Planı)

> Her faz sonunda `node --test tests/*.test.mjs` çalıştırılmalı, 700 satır sınırı (`src/`, `assets/`) ve `tr.js`/`en.js` anahtar eşliği doğrulanmalıdır.

- **Faz 1 — Performans, RAM Freni, Story Mod Kısıtlama ve Hızlı UX:**
  - `detectStoryDoc.js`: Çok sütunlu test / kelime listesi / ok-işaretli kağıtları Story Mod dışında bırak (`1.jpg`, `17.jpg`, `18.jpg`).
  - `storyQueue.js` + `src/main.js` + `imageStore.js` + `rasterCache.js`: Otomatik arka plan dönüşümünü kaldır -> **Anlık orijinal görünüm + tek sayfa on-demand dönüşüm + `"Hazırlanıyor"` kilidi + RAM/LRU sınırı** (`22.jpg` donması biter).
  - `storyConvert.js`: `isCentered` ve satır çakışması düzeltmesi (`1.jpg`, `18.jpg`).
  - `modal.js` + `aeToolbar.js`: `ESC` ile `"Düzenle"`den çıkış (`Madde 2`), uzun görselli blokta otomatik `ae-side` (`4.jpg`), `Ribbon` taşma düzeltmesi (`Madde 3`).
- **Faz 2 — Sonsuz Yetkili Yeni `"Böl"` Aracı & Taranmış Sayfada Doğrudan Kes/Kopyala/Yapıştır:**
  - `scissors.js` + `cutSnap.js` + `areaOps.js`: Engelleyici snap kaldır, satır arası ortalama snap + sınırsız kesim + `inserted` / Story Mod görseli bölme (`Madde 6`).
  - `interactions.js` + `editCommands.js`: Taranmış sayfada `"Tara"` demeden seçimden görsel kes/kopyala/yapıştır (`Madde 4`).
- **Faz 3 — Sayfa Segmentasyonu, Dış Çerçeveler ve Katman Sırası:**
  - `cluster.js` + `segment.js` + `mergeTextRuns.js`: Dış çerçeve ayrıştırma (`11.jpg`, `16.jpg`), stil/renk/çizgi değişiminde blok ayırma (`Madde 5`), çakışan grafik alt katmanı + metin üstte (`3.jpg`), filigran temizliği (`7.jpg`, `8.jpg`).
- **Faz 4 — Tablo Motoru (`rowspan`/`colspan`) ve Sahte Tablo/Şablon Engelleme:**
  - `textModelTables.js` + `aeTableGrid.js` + `areaEditor.js`: Sahte tabloları engelle (`2.jpg`, `6.jpg`, `9.jpg`), `aePhotoGrid` koruma (`21.jpg`), akış şeması bant sıralaması (`19.jpg`, `20.jpg`), gerçek `rowspan`/`colspan` ve sabit sütun eşleştirme (`15.jpg`, `23.jpg`).
- **Faz 5 — Metin, Font Kaybı, Paragraf, Görsel Sarma ve OCR Boşluk Koruması:**
  - `fontAvail.js` / `applyEdit.js`: Eksik glifte kütüphane fontuna zorunlu geçiş (`22.jpg`), sembol/şapka koruma (`10.jpg`), tire/küçük harf paragraf birleştirme (`5.jpg`), ortalı çerçeve hizası (`14.jpg`), görsel yanı metin daraltma (`12.jpg`), OCR nokta/çizgi boşluk koruması (`13.jpg`).
