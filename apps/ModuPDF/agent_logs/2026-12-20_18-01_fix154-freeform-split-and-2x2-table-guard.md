# fix154 — Serbest Böl (Açık Kesim + Doğru Araç Çubuğu) ve Evrensel >= 2×2 Tablo Kuralı

- **Tarih / Saat:** 2026-12-20 18:01
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Kullanıcının Hedefi ve Çözülen Sorunlar
1. **"Serbest böl" (`Böl` araç çubuğu):**
   - `Serbest böl` butonuna basıldığında üstte yanlışlıkla `Kırp` çubuğu (`Klasik Kırp | Serbest Kırp | Şekle Göre Kırp`) açılıyordu.
   - Bir bloğun ortasından (ör. iki saat görselinin arasından) yukarıdan aşağıya veya soldan sağa açık bir bölme çizgisi çekildiğinde çizgi başlangıç noktasına kapanıp ortada ince bir üçgen şerit (sliver) kesiyor, bloğu iki parçaya bölmüyordu.
2. **Tek satırlık blokların sahte tabloya dönmesi ve hücrelerin taşması (`6. Sınıf İngilizce Yazılı Değerlendirmei.pdf` P1 vb.):**
   - Tek bir puan tablosu satırının (`Zaim Ayaz / Gümüş (292)` + `Sayfa 1 + / Sayfa 2 Tam` + 8 puan kutusu) solundaki 2 sarmalanmış satır, aralarındaki tek dikey çizgi yüzünden sahte `2×2` tabloya parçalanıyor; sağdaki 8 puan hücresi bu sahte tablonun ortasına binerek bozuk tablo çerçevesi ve `Özellikler: Tablo Stili` açıyordu.
   - Kullanıcı beklentisi: tek satırlık bloklar asla tablo sayılmamalı (gerçek tablo en az `2×2` olmalı) ve tüm hücreler kendi sütunlarına düzgün oturmalı.

## 2. Kök Nedenler
1. **`src/main.js:345` + `src/ui/workspace/splitToolbar.js`:** `setTool('lassoCrop', { freeSplit: true })` çağrısı `isCropTool('lassoCrop') === true` dalına düşüp `_freeSplitOnly` bayrağını kontrol etmeden `hideSplitToolbar(); showCropToolbar(this);` çalıştırıyordu.
2. **`src/ui/workspace/freeShapeCropTool.js` + `src/engines/image/maskCrop.js`:** `downLasso` her zaman çizimi kapalı poligon (`smoothLassoPoints` + `Z`) olarak kapatıyordu; ayrıca `punchOutSourceCanvas` kalan parçanın boş saydam kenarlarını kırpmadığı için yarım kesimde ikinci parça hâlâ tüm eski kutu boyutunda kalıyordu.
3. **`src/engines/text/textModel.js` (`hasInteriorSeparators`):** İki yan yana çok satırlı paragrafın arasında yalnızca dikey ayırıcı (`hasV`) bulunması (satırlar arasında hiçbir yatay çizgi olmamasına ve paragrafların üstten-alttan tek bir satır çerçevesiyle sınırlanmasına rağmen) `true` döndürüp satırları tek tek sahte tablo satırlarına parçalıyordu.
4. **`src/ui/modals/ae/aeTable.js`:** Tablo modu için `T.rowCount >= 2` zorunluluğu ve aynı yatay bantta tablo dışı kardeş hücre/satır çakışma denetimi yoktu.

## 3. Yapılan Evrensel Değişiklikler
- **[src/main.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/main.js)** (742 satır): `tool === 'lassoCrop' && this._freeSplitOnly` iken `CropToolbar` yerine `SplitToolbar` korunur; `Serbest böl`'den diğer bölme modlarına geçerken `opts.splitMode / opts.splitAxis` doğrudan aktarılır.
- **[src/ui/workspace/splitToolbar.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/workspace/splitToolbar.js)** (96 satır): `btns.free` aktiflik vurgusu, `splitFreeHint` ipucu ve `Serbest böl`'den `Seçerek Böl / Yatay / Dikey / ┼ Dörtlü` modlarına tek tıkla geri dönüş eklendi.
- **[src/engines/image/maskCrop.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/engines/image/maskCrop.js)** (582 satır):
  - Evrensel `isOpenCutStroke(pts, R)` ve `resolveFreeSplitStroke(rawPts, R)` eklendi: bloğu çapraz/dikey/yatay kesen açık çizgiler (uçları kenara tam değmese veya hafif kavisli olsa bile) otomatik olarak ilgili iki karşı kenara uzatılıp bloğu **Sol/Sağ** veya **Üst/Alt** iki tam yarıya böler; kapalı halka çizimleri yine kapalı kement olarak iç/dış ayırır.
  - `punchOutSourceCanvas` artık kalan parçanın boş saydam kenarlarını kırparak sıkı `rect` döndürür; `applyMaskCropToBlock` açık kesimde iki yarıyı üst üste bindirmeden `6 pt` temiz boşlukla ayırır.
- **[src/ui/workspace/freeShapeCropTool.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/workspace/freeShapeCropTool.js)** (377 satır): `_freeSplitOnly` modunda `resolveFreeSplitStroke` kullanılır; çizim sırasında açık kesimde yanıltıcı kapatma şeridi çizilmez, bırakınca iki yarı ve kesik mavi kesim çizgisi net biçimde önizlenir.
- **[src/engines/text/textModel.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/engines/text/textModel.js)** (651 satır): `hasInteriorSeparators` artık yatay satır ayırıcısı (`hasH`) yoksa, üstten ve alttan yatay çerçeveyle çevrili tek satır içindeki sarmalanmış çok satırlı hücreleri veya 2 satırlı yan yana çiftleri sahte tablo satırlarına parçalamaz.
- **[src/ui/modals/ae/aeTable.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/modals/ae/aeTable.js)** (112 satır): Evrensel **`preRowCount >= 2 && preColCount >= 2`** kuralı ve yatay bant / araya sıkışmış tablo-dışı satır çakışma koruması (`hasTableBandConflict`) eklendi.
- **[src/ui/modals/areaEditor.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/modals/areaEditor.js)** (695 satır): Geniş çok sütunlu tek satırlarda (`>= 6` kardeş hücre) 3 satırlı kısa hücreler (ör. 3 satırlı ad-soyad) aynı yatay satırda korunur ve hücreler kendi gerçek genişlikleriyle orantılı `flex` genişliği alır.
- **[src/i18n/tr.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/i18n/tr.js)** & **[src/i18n/en.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/i18n/en.js)**: `splitFreeHint` anahtarı 1:1 eklendi.
- **[tests/fix154.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix154.test.mjs)**: Yeni birim + gerçek PDF + satır/i18n güvenlik testleri eklendi.

## 4. Testler ve Doğrulama
- `node --test tests/fix154.test.mjs` ve hedefli testler geçti.
- Tam regresyon paketi `node --test tests/*.test.mjs`: **900 / 907 geçti, 0 hata, 7 skip** (`OVER750: []`, `I18N_SYNC: 1:1`).
- Gerçek `6. Sınıf İngilizce Yazılı Değerlendirmei.pdf` Sayfa 1'deki tüm puan tablosu satırlarında sahte tablo hücresi sayısı `0`, tüm 10 sütun hücresi eksiksiz tek satırda korunuyor.

## 5. Kalan Notlar
- Yok; her iki sorun da evrensel geometri/model kurallarıyla kapatıldı.
