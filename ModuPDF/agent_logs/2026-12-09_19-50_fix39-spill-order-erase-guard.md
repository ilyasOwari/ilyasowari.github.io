# fix39 - p4 bubble text clipped, paintInserted regression (2026-12-09 19:50, Europe/Istanbul)
**Goal:** user saw pdf2 p4 top-right bubble text clipped on its left ("'s, that's right"). Find root cause, audit every text run for occlusion.
**Root causes:** (1) story text of a group block spilled over a later neighbouring panel block; `textSpillOrder` exempted text inside its own block ("home"), so the neighbour covered it. (2) fix38 regression: `paintInserted` iterated `b.erase` for story images without an erase list -> `b.erase is not iterable` (fix38.zip has it).
**Changes (`ui/workspace/pageView.js`):** removed the `home` exemption in `textSpillOrder`; `for (const e of (b.erase || []))`.
**Verification:** occlusion audit (elementsFromPoint per text run, 310 runs, all docs): before 3 flagged (pdf2 p4 1, p7 2), after 0. Tests 375 (370 pass, 5 skipped). pdf2 diffs p4 1093, p7 3013 (others unchanged); pdf1 p1 6 px, seating plan p1 20 px.
**Note:** opening a story page first (never visited, no prior pages) can show text before pictures for ~10-20 s while conversion runs; it is progressive paint, not a bug in the result.
**Remaining:** see PDF-Flow-fix31-to-fix39-CHANGES.md.
