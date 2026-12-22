# 2026-12-18 17:59 — fix139: Çizgi ve Ok Tutamaç Sürükleme Hatası

## Kök Neden
- `src/ui/workspace/shapeInteractions.js` 51. satırda `isMultiBendArrow(b.inserted)` çağrısı yapılıyordu fakat `isMultiBendArrow` fonksiyonu `../../engines/shapes/shapeCurve.js` dosyasından import edilmemişti.
- Bu yüzden çizgi, ok ve kavisli ok tutamaçlarına (`.shape-pt-handle`) basıldığı anda `ReferenceError: isMultiBendArrow is not defined` hatası fırlıyor, tutamaçlar sürüklenemiyordu.
- Ayrıca `src/ui/workspace/interactions.js` içinde `.shape-pt-handle` tıklamalarında `blockEl` tespiti `.handle` gibi doğrudan kendi bloğundan alınmıyordu.

## Yapılan Değişiklik
- `src/ui/workspace/shapeInteractions.js`: `isMultiBendArrow` importu eklendi.
- `src/ui/workspace/interactions.js`: `.shape-pt-handle` tutamaçlarının doğrudan kendi bloğunu hedeflemesi sağlandı.
- `tests/fix139ShapeHandleDrag.test.mjs`: `line`, `arrow` ve `curvedArrow` için gerçek `startShapePointDrag` çağrısı yapan regresyon testi eklendi.
