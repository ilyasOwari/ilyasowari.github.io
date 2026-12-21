# 2026-12-13 20:01 — fix73b: `session.isStoryDoc` Kaynaklı Sağ/Sol Tıklama Kilitlenmesi Düzeltmesi

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** `2026-12-13 20:01` (Yerel, `UTC+3`)
- **Ajan / Oturum:** Antigravity (`fix73b`)
- **Çalışma Dizini:** `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`

## (b) Kullanıcının Hedefi ve Çözülen Problem
- `fix73` sonrasında kullanıcı çalışma alanında herhangi bir ögeye **sağ veya sol tıklanamadığını** bildirdi.

## (c) Tespit Edilen Kök Sebep
- `src/ui/workspace/interactions.js` içinde eski (tek-belge Story Modu döneminden kalma) `pointerdown` (satır 42), `dblclick` (satır 121) ve `contextmenu` (satır 137) bekçileri `(page.storyPending || app.session.isStoryDoc) && !page._storyConverted && !page._pageMode` koşulunu kontrol ediyordu.
- `fix73` öncesinde `pageModes.js` `s.isStoryDoc = false` bıraktığı için bu eski koşul hiç tetiklenmiyordu. `fix73` içinde kaydırma kuyruğu için `s.isStoryDoc = true` aktif edilince, belgede tek bir `flatBg` sayfası bile bulunduğunda tüm **Modüler** sayfalarda (`_storyConverted: false`, `_pageMode: undefined`) ve `noop` dönen sayfalarda hem sol tık (`pointerdown`), hem sağ tık (`contextmenu`), hem çift tık (`dblclick`) `convertOnDemand(page.id)` çağırıp `return;` ile tıklamayı tamamen yutuyordu (`convertOnDemand` modüler sayfada `noop: true` dönüp `_storyConverted` ve `_pageMode` alanlarını değiştirmediği için sonraki tüm tıklamalar da sonsuza dek kilitleniyordu).

## (d) Değiştirilen Dosyalar ve Yapılan Değişiklikler
- `src/ui/workspace/interactions.js`: Belge genelindeki `app.session.isStoryDoc` kontrolü tamamen kaldırıldı; tek ortak `needsOnDemandStory(pg)` yardımcısıyla yalnızca gerçekten dönüşüm bekleyen (`pg.storyPending === true && pg._targetTier !== 'modular' && !pg._storyConverted && !pg._storyNoop && !pg._pageMode && (pg.version || 0) <= 0`) sayfalar tıklamada isteğe bağlı dönüştürülür.
- `src/engines/story/pageModes.js`: `initDocumentCorridors` içinde modüler sayfalara açıkça `_pageMode = 'modular'` ve `storyPending = false` atanır; `restore` (otomatik kayıt geri yükleme) sırasında bayat `storyPending` bayrakları sıfırlanır.
- `src/app/storyQueue.js`: `convertOnDemand` ve `_drain` tamamlandığında (`noop` veya hata durumu dahil) `page.storyPending = false` (ve `noop`/hatada `page._storyNoop = true`) kesin olarak temizlenir.
- `src/styles/workspace.css`: `.page .blocks` katmanının `z-index: 5` yığın seviyesi korundu.
- `tests/fix73StoryModeRamOptimization.test.mjs`: `fix73.7` regresyon testi eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix73StoryModeRamOptimization.test.mjs tests/storyQueue.test.mjs tests/auditAndNewFixes.test.mjs tests/corridorArchitecture.test.mjs` → **19/19 geçti (0 hata)**.
- Tam birim test paketi (`node --test tests/*.test.mjs`) → **535 test: 528 geçti, 0 hata, 7 skip**.
- `OVER700: []`, `I18N_SYNC: true (683 / 683)`.

## (f) Kalan Bilinen Durumlar / Sonraki Adım
- Tarayıcıda `Ctrl+F5` (veya `F5`) ile sayfa yenilendiğinde hem Modüler hem Story sayfalarda sol tık, sağ tık ve çift tık anında çalışır.
