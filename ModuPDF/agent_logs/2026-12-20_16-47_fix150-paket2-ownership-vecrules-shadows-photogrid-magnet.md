# fix150 — Paket 2: Evrensel Sahiplik, vecRules Boyama Sırası, Kart Kenarlığı/Arka Plan Kilidi, Fotoğraf Izgarası ve Mıknatıs Zincir İtmesi
- **Timestamp:** 2026-12-20 16:47 (local time)
- **Agent / Session:** Antigravity (Paket 2 / `fix150`)
- **User Goal:** `20.12.2026.txt` ve 8a, 8b-1, 9, 10, 11 görsellerindeki kalan sorunları yalnızca evrensel PDF/geometri/model kurallarıyla çözmek:
  1. `MEB P3` telefon düzenlemesinde üst 3 sohbet balonunun + beyaz ekranın gri gövde altında kaybolması (Görsel 9-sol).
  2. `MEB P1`, `P3`, `P22` Modüler sayfalarda çift kopya blok/süsleme (`İNGİLİZCE` afişi, `COOK WITH LOVE`) ve kart düzenleyince süslemelerin (sol pembe şerit, doğum günü flama/balon/şapkaları) kaybolması (Görsel 8a, 8b-1, 9-sağ, 10).
  3. `School_Rules_Worksheet.pdf` S1'de sabitlenen beyaz kartın sol altından tekrar sürüklenebilmesi (Görsel 11).
  4. `6th Grade Student's Book Revision` S4'teki 7'li fotoğraf ızgarasının S1'deki gibi düzenlenebilir çok parçalı grup yerine tek kilitli `_diagram` bloğuna yutulması (`20.12.2026.txt` #5).
  5. `Mıknatıs` modunun 5–10 blokluk yığınlarda, PAD kenar temasında ve Story/eklenmiş bloklarda kilitlenmesi veya atlayıp bozulması (`20.12.2026.txt` #4).
- **Root Cause:**
  1. **vecRules boyama sırası:** `partBuilder.js`, `/G Do` içeriğini önce, tüm `vecRuleOps` çizimlerini ise **sonra** boyuyordu; dolu yuvarlatılmış dikdörtgenler (`dir: 'rr', fill: true`, örn. telefon gövdesi) kendisinden sonra çizilen ekran ve sohbet balonlarının üstüne basılıyordu.
  2. **Modüler çift sahiplik ve ters Z-sırası:** `_diagram` blokları tarafından sahiplenilen grafikler, örtüşen `box` bloklarının parçalarından (`p.excludeGfx`) hariç tutulmuyordu (ekran/önizleme/Düzenle/export çift çiziyordu). Ayrıca `orderBlockLayers`, kart dolgusunun **üstüne** sonradan çizilmiş (`paintSeq`) ve metin merkezini örtmeyen süslemeleri bile `behind = true` yapıp kart düzenlemesinde beyaz dolgunun altına gömüyordu; `diagramIslands` ise `>= 75%` oranında kendisiyle örtülü ve dışında metin olmayan beyaz kart altlığını (`MEB P1` kart 2) yutmadığı için aynı boyutta ikinci bir `box` bloğu doğuyordu.
  3. **Kart kenarlıklarının sahte filigran olması:** `extractWatermarks`, opak beyaz kartların hemen üstündeki soluk kenarlık çizgilerini (`!fill && stroke`) 14 pt boşluktan birbirine bağlayıp tek dev `535×676` `watermark` bloğu yapıyordu; `extractOuterFrames` ise kenarlıkla aynı konumdaki beyaz kart dolgusunu eşlemediği için bloklar ayrışıyordu. `setBlocksBgLocked` ayrıca örtüşen arka plan katmanlarını birlikte kilitlemiyordu.
  4. **Çoklu fotoğraf ızgarası:** `Revision P4` fotoğrafları `11×11` kutucuklar üzerinden `<= 2.5 pt` mesafeyle birbirine zincirlenip `diagramIslands` içinde tek `_diagram` bloğuna yutuluyordu.
  5. **Mıknatıs:** `interactions.js` ve `clamp.js`, Story/eklenmiş bloklardaki otomatik `b.free` yüzünden Mıknatıs'ı devre dışı bırakıyordu; `preOverlaps` `PAD=1.2` kaynaklı 1–2 pt'lik kenar temaslarında alt bloğu kilitleyip sürüklemeyi `dy = 0`'da donduruyordu; `jumpedOver` ise hareketli blokların üstünden atlayıp zincir itmeyi iptal ediyordu; `<= 12 pt` küçük boşluklar `Math.max(GAP=4, origGap)` ile gereksiz genişletiliyordu.
- **Changes Made:**
  - `src/engines/export/vecRules.js` — `classifyVecRules` & `vecRuleOpsSplit` eklendi: kendisinden sonra örtüşen grafiği olan dolu `rr` şekiller `under` (önce boyanır) veya hem önce hem sonra örtüşüyorsa `/G Do` içinde doğal PDF sırasında bırakılır.
  - `src/engines/export/partBuilder.js` — `vr.under` `/G Do`'dan önce, `vr.over` sonra boyanır; `part.excludeGfx` `dropSet`'e eklendi.
  - `src/engines/segmentation/diagramIslands.js` — Organik eğri/diyagonal çizgisiz `>= 2` ayrık raster fotoğraf ızgarası `_diagram` olarak yutulmaz (`clusterAtoms` + `badgeTemplate` yönetir); `>= 75%` ada altında kalan ve dışında metin bulunmayan kart altlıkları adaya dahil edilir.
  - `src/engines/segmentation/segment.js` — Örtüşen `_diagram` bloklarının sahiplendiği grafikler non-diagram parçalara `p.excludeGfx` olarak yazılır; `orderBlockLayers(blocks, textAtoms, gfx)` çağrılır.
  - `src/engines/segmentation/watermarks.js` — Opak kart kenarlıkları filigran sayılmaz; çoklu kart gölge zinciri koruması eklendi; `extractOuterFrames` eş konumlu nötr beyaz kart dolgularını çerçevesiyle eşler; `orderBlockLayers` kart dolgusu üstüne sonradan çizilmiş ve metin merkezini örtmeyen `_diagram` süslemelerini `behind` yerine `_extractedOverlay` yapar.
  - `src/engines/render/preview.js` — `sourceForms` önbellek anahtarına `part.excludeGfx` eklendi.
  - `src/core/areaObjects.js` — `splitPart`, `p.excludeGfx` içindeki grafikleri atlar (`748` satır).
  - `src/model/blockOps.js` & `src/ui/workspace/pageView.js` — `_extractedOverlay` blokları `zTier = 3` (düzenlenmiş kart üstünde, saf canlı metin `4` altında); `pageView` `excludeGfx` taşıyan parçaları temiz önizlemeyle çizer (`749` satır).
  - `src/model/bgLock.js` — `setBlocksBgLocked(..., true)` aynı alandaki (`>= %80`) `behind`/`watermark`/`_outerFrame` katmanlarını aynı `bgLockGroup` içinde birlikte kilitler.
  - `src/model/clamp.js`, `src/ui/workspace/interactions.js`, `src/core/freeOps.js` — `magnetAll` ile Story ve eklenmiş ön plan blokları Mıknatıs'a dahil edildi (`_userFree` ve arka plan katmanları hariç), `<= 6 pt` PAD kenar temasları dondurmadan zincir iter, `jumpedOver` yalnızca kuyruğu boş tekil yüksek/sabit engelde çalışır ve `<= 12 pt` küçük boşluklar genişletilmeden aynen korunur (`clamp.js` 745, `interactions.js` 748 satır).
  - `tests/fix150.test.mjs` — 6 yeni evrensel + gerçek PDF doğrulama testi eklendi.
- **Verification & Results:**
  - `node --test tests/fix150.test.mjs` — **6/6 passed**.
  - `node --test tests/*.test.mjs` — **896 total: 889 passed, 0 failed, 7 skipped** (eksik opsiyonel fixture PDF'leri).
  - Tüm düzenlenen JS dosyaları `<= 750` satır, `src/i18n/tr.js` ↔ `src/i18n/en.js` 1:1 anahtar uyumlu.
- **Next / Open Items:**
  - Paket 1 (`fix149`) + Paket 2 (`fix150`) tamamlandı; kullanıcının canlı PDF test geri bildirimi bekleniyor.
