// Page segmentation entry point: interpreter output -> plain block data.
import { buildAtoms } from './atoms.js';
import { mergeBadgeTemplates } from './badgeTemplate.js';
import { buildParagraphs, clusterAtoms, groupRows } from './cluster.js';
import { inkBox, detectColumnGutter, mergeInkOverlaps, coalesceOverlappingGroupParts, joinBlocks, orderGroupParts, mergeNearDecor, resolvePadOverlaps, mergeAlignedUniformLines, mergeAlignedBodyParagraphs, mergeChecklistBlocks, absorbTableCellParts, isolateForeignBlockGlyphs, labelsIntoDiagrams, nid } from './blockMerges.js';
import { unionBox } from '../../core/geometry.js';
import { mergeColumnTextRuns, collapseVerticalTextParts, splitOversizedTextBlocks } from './mergeTextRuns.js';
import { extractWatermarks, extractOuterFrames, orderBlockLayers } from './watermarks.js';
import { extractDiagramIslands } from './diagramIslands.js';
import { separateIllustratedTableBlocks } from '../text/irregularTable.js';
import { detectSafePatchSignals, isHardSafePatch } from '../story/pageModes.js';
import { detectPageColumns } from '../../core/pageColumns.js';

export { mergeColumnTextRuns };

const PAD = 1.2;

function memberKinds(members) {
  const k = { text: 0, image: 0, fill: 0, decor: 0 };
  for (const m of members) {
    if (m.kind === 'text') { if (m.decor) k.decor++; else k.text++; }
    else if (m.kind === 'image') k.image++;
    else if (m.fill) k.fill++;
  }
  return k;
}

