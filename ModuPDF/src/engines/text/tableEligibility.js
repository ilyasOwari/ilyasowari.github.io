// fix199: the ONE universal rule for accepting a ruled grid as a table
// (Modular Mode blocks and the Düzenle text model; Story Mode builds its own
// independent line groups and never creates tables).
//   - at most 5 rows and 3 columns
//   - no dense cell: every cell has at most 3 text lines
//   - no rotated / vertical text inside the grid
// Anything else stays free text: its lines / paragraphs are independent boxes
// and the grid lines stay in the background graphics.
export const TABLE_MAX_ROWS = 5;
export const TABLE_MAX_COLS = 3;
export const TABLE_MAX_CELL_LINES = 3;

export function tableGridAccepted({ rows = 0, cols = 0, cellLines = [], hasRotated = false } = {}) {
  if (hasRotated) return false;
  if (rows > TABLE_MAX_ROWS || cols > TABLE_MAX_COLS) return false;
  if ((cellLines || []).some((n) => n > TABLE_MAX_CELL_LINES)) return false;
  return true;
}

// Eligibility of an extractGridTable() result.
export function gridResultAccepted(grid) {
  if (!grid || !Array.isArray(grid.xs) || !Array.isArray(grid.ys)) return false;
  return tableGridAccepted({
    rows: grid.ys.length - 1,
    cols: grid.xs.length - 1,
    cellLines: grid.cellLineCounts || [],
    hasRotated: !!grid.hasRotated,
  });
}
