# fix166 — Story Sayfa 1 Tıklanamama Yarış Durumu, Arama Vurgulama Kayması ve Mobil Takılı Yapıştır Kapsülü

## (a) Zaman Damgası & Oturum Özeti
- **Tarih / Saat:** 2026-12-21 19:09
- **Kapsam:** `fix166` — Kullanıcının `_Elif Nur Özcan kişisinden belge.pdf` + 2 ekran görüntüsüyle bildirdiği 3 evrensel hata kökten giderildi.

## (b) Kullanıcının Hedefi & Çözülen Problemler
1. **Story Mode ilk açılışta Sayfa 1'de hiçbir bloğa tıklanamaması (sayfayı kaydırıp geri dönünce düzelmesi):** İlk sayfa Story dönüşümünü bitirdiği hâlde ekranda yalnızca taban görseli görünüyor, `.block` katmanı oluşmadığından tıklanamıyordu.
2. **Belge içi aramada (`Ctrl+F` / `Ara`) vurgulama kutularının sola kayması (`"Art"` → `"mar"`, `"Ar"`, `"ave"`, `"so"`):** Story Mode / eklenmiş metin kutularında arama vurgusu kelimenin üstüne oturmuyordu.
3. **Mobilde `[ Yapıştır × ]` kapsülünün ekranda takılı kalması:** Blok yapıştırıldıktan, belge değiştirildikten veya yeni oturuma geçildikten sonra bile kapsül sayfanın ortasında kalıyordu.

## (c) Tespit Edilen Kök Nedenler
1. **Sayfa 1 tıklanamama (`storyQueue.js` + `pageView.js`):**
   - `_finishConvertedPage`, `bus.emit('page:changed', page)` olayını `view.purge()` **öncesinde** yayımlıyordu (`page:changed` blokları çiziyor, hemen ardından `purge()` tüm `.block` DOM düğümlerini siliyordu).
   - Ardından çağrılan `view.render(true)`, ilk açılışta `IntersectionObserver` henüz tetiklenmemişken `view.visible === false` olduğu için `if (!this.visible) return;` satırında sessizce çıkıyordu; ekranda taban canvas kaldığı hâlde DOM'da 0 `.block` oluşuyordu. Sayfayı kaydırıp geri dönünce `setVisible(true)` tetiklenip blokları oluşturuyordu.
2. **Arama vurgulama kayması (`docSearch.js`):**
   - Arama güncel belgenin koordinatlarında çalışır; ancak `pushInsertedMatches` Story/eklenmiş metin kutularında gerçek harf genişlikleri yerine kaba bir `karakter_ağırlığı × punto × 0.52` tahmini kullanıyordu (ör. 232.1 pt genişliğindeki satırı ~200 pt sanıp satır sonundaki `"start"` kelimesini ~32 pt sola, `"so"` üstüne kaydırıyordu) ve blok ölçeği `b.s` ile `fixedBox` ofsetlerini yoksayıyordu.
3. **Mobilde takılı `Yapıştır` kapsülü (`mobileShell.js`):**
   - Kapsüldeki `Yapıştır` düğmesine tıklamak veya `pasteSelection` / `pasteAtPoint` / `pasteAtVisibleCenter` çağırmak `pasteDismissedSeq` değerini hiç güncellemiyordu; ayrıca `pasteDismissedSeq = -1` ile `clipSeq = 0` eşleşmediği için bayat kopyalar da takılı kalabiliyordu.

## (d) Değiştirilen Dosyalar & Yapılan Değişiklikler
- `src/app/storyQueue.js`: `_isViewOnScreen(page, view)` eklendi; `_finishConvertedPage` içinde `view.purge()` artık `page:changed` öncesine alındı ve sayfa ekrandayken `view.visible === false` ise `view.visible = true` ile onarılıp `view.render(true)` kesin çalıştırılır.
- `src/ui/workspace/pageViewHelpers.js`, `src/ui/workspace/pageView.js`: `ensureViewVisibleIfOnScreen(view, force)` eklendi (`pageView.js` 748 satırda sabit kaldı); zorunlu çizimde (`force = true`) görünür alanda duran sayfa `IntersectionObserver` gecikmesi yüzünden boş bırakılmaz.
- `src/engines/story/storyGlyphs.js`: `buildOrigLineBoxes` ile düzenlenmemiş Story metinlerine blok-yerel kesin PDF kelime kutuları (`ins.orig.lines = [{ text, y0, y1, words: [[a, b, x0, x1], ...] }]`) eklendi ve `fitBlockToOrig` kaydırmasına senkronlandı.
- `src/engines/text/insertedLayout.js`: `layoutInserted` her satır/run için `pi`, `ci0`, `ci1` kaynak karakter aralığını saklar; `insFrame` yerleşimi sıfır JSON yüküyle `WeakMap` önbelleğine (`getCachedInsertedLayout`) yazar.
- `src/engines/text/docSearch.js`: `pushInsertedMatches` artık 3 katmanlı kesin konum kullanır: (1) düzenlenmemiş Story metinde `ins.orig.lines` kesin PDF kelime kutuları, (2) düzenlenmiş/eklenmiş metinde `getCachedInsertedLayout` TTF ölçümlü run kutuları, (3) önbelleksiz yedekte `ins.orig.bbox` + `fixedBox` + `b.s` ölçeği.
- `src/ui/mobile/mobileShell.js`, `src/app/pasteOps.js`, `src/app/editCommands.js`, `src/main.js`: `dismissPastePill()` eklendi; `clipSeq > 0` şartı getirildi; kapsüle tıklayınca, herhangi bir yapıştırma tamamlanınca, `×` tıklanınca veya yeni belge açılınca kapsül anında kapanır (pano içeriği `Gelişmiş → Yapıştır` için korunur).
- `tests/fix166StoryPage1SearchAndPastePill.test.mjs`: 3 hatanın tamamını ve `<= 750` satır sınırını doğrulayan yeni regresyon testleri eklendi.

## (e) Çalıştırılan Komutlar & Test Sonuçları
- `node --test tests/fix166StoryPage1SearchAndPastePill.test.mjs tests/storyQueue.test.mjs tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs tests/fix148MobileErgonomicUi.test.mjs` → **24 geçti, 0 hata**
- `node --test tests/*.test.mjs` (tam paket) → **946 test: 936 geçti, 0 hata, 10 skip**, süre `160.1s`.

## (f) Bilinen Kalan Konular / Sonraki Adım
- Değiştirilen tüm dosyalar `<= 750` satır sınırındadır. Tarayıcıda `_Elif Nur Özcan kişisinden belge.pdf` ile canlı doğrulama yapılabilir.
