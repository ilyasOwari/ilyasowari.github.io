# 2026-12-20 19:33 — `fix158`: İşaret Kutusu Stil Değişikliğinin "Uygula"da Yoksayılması Düzeltmesi

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** 2026-12-20 19:33
- **Ajan / Oturum:** Antigravity (`fix158`)

## (b) Kullanıcı Hedefi ve Çözülen Sorun
Kullanıcı, üzerinde zaten PDF işaret kutucuğu bulunan bir şablonda (ör. `6th Grade Student's Book Revision - Kopya.pdf` Sayfa 3'teki `a.`–`h.` kontrol listesi) `Düzenle` → **İşaret kutusu** menüsünden stil değiştirip **Onayla** ve ardından **Uygula**'ya bastığında sayfada hiçbir değişiklik yapılmadığını bildirdi.

## (c) Kök Nedenler
1. **Eksik post-sync `commitSnap()` (`aeCheckBox.js`):** `onCheckBox`, `onCleanCheckBox` ve `onSmartOrderCheckBox` işlevleri `commitSnap()`'i yalnızca değişiklikten **önce** çağırıyor, editörleri `{ silent: true }` ile güncelleyip `st.touchedTextObjs.add(sec.o)` ekliyor ve ardından `Promise.resolve(flushTextSync()).then(() => syncSlotBox())` ile bitiriyordu; senkronizasyon sonrası `commitSnap()` hiç çağrılmıyordu.
2. **Temizlenen `touchedTextObjs` ve `userMutated === false` (`areaEditorSync.js`):** `flushTextSync()` anında `touchedTextObjs.clear()` yaptığı için, `Düzenle`'de yapılan ilk/tek işlem işaret kutusu (veya akıllı sıralama / temizleme) olduğunda `userMutated` `false`, `touchedTextObjs.size` ise `0` kalıyordu. Kullanıcı **Uygula**'ya bastığında `st.isDirty()` `false` döndürüyor, `editCommands.js:56` (`if (extra.dirty === false) return true;`) değişikliği sessizce iptal ediyordu. Ayrıca `flushTextSync()` sırasında `touchedTextObjs` temizlenip `commitSnap()` asenkron beklenirken hızlı **Uygula** tıklamalarında ve `resetBaseline()` çağrısında yarış durumu (race condition) oluşuyordu.
3. **Eklenmiş / Story metin bloklarında `cb` kaybı (`editCommands.js`):** `singleInsOrig` hızlı yolu `applySingleInsertedEdit` içinden geçerken paragraflardaki `p.cb` alanını atıyordu; bu nedenle Story Modu veya sonradan eklenmiş tek metin bloğuna işaret kutusu eklendiğinde kutucuklar kayboluyordu.

## (d) Değiştirilen Dosyalar
- `src/ui/modals/ae/aeCheckBox.js`: `onCheckBox`, `onCleanCheckBox` ve `onSmartOrderCheckBox` içinde `flushTextSync()` sonrasında `commitSnap()` eklendi (`Promise.resolve(flushTextSync()).then(() => { syncSlotBox(); commitSnap(); })`).
- `src/ui/modals/areaEditorSync.js`: `flushTextSync()` başında `touchedTextObjs` doluysa (`list.length > 0 && !restoring && history.length >= 1`) `touchedTextObjs.clear()` öncesinde `userMutated = true` işaretlenerek asenkron yarış durumu ve erken `resetBaseline()` üzerine yazması engellendi (değişiklik yapmadan Uygula / Ctrl+Z ile başa dönme değişmezleri korundu).
- `src/app/editCommands.js`: Aktif işaret kutusu (`m.isCb`) içeren eklenmiş/Story metin blokları `singleInsOrig` hızlı yolundan çıkarılıp `applyObjects` üzerinden geçirilerek `part.edit.marks` kutucukları korunur hale getirildi.
- `tests/fix158.test.mjs`: Şablon kutucuk stil değişimi, akıllı sıralama, Ctrl+Z no-op değişmezi, Story/eklenmiş blok `hasCbMarks` koruması, gerçek `Revision` S3 PDF doğrulaması ve `<= 750` satır kuralı testleri eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix158.test.mjs tests/checkBox.test.mjs tests/areaEditor.test.mjs` → **8/8 geçti, 0 hata**
- `node --test tests/*.test.mjs` → **911/918 geçti, 0 hata, 7 atlandı** (yalnızca repoda bulunmayan dış PDF fixture testleri)
- Satır sınırı (`<= 750`): tüm değiştirilen dosyalar sınır içinde (`aeCheckBox.js` 289, `areaEditorSync.js` 475, `editCommands.js` 440).

## (f) Kalan Bilinen Konular / Sonraki Adım
- Kullanıcı daha önce sorduğu Mıknatıs modu atlama/üzerinden geçme davranışının kaldırılması için onay verirse uygulanabilir.
