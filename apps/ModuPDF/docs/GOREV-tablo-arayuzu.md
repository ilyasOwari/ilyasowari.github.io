# GÖREV: Düzenle > Tablo arayüzünün yenilenmesi

Önce kök klasördeki `AGENTS.md` dosyasını oku ve kurallarına uy. En önemlileri:
- Her adımda tek ve odaklı bir değişiklik yap.
- Her adımdan sonra `node --test tests/*.test.mjs` çalıştır.
- Hiçbir şey değiştirmeden "Uygula" sayfayı değiştirmemeli.
- Dosyalar ~700 satırı geçmemeli; geçerse yeni bir `aeTable*.js` dosyasına böl.
- Kullanıcıya görünen her metin `t('anahtar')` ile yazılmalı; anahtar `src/i18n/tr.js` VE `en.js` dosyalarına eklenmeli.
- Tablo ALGILAMA koduna (`textModel.js` `extractGridTable`, `aeTableGrid.js` ızgara bulma kısmı) DOKUNMA.

Aşağıdaki 6 adımı SIRAYLA yap. Her adım bitince dur, kullanıcı kontrol etsin.

---

## Mevcut durum (nerede ne var)
Tablo düzenleyici `src/ui/modals/ae/` altında. Hepsi `T` adlı ortak durum nesnesini paylaşır:
- `aeTable.js`: giriş noktası (`setupAeTable`). Diğer üç dosyayı sırayla kurar.
- `aeTableGrid.js`:
  - Izgarayı ve hücreleri kurar.
  - **Stil kalıpları** `STYLE_PRESETS` (~515. satır) burada; `orig`, `blue`, `green`, `red`, `purple`, `amberBox`, `scallopBox`, `minimal`.
  - Düzenle önizlemesinde hücre zeminlerini boyayan `applyLiveEditorTheme` (~528. satır) burada.
- `aeTableOps.js`:
  - Canlı yerleşim `syncColTable`. Bu, `mainGrid.edit.tableSpec` içine `presetKey`, `headerBg`, `bodyBg`, `altRowBg`… yazar (~138–165. satır).
  - Satır/sütun işlemleri: `insertColumnAt`, `insertRowAt`, `deleteColumn`, `deleteRow`.
  - Sütun yer değiştirme: `swapColumns(colA, colB)` ve sürükleyerek değiştiren `T.swapMode` (~236–297. satır).
- `aeTableChrome.js`:
  - Tablonun etrafındaki kontroller:
    - `colDelRow`: her sütunun üstündeki sil düğmeleri.
    - `colWidthRow`: altta "Sütun genişliği" −/+ düğmeleri.
    - `gridPlusLayer`: çizgilerin üstündeki **+ ekleme düğmeleri**. BUNLAR KALACAK.
    - `btnSwapCols`: "Sütunları değiştir" düğmesi.
    - `styleBar`: "Tablo Stili:" düğme şeridi (~200. satır).
- Dışa aktarma: `src/engines/export/partBuilder.js` (~365–395. satır).
  - `tableSpec`'e göre önce `bodyBg` ile tüm zemini boyar.
  - Sonra satır satır `headerBg` (0. satır) ve `altRowBg` (tek satırlar) ile boyar.
  - Sonra çizgileri çizer.
- Stiller: `src/styles/modals.css` (`.te-*` sınıfları).

---

## Adım 1: Satır ve sütun tutamaçları (sadece görünüm + seçme)
- Her sütunun ÜSTÜNE, tablonun dışına ortalanmış 3x3 noktalı bir "Seçenekler" tutamacı ekle.
  - Simge: `⠿` benzeri, ya da 9 küçük nokta ile CSS.
- Her satırın SOLUNA, tablonun dışına dikeyde ortalanmış aynı tutamaçtan ekle.
- Tutamaçlar hücre içeriğiyle ÇAKIŞMAMALI.
  - Tablonun dış kenarında, `gridPlusLayer` gibi ayrı bir katmanda dursunlar.
  - Konumları `T.syncColUi` / `rebuildColFrames` çağrıldığında güncellensin, mevcut + düğmeleri nasıl güncelleniyorsa öyle.
- Tutamaca tıklayınca o sütunun (ya da satırın) tüm hücreleri açık mavi bir renkle seçili görünsün.
  - Sınıf: `te-col-selected` / `te-row-selected`.
  - Sadece görünüm: hücre içi düzenleme kapanmaz, hiçbir şey kaydedilmez.
- Tek tıkla hücre düzenleme davranışı AYNEN kalsın. Toplu hücre seçimi EKLEME.

