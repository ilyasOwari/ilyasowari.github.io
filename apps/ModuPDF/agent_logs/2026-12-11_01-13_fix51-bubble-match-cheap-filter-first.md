# fix51: bubble matching checks the cheap box tests before the shape test

- Cause of the freeze on the big CorelDRAW sheet (1 page, 10,668 gfx, 211 text groups): `matchEnclosingBubble` and `matchSecondPassFrame` ran `isPureBubbleShape` (which scans all gfx) for every group x gfx pair before the cheap `ptInBox` / `boxEncloses` checks. The two passes took ~84 s; opening took ~102 s.
- Change: the two box checks (plus an `a && a.b` guard) now run first. Same conditions, only the order differs, so the result is unchanged.
- Experiment copy: opening ~19.5 s; block positions and content identical to before.
- Tests: not run here, at the user's request (the user will test).
