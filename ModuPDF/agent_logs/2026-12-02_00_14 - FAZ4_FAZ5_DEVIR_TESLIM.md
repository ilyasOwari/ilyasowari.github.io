# PDF Flow by Owari — Devir Teslim Belgesi (Faz 1–3 Özeti, Faz 4–5 Yol Haritası)

> Çalışma klasörü: `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`
> **`d:\Owari Apps\PDF Flow by Owari` klasörüne ASLA dokunma.** (Shell varsayılan CWD'si orası; her komut `Set-Location "f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari"` ile başlamalı.)

## 0. Değişmez Kurallar
- Her `.js/.mjs/.css/.html` dosyası **<= 700 satır**. `src/main.js` 697 satırda: **oraya satır ekleme**, yeni mantığı ayrı modüle koy.
- Yeni npm bağımlılığı yok. `src/i18n/tr.js` ve `en.js` anahtarları birebir eşit kalmalı (şu an 599/599).
- Her fazın sonunda: `node --test tests/*.test.mjs` (**0 fail**; şu an 341 test, 338 geçer, 3 skip), 700 satır kontrolü (`OVER700: []`), i18n eşitliği (`I18N_SYNC: true`).
- Önceliklerin sırası: **1) Bölümler dağılmasın / iç içe girmesin, 2) Metin düzenlenebilirliği.**
- Kullanıcıyla Türkçe, kısa konuş.
- Testlerde `analyzePage` öncesi `await loadStd14().catch(() => null)`; `FontCache` için `new FontCache(workDoc.context)`; `loadPdfLib` `{ doc }` döndürür.
- PowerShell'de `rg` yok; `Select-String` kullan.

## 1. Şu Ana Kadar Yapılanlar

### Ön çalışma
- iOS/iPhone uyarlama rehberi ve program yetenekleri belgesi hazırlandı. Motor: tarayıcı tabanlı JS (pdf-lib, pdf.js, kendi içerik yorumlayıcısı `interpreter.js`, segmentasyon, OCR).
- Kullanıcı hataları düzeltildi: Story Mode donmaları/kuyruk, ESC ile Düzenle'den çıkış, geniş Ribbon, taranmış sayfada seçip kesme, tablo "Uygula" sonrası küçülme, DOCX görsel/tablo okuma, metin üst üste binmesi (`scanRegionOps.js`, `aeTable*.js`, `photoOps.js`, `storyConvert.js`, `aeRowSync.js`, `pageDigitize.js`, `docxMedia.js`, `docxImport.js`, `storyQueue.js`, `controller.js`, `storyHelpers.js`).

### Faz 1 — Birleştirme Kuralları ve Dış Çerçeve (BİTTİ)
- Sütun/çok soru/hibrit dış çerçeveler (`< %45` sayfa alanı) soyuluyor (`_outerFrame`).
- Satır/blok birleştirme: kalın/italik/font/punto/yapısal başlangıç sert durak, araya giren grafik durak, **en çok 14 satır** tavanı.
- Dosyalar: `atoms.js`, `watermarks.js`, `cluster.js`, `mergeTextRuns.js`, `segment.js`, `storyHelpers.js`. Test: `tests/roadmapFaz1MergeAndFrames.test.mjs`.

### Faz 2 — Kilitli Diyagram Adaları (BİTTİ)
- Koordinat ızgarası, vektör düzenek, matematik formülü: tek parça `_diagram: true`, `editable: false`; iç etiketler/tikler (`<= 8pt`) içeri alınır. `Düzenle`, PDF/Word çıktısı ve Story Mode'da korunur; `Çöz`/`ungroup` ile açılır.
- Dosyalar: `diagramIslands.js` (yeni), `segment.js`, `watermarks.js`, `partBuilder.js`, `preview.js`, `areaObjects.js`, `docxExport.js`, `blockOps.js`, `storyVisuals.js`. Test: `tests/roadmapFaz2DiagramIslands.test.mjs`.