## Adım 2: Seçenekler menüsü
Tutamaca tıklayınca, tutamacın hemen yanında küçük bir menü açılsın.
- **Konum sabit:** menü açıldığı yerde SABİT kalır.
  - Tablo değişince, kayınca veya yeniden çizilince yer DEĞİŞTİRMEZ.
  - Sayfa koordinatıyla bir kez yerleştir, sonra güncelleme.
- **Ne zaman kapanır:** dışarı tıklanınca, Esc'e basılınca veya aynı tutamaca tekrar tıklanınca. Kapanınca satır/sütun seçimi kalkar.
- **Sütun menüsü:**
  - Sola taşı
  - Sağa taşı
  - Sil
  - Genişlik [ − ] [ + ]
  - Altta küçük gri yazı: "Bu sütundaki tüm hücreler etkilenir."
- **Satır menüsü:**
  - Üste taşı
  - Alta taşı
  - Sil
  - Yükseklik [ − ] [ + ]
  - Altta küçük gri yazı: "Bu satırdaki tüm hücreler etkilenir."
- **Kopyala YOK. Ekle YOK** (ekleme zaten çizgilerdeki + düğmeleriyle yapılıyor).
- İşlemler mevcut fonksiyonları kullanır:
  - Sil: `deleteColumn(i)` / `deleteRow(i)`. Silince menü kapanır.
  - Sola/Sağa taşı: `swapColumns(i, i-1)` / `swapColumns(i, i+1)`. Seçim taşınan sütunla birlikte gider, menü açık kalır. İlk/son sütunda ilgili düğme pasif olur.
  - Üste/Alta taşı: `swapRows(i, j)` henüz YOK.
    - `aeTableOps.js` içinde `swapColumns`'a benzer şekilde yaz: iki satırın hücre içeriklerini, hücre stillerini ve satır yüksekliklerini değiştirsin.
    - Sonra `T.swapRows = swapRows` diye dışa aç.
    - Başlık satırı (0. satır) da taşınabilir; kısıtlama koyma.
  - Genişlik −/+: mevcut sütun genişliği düğmelerinin (`colWidthRow`, `bindHoldRepeat`) yaptığı işi o sütun için yapar. Basılı tutunca tekrarlasın.
  - Yükseklik −/+: satırın en az yüksekliğini adım adım değiştirir.
    - Şu an satır yüksekliği içerikten hesaplanıyor (`rowEffHUi`). Satıra bir "en az yükseklik" değeri ekle: `T.rowMinH[r]`, varsayılan `null`.
    - `syncColTable` içinde `rowEffHUi[r] = max(içerik yüksekliği, rowMinH[r])` olsun.
    - İçeriğin altına inemez.
- Her işlemden sonra `T.syncColTable()` ve `commitSnap()` çağır (geri al çalışsın).
- Menüdeki tüm yazılar `t()` ile yazılsın, anahtarları tr/en'e ekle.

## Adım 3: Eski kontrolleri kaldır
Seçenekler menüsü çalıştıktan SONRA şunları kaldır:
- Sütun üstündeki sil şeridi (`colDelRow`).
- Alttaki "Sütun genişliği" şeridi (`colWidthRow`).
- "Sütunları değiştir" düğmesi ve sürükleyerek değiştirme modu (`btnSwapCols`, `T.swapMode` ve ilgili kod).

Dikkat:
- `gridPlusLayer` (+ ekleme düğmeleri) KALACAK.
- Kaldırdıktan sonra kullanılmayan değişkenleri ve fonksiyonları da sil, ama başka yerin kullandığı bir şeyi silme (rg ile ara).

## Adım 4: Solda "Özellikler" paneli
Düzenle penceresinde bir TABLO açıkken, tablonun SOLUNDA dar bir "Özellikler" paneli olsun.
- Düz metin veya görselde panel HİÇ görünmez.
- Pencere bu panel için genişlesin. 6–7+ sütunlu tablolarda tablo sıkışmasın.

İçeriği:
1. **Metin Hizalama**: 6 simge düğme, iki sıra.
   - Sola hizala, ortala, sağa hizala.
   - Üste hizala, ortaya hizala, alta hizala.
   - Seçili hücreye uygulanır. Bir satır/sütun tutamacı seçiliyse, o satır/sütundaki tüm hücrelere uygulanır.
   - Yatay hizalama: hücredeki paragrafların hizalama özelliği. Rich text tarafında paragraf hizalaması zaten varsa onu kullan, yeni sistem kurma.
   - Dikey hizalama: hücrenin içinde metnin konumu.
     - Hücreye `vAlign: 'top'|'middle'|'bottom'` ekle.
     - `syncColTable` yerleşiminde ve dışa aktarmada metnin y konumunu buna göre kaydır.
     - Varsayılan: orijinaldeki konum. Bunun için hiç dokunulmamış hücrede hiçbir şey değişmez.
