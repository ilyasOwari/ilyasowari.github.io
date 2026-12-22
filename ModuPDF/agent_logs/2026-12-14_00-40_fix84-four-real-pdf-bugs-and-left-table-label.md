# fix84 — 4 Gerçek PDF Hatası: Çift Diyagram/Beyaz Silgi Deliği, Kutu İçi Metin Yutma, Tablo `✓` Şık Çalması, Hücre İçi Çizgi Takibi ve Sol Etiketli Tablo Genişlemesi

**Tarih:** 2026-12-14 00:40  
**Kapsam:** Tamamen evrensel kurallar — belge/sayfa/kelimeye özel hiçbir kural yok.

## Yapılan Değişiklikler

1. **Çift Diyagram Çıkarımı ve Renkli Poster Üzerine Beyaz Silgi Delikleri (Görsel 1 — Sayfa 22)**
   - `src/engines/text/irregularTable.js` (`separateIllustratedTableBlocks`): Mevcut `_diagram` veya `image` blokları tarafından zaten sahiplenilmiş grafik indeksleri (`alreadyOwnedGfx`) ve örtüşen diyagram alanları (`>= %70`) atlanır; ayrıca altında renkli dolgu zemini bulunan bölgeler için beyaz `p.erase` deliği açılmaz.
   - Gerçek PDF doğrulaması (Sayfa 22): 10 çift diyagram bloğu → **5 benzersiz diyagram bloğu**, şeftali poster üzerindeki 5 beyaz `erase` deliği → **0**.

2. **Diyagram Adalarının Yukarı Zincirleme Büyüyerek Ayrı Kutu İçindeki Metinleri Yutması (Görsel 2 — Sayfa 23)**
   - `src/engines/segmentation/diagramIslands.js` (`Pass C`): Metin yutma mesafesi büyüyen `isl.ub` yerine sabit `isl.coreUb` üzerinden ölçülür; ayrıca kendi ayrı çerçeveli kutusunda duran metinler (`isInSeparateBox`) komşu görsel adalarına yutulmaz.
   - Gerçek PDF doğrulaması (Sayfa 23): `I` çırpma teli görsel adası `y=425, h=161` → **`y=493, h=93`** (II/III/IV ile birebir hizalı); `Linda` ve `Myra` artık görsel `keepG` içine girmiyor (çift hayalet yazı giderildi).

3. **Gerçek Tablo Hücrelerinin `TRUE/FALSE` Şık Eşleştirme Tarafından Koparılması ve Hücre İçi Alt Çizgi Takibi (Görsel 3 — Sayfa 24)**
   - `src/ui/modals/areaEditor.js`: Şık eşleştirme (`isChoiceOptionToken`) bloğu gerçek tablo hücrelerini (`!(s.model && s.model.cell)`) hariç tutar; `✓` hücreleri artık kendi gerçek sütunlarında kalır.
   - `src/ui/modals/ae/aeTableSlots.js`, `aeTableOps.js`, `aeTableStruct.js`, `aeTableSnap.js`: Tek bir hücre içine oturan `innerTableDecos` (ör. `1---- / 2---- / 3----` alt çizgileri) `_cellCol` / `_cellRow` ile ait oldukları hücreye bağlanır; sütun/satır ekleme, silme, yer değiştirme ve Ctrl+Z/Ctrl+Y işlemlerinde hücreyle birlikte taşınır.

4. **Sol Etiketli (`A)`, `B)`, `1.`) Tablolarda Sağa Genişleme ve Çakışma Önleme (Görsel 4 — Sayfa 25)**
   - `src/ui/modals/ae/aeTableSlots.js` & `aeTableOps.js`: Tablonun sol kenarının hemen solunda ve tabloyla dikeyde örtüşen nesneler `leftOfTableObjs` olarak tespit edilir; bu durumda tablo `expandMode = 'right'` ile sağa doğru genişler (`A)` sabit kalır). Sağ marj dolup tablo sola kayarsa da `leftOfTableObjs` orijinal boşluğu koruyarak tablo ile birlikte sola kayar.

## Doğrulama
- Yeni testler: `tests/fix84FourRealPdfBugsAndLeftTableLabel.test.mjs` (`5/5` geçti — gerçek Sayfa 22 & 23 kontrolü dahil).
- İlgili tüm regresyon paketleri (`fix84`, `fix83`, `fix82`, `fix81`, `roadmapFaz4IrregularTables`, `fix54`, `fix55`, `fix57`, `fix58`, `fix64`, `tableStyle`, `tableLayout`): **71/71 geçti, 0 hata**.
- `OVER700: []` (tüm dosyalar `<= 700` satır).
- `I18N_SYNC: true (684 / 684)`.

### Ek Düzeltme (`48.` Soru Numarası)
- `src/engines/segmentation/diagramIslands.js:386`: Görsel çekirdeğinin (`isl.coreUb`) **dışında** duran tek başına soru numaraları ve şık harfleri (`48.`, `1.`, `A)`, `B)`, `C)`, `D)`) artık mesafe `<= 18 pt` olsa bile kilitli `_diagram` bloğuna yutulmaz; normal düzenlenebilir metin olarak kalır (`fix84` + `fix54` → `13/13` geçti).
