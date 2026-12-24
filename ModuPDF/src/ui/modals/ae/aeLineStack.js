// Separately drawn lines that belong together (a merged statement list, a
// TRUE/FALSE row card) keep their rhythm in Düzenle:
// - a line whose text only got smaller (new font, smaller size) keeps its place,
//   so the first and last line stay where they were and the gaps stay even;
// - "Satır aralığı" on such lines moves the line objects apart / together
//   (inside one paragraph it already changes the line gaps).

// first non-zero line spacing (pt) found in the paragraphs' character styles
export function lsOfParas(paras) {
  for (const p of paras || []) for (const r of (p && p.st) || []) {
    const v = r && r.s ? Number(r.s.ls) : 0;
    if (v) return v;
  }
  return 0;
}

// number of drawn lines of a text object after an edit (null = not laid out yet)
export function linesOf(o) {
  const runs = o && o.edit && o.edit.runs;
  if (!Array.isArray(runs) || !runs.length) return null;
  const ys = runs.map((r) => Number(r.y) || 0).sort((a, b) => a - b);
  let n = 1;
  for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > 3) n++;
  return n;
}

export function baseLinesOf(o, sections = null) {
  if (o && o.origLines > 0) return o.origLines;
  let n = 0;
  for (const s of sections || []) if (s.o === o && s.model && Array.isArray(s.model.lines)) n += s.model.lines.length;
  return n || 1;
}

// the object got shorter only because its letters got smaller: it still has
// (at least) as many lines as before, so nothing below should be pulled up
export function keepsPitch(o, sections = null) {
  if (!o || o.deleted) return false;
  const n = linesOf(o);
  return n === null || n >= baseLinesOf(o, sections);
}

// change of the object's line spacing since Düzenle opened, in stage units
export function lsDeltaUi(o, sections, scaleOf) {
  let cur = 0, orig = 0;
  for (const s of sections || []) {
    if (s.o !== o || !s.ed) continue;
    cur = cur || lsOfParas(s.ed.value());
    orig = orig || lsOfParas(s.model && s.model.paras);
  }
  return (cur - orig) * ((scaleOf && scaleOf(o)) || 1);
}

// Stacks: ≥ 3 one-line text objects (or ≥ 2 vertically stacked option lines) with
// the same left edge and consistent pitch. Splits runs when an outlier heading
// gap sits above the uniform stack (e.g. question prompt above A..D options).
export function detectLineStacks(objs, sections = null) {
  const cand = (objs || []).filter((o) => o && o.type === 'text' && o._base && !o.deleted && !o.cell && !o.badge
    && !o._isChoiceFor && !o.ocr && !o._rowCard && baseLinesOf(o, sections) === 1);
  const used = new Set(), stacks = [];
  const sorted = cand.slice().sort((a, b) => a._base.y - b._base.y);
  for (const a of sorted) {
    if (used.has(a)) continue;
    const col = sorted.filter((b) => !used.has(b) && Math.abs(b._base.x - a._base.x) <= Math.max(3, a._base.h * 0.45));
    if (col.length < 3) continue;
    // Build sub-runs whose consecutive gaps stay within 25% of each other
    let run = [col[0]];
    const flush = () => {
      if (run.length >= 3) {
        const gaps = run.slice(1).map((m, i) => m._base.y - run[i]._base.y).sort((x, y) => x - y);
        const med = gaps[gaps.length >> 1];
        if (med > 0 && gaps.every((g) => Math.abs(g - med) <= Math.max(2, med * 0.25))) {
          stacks.push(run);
          run.forEach((m) => used.add(m));
        }
      }
    };
    for (let i = 1; i < col.length; i++) {
      const prev = run[run.length - 1], cur = col[i];
      const g = cur._base.y - prev._base.y, hh = Math.max(1, prev._base.h);
      if (g < hh * 0.55 || g > hh * 2.6) {
        flush();
        run = [cur];
        continue;
      }
      if (run.length >= 2) {
        const prevG = run[run.length - 1]._base.y - run[run.length - 2]._base.y;
        if (Math.abs(g - prevG) > Math.max(2.5, Math.min(g, prevG) * 0.28)) {
          // If only 2 items were in `run` (e.g. heading + A), drop the heading and start fresh from prev + cur (A + B)
          if (run.length === 2) {
            run = [prev, cur];
          } else {
            flush();
            run = [cur];
          }
          continue;
        }
      }
      run.push(cur);
    }
    flush();
  }
  return stacks;
}

// move the stack's lines by the accumulated line-spacing change of the lines
// above them (incremental, so pushes from a growing line and manual drags stay)
export function relayoutLineStack(stack, sections, scaleOf, place) {
  let acc = 0, moved = false;
  stack.forEach((m, i) => {
    if (i > 0) {
      const p = stack[i - 1];
      if (!p.deleted) {
        const dLs = lsDeltaUi(p, sections, scaleOf);
        // Only add the part of ls delta not already reflected in p's height growth
        const hGrow = Math.max(0, (p.h || 0) - ((p._base && p._base.h) || p.h || 0));
        acc += dLs > 0 ? Math.max(0, dLs - hGrow) : dLs;
      }
    }
    const prev = m._stackOff || 0;
    if (Math.abs(acc - prev) > 0.01) { m.y += acc - prev; m._stackOff = acc; if (place) place(m); moved = true; }
  });
  return moved;
}