2. **Tablo Stili**: Adım 5.

Paneldeki tüm butonlar seçili durumu (aktif) göstersin.

## Adım 5: Yeni stil sistemi = Kalıp + Renk
Mevcut `STYLE_PRESETS` yerine iki ayrı seçim olacak. Seçimler `tableSpec` içine `pattern` ve `color` olarak yazılır.

**Kalıp** (3 düğme):
- `sade`: satırlar sırayla normal, soluk, normal, soluk… (0. satır normal).
- `ust`: 0. satır KOYU, sonra soluk, normal, soluk, normal…
- `ustSol`: 0. satır KOYU ve 0. sütun KOYU (sol üst köşe de koyu), geri kalan hücreler satıra göre soluk, normal…

**Renk** (kutucuklar): Orijinal, Renksiz, Mavi, Yeşil, Kırmızı, Mor, Sarı, Tırtıklı.
- Her rengin üç tonu ve bir çizgi rengi olsun: `{ koyu, normal, soluk, cizgi }`.
  - Normal: beyaza yakın.
  - Soluk: çok açık renk.
  - Koyu: başlık için doygun açık renk. Koyu zeminde yazı okunur kalmalı, bu yüzden ÇOK koyu yapma.
  - Mevcut `blue` / `green` / … değerlerini temel al: `headerBg` → koyu, `altRowBg` → soluk, `bodyBg` → normal.
- `Renksiz`: tüm zeminler beyaz, sadece gri çizgiler (kalıp seçimi zemin üretmez).
- `Orijinal`: PDF'teki görünüm. Kalıp seçilmedikçe orijinal çizimi kullanır (bugünkü `orig` davranışı).
  - Orijinal + bir kalıp seçilirse orijinal renkleri ton olarak kullan.
- `Tırtıklı` ve `Sarı Kutu`: bugünkü `scallopBox` / `amberBox` çerçeve özellikleri korunsun.

Değiştirilecek yerler:
- `aeTableGrid.js` `STYLE_PRESETS`: kalıp ve renk tanımlarına çevir. Hücre rengini hesaplayan tek bir yardımcı fonksiyon yaz: `cellFill(pattern, color, r, c)`.
  - Bu fonksiyonu yeni küçük bir dosyaya koy, mesela `src/core/tableStyle.js`. Hem düzenleyici hem dışa aktarma kullanacak.
- `applyLiveEditorTheme`: her hücreyi `cellFill(...)` ile boyasın (satır bazlı değil, hücre bazlı, çünkü `ustSol` sütuna bakar).
- `aeTableOps.js` `tableSpec`: `pattern` ve `color` yazılsın.
- `partBuilder.js` 2. bölüm (başlık/zebra dolguları): satır döngüsü yerine satır×sütun döngüsü.
  - Her hücreyi `cellFill(...)` ile boya. Rengi `bodyBg` ile aynıysa atla, bugünkü gibi.
- **Eski kayıtlar bozulmasın:** `tableSpec.presetKey` olan (eski) belgeleri dönüştür:
  - `blue` → `{pattern:'ust', color:'mavi'}`.
  - `minimal` → `{pattern:'ust', color:'renksiz'}`.
  - `orig` → `{color:'orijinal', pattern:null}`.
  - Bu dönüşüm aynı görünümü versin.
- **Panelde görünüm:**
  - "Kalıp" başlığı altında 3 düğme: Sade / Üst vurgulu / Üst ve sol vurgulu.
  - "Renk" başlığı altında küçük önizleme kutucukları.
  - Kutucuk önizlemesi seçili kalıbı o renkle göstersin.
- Eski "Tablo Stili:" şeridini (`styleBar`) kaldır.

## Adım 6: Kontrol
- `node --test tests/*.test.mjs` geçmeli.
  - `cellFill` için kısa bir test dosyası ekle: `tests/tableStyle.test.mjs`. Her kalıpta birkaç hücrenin tonunu kontrol etsin.
- Elle kontrol (kullanıcıdan test PDF'i iste):
  - Tabloyu Düzenle'de aç, hiçbir şey yapmadan Uygula: sayfa AYNI kalmalı.
  - Her kalıp + birkaç renk: önizleme ile dışa aktarılan PDF aynı görünmeli.
  - Sütun sola/sağa taşı, satır üste/alta taşı, sil, genişlik, yükseklik: her biri geri alınabilmeli.
  - Menü açıkken tabloyu değiştir: menü yerinde sabit kalmalı.
  - Düz metin bloğunda Düzenle: Özellikler paneli GÖRÜNMEMELİ, pencere eski dar hâlinde kalmalı.
