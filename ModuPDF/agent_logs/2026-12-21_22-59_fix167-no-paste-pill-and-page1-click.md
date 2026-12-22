# fix167 — Mobil Yüzen `Yapıştır` Kapsülünün Kaldırılması, Story Mod Sayfa 1 Tıklanamama Kök Çözümü ve `pdfPageView.js` Büyük/Küçük Harf Düzeltmesi

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** `2026-12-21 22:59` (yerel saat)
- **Kapsam:** `fix167` — Önceki oturumda kodları tamamlanan ancak kota nedeniyle tam test, canlı tarayıcı doğrulaması ve günlük kaydı yarım kalan değişikliklerin denetlenip tamamlanması; ayrıca doğrulama sırasında yakalanan `pdfpageView.js` → `pdfPageView.js` dosya adı büyük/küçük harf uyuşmazlığı ile 21 test dosyasındaki eski `pageView.js` yollarının düzeltilmesi.

## (b) Kullanıcı Hedefi ve Çözülen Sorunlar
1. **Mobil yüzen `Yapıştır` kapsülü (`m-paste-pill`):** Kullanıcı *"Yok, sadece alt menülerde görünsün, böyle küçük buton çıkmasın."* diyerek yüzen kapsülün tamamen kaldırılmasını istedi.
2. **Story Mod'da ilk sayfanın tıklanamaması/düzenlenememesi:** `_Elif Nur Özcan kişisinden belge.pdf` belgesi ilk açıldığında Sayfa 1 Story olarak dönüştürülse bile sayfanın yarısını kaydırıp geçene kadar hiçbir bloğa tıklanamıyor ve düzenleme yapılamıyordu.
3. **Dosya adı büyük/küçük harf uyuşmazlığı (ek kritik bulgu):** `src/ui/workspace/workspace.js` dosyası `./pdfPageView.js` (büyük `P`) import ederken diskteki dosya `src/ui/workspace/pdfpageView.js` (küçük `p`) durumundaydı. Windows'ta sessizce çalışsa da GitHub Pages / Linux gibi büyük/küçük harf duyarlı sunucularda ölümcül `404` hatası üretecekti. Ayrıca 21 test dosyası hâlâ eski `src/ui/workspace/pageView.js` yoluna işaret ediyordu.

## (c) Tespit Edilen Kök Nedenler
1. **Story Sayfa 1 tıklanamama (`src/app/storyQueue.js:42`):** `StoryQueue._drain` `startVer = page.version || 0` (`0`) yakalayıp `shouldCommit` içinde `(page.version || 0) === startVer` kontrolü yapıyordu. `convertStoryPage` mutasyondan hemen önce `shouldCommit()` doğrulamasını geçip `page.blocks` ve `page._storyConverted = true` atayıp `page.version` değerini `0 → 1` yükselttiği hâlde, `defaultConvertPage` içindeki gereksiz ikinci `shouldCommit()` kontrolü `1 === 0` görüp **%100 oranında** `{ aborted: true }` döndürüyordu. Bu yüzden `_finishConvertedPage(page, v)` hiç çağrılmıyor, Sayfa 1'de `0` `.block` kalıyordu. Sayfanın yarısını geçince Sayfa 2'nin font yüklemesi (`app.fontFamilyFor`) tüm görünümlerde `v.rendered = null; v.render();` tetiklediği için Sayfa 1 "tesadüfen" düzeliyordu.
2. **Ek güvenlik açıkları:** Büyük Story görsel adalarının tam sayfa tarama arka planı sanılması (`scanRegionOps.js`), oturum kurtarmada dönüştürülmemiş `flatBg` sayfaların kuyruğa eklenmemesi (`pageModes.js`) ve `workspace.js` `io.observe` sırası / `setZoom` sürüm denetimi.
3. **Yeniden adlandırma kalıntısı:** `pageView.js` yeniden adlandırılırken diskte `pdfpageView.js` oluşmuş ve 21 test dosyası güncellenmemişti.

