// The live text layer: inserted / story text is drawn as real SVG <text> in
// page points (viewBox), so it stays crisp at every zoom and is never baked
// into a bitmap. Same layout (layoutInserted / insFrame) as the PDF export.
import { layoutInserted, insFrame, colorHexOf } from '../../engines/text/insertedLayout.js';
import { googleRunWeight } from '../../engines/text/googleFontLoader.js';
import { drawGlyphSvg } from './glyphLayer.js';
import { drawLaidText } from './insertedPaint.js';
import { origValid } from '../../engines/text/origText.js';
import { EMOJI_FONT_STACK, fluentEmojiUrl, ensureFluentEmojiBitmapUrl, getCachedFluentEmojiBitmapUrl } from '../../engines/text/emojiGlyphs.js';

const NS = 'http://www.w3.org/2000/svg';
let clipSeq = 0;
const isLightHex = (hx) => {
  if (typeof hx !== 'string' || !/^#[0-9a-f]{6}$/i.test(hx)) return false;
  const r = parseInt(hx.slice(1, 3), 16), g = parseInt(hx.slice(3, 5), 16), b = parseInt(hx.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b >= 185;
};
const el = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, String(v));
  return n;
};
const r3 = (v) => Math.round(v * 1000) / 1000;

// fills `svg` (an <svg> already sized in CSS px) with the text of `ins`
// laid out in a box of wPt x hPt points; returns { L, F }
export async function paintInsertedSvg(app, ins, svg, wPt, hPt) {
  const L = await layoutInserted(ins);
  const F = insFrame(ins, L);
  const files = new Set(L.lines.flatMap((l) => l.runs.filter((r) => !r.kind).map((r) => r.file)));
  const emojiRuns = L.lines.flatMap((l) => l.runs.filter((r) => r.kind === 'emoji' && fluentEmojiUrl(r.text)));
  const emojiPx = emojiRuns.some((r) => r.size >= 28) ? 192 : 128;
  const emojiPreload = [...new Set(emojiRuns.map((r) => r.text))].map((em) => ensureFluentEmojiBitmapUrl(em, emojiPx).catch(() => null));
  const fontPreload = (typeof document !== 'undefined' && document.fonts && document.fonts.load)
    ? [...files].map((f) => document.fonts.load(`20px "${app.fontFamilyFor(f)}"`).catch(() => {}))
    : [];
  if (fontPreload.length || emojiPreload.length) await Promise.all([...fontPreload, ...emojiPreload]);
  svg.setAttribute('viewBox', `0 0 ${r3(Math.max(0.01, wPt))} ${r3(Math.max(0.01, hPt))}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.textContent = '';
  const def = colorHexOf(ins);
  const root = el('g', {
    opacity: ins.box && ins.box.to !== undefined ? ins.box.to : undefined,
    transform: ins.textRot && !origValid(ins) ? `rotate(${ins.textRot} ${r3(F.ox + L.w * 0.5)} ${r3(F.oy + L.h * 0.5)})` : undefined,
  });
  if (ins.pageClip && ins.pageClip.pw > 0 && ins.pageClip.ph > 0) {
    const pc = ins.pageClip;
    const clipId = `pf-pclip-${++clipSeq}`;
    const defs = el('defs');
    const cp = el('clipPath', { id: clipId });
    cp.append(el('rect', {
      x: r3(-pc.bx), y: r3(-pc.by), width: r3(pc.pw), height: r3(pc.ph),
      transform: pc.rot ? `rotate(${r3(-pc.rot)} ${r3(wPt * 0.5)} ${r3(hPt * 0.5)})` : undefined,
    }));
    defs.append(cp);
    svg.append(defs);
    root.setAttribute('clip-path', `url(#${clipId})`);
  }
  if (origValid(ins)) {
    // the original font's own outlines (kept while the text is unedited)
    for (const r of ins.orig.runs) root.append(el('path', { d: r.d, ...(r.stroke ? { fill: 'none', stroke: r.stroke, 'stroke-width': r.lw } : { fill: r.fill, 'fill-rule': r.rule === 'evenodd' ? 'evenodd' : undefined }), opacity: r.alpha < 1 ? r.alpha : undefined }));
    svg.append(root);
    return { L, F };
  }
  for (const ln of L.lines) for (const r of ln.runs) {
    if (!r.text) continue;
    const x = F.ox + r.x, y = F.oy + ln.baseline + r.dy;
    const col = r.color || def;
    const isEmoji = r.kind === 'emoji';
    const emUrl = isEmoji ? (getCachedFluentEmojiBitmapUrl(r.text, emojiPx) || fluentEmojiUrl(r.text)) : null;
    if (emUrl) {
      root.append(el('image', {
        href: emUrl,
        x: r3(x + r.size * 0.02),
        y: r3(y - r.size * 0.86),
        width: r3(r.size * 1.04),
        height: r3(r.size * 1.04),
        preserveAspectRatio: 'xMidYMid meet',
      }));
      if (r.u) root.append(el('rect', { x: r3(x), y: r3(y + r.size * 0.1), width: r3(r.w), height: r3(Math.max(0.5, r.size * 0.055)), fill: col }));
      continue;
    }
    const isVec = r.kind === 'vec';
    const outline = !isEmoji && !!(ins.textStroke && (!ins.textStroke.autoLight || isLightHex(col)));
    const fontFam = isEmoji ? EMOJI_FONT_STACK : (isVec ? '"Segoe UI Symbol", "Noto Sans Symbols", "DejaVu Sans", sans-serif' : `"${app.fontFamilyFor(r.file)}"`);
    const t = el('text', {
      x: 0, y: 0,
      transform: `translate(${r3(x)} ${r3(y)})${!isEmoji && r.synI ? ' skewX(-11.86)' : ''}`,
      'font-family': fontFam,
      'font-weight': googleRunWeight(r.file),
      'font-size': r3(r.size),
      fill: col,
      'letter-spacing': !isEmoji && r.cs && Math.abs(r.cs) > 1e-4 ? r3(r.cs * r.size) : undefined,
      // exactly the measured advance, so screen and saved PDF line up 1:1
      textLength: !isEmoji && r.w > 0 && Array.from(r.text).length > 1 ? r3(r.w) : undefined,
      lengthAdjust: !isEmoji && r.w > 0 && Array.from(r.text).length > 1 ? 'spacingAndGlyphs' : undefined,
      stroke: outline ? (ins.textStroke.color || '#1e2430') : (r.synB ? col : undefined),
      'stroke-width': outline ? r3(Math.max(1, r.size * (ins.textStroke.widthRatio || 0.05))) : (r.synB ? r3(r.size * 0.035) : undefined),
      'stroke-linejoin': outline || r.synB ? 'round' : undefined,
      'paint-order': outline ? 'stroke' : undefined,
    });
    t.setAttribute('xml:space', 'preserve');
    t.style.whiteSpace = 'pre';
    t.textContent = r.text;
    root.append(t);
    if (r.u) root.append(el('rect', { x: r3(x), y: r3(y + r.size * 0.1), width: r3(r.w), height: r3(Math.max(0.5, r.size * 0.055)), fill: col }));
  }
  svg.append(root);
  return { L, F };
}

export function makeTextSvg(style = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.classList.add('live-text');
  Object.assign(svg.style, { position: 'absolute', left: '0px', top: '0px', overflow: 'visible', pointerEvents: 'none', ...style });
  return svg;
}

// draw the live SVG text layers of a block element into a 2D canvas context
// (thumbnails, loupe, block captures). ox/oy = block origin in pt, k = px per pt.
export function drawSvgTextLayers(app, ctx, blockEl, ox, oy, k) {
  for (const svg of blockEl.querySelectorAll('svg.live-text')) {
    const lf = svg._laid;
    if (!lf) { const gp = svg._glyphPos; if (gp && svg._glyphs) drawGlyphSvg(ctx, svg, ox + gp.x, oy + gp.y, gp.w, gp.h, k); continue; }
    ctx.save(); ctx.translate((ox + lf.x) * k, (oy + lf.y) * k);
    try { drawLaidText(ctx, app, lf.ins, lf.L, lf.F, k * (lf.s || 1)); } catch { /* */ }
    ctx.restore();
  }
}
