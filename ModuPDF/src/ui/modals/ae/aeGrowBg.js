// A picture that holds a set of separately drawn lines (a merged background
// box) grows downward with them when line spacing or extra lines push the
// text down. Only one row band of the picture is repeated: a row that is (near)
// identical to its neighbours, in the middle part of the picture, so the
// border, the rounded corners and the bottom edge are copied unchanged.
// When no such band exists the picture is left as it is (nothing is distorted).

// the smallest picture whose rectangle holds every line (± 4 pt) and that the
// lines fill well (≥ 30 % of its area): a background, not a page-size image
export function findEnclosingBg(members, objs) {
  const ts = (members || []).filter((m) => m && m.type === 'text' && !m.deleted && m._base);
  if (ts.length < 2) return null;
  const x0 = Math.min(...ts.map((m) => m._base.x)), y0 = Math.min(...ts.map((m) => m._base.y));
  const x1 = Math.max(...ts.map((m) => m._base.x + m._base.w)), y1 = Math.max(...ts.map((m) => m._base.y + m._base.h));
  const cands = (objs || []).filter((u) => u && u.type === 'img' && !u.deleted && !u.placeholder && u.img && u.img.dataUrl && !u.img.crop && !u.img.rawDataUrl
    && u._base
    && u._base.x <= x0 + 4 && u._base.y <= y0 + 4 && u._base.x + u._base.w >= x1 - 4 && u._base.y + u._base.h >= y1 - 4
    && (x1 - x0) * (y1 - y0) >= 0.3 * u._base.w * u._base.h);
  return cands.sort((a, b) => a._base.w * a._base.h - b._base.w * b._base.h)[0] || null;
}

// rows of RGBA pixels: index of the row (in the middle 20–80 %) that differs
// least from the rows next to it; null when every candidate row is busy
export function pickRepeatRow(px, w, h, maxDiff = 2.5) {
  if (h < 8 || w < 2) return null;
  const rowDiff = (a, b) => { let s = 0; const ra = a * w * 4, rb = b * w * 4; for (let i = 0; i < w * 4; i++) s += Math.abs(px[ra + i] - px[rb + i]); return s / (w * 4); };
  let best = null, bestD = Infinity;
  for (let y = Math.max(2, Math.floor(h * 0.2)); y <= Math.min(h - 3, Math.ceil(h * 0.8)); y++) {
    const d = Math.max(rowDiff(y, y - 1), rowDiff(y, y + 1), rowDiff(y, y - 2), rowDiff(y, y + 2));
    if (d < bestD) { bestD = d; best = y; }
  }
  return bestD <= maxDiff ? best : null;
}

async function loadImage(url) {
  const im = new Image();
  im.src = url;
  await (im.decode ? im.decode() : new Promise((r, j) => { im.onload = r; im.onerror = j; }));
  return im;
}

// a copy of the picture `extraPx` rows taller (row `y` repeated); null if busy
export async function stretchDown(url, extraPx) {
  if (typeof document === 'undefined') return null;
  const im = await loadImage(url);
  const W = im.naturalWidth, H = im.naturalHeight;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0);
  const y = pickRepeatRow(g.getImageData(0, 0, W, H).data, W, H);
  if (y === null) return null;
  const o = document.createElement('canvas'); o.width = W; o.height = H + extraPx;
  const q = o.getContext('2d');
  q.drawImage(c, 0, 0, W, y + 1, 0, 0, W, y + 1);
  for (let k = 1; k <= extraPx; k++) q.drawImage(c, 0, y, W, 1, 0, y + k, W, 1);
  q.drawImage(c, 0, y + 1, W, H - y - 1, 0, y + 1 + extraPx, W, H - y - 1);
  const out = o.toDataURL('image/png');
  c.width = 0; o.width = 0;
  return out;
}

function setView(u) {
  const im = u.view && u.view.querySelector('img');
  if (im && im.getAttribute('src') !== u.img.dataUrl) im.setAttribute('src', u.img.dataUrl);
}

// grow (or give back) the enclosing picture so its bottom moved as far as the
// lowest line moved down. opts.pushBelow: also move what lies below the picture.
export async function growEnclosingBg(members, objs, place, opts = {}) {
  const enc = findEnclosingBg(members, objs);
  if (!enc) return false;
  const ts = members.filter((m) => m && m.type === 'text' && !m.deleted && m._base);
  const moved = Math.max(0, Math.max(...ts.map((m) => m.y + m.h)) - Math.max(...ts.map((m) => m._base.y + m._base.h)));
  if (!enc._grow0) enc._grow0 = { dataUrl: enc.img.dataUrl, imgId: enc.img.imgId, h: enc.h, dh: enc.dh };
  const g0 = enc._grow0, prev = Math.max(0, enc.h - g0.h);
  const want = moved > 0.3 ? moved : 0;
  if (Math.abs(want - prev) < 0.3) return false;
  const tok = (enc._growTok || 0) + 1; enc._growTok = tok;
  let url = g0.dataUrl;
  if (want > 0) {
    const im = await loadImage(g0.dataUrl).catch(() => null);
    const extraPx = im ? Math.max(1, Math.round(want / Math.max(1, g0.h) * im.naturalHeight)) : 0;
    url = im ? await stretchDown(g0.dataUrl, extraPx).catch(() => null) : null;
    if (!url) { enc._growFailed = true; return false; }
  }
  if (enc._growTok !== tok) return false;
  const bottom0 = enc.y + enc.h;
  enc.img = { ...enc.img, dataUrl: url };
  if (want > 0) delete enc.img.imgId; else if (g0.imgId) enc.img.imgId = g0.imgId;
  enc.h = g0.h + want; enc.dh = g0.dh * (enc.h / Math.max(0.01, g0.h));
  setView(enc); place(enc);
  const d = enc.h - g0.h - prev;
  if (opts.pushBelow && Math.abs(d) > 0.01) {
    const set = new Set(members);
    for (const x of objs) {
      if (x === enc || x.deleted || set.has(x)) continue;
      if (Math.min(x.x + x.w, enc.x + enc.w) - Math.max(x.x, enc.x) <= 1) continue;
      if (x.y >= bottom0 - 2) { x.y += d; place(x); }
    }
  }
  return true;
}
