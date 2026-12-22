# fix156 — Tek Satır Düzenle Erken Kırılma Düzeltmesi ve Story Mod Arka Plan Hızı

- **Tarih / Saat:** 2026-12-20 18:56
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Kullanıcının Hedefi ve Çözülen Sorunlar
1. **`Düzenle`'de 2–3 harf ekleyince alt satıra inip sayfada yan yana kalması (`Timetable` → `TimetableAA`):**
   - Tek satırlık metinlere (özellikle Story/eklenmiş başlık ve etiketlere) 2–3 harf eklenince `Düzenle` kutusu metni hemen 2. satıra kırıyor (`TimetableA\nA`), ancak sayfada yan yana tek satır çiziliyor ve kapatıp tekrar açınca düzeliyordu.
2. **Story Mod'da normal `"Hazırlanıyor…"` yüklemesinin sayfada gezerken çok yavaşlaması / durması:**
   - Kullanıcı sayfalarda gezinirken veya tıklarken arka plan Story dönüşümü neredeyse hiç ilerlemiyordu.

## 2. Kök Nedenler
1. **`src/ui/modals/sectionEditor.js` + `src/engines/text/applyEdit.js`:**
   - `SectionEditor.wallPx()` tek satırlık serbest metinlerde bile CSS `max-width` duvarını metnin ilk dar genişliğine (`model.area.right - model.area.left`, ör. `"Timetable"` genişliği) kilitliyordu; `s.maxGrowX` genişleme boşluğunu dikkate almıyordu.
   - `applyEdit.js` içinde `singleTight` yalnızca `cell/container` için çalıştığından serbest tek satırlık metinlere boşluk + kelime eklendiğinde (`"Timetable AA"`) `canGrowX` genişleme izni olmasına rağmen `layoutText` metni erken satır kırıp `lineEndAt` döndürüyordu.
2. **`src/app/storyQueue.js` + `src/engines/story/storyScheduler.js`:**
   - Her kaydırma/tıklama/tuş (`noteActivity()`) `_trickleTimer`'ı iptal edip başa sarıyordu.
   - `_makeYieldHook`, zaten işlenmekte olan arka plan sayfasının içinde her aşama ve görsel adası arasında (sayfa başına 15–30 kez) `interactionGate.waitUntilIdle(550..700 ms)` bekleyerek kullanıcı gezinirken tek bir sayfayı 15–30 saniyeye uzatıyordu.
   - `detectDeviceBudget` `maxAutoPages` sınırı (`mid: 7, high: 14`) çok düşüktü ve `onNavigate` sayacı yeterince sıfırlamıyordu.

## 3. Yapılan Evrensel Değişiklikler
- **[src/ui/modals/sectionEditor.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/modals/sectionEditor.js)** (745 satır): `maxGrowW` seçeneği eklendi; `syncLineBreaks()` içinde tek satırlık serbest metinler `areaW + maxGrowW` (ve editör iç genişliği) sınırına kadar canlı olarak genişleyip erken kırılmadan tek satırda kalır.
- **[src/ui/modals/areaEditor.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/modals/areaEditor.js)** (703 satır): Tek satırlık, tablo hücresi olmayan ve satır sonu kırılımı bulunmayan bölümlerin gerçek genişleme boşluğu (`singleLineMaxGrowW(s)`) `SectionEditor`'a aktarılır (çok satırlı paragraflar ve tablo hücreleri dokunulmaz).
- **[src/engines/text/applyEdit.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/engines/text/applyEdit.js)** (702 satır): Serbest tek satırlık metin (`!cell && !container && !sharedPanel && !badge`) `canGrowX` izni dahilindeyse (`<= 360 pt`) tek satırda genişler ve sahte `lineEndAt` üretmez; sıkışık kutularda normal sarmalama korunur.
- **[src/app/storyQueue.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/app/storyQueue.js)** (536 satır):
  - `noteActivity()` artık `_trickleTimer`'ı sıfırlamıyor.
  - `_makeYieldHook` yalnızca akıcı 1 karelik `yieldToUi()` nefesi veriyor, işlenmekte olan sayfayı her tıklama/kaydırmada 550–700 ms dondurmuyor.
  - `onNavigate()` yeni sayfaya geçerken `_trickleCount = 0` sıfırlayarak ileri gezintide arka plan hazırlamanın durmasını engelliyor.
- **[src/engines/story/storyScheduler.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/engines/story/storyScheduler.js)** (287 satır): `interactionPauseMs` `550/700/900 ms → 140/180/260 ms` indirildi, `maxAutoPages` `14/7/3 → 36/20/8` çıkarıldı (`isHeapWithinBudget` RAM sınırı korundu, `trickleDelayMs` `200/420/900` korundu).
- **[tests/fix156.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix156.test.mjs)**: Gerçek PDF tek satır genişleme + aktif gezinme sırasında StoryQueue hız + satır sayısı testleri eklendi.

## 4. Test Sonuçları
- `tests/fix156.test.mjs` (**3/3**) + `fix76/78/80/88/95/101/102/103/116/149` (**48/48**) = **51/51 geçti, 0 hata** (`OVER750: []`).