export function segmentPage(interp, geo, opts = {}) {
  const { glyphs, textAtoms: rawTextAtoms, gfx: rawGfx, bgItems } = buildAtoms(interp, geo);
  if (!opts.forceModular) {
    const patchSig = detectSafePatchSignals({ glyphs, gfx: rawGfx, bgItems, geo, interpFailed: !!(interp && interp.failed) });
    if (isHardSafePatch(patchSig)) {
      return {
        blocks: [],
        autoPageMode: 'safePatch',
        autoPageReason: patchSig.reason,
        bgItems,
        wmItemSet: new Set(),
        wmGlyphSet: new Set(),
        glyphCount: glyphs.length,
        textAtoms: rawTextAtoms,
        glyphs,
        atoms: { gfx: rawGfx, bgItems, paras: [] },
      };
    }
  }
  // ---- the claim pipeline: each stage claims atoms in this fixed order; an
  // atom a stage claimed is never offered to a later stage ----
  const skip = opts.skip || globalThis.__SEG_SKIP || null; // stage names (A/B checks only)
  const on = (name) => !(skip && skip.has(name));
  // 0. page furniture: watermarks and the outer page / container frames
  const { textAtoms, gfx, wmBlocks, wmItemSet, wmGlyphSet } = extractWatermarks(rawTextAtoms, rawGfx, geo, bgItems, nid);
  const { gfx: bodyGfx, frameBlocks } = extractOuterFrames(textAtoms, gfx, geo, nid);
  // 1-3. text first: badge / highlight boxes are claimed by their text inside
  // the island pass before any picture may take them; certain drawings
  // (locked diagrams, labelled illustrations) are then claimed whole
  const { diagramBlocks, usedTextSet, usedGfxSet, dividerGfx } = extractDiagramIslands(textAtoms, bodyGfx, gfx, geo, nid);
  const remTextAtoms = usedTextSet.size ? textAtoms.filter((l) => !usedTextSet.has(l)) : textAtoms;
  const remBodyGfx = usedGfxSet.size ? bodyGfx.filter((g) => !usedGfxSet.has(g)) : bodyGfx;
  const sepGfx = dividerGfx.length ? [...remBodyGfx, ...dividerGfx] : remBodyGfx;
  // 1. text: lines -> paragraphs; 2. a paragraph's badge / highlight joins it
  const paras = buildParagraphs(remTextAtoms, sepGfx, { x0: 0, y0: 0, x1: geo.width, y1: geo.height });
  // 5. everything left is grouped by real ink contact (clusterAtoms), then rows
  const clusters = clusterAtoms([...paras, ...remBodyGfx], geo);
  const cols = detectPageColumns(textAtoms, bodyGfx, geo);
  const rows = groupRows(clusters, geo, cols);
  const blocks = rows.map((row) => rowBlock(row, geo));
  const gutter = cols.gutters.length ? cols.gutters : detectColumnGutter(remTextAtoms, geo);
  const stages = [
    ['ink', () => mergeInkOverlaps(blocks, gutter, geo)],
    ['nearDecor', () => mergeNearDecor(blocks, 6, gutter)],
    // 4. sequential badge templates (1..n / a..g cells = one exercise)
    ['badgeTemplate', () => mergeBadgeTemplates(blocks, remTextAtoms, sepGfx, joinBlocks)],
    // text-only regrouping (never takes pictures)
    ['uniformLines', () => mergeAlignedUniformLines(blocks, remTextAtoms, sepGfx, geo)],
    ['bodyParas', () => mergeAlignedBodyParagraphs(blocks, remTextAtoms, sepGfx, geo)],
    ['columnRuns', () => mergeColumnTextRuns(blocks, remTextAtoms, sepGfx, geo)],
    ['checklist', () => mergeChecklistBlocks(blocks, remTextAtoms, sepGfx)],
    ['collapseVertical', () => collapseVerticalTextParts(blocks, remTextAtoms, sepGfx, geo)],
    ['splitOversized', () => splitOversizedTextBlocks(blocks, remTextAtoms, sepGfx, geo, nid)],
    ['diagrams', () => blocks.push(...diagramBlocks)],
    ['diagramLabels', () => labelsIntoDiagrams(blocks, gfx, glyphs)],
    ['absorbTableCells', () => absorbTableCellParts(blocks, gfx)],
    // 3. certain tables: an illustrated / irregular table = one image + text boxes
    ['illustratedTables', () => separateIllustratedTableBlocks(blocks, remTextAtoms, gfx, geo, nid, geo && geo.M)],
    ['padOverlaps', () => resolvePadOverlaps(blocks, gutter, remTextAtoms)],
    ['coalesceParts', () => coalesceOverlappingGroupParts(blocks)],
    ['foreignGlyphs', () => isolateForeignBlockGlyphs(blocks, textAtoms, glyphs)],
  ];
  for (const [name, run] of stages) {
    if (!on(name) && name !== 'diagrams') continue;
    run();
    if (globalThis.__SEGDBG) console.log('SEG', name, JSON.stringify(blocks.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.bw), Math.round(b.bh)])));
  }
  for (const b of blocks) {
    delete b._isGrid;
    for (const p of b.parts) delete p._ink;
    if (b.parts && b.parts.length > 1) b.parts = orderGroupParts(b.parts);
  }
  // Single ownership: graphics claimed by a _diagram block are excluded from any
  // overlapping non-diagram block part so dragging/editing never duplicates them.
  const diagOwners = blocks.filter((b) => b && b._diagram && Array.isArray(b.parts) && b.parts.some((p) => Array.isArray(p.keep) && p.keep.length));
  if (diagOwners.length) {
    for (const b of blocks) {
      if (!b || b._diagram || b.watermark || b._outerFrame) continue;
      for (const p of b.parts || []) {
        if (!p || !p.src || p.diagram || Array.isArray(p.keep)) continue;
        const px0 = p.src.x, py0 = p.src.y, px1 = px0 + p.src.w, py1 = py0 + p.src.h;
        const ex = new Set();
        for (const d of diagOwners) {
          if (Math.min(px1, d.x + d.bw) - Math.max(px0, d.x) <= 0.5 || Math.min(py1, d.y + d.bh) - Math.max(py0, d.y) <= 0.5) continue;
          for (const dp of d.parts) {
            for (const gi of dp.keep || []) {
              const g = gfx[gi];
              if (g && g.b && Math.min(px1, g.b.x1) - Math.max(px0, g.b.x0) > 0.2 && Math.min(py1, g.b.y1) - Math.max(py0, g.b.y0) > 0.2) ex.add(gi);
            }
          }
        }
        if (ex.size) p.excludeGfx = [...ex].sort((a, c) => a - c);
      }
    }
  }
  blocks.push(...frameBlocks, ...wmBlocks);
  orderBlockLayers(blocks, textAtoms, gfx);
  const strippedFrames = gfx.filter((g) => g._outerFrame && g.b).map((g) => ({ x: g.b.x0, y: g.b.y0, w: g.b.x1 - g.b.x0, h: g.b.y1 - g.b.y0 }));
  return { blocks, bgItems, wmItemSet, wmGlyphSet, glyphCount: glyphs.length, textAtoms, glyphs, atoms: { gfx, bgItems, paras }, strippedFrames };
}

function rowBlock(row, geo) {
  const clamp = (b) => ({ x0: Math.max(0, b.x0 - PAD), y0: Math.max(0, b.y0 - PAD), x1: Math.min(geo.width, b.x1 + PAD), y1: Math.min(geo.height, b.y1 + PAD) });
  const parts = orderGroupParts(row.map((c) => {
    const b = clamp(c.b);
    const k = memberKinds(c.members);
    const kind = k.text ? (k.fill || k.image ? 'box' : 'text') : (k.image ? 'image' : 'graphic');
    return { id: nid('p'), src: { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }, kind, editable: k.text > 0, decor: k.decor > 0 && !k.text, _ink: inkBox(c) };
  }));
  const ub = parts.reduce((acc, p) => unionBox(acc, { x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h }), null);
  parts.forEach((p) => { p.dx = p.src.x - ub.x0; p.dy = p.src.y - ub.y0; p.dw = p.src.w; p.dh = p.src.h; });
  const kind = parts.length > 1 ? 'group' : parts[0].kind;
  return { id: nid('b'), kind, x: ub.x0, y: ub.y0, s: 1, bw: ub.x1 - ub.x0, bh: ub.y1 - ub.y0, parts, origin: { x: ub.x0, y: ub.y0 } };
}
