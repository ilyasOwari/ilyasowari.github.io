# fix144 — Yeni `Serbest Akış` İkonu & Simetrik Akış Grubu, `Serbest Akış`↔`Mıknatıs` Karşılıklı Dışlama ve `Tek hücre yap` Satır Aralığı Koruma

- **Tarih:** 2026-12-19 02:23 (Europe/Istanbul, UTC+3)
- **Kapsam:** `F:\İndirilenler\ModuPDF\ModuPDF by Owari (v 1.0)`
- **Durum:** Tamam; ilgili tüm testler 38/38 geçti, 0 hata.

## Yapılan Değişiklikler
1. **Yeni `Serbest Akış` ikonu ve simetrik `Akış` grubu hizası**
   - `assets/icons/icons.js`, `src/ui/ribbon/ribbonDefs.js`: İki iç içe geçen yuvarlatılmış kutu + sağ üst ve sol alt kesikli kıvrık ok tasarımında yeni `freeFlow` ikonu eklendi ve şeritteki `freeFlow` düğmesine bağlandı.
   - `src/styles/ribbon.css`: `Akış` grubundaki 3 düğmenin (`Serbest Akış`, `Mıknatıs`, `Arka planı sabitle`) tümüne eşit genişlik verildi (`66px`, dar kiplerde `58/50/44/40px`, `gap: 4px`); böylece `Mıknatıs` tam `Akış` başlığının ortasında durur.
2. **`Serbest Akış` ve `Mıknatıs` karşılıklı dışlama + eksiksiz serbest davranış**
   - `src/core/freeFlow.js`, `src/main.js`: `setFreeFlow` / `setMagnet` eklendi — biri açılınca diğeri otomatik kapanır (oturum geri yüklemede de aynı kural geçerlidir).
   - `src/core/controller.js`: `commit()` kalkanı (`resolvePostEditCollisions`) artık `move` ve `resize` için `isBlockFree` kullanıyor (serbest akış açıkken komşu blokları asla itmiyor); `moveAcrossPages` serbest blokları hedef sayfada sıkıştırmadan doğrudan bırakıyor.
   - `src/model/clamp.js`, `src/ui/workspace/interactions.js`: `planResize` ve `planMultiResize` `free: isBlockFree(...)` desteğiyle serbest akışta komşulara takılmadan/itmeden boyutlandırıyor.
3. **`Tek hücre yap` orijinal satır aralığını (`ls`) korur ve `Düzenle`'de gösterir**
   - `src/engines/text/mergeLineSpacing.js` *(yeni, 66 satır)*: `computeMergedExtraLs(bands, baseStep, paraGap, scale)` ve `applyLsToParas(paras, ls)`.
   - `src/ui/modals/ae/aeAdjacentMerge.js`, `src/app/mergeTextCellCommand.js`: Hem ana sayfa sağ tık `Tek hücre yap` (orijinal PDF metin + eklenen/Story metin) hem `Düzenle` içi `Tek hücre yap`, dikey sıralı satırların orijinal dikey adımından ek satır aralığını (`ls`, pt) hesaplayıp paragraf stillerine yazar. `Düzenle` açıldığında `Satır aralığı` alanında bu değer otomatik görünür ve artırılıp azaltılabilir.
   - `src/engines/text/insertedLayout.js`: Eklenen/Story metin yerleşiminde karakter stilindeki `st.ls` desteği eklendi (son satırdan sonra fazladan alt boşluk eklenmez).

## Doğrulama
- `node --test tests/fix132AdjacentCellMerge.test.mjs tests/fix133EmojiSymbolsMerge.test.mjs tests/fix137EditorAndExport.test.mjs tests/fix138MainPageMerge.test.mjs tests/fix140FreeFlow.test.mjs tests/fix142UxAndDashedSplit.test.mjs tests/fix144FreeFlowMutexAndMergeLs.test.mjs tests/moduRibbonStep2.test.mjs tests/step1Ux.test.mjs` → **38/38 geçti, 0 hata**.
- Değiştirilen tüm yeni/güncel dosyalar `≤ 652` satır.
