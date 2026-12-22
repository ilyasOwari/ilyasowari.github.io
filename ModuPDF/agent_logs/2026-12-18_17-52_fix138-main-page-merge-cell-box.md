# 2026-12-18 17:52 — fix138: Ana Sayfa Sağ Tık Tek Hücre Yap Kutu Boyutu

## Kök Neden
- `src/app/mergeTextCellCommand.js` içindeki ana sayfa sağ tık `Tek hücre yap` komutu (`mergeTextCellsOnMainPage`), `applyTextEdit` sonrasında:
  1. `modelCopy.area.bottom` ve `lastBaseline` değerlerini birleşen yüksekliğe göre genişletmiyordu.
  2. `po.edit` nesnesini `areaEditorSync.js` formatında (`{ clusters: [e0], runs, marks, ... }`) sarmalamıyordu.
  3. `po.dw`, `po.dh`, `po.w`, `po.h` değerlerini `computeEditedTextBox` ve birleşen `plan.bbox` ile güncellemiyordu.
- Bu yüzden birleştirme sonrası 2.–4. satırlar silinmiş gibi kayboluyor, ekranda yalnızca en üst satırın 1 satırlık kutusu kalıyordu.

## Yapılan Değişiklik
- `src/app/mergeTextCellCommand.js`: `area.bottom`/`lastBaseline` genişletildi, `po.edit` doğru `clusters` yapısıyla sarıldı ve `po.dw/dh/w/h` güncellendi. Ayrıca eklenen metin (`allInserted`) dalında da eski `lines` temizlenip `maxW` birleşen genişliğe göre açıldı.
- `tests/fix138MainPageMerge.test.mjs`: Regresyon testi eklendi.
