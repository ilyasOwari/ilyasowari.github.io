// Linked blocks (a text and the bubble / box it sits in): selecting one
// selects the whole link, so they move and resize together; each stays its
// own block. unlinkBlocks() is "Çöz" for a link.
export function expandLinked(page, ids) {
  const set = new Set(ids || []);
  if (!page || !set.size) return [...set];
  const links = new Set((page.blocks || []).filter((b) => set.has(b.id) && b._link).map((b) => b._link));
  if (!links.size) return [...set];
  for (const b of page.blocks || []) if (b._link && links.has(b._link)) set.add(b.id);
  return [...set];
}
// the selection is exactly one complete link
export function isLinkSelection(page, blocks) {
  if (!page || !blocks || blocks.length < 2) return false;
  const l = blocks[0]._link;
  if (!l || blocks.some((b) => b._link !== l)) return false;
  return (page.blocks || []).filter((b) => b._link === l).length === blocks.length;
}
export function unlinkBlocks(page, ids) {
  const set = new Set(ids || []);
  let n = 0;
  for (const b of page.blocks || []) if (set.has(b.id) && b._link) { delete b._link; n++; }
  return n > 0;
}
// Düzenle on a link edits its text only (the box picture stays as it is)
export function editTargets(page, ids) {
  const bs = (page.blocks || []).filter((b) => ids.includes(b.id));
  if (!isLinkSelection(page, bs)) return ids;
  const texts = bs.filter((b) => b.inserted && b.inserted.type === 'text').map((b) => b.id);
  return texts.length ? texts : ids;
}
// Cloned blocks must never keep the original `_link` id (which would bind the
// pasted copy to the source blocks). Complete/paired links inside the cloned
// batch get a fresh shared `_link`; lone half-links are unlinked.
export function remapClonedLinks(blocks, makeId) {
  if (!Array.isArray(blocks) || !blocks.length) return blocks;
  const counts = new Map();
  for (const b of blocks) if (b && b._link) counts.set(b._link, (counts.get(b._link) || 0) + 1);
  if (!counts.size) return blocks;
  const map = new Map();
  for (const [oldId, n] of counts) if (n >= 2) map.set(oldId, makeId('L'));
  for (const b of blocks) {
    if (!b || !b._link) continue;
    const next = map.get(b._link);
    if (next) b._link = next;
    else delete b._link;
  }
  return blocks;
}
