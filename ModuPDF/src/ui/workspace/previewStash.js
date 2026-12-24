// Part previews of pages that left memory, kept as compressed PNG blobs (a
// fraction of the canvas size), so revisiting an evicted page redraws them in
// milliseconds instead of rebuilding and re-rendering a PDF for each part.
import { isMobileDevice } from './rasterCache.js';
const stash = new Map(); // key -> { blob, glyphs }
let bytes = 0;
const maxStashBytes = () => (isMobileDevice() ? 6e6 : 24e6);

export function stashPreview(k, canvas, onDone = null) {
  if (!canvas || !canvas.width || !canvas.height || typeof canvas.toBlob !== 'function' || stash.has(k)) {
    if (onDone) onDone();
    return;
  }
  const glyphs = canvas._glyphs || null;
  canvas.toBlob((blob) => {
    try {
      if (blob && !stash.has(k)) {
        stash.set(k, { blob, glyphs }); bytes += blob.size;
        while (bytes > maxStashBytes() && stash.size > 1) {
          const [ok, ov] = stash.entries().next().value;
          stash.delete(ok); bytes = Math.max(0, bytes - ov.blob.size);
        }
      }
    } finally {
      if (onDone) onDone();
    }
  }, 'image/png');
}

export async function unstashPreview(k) {
  const e = stash.get(k);
  if (!e) return null;
  stash.delete(k); stash.set(k, e); // most recently used last
  const bm = await createImageBitmap(e.blob);
  const c = document.createElement('canvas');
  c.width = bm.width; c.height = bm.height;
  c.getContext('2d').drawImage(bm, 0, 0);
  bm.close();
  if (e.glyphs) c._glyphs = e.glyphs;
  return c;
}
export function clearStash(prefix) {
  for (const [k, e] of [...stash]) {
    if (k.startsWith(prefix)) {
      stash.delete(k);
      bytes = Math.max(0, bytes - e.blob.size);
    }
  }
}
