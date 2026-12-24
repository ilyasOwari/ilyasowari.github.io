// Screen drawing of user-inserted rich text boxes (same layout as the PDF).
import { layoutInserted, insFrame, colorHexOf } from '../../engines/text/insertedLayout.js';
import { googleRunWeight } from '../../engines/text/googleFontLoader.js';
import { boxCss } from './boxCss.js';
import { origValid } from '../../engines/text/origText.js';
import { EMOJI_FONT_STACK, getLoadedFluentEmojiImage, getCachedFluentEmojiBitmap, preloadFluentEmojis } from '../../engines/text/emojiGlyphs.js';

const isLightHex = (hx) => {
  if (typeof hx !== 'string' || !/^#[0-9a-f]{6}$/i.test(hx)) return false;
  const r = parseInt(hx.slice(1, 3), 16), g = parseInt(hx.slice(3, 5), 16), b = parseInt(hx.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b >= 185;
};

export async function paintInsertedText(app, b, c, px) {
  const ins = b.inserted;
  const L = await layoutInserted(ins);
  const F = insFrame(ins, L);
  const files = new Set(L.lines.flatMap((l) => l.runs.filter((r) => !r.kind).map((r) => r.file)));
  const emojis = L.lines.flatMap((l) => l.runs.filter((r) => r.kind === 'emoji').map((r) => r.text));
  await Promise.all([
    ...[...files].map((f) => document.fonts.load(`20px "${app.fontFamilyFor(f)}"`).catch(() => {})),
    preloadFluentEmojis(emojis),
  ]);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  drawLaidText(ctx, app, ins, L, F, px);
  return F;
}
// synchronous canvas drawing of an already laid-out text (export previews,
// thumbnails); the page itself shows the SVG text layer (insertedSvg.js)
export function drawLaidText(ctx, app, ins, L, F, px) {
  const def = colorHexOf(ins);
  ctx.save();
  ctx.globalAlpha = ins.box && ins.box.to !== undefined ? ins.box.to : 1;
  if (ins.textRot && !origValid(ins)) {
    const cxT = (F.ox + L.w * 0.5) * px, cyT = (F.oy + L.h * 0.5) * px;
    ctx.translate(cxT, cyT);
    ctx.rotate((ins.textRot * Math.PI) / 180);
    ctx.translate(-cxT, -cyT);
  }
  if (origValid(ins)) {
    for (const r of ins.orig.runs) {
      const p = new Path2D(r.d);
      ctx.save(); ctx.scale(px, px); ctx.globalAlpha *= r.alpha;
      if (r.stroke) { ctx.strokeStyle = r.stroke; ctx.lineWidth = r.lw; ctx.stroke(p); } else { ctx.fillStyle = r.fill; ctx.fill(p, r.rule || 'nonzero'); }
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  for (const ln of L.lines) for (const r of ln.runs) {
    const x = (F.ox + r.x) * px, y = (F.oy + ln.baseline + r.dy) * px, sz = r.size * px;
    const runCol = r.color || def;
    if (r.kind === 'emoji') {
      const flImg = getCachedFluentEmojiBitmap(r.text, sz >= 48 ? 128 : 64) || getLoadedFluentEmojiImage(r.text);
      if (flImg) {
        ctx.drawImage(flImg, (F.ox + r.x + r.size * 0.02) * px, (F.oy + ln.baseline + r.dy - r.size * 0.86) * px, r.size * 1.04 * px, r.size * 1.04 * px);
        if (r.u) { ctx.fillStyle = runCol; ctx.fillRect(x, y + r.size * 0.1 * px, r.w * px, Math.max(0.5, r.size * 0.055) * px); }
        continue;
      }
    }
    const useOutline = !!(ins.textStroke && (!ins.textStroke.autoLight || isLightHex(runCol)));
    ctx.save();
    ctx.fillStyle = runCol; ctx.strokeStyle = runCol;
    ctx.font = r.kind === 'emoji' ? `${sz}px ${EMOJI_FONT_STACK}` : (r.kind === 'vec' ? `${sz}px "Segoe UI Symbol", "Noto Sans Symbols", "DejaVu Sans", sans-serif` : `${googleRunWeight(r.file) || ''} ${sz}px "${app.fontFamilyFor(r.file)}"`.trim());
    ctx.textBaseline = 'alphabetic';
    ctx.translate(x, y);
    if (r.synI) ctx.transform(1, 0, -0.21, 1, 0, 0);
    const drawGlyphs = (strokeOnly) => {
      if (r.cs && Math.abs(r.cs) > 1e-4) {
        let cx = 0;
        for (const ch of Array.from(r.text)) {
          if (strokeOnly) ctx.strokeText(ch, cx, 0);
          else {
            ctx.fillText(ch, cx, 0);
            if (r.synB) { ctx.lineWidth = sz * 0.035; ctx.lineJoin = 'round'; ctx.strokeText(ch, cx, 0); }
          }
          cx += ctx.measureText(ch).width + r.cs * sz;
        }
      } else if (strokeOnly) {
        ctx.strokeText(r.text, 0, 0);
      } else {
        ctx.fillText(r.text, 0, 0);
        if (r.synB) { ctx.lineWidth = sz * 0.035; ctx.lineJoin = 'round'; ctx.strokeText(r.text, 0, 0); }
      }
    };
    if (useOutline) {
      ctx.save();
      ctx.strokeStyle = ins.textStroke.color || '#1e2430';
      ctx.lineWidth = Math.max(1 * px, sz * (ins.textStroke.widthRatio || 0.05));
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      drawGlyphs(true);
      ctx.restore();
    }
    drawGlyphs(false);
    ctx.restore();
    if (r.u) { ctx.fillStyle = runCol; ctx.fillRect(x, y + r.size * 0.1 * px, r.w * px, Math.max(0.5, r.size * 0.055) * px); }
  }
  ctx.restore();
}
// the box behind an inserted text: CSS on a div filling the block
export function insertedBoxDiv(b, z) {
  const box = b.inserted && b.inserted.box;
  if (!box || !(box.fc || box.bc)) return null;
  const s = b.s || 1, w = b.bw * s, h = b.bh * s;
  const r = box.shape === 'pill' ? Math.min(w, h) * 0.5 : (box.shape === 'round' ? Math.min(b.bw, b.bh) * 0.22 * s : 0);
  return boxCss({ x: 0, y: 0, w, h, r, oval: box.shape === 'oval', shape: box.shape || 'round' }, box, z, s);
}
