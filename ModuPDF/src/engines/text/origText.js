// Story text keeps the shapes of the font it was set in: at conversion the
// glyph outlines of each text group are stored on its inserted block
// (ins.orig = { sig, runs }, outlines in block points). They are shown only
// while the text still is what the conversion made it; any edit changes the
// signature and the text falls back to the bundled-font layout.
export const origSig = (ins) => JSON.stringify([ins.paras, ins.size, ins.font, ins.color, ins.align, ins.lineStep, ins.maxW, ins.charSpacing || 0, ins.textRot || 0]);
export const origValid = (ins) => !!(ins && ins.orig && ins.orig.runs && ins.orig.runs.length && ins.orig.sig === origSig(ins));

// pdf operators for the stored outlines (block points, y down)
export function origPdfOps(ins, hexRgb, f) {
  const out = [];
  for (const r of ins.orig.runs) {
    if (r.stroke) continue;
    const col = hexRgb(r.fill).map((v) => f(v / 255)).join(' ');
    const tok = r.d.match(/[MLCQZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
    let ops = '', cur = [], op = '', px = 0, py = 0;
    const flush = () => {
      if (!op) return;
      const n = cur.map(Number);
      if (op === 'M') { ops += `${f(n[0])} ${f(n[1])} m `; px = n[0]; py = n[1]; }
      else if (op === 'L') { ops += `${f(n[0])} ${f(n[1])} l `; px = n[0]; py = n[1]; }
      else if (op === 'C') { ops += `${f(n[0])} ${f(n[1])} ${f(n[2])} ${f(n[3])} ${f(n[4])} ${f(n[5])} c `; px = n[4]; py = n[5]; }
      else if (op === 'Q') {
        ops += `${f(px + 2 / 3 * (n[0] - px))} ${f(py + 2 / 3 * (n[1] - py))} ${f(n[2] + 2 / 3 * (n[0] - n[2]))} ${f(n[3] + 2 / 3 * (n[1] - n[3]))} ${f(n[2])} ${f(n[3])} c `;
        px = n[2]; py = n[3];
      } else if (op === 'Z') ops += 'h ';
      cur = [];
    };
    for (const t of tok) {
      if (/^[A-Za-z]$/.test(t)) { flush(); op = t.toUpperCase(); if (op === 'Z') { flush(); op = ''; } } else cur.push(t);
    }
    flush();
    out.push(`q ${col} rg ${ops}${r.rule === 'evenodd' ? 'f*' : 'f'} Q`);
  }
  return out;
}
