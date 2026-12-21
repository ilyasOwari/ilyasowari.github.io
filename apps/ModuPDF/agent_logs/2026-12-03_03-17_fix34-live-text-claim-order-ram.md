# fix34 — live text layer, claim order, resize isolation, RAM, Word parked (2026-12-03 03:17 Istanbul)

Base: fix31 rollback (aaf4378). Commits e708f57..42ce1c3 on antigravity-review.

- Reused fix32 parts: no page-number dodge, collision shield uses own footprint, planMove keeps pre-existing overlaps, pdf.js cleanup, bounded raster cache. Story-card absorb / ownership hole-punch / table drawing changes NOT reused.
- Story text is an SVG live-text layer (`insertedSvg.js`), never baked into canvases.
- Claim order: a badge/highlight box is claimed by its text before any photo island (diagramIslands Pass C reach from `coreUb`, `holdsText`). Badge template (`badgeTemplate.js`) only for a real 1..n / a..g sequence.
- Resize: shrinking always allowed, growing tolerates existing overlap, no push without Mıknatıs; snap ignores neighbours within 6pt.
- Outer/container frame draws only its own paths (`keep`); locked diagram skips only the glyph sweep (pdf2 p6 texts live again, p5 timetable intact).
- RAM: page raster 8 MP, preview cache 24 MP, last 7 pages resident; storyQueue no longer purges modular pages on navigation (revisit 2.5 s → ≤0.26 s).
- Word parked in `beklemede/word/`; 32 unused exports + 2 dead modules removed.
- Open: modular text still raster crops; photo caption via fillText; single claim pipeline (t134) not consolidated yet.
- Tests: 356 (351 pass, 5 skipped).
