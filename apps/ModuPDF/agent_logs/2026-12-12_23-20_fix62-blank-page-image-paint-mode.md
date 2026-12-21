# fix62 — Boş Sayfadaki Eklenen Görsellerde "Görsel Modu" (`safePatch` / Paint Modu) Desteği
- **Timestamp:** 2026-12-12 23:20 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Boş bir sayfaya (`srcIndex === null`) sonradan eklenen görseller üzerinde de **"Görsel Modu" (`safePatch` / Paint Modu)** kullanabilmek (seç, kes, taşı, kopyala, sil, boya).
- **Root Cause:**
  1. `src/app/pageModeCommands.js` (`pageModeState`, `toggleImageMode`, `setPageMode`) `page.srcIndex === null` kontrolüyle tüm boş sayfalarda Görsel Modu butonunu tamamen kapatıyordu.
  2. `src/engines/story/pageModes.js` (`applyPageMode`) `safePatch` geçişinde `page.blocks = []` sıfırlaması yaptığı için boş sayfaya eklenen görsellerle doğrudan çalışmıyordu.
  3. `src/engines/image/scanRegionOps.js` (`isFullPageScanBlock`) ve `src/ui/workspace/interactions.js` yalnızca sayfa alanının `%72`'sinden büyük görselleri arka plan kabul ettiğinden boş sayfadaki normal boyutlu eklenen görsellerde seçim dikdörtgeni kesim moduna geçmiyordu.
  4. `src/ui/workspace/pageView.js` (`paintInserted`) PNG görsellerde `e._scanHoleId && e.mode === 'white'` beyaz yama yamalarını şeffaf `clearRect` ile temizliyordu.
- **Changes Made:**
  - `src/engines/story/pageModes.js` — `hasBlankPageImages(page)` eklendi; `applyPageMode` boş sayfalarda görsel varsa blokları silmeden `_pageMode = 'safePatch'` / `'modular'` geçişini destekler hale getirildi.
  - `src/app/pageModeCommands.js` — `canUseImageMode` eklendi; görsel içeren boş sayfalarda `"Görsel Modu"` butonu aktifleşir ve moddan çıkılırken `_preSafePatchSnap` geri yüklemesi yapılmadan mevcut kesim/yamalar korunur.
  - `src/engines/image/scanRegionOps.js` & `src/ui/workspace/interactions.js` — `isSafePatchBackdropImage` eklendi; boş sayfa `safePatch` modundaki eklenen görseller arka plan olarak tanınıp marquee ile yüksek çözünürlüklü kesim (`extractScanRegion`), `b.erase` delik açma (`punchOriginRect`) ve canlı renk çubuğu (`updateScanHoleFill`) çalışır hale getirildi.
  - `src/ui/workspace/pageView.js` — PNG görsellerde açık beyaz scan-hole yaması (`e._scanHoleId && e.mode === 'white'`) şeffaf yerine `#fff` doldurulacak şekilde güncellendi; `isSafePatchEmbedded` blokları `.ghost-bg` (`pointer-events: none; z-index: 0`) ile kilitlendi ve `_scanCutout` bloklarına en üst katman (`zTier = 6`) verildi.
  - `src/ui/workspace/compose.js` & `src/engines/export/inserted.js` — `_scanCutout` kesimlerinin birleştirme ve PDF dışa aktarımda her zaman en önde çizilmesi sağlandı (`orderFreeLast`, `drawInsertedItems`).
  - `tests/fix62BlankPageImageMode.test.mjs` — `fix62.1`–`fix62.4` testleri eklendi (`_safePatchEmbedded` kilidi, seçim dışı kalma, en üst katman sırası).
- **Verification & Results:**
  - `node --test tests/fix62BlankPageImageMode.test.mjs tests/fix56Phase4VectorAndHiDpiCutouts.test.mjs tests/hybridPageModes.test.mjs tests/faz2ScissorsAndScan.test.mjs` — `19/19` passed.
  - `node --test tests/*.test.mjs` — `494` total: `490` passed, `0` failed, `4` skipped.
  - `OVER700: []` (tüm `.js/.mjs/.css/.html` dosyaları `<= 700` satır).
  - `I18N_SYNC: true 599 599`.
- **Next / Open Items:** Yok.
