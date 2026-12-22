# fix80 — Ekranda En Fazla 2 Bildirim (Toast) ve Sabit `"Hazırlanıyor…"` Story Çubuğu
- **Timestamp:** 2026-12-13 22:37 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Ekranda aynı anda en fazla son 2 bildirim (`Kesildi`, `Kopyalandı` vb.) görünsün, daha eskileri anında temizlensin.
  2. `"Düzenlenebilir"` menüsü her sayfa arasında `"Sayfa X/Y hazırlanıyor…"` ↔ `"Düzenlenebilir"` şeklinde yanıp sönüp değişmesin; tüm sayfalar bitene kadar (veya kullanıcı `Durdur` diyene kadar) sabit kalsın.
- **Root Cause:**
  1. `src/ui/common/toast.js` ekrandaki bildirim sayısını sınırlandırmıyordu; art arda yapılan işlemlerde 4+ toast üst üste birikiyordu.
  2. `StoryQueue._drain()` `finally` bloğunda `_notify()` çağrısı `_scheduleSlowTrickle()`'dan önce çalıştığı için her sayfa bitiminde `running: false` anlık olarak `storyConvertBar.js`'e gidiyor ve yazıyı/ilerleme çubuğunu `"Düzenlenebilir"` durumuna döndürüyordu.
- **Changes Made:**
  - `src/ui/common/toast.js` — `MAX_TOASTS = 2` sınırı eklendi; yeni bildirim geldiğinde en eski bildirim anında kaldırılır.
  - `src/app/storyQueue.js` — `_drain()` sonunda `_scheduleSlowTrickle()` `_notify()`'dan önce çağrılır; `getState()` artık `autoActive: !!(this.running || this._trickleTimer)` döndürür.
  - `src/ui/modals/storyConvertBar.js` & `src/i18n/tr.js` / `src/i18n/en.js` — `storyBarPreparing` (`Hazırlanıyor…` / `Preparing…`) eklendi; `running || autoActive` süresince etiket, ilerleme çubuğu ve `Durdur` butonu sabit kalır (yalnız sayaç `1/7 → 2/7 → …` ilerler).
  - `tests/fix80ToastLimitAndSteadyStoryBar.test.mjs` — Yeni doğrulama testleri.
- **Verification & Results:**
  - Hedefli testler + `OVER700: []` + `I18N_SYNC: true (TR: 684, EN: 684)`.
- **Next / Open Items:** Kullanıcı onay verirse önceki tablo `T.rowCount` düzeltmesi + Mıknatıs varsayılan açık + `Ctrl + Sürükle` serbest geçiş uygulanacak.
