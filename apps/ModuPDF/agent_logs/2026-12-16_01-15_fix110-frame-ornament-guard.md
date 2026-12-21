# fix110 — Frame with side ornament no longer redrawn as plain box
- **Time:** 2026-12-16 01:15
- **Problem:** MEB p.1 info card: left pink gradient panel and dashed border were lost (card redrawn as plain double-border vector box).
- **Root cause:** `storyShapes.js` measured flatness only around the text (± 8pt), so ornaments elsewhere inside the frame were ignored.
- **Fix:** universal guard — for a bordered frame (>=60x30pt), if uniformity of the whole enclosure interior (inset 4pt) < 0.72, return null so the frame stays in the picture layer; text stays live on top.
- **Tests:** full suite run (see result in reply).
- **Remaining:** visual check of MEB p.1 in the browser.