### Faz 3 — Sıfır Ghost (BİTTİ)
- `interpreter.js`: `sh` operatörü `/BBox` veya `/Coords` (tip 2/3) ile gerçek sınır kutusu üretir (`resolveShadingBox`); `atoms.js` shading'i `fill` sayar.
- `watermarks.js`: opak görsel + kısa etiketler (GÜNEŞ/DÜNYA/AY) artık filigran sayılmaz.
- `pageModes.js`: `heavyVectors` yalnızca grafikler sayfanın `>= %42` alanına yayılıyorsa `flatBg` yapar (tek yoğun diyagram sayfayı ghost yapmaz).
- `orphanInk.js` (yeni): piksel tabanlı sahipsiz mürekkep tespiti, `PageView.render()` içinde seçilebilir görsel bloğa terfi; `_strippedFrames` `segment.js → session.js` ile taşınır.
- `scanRegionOps.js`: `punchOriginRect` ghost/backdrop bloğun `b.erase` listesini de deler; `canExtractGhostRegion` eklendi. `interactions.js`: her sayfa modunda, blok olmayan görünür mürekkep üstüne kutu çizince kesilebilir görsel oluşur.
- Test: `tests/roadmapFaz3ZeroGhost.test.mjs` (5/5).

## 2. Faz 4 — Düzensiz Tablolar (YAPILACAK)

**Hedef (kullanıcı):** Düzensiz tablolarda sağlam çözüm; çözemiyorsak tabloyu düz görsel kabul edip metni aynı koordinatlarla üstüne oturt. Görsel tablolarda satır/sütun ekleme olmasın ama bozulmasın. Tabloya giren görseller (ör. dinamometre çizimi) tabloya/bloğa dahil edilmemeli; "Uygula" sonrası görsel silinmemeli, tıklanamaz ghost olmamalı.

İlgili dosyalar (satır sayıları kontrol edildi): `src/engines/text/textModelTables.js` (568), `src/core/areaObjects.js` (538), `src/engines/export/partBuilder.js` (615), `src/engines/ocr/ocrTableBuilder.js` (393), `src/ui/modals/ae/aeTable*.js` (hepsi < 500), `src/core/tableLayout.js`, `src/core/tableStyle.js`, `src/model/areaOps.js` (280), `src/engines/export/docxTables.js`. **`extractGridTable` konumunu `Select-String -Pattern extractGridTable -Path src -Recurse` ile bul.**

