# fix120 — FİNAL görsel hatalar (Adım 2)

Tarih: 2026-12-17 23:55 (Europe/Istanbul) · Uygulama: ModuPDF by Owari (v 1.0) · Taban: fix119

## Kural notları
Genel düzeltmeler (PDF adı/sayfa/koordinat yok), OCR yok, gerçek metin canlı kalıyor, yeni bağımlılık yok, i18n değişmedi (tr/en 1:1 korunuyor), tüm dosyalar ≤750 satır.
Owari'nin gözlemi (yazı altındaki beyaz kutular / dikişler şeffaflıkla ilgili olabilir) doğrulandı: 4, 3, 16 numaralı ekran görüntülerinin ortak kökü, başka parçaların kaynağıyla çakışan parçaların opak (kâğıt renkli) önizleme olarak çizilmesiydi; 11'in kökü yarı saydam (alpha 153) balonun hizasız kırpılmasıydı.

## Madde madde
| Görsel | Yeniden üretildi | Kök neden → düzeltme | Doğrulama |
|---|---|---|---|
| 4.jpg (Enpara, yazı altı beyaz kutular) | Evet | `_diagram` alt küme (keep) parçaları ve metin dışı çakışan parçalar opak önizleme ile filigranı örtüyordu → `subsetPartTransparent` (blockState.js) + çakışma şeffaflığı tüm parça türlerine (pageView.js) | Headless ekran görüntüsü (filigran kesintisiz) |
| 3.jpg (5. Sınıf Cevap s1, "Answer" çevresi çizgiler kesik) | Evet | Aynı aile: opak kutu parçası çizgilerin üstüne boyanıyordu → aynı düzeltme | Headless ekran görüntüsü |
| 16.jpg (ELT ARENA s11 rakamlar, s13 kırmızı kutular kesik) | Evet | Aynı aile (opak grup/diagram parçaları) → aynı düzeltme | Headless ekran görüntüsü (s11, s13) |
| 11.jpg (8th Grade s9 balon/fotoğraf dikişi) | Evet | Story parçaları tamsayı ada kutusuna yerleşiyor, kırpma ise cihaz pikseline floor/ceil ediliyordu (~0.4pt kayma, yarı saydam balonda beyaz dikiş) → `islandCropPlace` (storyPixels.js; worker + ana iş parçacığı) | Headless (dikiş pikseli 207,238,241 → ~149,218,223; çok silik 1px iz kalabiliyor) + birim test |
| 17.jpg (ELT ARENA s15 "A mountain…", kontur yok) | Evet | Canva konturu, dolgunun altında koyu kopya glif olarak çiziyor; Story tekilleştirme yalnızca üst kopyayı tutuyordu → `outlinesUnder` + `storyOutlineStroke` (PDF'nin kendi kontur rengiyle textStroke) | Headless (kontur var, orijinalden biraz ince) + birim test |
| 6.jpg (8th Grade s2, QR + fotoğraf birleşik) | Evet | diagramIslands birleşim kutusuyla büyüyordu; beyaz "Unit Summary" etiket yaması köprü oluyordu → üye temaslı BFS, kâğıt beyazı yama köprü olamaz (diagramIslands.js) | Blok çıktısı (önce: 172×189 tek ada; sonra: 2 ayrı QR + ayrı fotoğraf) + headless render + gerçek PDF testi |
| 13.jpg (8.2 Worksheet s2, kelime bankası çapraz birleşme) | Evet | uniformLines/columnRuns kademeli satır parçalarını üst üste yığıyordu → `spreadRows.js` koruması (blockMerges.js, mergeTextRuns.js) | Blok çıktısı (önce 37pt yüksek 2 satırlık bloklar; sonra 11 tek satır parça) + gerçek PDF testi; varsayılan render zaten aynı görünüyor |
| 1.png (1.pdf Düzenle, "geri dönüştürmek" hücresi kırılıyor) | Evet | Şerit (container) içindeki tek satır metne hiç büyüme alanı verilmiyordu → `aeContainerGrow.js` (konteyner içinde, komşu metne girmeden; sağa yaslı metin sola büyür) | Headless davranış: "a" yazınca `te-lb` eklenmiyor + birim test |
| 5.jpg (8th Grade s1, UNIT arkası gri kutu) | Hayır (fix119'da zaten yok) | Şeffaflık düzeltmesi bu aileyi de kapsıyor | Headless render |
| 2.jpg (6th Grade Revision, şablon gri gölge) | Hayır (sayfa bulunamadı) | Ertelendi | — |

## Değişen dosyalar
src/ui/workspace/pageView.js (699), src/model/blockState.js (43), src/engines/story/storyPixels.js (339), src/engines/story/storyPixelWorker.js (141), src/engines/story/storyConvert.js (703), src/engines/story/storyHelpers.js (528), src/engines/segmentation/diagramIslands.js (458), src/engines/segmentation/spreadRows.js (yeni, 36), src/engines/segmentation/blockMerges.js (593), src/engines/segmentation/mergeTextRuns.js (330), src/ui/modals/ae/aeContainerGrow.js (yeni, 34), src/ui/modals/areaEditorObjects.js (657), tests/fix120FinalVisualFixes.test.mjs (yeni, 117), tests/tools/segdbg.mjs (yeni geliştirici aracı, 13).

## Testler
Kutu: 691 test, 680 geçti, 0 hata, 11 atlandı.
