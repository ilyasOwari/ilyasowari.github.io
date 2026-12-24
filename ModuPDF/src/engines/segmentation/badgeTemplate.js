// Badge templates: a grid of pictures, each with a boxed sequence badge under
// it (1-2-3…, a-b-c…), is ONE worksheet template block ("put the pictures in
// order"). Pictures without such a badge sequence (a seating plan: photo +
// name) are never joined here.
function singleBadge(b, textAtoms, gfx) {
  let hit = null;
  for (const l of textAtoms) {
    if (l.decor || !l.b) continue;
    const cx = (l.b.x0 + l.b.x1) / 2, cy = (l.b.y0 + l.b.y1) / 2;
    if (cx < b.x - 1 || cx > b.x + b.bw + 1 || cy < b.y - 1 || cy > b.y + b.bh + 1) continue;
    const s = String(l.text || '').replace(/\s+/g, '');
    if (!s) continue;
    let kind = null, code = null;
    if (/^[1-9]\d?$/.test(s)) { kind = 'num'; code = parseInt(s, 10); }
    else if (/^[a-z]$/.test(s)) { kind = 'lower'; code = s.charCodeAt(0); }
    else if (/^[A-Z]$/.test(s)) { kind = 'upper'; code = s.charCodeAt(0); }
    else return null; // the block holds other text: not a pure picture+badge cell
    const sz = l.size || 10;
    const boxed = gfx.some((g) => (g.fill || g.stroke) && g.b && g.area < 14 * sz * sz
      && Math.min(g.b.x1, l.b.x1) > Math.max(g.b.x0, l.b.x0) && Math.min(g.b.y1, l.b.y1) > Math.max(g.b.y0, l.b.y0));
    if (!boxed || hit) return null;
    hit = { kind, code };
  }
  return hit;
}
const hasPicture = (b) => (b.parts || []).some((p) => p.kind === 'image' || p.kind === 'box' || p.kind === 'graphic');

export function mergeBadgeTemplates(blocks, textAtoms, gfx, joinBlocks) {
  const cells = [];
  for (const b of blocks) {
    if (!hasPicture(b) || b.bw > 260 || b.bh > 260) continue;
    const s = singleBadge(b, textAtoms, gfx);
    if (s) cells.push({ b, ...s });
  }
  const byKind = new Map();
  for (const c of cells) { if (!byKind.has(c.kind)) byKind.set(c.kind, []); byKind.get(c.kind).push(c); }
  for (const list of byKind.values()) {
    list.sort((p, q) => p.code - q.code);
    let run = [];
    const flush = () => {
      if (run.length >= 3) { const host = run[0].b; for (const c of run.slice(1)) { joinBlocks(host, c.b); blocks.splice(blocks.indexOf(c.b), 1); } host._isGrid = true; }
      run = [];
    };
    for (const c of list) {
      const prev = run[run.length - 1];
      // close to ANY cell of the run (a grid wraps: "d" ends a row, "e" starts the next)
      const gap = (a, q) => Math.max(0, a.x - (q.x + q.bw), q.x - (a.x + a.bw)) + Math.max(0, a.y - (q.y + q.bh), q.y - (a.y + a.bh));
      const near = prev && run.some((r) => gap(c.b, r.b) < 40);
      if (prev && (c.code !== prev.code + 1 || !near)) flush();
      run.push(c);
    }
    flush();
  }
}