## (d) Değiştirilen Dosyalar
- `src/app/storyQueue.js` (`614` satır): `defaultConvertPage` içinde `!page._storyConverted && shouldCommit && !shouldCommit()` koruması; `convertOnDemand` ve `_drain` içinde `aborted && !page._storyConverted` kontrolü; geçici `#dbg-log` temizlendi.
- `src/ui/mobile/mobileShell.js` (`524` satır): `m-paste-pill` yüzen kapsül oluşturma kaldırıldı; `dismissPastePill()` zararsız no-op olarak bırakıldı; `mobilePaste` tıklama ve aktif/pasif senkronu eklendi.
- `src/ui/mobile/mobileDefs.js` (`107` satır): `Ekle` (`insert`) sekmesine `{ cmd: 'mobilePaste', icon: 'paste', label: 'ctxPasteAction' }` eklendi (`Gelişmiş → Yapıştır` yanında).
- `src/main.js` (`749` satır): `case 'copy':` içinde `if (this.mobileShell) this.mobileShell.sync();` senkronu.
- `src/engines/image/scanRegionOps.js` (`476` satır): `isFullPageScanBlock` içinde `page._storyConverted || b._storyVisual || b._storyText` erken `false` koruması.
- `src/engines/story/pageModes.js` (`595` satır): Oturum kurtarmada `p._targetTier === 'flatBg'` sayfaları `unpreparedIds` kapsamına alındı.
- `src/ui/workspace/workspace.js` (`324` satır): `sync()` içinde `this.pagesEl.append(v.el)` çağrısı `this.io.observe(v.el)` öncesine alındı; `setZoom()` içinde görünürlük onarımı ve `v.rendered.version !== v.page.version` kontrolü eklendi.
- `src/ui/workspace/pdfpageView.js` → `src/ui/workspace/pdfPageView.js` (`748` satır): İki adımlı NTFS yeniden adlandırma ile `workspace.js` importu (`./pdfPageView.js`) ile birebir eşleşen büyük `P` dosya adı sağlandı. Geçici `#dbg-log` kalıntısı yok.
- `tests/*.test.mjs` (21 dosya): `src/ui/workspace/pageView.js` referansları `src/ui/workspace/pdfPageView.js` olarak güncellendi (`fix120FinalVisualFixes`, `fix127RibbonShapes`, `fix130BackgroundLockGhostLayer`, `fix136UxAndErase`, `fix150`, `fix150Phase2PerfAndMemory`, `fix151`, `fix152Phase4MagnetAndAutoPad`, `fix159`, `fix163ZoomMobileUiAndAeTable`, `fix166StoryPage1SearchAndPastePill`, `fix167NoPastePillAndPage1Click`, `fix53Phase1UiZoomAlignUngroup`, `fix56Phase4VectorAndHiDpiCutouts`, `fix59FontAndDropper`, `fix62BlankPageImageMode`, `fix67AuditGhostDepotAndPageNums`, `fix68GlyphBakeMoveAndDepotUx`, `fix73StoryModeRamOptimization`, `fix79WorkerOwnOpAndPendingStoryRender`, `stabilization7Tasks`).

## (e) Çalıştırılan Komutlar ve Doğrulama Sonuçları
- **Dosya adı ve satır sınırı kontrolü:** `pdfPageView.js` diskte tam eşleşme doğrulandı; tüm değiştirilen dosyalar `<= 750` satır (`src/main.js` `749`, `pdfPageView.js` `748`, `storyQueue.js` `614`). `#dbg-log` taraması `src/` altında `0` sonuç.
- **Tam birim test paketi (`node --test tests/*.test.mjs`):**
  - `tests 949` | **`pass 939`** | **`fail 0`** | `cancelled 0` | `skipped 10` (`267.5s`)
- **Canlı tarayıcı doğrulaması (`http://127.0.0.1:4173/`, `_Elif Nur Özcan kişisinden belge.pdf`):**
  1. **Masaüstü (`1440x900`) yeni yükleme (`scrollTop = 0`):** Story çubuğu tamamlanıp gizlendi; `#dbg-log`: `0`; Sayfa 1'de `50` `.block`, `canvas.base` `2x2`; `"Classroom Life"` tıklanır tıklanmaz seçildi ve `Düzenle` penceresi açıldı.
  2. **Mobil (`390x844`) yeni yükleme (`scrollTop = 0`):** Sayfa 1'de `50` `.block`, `canvas.base` `2x2`; dokunuşla seçim çalıştı; `Gelişmiş → Kopyala` sonrası `[data-testid="m-paste-pill"]`: `0`; seçim kaldırılıp `Ekle` sekmesi açıldığında `[data-cmd="mobilePaste"]` görünür ve aktif (`disabled: false`).
  3. **Masaüstü (`1440x900`) yenileme + `.resume-card` (`scrollTop = 0`):** Sayfa 1'de `50` `.block`, `canvas.base` `2x2`; `"Classroom Life"` anında seçildi.
  - **Konsol ve ağ:** `0` konsol hatası, `50` ağ isteğinde `0` hata (`404` yok).

## (f) Kalan Bilinen Notlar / Sonraki Adım
- `fix167` tamamen kapandı; açık hata veya yarım kalan kod yok.
- `src/main.js` (`749`) ve `src/ui/workspace/pdfPageView.js` (`748`) satır sınırına (`750`) çok yakın; bir sonraki dokunuşta yeni eklemeler yardımcı modüllere bölünmelidir.