Adımlar:
1. **Tablo adayı reddi:** `extractGridTable` içinde aday kart/ızgara, içinde (veya ona bitişik hücrede) vektör/raster illüstrasyon (`gfx.kind === 'image'` veya karmaşık path kümesi, `_diagram` adası) barındırıyorsa tablo üretme; illüstrasyon ayrı seçilebilir blok kalsın, metin hücreleri ayrı blok/tablo olsun.
2. **Düzensiz tablo ölçütü:** birleşik hücre (rowspan/colspan), eşit olmayan ızgara, `> %25` hücre boş veya hizasız, hücre başına metin taşması gibi sinyallerle `irregular` bayrağı hesapla.
3. **Görsel destekli tablo modu (`_imageTable`):** `irregular` ise tablo çizgileri/dolguları sayfadan tek görsel olarak kırp (Faz 3'teki kırpma + `page.erase` mantığı; çift gösterim olmasın), her hücre metnini aynı koordinatta kilitli `inserted` metin kaplaması olarak ekle. Satır/sütun ekle-sil devre dışı; hücre metni düzenlenebilir; taşma yok (metin sığdırma).
4. **"Uygula" regresyonu:** `aeTable*.js` Uygula akışı tabloyu küçültmemeli, tablo içindeki görseli silmemeli; görsel ayrı blok kalmalı ve seçilebilir olmalı (`photoOps.fitBack` + `areaObjects.decomposeBlocks` yolunu kontrol et).
5. **Dışa aktarım:** PDF (`partBuilder.js`) ve DOCX (`docxTables.js`/`docxExport.js`) `_imageTable`'ı görsel + metin kaplaması olarak yazsın.
6. **Test:** `tests/roadmapFaz4IrregularTables.test.mjs` — (a) illüstrasyonlu kart tablo olmaz, (b) düzensiz ızgara `_imageTable` olur, hücre metni koordinatta kalır, (c) Uygula sonrası boyut ve görsel korunur, (d) export hata vermez.

## 3. Faz 5 — Böl Aracı ve Çarpışma Kalkanı (YAPILACAK)

**Hedef (kullanıcı):** Böl tek seferde hem yatay hem dikey bölebilsin (`┼`); iki satır arası dışında her yerden serbestçe bölünsün; kutu çizerek bir alanı ayırma; düzenleme sonrası metin/blok iç içe girmesin.

İlgili dosyalar: `src/ui/workspace/scissors.js` (284), `src/model/areaOps.js` (280, `splitArea`), `src/ui/workspace/interactions.js` (marquee `split` aracı, ~513 satır — dikkat), `src/model/clamp.js` (321), `src/engines/image/scanRegionOps.js`.

Adımlar:
1. **Tek tık 4 yönlü bölme:** `scissors.js`'e `┼` modu: tek tıkta hem yatay hem dikey kesim çizgisi; `splitArea`'ya `{ cutX, cutY }` ile blok 4 parçaya ayrılır. Kesim satır içine denk gelirse glyph/satır sınırından ayır (iki satır arası ise tam ortaya yapış; başka yerde serbest).
2. **Kutu çizerek ayırma:** sürükle-dikdörtgen → seçilen alanı ayrı blok olarak çıkar (`areaOps` + `eraseArea`; Faz 3'teki marquee kesim mantığını yeniden kullan), çevresi 2–4 parçaya düzgünce bölünür.
3. **Makas görünümü:** daha orijinal bir imleç/çizgi stili; çizgi önizlemesi hem yatay hem dikey gösterilsin.
4. **Çarpışma kalkanı `resolvePostEditCollisions`:** `clamp.js` veya yeni `src/model/collisions.js` içinde; her düzenleme/uygula/taşıma sonrası çakışan bloklar (tablo, metin, görsel; `_diagram`/`_ghostBg` hariç) aşağı/yana itilir, `storyConvert.resolveVerticalTextOverlaps` ve `aeRowSync.adjustEnclosureAndSibs` mantığıyla uyumlu; sayfa sınırını aşmaz; Undo tek adımda geri alır (`Controller.commit`).
5. **Test:** `tests/roadmapFaz5SplitAndCollisions.test.mjs` — (a) `┼` bölme 4 parça üretir ve metin kaybı yok, (b) satır içi bölme glyph sınırında, (c) kutu ayırma doğru bloğu çıkarır, (d) çakışan iki blok düzenleme sonrası ayrılır, undo geri alır.

## 4. Doğrulama Komutları
```powershell
Set-Location "f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari"
node --test tests/*.test.mjs
node -e "import('node:fs').then(async fs=>{const path=await import('node:path');const over=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(['node_modules','vendor'].includes(e.name)||e.name.startsWith('.'))continue;const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.(js|mjs|css|html)$/.test(e.name)){const n=fs.readFileSync(p,'utf8').split(/\r?\n/).length;if(n>700)over.push({p,n})}}})('.');console.log('OVER700:',JSON.stringify(over));const {default:tr}=await import('./src/i18n/tr.js');const {default:en}=await import('./src/i18n/en.js');console.log('I18N_SYNC:',JSON.stringify(Object.keys(tr).sort())===JSON.stringify(Object.keys(en).sort()))})"
```

## 5. Sıra ve Tahmini Risk
1. Faz 4 adım 1, 4 (illüstrasyon ayrımı, Uygula regresyonu) — düşük risk, yüksek kullanıcı etkisi.
2. Faz 4 adım 2–3, 5 (`_imageTable`) — orta/yüksek risk; export testleri şart.
3. Faz 5 adım 4 (çarpışma kalkanı) — önce bu, çünkü Böl ve düzenleme güvenliğini sağlar.
4. Faz 5 adım 1–3 (┼, kutu ayırma) — orta risk; `interactions.js` satır sınırına dikkat, yeni mantığı modüle taşı.
